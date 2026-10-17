/**
 * B3 — 2ª revisão do PR #72 (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §9), no banco: desativar/reativar contas pelo servidor
 * (N-1), login "em voo" durante a troca de senha (N-2), aparelhos neutralizados sem apagar histórico (N-3), grupos do resumo
 * (M-3, M-2), texto limpo de bidi/largura zero (N-10), opções do comando (N-4) e a server action do "Encerrar todas" (M-7).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hook = vi.hoisted(() => ({ afterPassword: null as null | (() => Promise<void>) }));
vi.mock("@/modules/auth/auth.service", async (orig) => {
  const m = await orig<typeof import("@/modules/auth/auth.service")>();
  return { ...m, loginWithCredentials: async (...a: Parameters<typeof m.loginWithCredentials>) => {
    const r = await m.loginWithCredentials(...a);
    // simula a troca de senha COMMITADA entre a conferência da senha e a criação do desafio (login "em voo")
    if (hook.afterPassword) { const f = hook.afterPassword; hook.afterPassword = null; await f(); }
    return r;
  } };
});
const session = vi.hoisted(() => ({ user: null as unknown, redirects: [] as string[] }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => session.user, auth: async () => null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { session.redirects.push(to); throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${to}` }); } }));

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { hashPassword } = await import("@/lib/password");
const { resetAdminLoginLimitsForTests } = await import("@/modules/auth/auth.service");
const { beginAdminLogin, completeAdminLogin } = await import("@/modules/auth/admin-login.service");
const { consumeLoginTicket, resolveAdminSession, revokeAllAdminSessions } = await import("@/modules/auth/admin-sessions.service");
const { confirmMfaEnrollment, startMfaEnrollment } = await import("@/modules/auth/admin-mfa.service");
const { totpCode, totpStep } = await import("@/modules/auth/totp");
const { changeOwnPassword, serverSetUserActive } = await import("@/modules/users/users.service");
const { formatSecurityAudit, parseAuditPeriod, securityAuditSummary, termSafe } = await import("@/modules/ops/security-audit");
const { revokeAllSessionsAction } = await import("@/app/(admin)/admin/usuarios/actions");

const ctx = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const SENHA = "Senha-Forte-Do-Painel-2026!";
const NOVA = "Outra-Senha-Forte-2026!emerg2";
let n = 0;
/** Relógio REAL arredondado ao próximo passo de 30 s (as horas gravadas pelo banco e pelos serviços batem). */
const nextStep = () => new Date((totpStep(Date.now()) + 1) * 30_000 + 1_000);

