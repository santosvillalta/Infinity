/**
 * B3 — 3ª revisão do PR #72 (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §10), no banco, escrito ANTES da correção:
 *  - A-1: dono desativado e rebaixado pelo invasor (R único administrador ativo) → só comandos de servidor devolvem a loja ao
 *    dono, sem SQL e sem janela; desativar pelo servidor não esbarra no "último administrador";
 *  - M-1: lista de usuários pelo servidor e a conta-alvo no resumo da auditoria;
 *  - M-3: as três comparações com a hora da troca de senha (desafio, bilhete, sessão) — COBERTURA de defesas que já existem;
 *  - M-4: últimas ocorrências POR AÇÃO e `--acao`;
 *  - B-1: sessão pendente nascida durante a desativação não revive na reativação; B-5: invisíveis da categoria Cf; B-6: ações que
 *    o resumo não mostrava.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hook = vi.hoisted(() => ({ afterPassword: null as null | (() => Promise<void>) }));
vi.mock("@/modules/auth/auth.service", async (orig) => {
  const m = await orig<typeof import("@/modules/auth/auth.service")>();
  return { ...m, loginWithCredentials: async (...a: Parameters<typeof m.loginWithCredentials>) => {
    const r = await m.loginWithCredentials(...a);
    if (hook.afterPassword) { const f = hook.afterPassword; hook.afterPassword = null; await f(); }
    return r;
  } };
});

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { hashPassword } = await import("@/lib/password");
const { resetAdminLoginLimitsForTests } = await import("@/modules/auth/auth.service");
const { beginAdminLogin, completeAdminLogin } = await import("@/modules/auth/admin-login.service");
const { consumeLoginTicket, resolveAdminSession } = await import("@/modules/auth/admin-sessions.service");
const { loadSessionUser } = await import("@/modules/auth/session-user");
const { confirmMfaEnrollment, startMfaEnrollment, serverRestoreOwner } = await import("@/modules/auth/admin-mfa.service");
const { totpCode, totpStep } = await import("@/modules/auth/totp");
const Users = await import("@/modules/users/users.service");
const Audit = await import("@/modules/ops/security-audit");

const ctx = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const SENHA = "Senha-Forte-Do-Painel-2026!";
let n = 0;
const nextStep = () => new Date((totpStep(Date.now()) + 1) * 30_000 + 1_000);
const ops = Users as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;

async function staff(role: "admin" | "financeiro") {
  const email = `${role}.emerg3.${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}
async function sessionOf(email: string, password = SENHA) {
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password }, ctx, null);
  if (b.kind !== "session") throw new Error(b.kind);
  return (await consumeLoginTicket(b.ticket))!;
}
async function withMfa(role: "admin" | "financeiro") {
  const p = await staff(role);
  const s = await sessionOf(p.email);
  const now = new Date();
  const u = (await resolveAdminSession(s.userId, s.sessionId, now))!;
  const { secret } = await startMfaEnrollment(u, now);
  await confirmMfaEnrollment(u, totpCode(secret, now.getTime()), now);
  return { ...p, secret, sessionId: s.sessionId };
}
const adminRole = async () => (await db.role.findUniqueOrThrow({ where: { code: "admin" } })).id;
/** O cenário do A-1: R é o ÚNICO administrador ativo; o dono foi desativado E rebaixado (sem o papel de administrador). */
async function takenOver() {
  const dono = await withMfa("admin");
  const r = await withMfa("admin");
  const rSession = await sessionOf(r.email).catch(() => null);
  await db.user.updateMany({ where: { id: { not: r.id }, roles: { some: { role: { code: "admin" } } } }, data: { isActive: false } });
  await db.userRole.deleteMany({ where: { userId: dono.id, roleId: await adminRole() } });
  await db.userRole.create({ data: { userId: dono.id, roleId: (await db.role.findUniqueOrThrow({ where: { code: "atendimento" } })).id } });
  return { dono, r, rSession };
}
const restoreActiveAdmins = () => db.user.updateMany({ where: { roles: { some: { role: { code: "admin" } } } }, data: { isActive: true } });

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
beforeEach(() => { hook.afterPassword = null; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("A-1 — dono desativado e rebaixado: só comandos de servidor devolvem a loja", () => {
  it("ops:admin-restore-owner: R desativado (não entra, sessão caiu), dono ativo e administrador com senha provisória e 2FA zerado — numa transação", async () => {
    const { dono, r } = await takenOver();
    const out = await serverRestoreOwner(dono.email, "Eduardo (dono) — conta tomada");
    expect(out.deactivated).toContain(r.email);
    const d = await db.user.findUniqueOrThrow({ where: { id: dono.id }, include: { roles: { include: { role: true } } } });
    expect(d.isActive).toBe(true);
    expect(d.roles.map((x) => x.role.code)).toContain("admin");
    expect([d.mustChangePassword, d.totpEnabledAt, d.mfaFailedCount]).toEqual([true, null, 0]);
    expect(await db.adminRecoveryCode.count({ where: { userId: dono.id } })).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: r.id } })).isActive).toBe(false);
    expect(await db.adminSession.count({ where: { revokedAt: null } })).toBe(0);   // todas as sessões do painel encerradas
    resetAdminLoginLimitsForTests(null, r.email);
    expect(await beginAdminLogin({ email: r.email, password: SENHA }, ctx, null)).toMatchObject({ kind: "error" });
    const s = await sessionOf(dono.email, out.temporaryPassword);
    expect(await resolveAdminSession(s.userId, s.sessionId)).not.toBeNull();
    expect(await db.user.count({ where: { isActive: true, roles: { some: { role: { code: "admin" } } } } })).toBe(1);   // só o dono
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "auth.owner_restored", entityId: dono.id } });
    expect(a.actorType).toBe("system");
    expect(JSON.stringify(a.after)).toContain("Eduardo (dono)");
    expect(JSON.stringify(a)).not.toContain(out.temporaryPassword);
    await restoreActiveAdmins();
  });

  it("R redefine a senha do dono INATIVO no meio da receita: a senha que R viu não vale; a receita termina com o dono no controle", async () => {
    const { dono, r, rSession } = await takenOver();
    const rUser = (await loadSessionUser(r.id))!;
    const visto = (await Users.resetUserPassword(rUser, dono.id)).temporaryPassword;   // R conhece esta senha provisória
    const out = await serverRestoreOwner(dono.email, "Eduardo (dono) — conta tomada");
    resetAdminLoginLimitsForTests(null, dono.email);
    expect(await beginAdminLogin({ email: dono.email, password: visto }, ctx, null)).toMatchObject({ kind: "error" });
    expect(await sessionOf(dono.email, out.temporaryPassword)).toBeTruthy();
    if (rSession) expect(await resolveAdminSession(rSession.userId, rSession.sessionId)).toBeNull();
    await restoreActiveAdmins();
  });

  it("ops:admin-deactivate desativa também o ÚLTIMO administrador ativo (é a saída de recuperação) e avisa", async () => {
    const { r } = await takenOver();
    const out = await Users.serverSetUserActive(r.email, false, "Eduardo (dono) — conta do invasor") as { activeAdminsLeft?: number };
    expect((await db.user.findUniqueOrThrow({ where: { id: r.id } })).isActive).toBe(false);
    expect(out.activeAdminsLeft).toBe(0);
    await restoreActiveAdmins();
  });
});