async function staff(role: "admin" | "financeiro") {
  const email = `${role}.emerg2.${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}
async function sessionOf(email: string) {
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null);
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

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
beforeEach(() => { session.user = null; session.redirects = []; hook.afterPassword = null; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("N-1 — desfazer o acesso que o invasor criou, pelo servidor", () => {
  it("administrador intruso: desativado pelo servidor não entra mais e as sessões dele caem; auditoria do sistema com quem fez", async () => {
    const intruso = await staff("admin");
    const s = await sessionOf(intruso.email);
    await serverSetUserActive(intruso.email, false, "Eduardo (dono) — conta desconhecida");
    expect(await resolveAdminSession(s.userId, s.sessionId)).toBeNull();
    // 4ª revisão (B4-1): a sessão foi ENCERRADA no servidor — não só barrada pela conta inativa
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } })).revokedAt).not.toBeNull();
    resetAdminLoginLimitsForTests(null, intruso.email);
    expect(await beginAdminLogin({ email: intruso.email, password: SENHA }, ctx, null)).toMatchObject({ kind: "error" });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "user.deactivated", entityId: intruso.id } });
    expect(a.actorType).toBe("system");
    expect(JSON.stringify(a.after)).toContain("Eduardo (dono)");
  });

  // 3ª revisão do #72 (A-1): no SERVIDOR desativa também o último administrador ativo (a trava protegia a conta do invasor) — o
  // comando avisa (activeAdminsLeft = 0) e o caminho do dono é `ops:admin-restore-owner` (emergency-review3.test.ts)
  it("dono desativado pelo intruso: reativado pelo servidor; 'quem — motivo' obrigatório; o último administrador ativo também é desativado, com aviso", async () => {
    const dono = await staff("admin");
    await db.user.update({ where: { id: dono.id }, data: { isActive: false } });
    await serverSetUserActive(dono.email, true, "Eduardo (dono) — fui desativado");
    expect((await db.user.findUniqueOrThrow({ where: { id: dono.id } })).isActive).toBe(true);
    await expect(serverSetUserActive(dono.email, false, "")).rejects.toThrow(/quem/i);
    // 4ª revisão (B4-1): a limpeza reativa só quem este teste desativou
    const outros = (await db.user.findMany({ where: { id: { not: dono.id }, isActive: true, roles: { some: { role: { code: "admin" } } } }, select: { id: true } })).map((u) => u.id);
    await db.user.updateMany({ where: { id: { in: outros } }, data: { isActive: false } });
    expect(await serverSetUserActive(dono.email, false, "Teste — último")).toMatchObject({ active: false, activeAdminsLeft: 0 });
    await db.user.updateMany({ where: { id: { in: [...outros, dono.id] } }, data: { isActive: true } });
  });
});

describe("N-2 — login em voo durante a troca de senha", () => {
  it("com 2FA: a senha antiga conferida ANTES da troca não vira desafio válido depois dela", async () => {
    const p = await withMfa("admin");
    hook.afterPassword = () => changeOwnPassword({ id: p.id }, { currentPassword: SENHA, newPassword: NOVA, confirmPassword: NOVA });
    resetAdminLoginLimitsForTests(null, p.email);
    const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null);
    if (b.kind === "second_factor") {
      const now = nextStep();
      expect(await completeAdminLogin(b.challengeToken, totpCode(p.secret, now.getTime()), ctx, null, now)).toMatchObject({ kind: "error", reason: "challenge_invalid" });
    } else expect(b).toMatchObject({ kind: "error" });
    expect(await db.adminSession.count({ where: { userId: p.id, revokedAt: null, activatedAt: { not: null }, createdAt: { gt: new Date(Date.now() - 60_000) } } })).toBe(0);
  });

  it("sem 2FA: a sessão pendente criada depois da troca, pela senha antiga, não ativa", async () => {
    const p = await staff("financeiro");
    hook.afterPassword = () => changeOwnPassword({ id: p.id }, { currentPassword: SENHA, newPassword: NOVA, confirmPassword: NOVA });
    resetAdminLoginLimitsForTests(null, p.email);
    const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null);
    if (b.kind === "session") expect(await consumeLoginTicket(b.ticket)).toBeNull();
    else expect(b).toMatchObject({ kind: "error" });
  });
});

describe("N-3 — 'Encerrar todas' neutraliza aparelhos sem apagar o histórico", () => {
  it("linhas de aparelho e vínculos das sessões ficam; a auditoria conta sessões, desafios e aparelhos", async () => {
    await staff("admin").then((p) => sessionOf(p.email));
    const aparelhos = await db.adminDevice.count();
    expect(aparelhos).toBeGreaterThan(0);
    await revokeAllAdminSessions({ by: "Teste — neutralizar aparelhos" });
    expect(await db.adminDevice.count()).toBe(aparelhos);
    expect(await db.adminSession.count({ where: { deviceId: null } })).toBe(0);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "auth.sessions.revoked_all" }, orderBy: { createdAt: "desc" } });
    expect(a.after).toMatchObject({ count: expect.any(Number), challenges: expect.any(Number), devices: aparelhos });
  });
});

describe("resumo da auditoria e comando (M-3, M-2, N-10, N-4)", () => {
  it("M-3: tentativas erradas num grupo próprio — 100 logins errados não empurram o 'aparelho novo' para fora", async () => {
    const T = new Date("2026-11-10T12:00:00Z");
    await db.auditLog.createMany({ data: Array.from({ length: 100 }, (_, i) => ({ actorType: "system" as const, action: "auth.login.failed", entityType: "user",
      after: { email: `robo${i}@exemplo.com` }, createdAt: new Date(T.getTime() + 60_000 + i * 1000) })) });
    await db.auditLog.create({ data: { actorType: "system", action: "auth.login.new_device", entityType: "user", createdAt: T, after: { device: "Chrome no Windows", method: "totp" } } });
    const s = await securityAuditSummary({ since: new Date(T.getTime() - 1000), until: new Date(T.getTime() + 3_600_000), limit: 10 });
    expect(s.groups.map((g) => g.title)).toContain("Tentativas erradas (login, código e recuperação)");
    expect(s.recent.some((r) => r.action === "auth.login.new_device")).toBe(true);
  });

  it("M-2: anomalia de pagamento e mudança de item do orçamento aparecem no resumo", async () => {
    const T = new Date("2026-11-11T12:00:00Z");
    for (const action of ["payment.webhook.amount_mismatch", "quote.item.updated", "product.cost.set"])
      await db.auditLog.create({ data: { actorType: "system", action, entityType: "x", createdAt: T } });
    const s = await securityAuditSummary({ since: new Date(T.getTime() - 1000), until: new Date(T.getTime() + 1000) });
    const all = s.groups.flatMap((g) => g.items.map((i) => i.action));
    expect(all).toEqual(expect.arrayContaining(["payment.webhook.amount_mismatch", "quote.item.updated", "product.cost.set"]));
    expect(s.groups.map((g) => g.title)).toContain("Anomalias de pagamento");
  });

  it("N-10: caracteres bidirecionais e de largura zero saem do texto do terminal", () => {
    expect(termSafe("Fulano\u202Eodartsinimda\u200B\u2066x\u2028y")).not.toMatch(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029]/);
    expect(formatSecurityAudit({ since: new Date(0), until: new Date(0), groups: [], recent: [{ at: new Date(0), action: "a", actor: "b\u202Ec", ip: null, detail: null }] })).not.toMatch(/[\u202A-\u202E]/);
  });

  it("N-4: --limite acima de 200 e opção desconhecida são recusados (nada de corte silencioso)", () => {
    expect(parseAuditPeriod(["--limite", "500"])).toMatchObject({ error: expect.stringMatching(/200/) });
    expect(parseAuditPeriod(["--dese", "2026-10-15"])).toMatchObject({ error: expect.stringMatching(/opção|desconhecid/i) });
  });
});

describe("M-7 — server action do 'Encerrar todas' (código do aplicativo, redirecionamento)", () => {
  it("sem o código: volta com o erro e nada é encerrado; com o código digitado agora: encerra todas e manda para o login", async () => {
    const p = await withMfa("admin");
    const abertasAntes = await db.adminSession.count({ where: { revokedAt: null } });
    const now = nextStep();
    session.user = { ...(await resolveAdminSession(p.id, p.sessionId))!, stepUpAt: null };
    await revokeAllSessionsAction(new FormData()).catch(() => undefined);
    expect(decodeURIComponent(session.redirects.at(-1) ?? "")).toMatch(/erro=.*código/i);
    expect(await db.adminSession.count({ where: { revokedAt: null } })).toBe(abertasAntes);
    const fd = new FormData(); fd.set("stepUpCode", totpCode(p.secret, now.getTime()));
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(now);
    try { await revokeAllSessionsAction(fd).catch(() => undefined); } finally { vi.useRealTimers(); }
    expect(session.redirects.at(-1)).toBe("/admin/login?sessao=encerrada");
    expect(await db.adminSession.count({ where: { revokedAt: null } })).toBe(0);
    void randomUUID;
  });
});