describe("M-1 — achar a conta pelo servidor", () => {
  it("lista de usuários (só leitura): e-mail, papéis, ativo, 2FA e quem criou", async () => {
    const criador = await staff("admin");
    const criadorUser = (await loadSessionUser(criador.id))!;
    const { userId } = await Users.createUser(criadorUser, { name: "Conta Nova Emerg3", email: "nova.emerg3@exemplo.com", roles: ["admin"] });
    const rows = await ops.serverListUsers() as { email: string; roles: string[]; isActive: boolean; mfaEnabled: boolean; createdBy: string | null }[];
    const nova = rows.find((x) => x.email === "nova.emerg3@exemplo.com")!;
    expect(nova).toMatchObject({ roles: ["admin"], isActive: true, mfaEnabled: false, createdBy: criador.email });
    expect(JSON.stringify(rows)).not.toMatch(/passwordHash|totpSecret|\$argon2/);
    // e o resumo mostra a CONTA-ALVO (não só quem agiu)
    const s = await Audit.securityAuditSummary({ since: new Date(Date.now() - 60_000) });
    const linha = s.recent.find((x) => x.action === "user.created")!;
    expect(linha.detail).toContain("nova.emerg3@exemplo.com");
    expect(linha.detail).toContain("admin");
    await db.user.update({ where: { id: userId }, data: { isActive: false } });
  });

  it("tentativa errada de código e bloqueio mostram a conta cuja senha foi usada", async () => {
    const p = await withMfa("financeiro");
    resetAdminLoginLimitsForTests(null, p.email);
    const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null);
    if (b.kind !== "second_factor") throw new Error(b.kind);
    // r271, N-4: a resposta é conferida para a causa aparecer na próxima falha
    expect(await completeAdminLogin(b.challengeToken, "000000", ctx, null, nextStep())).toMatchObject({ kind: "error", reason: "invalid_code" });
    // a linha pode sair datada alguns ms à frente deste relógio: sem folga, o resumo pedido logo em seguida às vezes não a via
    const s = await Audit.securityAuditSummary({ until: new Date(Date.now() + 5_000), since: new Date(Date.now() - 60_000) });
    expect(s.recent.find((x) => x.action === "auth.login.second_factor_failed")!.detail).toContain(p.email);
  });
});

describe("M-3 — as três comparações com a hora da troca de senha (cobertura)", () => {
  it("desafio aberto ANTES da troca: o código certo é recusado", async () => {
    const p = await withMfa("admin");
    resetAdminLoginLimitsForTests(null, p.email);
    const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null);
    if (b.kind !== "second_factor") throw new Error(b.kind);
    await db.user.update({ where: { id: p.id }, data: { passwordChangedAt: new Date(Date.now() + 5_000) } });   // só a hora (sem revogar)
    const now = nextStep();
    expect(await completeAdminLogin(b.challengeToken, totpCode(p.secret, now.getTime()), ctx, null, now)).toMatchObject({ kind: "error", reason: "challenge_invalid" });
  });
  it("bilhete de sessão criada ANTES da troca: não ativa", async () => {
    const p = await staff("financeiro");
    resetAdminLoginLimitsForTests(null, p.email);
    const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null);
    if (b.kind !== "session") throw new Error(b.kind);
    await db.user.update({ where: { id: p.id }, data: { passwordChangedAt: new Date(Date.now() + 5_000) } });
    expect(await consumeLoginTicket(b.ticket)).toBeNull();
  });
  it("sessão ativa criada ANTES da troca: deixa de valer", async () => {
    const p = await staff("financeiro");
    const s = await sessionOf(p.email);
    expect(await resolveAdminSession(s.userId, s.sessionId)).not.toBeNull();
    await db.user.update({ where: { id: p.id }, data: { passwordChangedAt: new Date(Date.now() + 5_000) } });
    expect(await resolveAdminSession(s.userId, s.sessionId)).toBeNull();
  });
});

describe("M-4 — o resumo não é enterrável: últimas POR AÇÃO e --acao", () => {
  it("20 logins certos depois de um 'aparelho novo' e 20 logins errados depois de um bloqueio não escondem os sinais raros", async () => {
    const t0 = new Date(Date.now() - 30 * 60_000);
    const at = (min: number) => new Date(t0.getTime() + min * 60_000);
    await db.auditLog.create({ data: { actorType: "system", action: "auth.login.new_device", entityType: "user", entityId: null, createdAt: at(1), after: { device: "Chrome no Windows", method: "totp" } } });
    await db.auditLog.create({ data: { actorType: "system", action: "auth.mfa.locked", entityType: "user", entityId: null, createdAt: at(1) } });
    await db.auditLog.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ actorType: "system" as const, action: "auth.login.success", entityType: "user", createdAt: at(2 + i * 0.1) })) });
    await db.auditLog.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ actorType: "system" as const, action: "auth.login.failed", entityType: "user", createdAt: at(2 + i * 0.1), after: { email: `robo${i}@exemplo.com` } })) });
    const s = await Audit.securityAuditSummary({ since: t0, until: at(10) });
    expect(s.recent.map((r) => r.action)).toEqual(expect.arrayContaining(["auth.login.new_device", "auth.mfa.locked"]));
  });
  it("--acao: só aquela ação (o comando aceita a opção)", async () => {
    const p = Audit.parseAuditPeriod(["--acao", "user.created", "--horas", "48"]);
    expect(p).toMatchObject({ action: "user.created" });
    const s = await Audit.securityAuditSummary({ since: new Date(Date.now() - 3_600_000), action: "user.created" } as Parameters<typeof Audit.securityAuditSummary>[0]);
    expect(s.recent.length).toBeGreaterThan(0);
    expect(new Set(s.recent.map((r) => r.action))).toEqual(new Set(["user.created"]));
  });
});

describe("B-1, B-5, B-6", () => {
  it("B-1: conta desativada durante o 1º passo (sem 2FA) não ganha sessão — nem depois de reativada", async () => {
    const p = await staff("financeiro");
    hook.afterPassword = async () => { await db.user.update({ where: { id: p.id }, data: { isActive: false } }); };
    resetAdminLoginLimitsForTests(null, p.email);
    const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null);
    await db.user.update({ where: { id: p.id }, data: { isActive: true } });
    if (b.kind === "session") expect(await consumeLoginTicket(b.ticket)).toBeNull();
    else expect(b).toMatchObject({ kind: "error" });
  });
  it("B-5: termSafe tira também U+061C, U+2060–2064, U+00AD e U+180E", () => {
    const sujo = `Edu${String.fromCharCode(0x061c)}ardo${String.fromCharCode(0x2060)}${String.fromCharCode(0x2064)} Vil${String.fromCharCode(0x00ad)}la${String.fromCharCode(0x180e)}lta`;
    const limpo = Audit.termSafe(sujo);
    for (const c of [0x061c, 0x2060, 0x2064, 0x00ad, 0x180e]) expect(limpo.includes(String.fromCharCode(c))).toBe(false);
  });
  it("B-6: conversa iniciada pela loja, exceção de pagamento resolvida, produto alterado e pedido cancelado aparecem no resumo", async () => {
    const t0 = new Date(Date.now() - 5 * 60_000);
    const acoes = ["support.case.started_by_staff", "support.staff_message", "support.staff_conversation.limit_reached", "payment.exception.resolved", "payment.exception.acknowledged",
      "product.updated", "product.status.changed", "order.status.cancelled", "return.label.created"];
    await db.auditLog.createMany({ data: acoes.map((action) => ({ actorType: "system" as const, action, entityType: "x", createdAt: new Date() })) });
    const s = await Audit.securityAuditSummary({ since: t0 });
    const contadas = new Set(s.groups.flatMap((g) => g.items.map((i) => i.action)));
    for (const a of acoes) expect(contadas.has(a), a).toBe(true);
  });
});
