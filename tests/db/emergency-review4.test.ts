/**
 * B3 — 4ª revisão do PR #72 (docs/07-lancamento/PLANO_DE_EMERGENCIA.md §11), no banco, escrito ANTES da correção:
 *  - M4-1: requisição do painel JÁ AUTORIZADA que chega durante o `restore-owner` não grava depois do commit dele (senha
 *    provisória para o dono, conta nova, troca da própria senha). Corrida determinística: o restore fica parado DENTRO da transação
 *    (depois de gravar tudo, antes do commit) enquanto a requisição começa;
 *  - M4-2: o restore desativa TODAS as outras contas ativas (não só administradores) e diz quais, com os papéis;
 *  - M4-3: conta desativada pelo SERVIDOR só volta pela tela com senha provisória nova e o 2FA redefinido;
 *  - B4-4/B4-9: a lista e a prévia do servidor dizem a verdade e avisam conta criada por outra, recente ou que nunca entrou;
 *  - B4-5: o resumo mostra o e-mail desativado inteiro (até 80); B4-2: o comando recusa sem terminal e sem confirmação.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const gate = vi.hoisted(() => ({ hold: null as null | { entered: () => void; release: Promise<void> } }));
vi.mock("@/modules/auth/admin-sessions.service", async (orig) => {
  const m = await orig<typeof import("@/modules/auth/admin-sessions.service")>();
  return { ...m, revokeAllAdminSessionsInTx: async (...a: Parameters<typeof m.revokeAllAdminSessionsInTx>) => {
    const r = await m.revokeAllAdminSessionsInTx(...a);
    if (gate.hold) { const h = gate.hold; gate.hold = null; h.entered(); await h.release; }   // o restore para aqui, com as travas
    return r;
  } };
});

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { roles } = await import("@config/roles");
const { hashPassword } = await import("@/lib/password");
const { resetAdminLoginLimitsForTests } = await import("@/modules/auth/auth.service");
const { beginAdminLogin } = await import("@/modules/auth/admin-login.service");
const { consumeLoginTicket, resolveAdminSession } = await import("@/modules/auth/admin-sessions.service");
const { confirmMfaEnrollment, resetUserMfa, serverRestoreOwner, startMfaEnrollment } = await import("@/modules/auth/admin-mfa.service");
const { totpCode } = await import("@/modules/auth/totp");
const Users = await import("@/modules/users/users.service");
const Audit = await import("@/modules/ops/security-audit");
type SessionUser = import("@/modules/auth/rbac").SessionUser;

const ctx = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const SENHA = "Senha-Forte-Do-Painel-2026!";
let n = 0;
const ops = Users as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;

async function staff(role: "admin" | "financeiro" | "atendimento", email = `${role}.emerg4.${++n}@exemplo.com`) {
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${++n}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}
async function withMfa(role: "admin" | "financeiro" | "atendimento", email?: string) {
  const p = await staff(role, email);
  resetAdminLoginLimitsForTests(null, p.email);
  const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null);
  if (b.kind !== "session") throw new Error(b.kind);
  const t = (await consumeLoginTicket(b.ticket))!;
  const now = new Date();
  const u = (await resolveAdminSession(t.userId, t.sessionId, now))!;
  const { secret } = await startMfaEnrollment(u, now);
  await confirmMfaEnrollment(u, totpCode(secret, now.getTime()), now);
  // relida depois da ativação: antes dela a sessão não tem as permissões de ação crítica (B1, P-1)
  const user = (await resolveAdminSession(t.userId, t.sessionId))!;
  if (!user.permissions.length) throw new Error("sessão sem permissões depois do 2FA");
  return { ...p, secret, user: user as SessionUser & { sessionId: string } };
}
/** Pessoa do painel montada como a sessão a entrega às actions (sem sessão: só a conta — como o dono logo depois do restore). */
const asActor = (id: string, email: string): SessionUser => ({ id, email, name: "Dono", roles: ["admin"], permissions: [...roles.admin] });
const lockWaits = async () => (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0]!.n;
async function blockedOrDone(p: Promise<unknown>) {
  let settled = false; p.then(() => { settled = true; }, () => { settled = true; });
  for (let i = 0; i < 200 && !settled; i++) { if (await lockWaits() > 0) return; await new Promise((r) => setTimeout(r, 50)); }
}
/** Roda `serverRestoreOwner` parado no meio (tudo gravado, sem commit) enquanto `during()` começa; solta e devolve os dois. */
async function restoreWith<T>(ownerEmail: string, during: () => Promise<T>) {
  let entered!: () => void; const inside = new Promise<void>((r) => { entered = r; });
  let release!: () => void; gate.hold = { entered, release: new Promise<void>((r) => { release = r; }) };
  const restore = serverRestoreOwner(ownerEmail, "Teste — 4ª revisão");
  await inside;
  const w = during(); w.catch(() => undefined);
  await blockedOrDone(w);
  release();
  const r = await restore;
  return { restore: r, writer: await Promise.allSettled([w]).then((x) => x[0]) };
}
const canLogin = async (email: string, password: string) => {
  resetAdminLoginLimitsForTests(null, email);
  return (await beginAdminLogin({ email, password }, ctx, null)).kind !== "error";
};
const reactivateAll = () => db.user.updateMany({ data: { isActive: true } });

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
afterAll(async () => { gate.hold = null; await truncateAll(); await db.$disconnect(); });

describe("M4-1 — requisição já autorizada não grava depois do restore", () => {
  it("R gera senha provisória para o dono DURANTE o restore: recusada; vale a senha do restore", async () => {
    const dono = await withMfa("admin"); const r = await withMfa("admin");
    const { restore, writer } = await restoreWith(dono.email, () => Users.resetUserPassword(r.user, dono.id));
    expect(writer.status).toBe("rejected");
    expect(String((writer as PromiseRejectedResult).reason)).toMatch(/desativad|encerrad/i);
    expect(await canLogin(dono.email, restore.temporaryPassword)).toBe(true);
    await reactivateAll();
  });

  it("R cria um administrador DURANTE o restore: recusado; nenhuma conta nova", async () => {
    const dono = await withMfa("admin"); const r = await withMfa("admin");
    const email = `novo.durante.restore.${++n}@exemplo.com`;
    const { writer } = await restoreWith(dono.email, () => Users.createUser(r.user, { name: "Conta do invasor", email, roles: ["admin"] }));
    expect(writer.status).toBe("rejected");
    expect(await db.user.count({ where: { email } })).toBe(0);
    await reactivateAll();
  });

  it("sessão do dono roubada troca a própria senha DURANTE o restore: recusada; vale a senha do restore", async () => {
    const dono = await withMfa("admin"); await withMfa("admin");
    const nova = "Outra-Senha-Do-Invasor-2026!";
    const { restore, writer } = await restoreWith(dono.email, () => Users.changeOwnPassword(dono.user, { currentPassword: SENHA, newPassword: nova, confirmPassword: nova }));
    expect(writer.status).toBe("rejected");
    expect(await canLogin(dono.email, restore.temporaryPassword)).toBe(true);
    expect(await canLogin(dono.email, nova)).toBe(false);
    await reactivateAll();
  });
});

describe("M4-2 — o restore devolve a LOJA: desativa todas as outras contas ativas", () => {
  it("contas financeiro e atendimento do invasor ficam desativadas, com as sessões encerradas, e aparecem na saída com os papéis", async () => {
    const dono = await withMfa("admin"); const fin = await withMfa("financeiro"); const at = await withMfa("atendimento");
    const r = await serverRestoreOwner(dono.email, "Teste — M4-2") as unknown as { deactivated: string[]; deactivatedDetail?: { email: string; roles: string[] }[] };
    for (const p of [fin, at]) {
      expect((await db.user.findUniqueOrThrow({ where: { id: p.id } })).isActive).toBe(false);
      expect(await resolveAdminSession(p.user.id, p.user.sessionId)).toBeNull();
      expect(r.deactivated).toContain(p.email);
    }
    expect(r.deactivatedDetail?.find((x) => x.email === fin.email)?.roles).toEqual(["financeiro"]);
    expect(await canLogin(fin.email, SENHA)).toBe(false);
    await reactivateAll();
  });
});

describe("M4-3 — conta desativada pelo servidor só volta com senha e 2FA novos", () => {
  it("depois do restore: reativar direto é recusado; com senha provisória nova e 2FA redefinido, volta", async () => {
    const dono = await withMfa("admin"); const fin = await withMfa("financeiro");
    await serverRestoreOwner(dono.email, "Teste — M4-3");
    const owner = asActor(dono.id, dono.email);
    await expect(Users.setUserActive(owner, fin.id, true)).rejects.toThrow(/senha provisória/i);
    await Users.resetUserPassword(owner, fin.id);
    await expect(Users.setUserActive(owner, fin.id, true)).rejects.toThrow(/2 etapas/i);
    await resetUserMfa(owner, fin.id);
    await Users.setUserActive(owner, fin.id, true);
    expect((await db.user.findUniqueOrThrow({ where: { id: fin.id } })).isActive).toBe(true);
    await reactivateAll();
  });

  it("desativada pelo `ops:admin-deactivate` também; desativada pela TELA volta como hoje (férias, desligamento)", async () => {
    const dono = await withMfa("admin"); const a = await withMfa("atendimento"); const b = await withMfa("atendimento");
    const owner = asActor(dono.id, dono.email);
    await Users.serverSetUserActive(a.email, false, "Teste — servidor");
    await expect(Users.setUserActive(owner, a.id, true)).rejects.toThrow(/senha provisória/i);
    await Users.setUserActive(owner, b.id, false);
    await Users.setUserActive(owner, b.id, true);
    expect((await db.user.findUniqueOrThrow({ where: { id: b.id } })).isActive).toBe(true);
    await reactivateAll();
  });
});

describe("B4-4 / B4-9 / B4-5 / B4-2 — o que o operador vê", () => {
  it("lista: troca de senha pendente, senha trocada em, sessões abertas; sem 'sistema/instalação' inventado", async () => {
    await withMfa("atendimento");
    const rows = await Users.serverListUsers() as unknown as Record<string, unknown>[];
    expect(rows[0]).toHaveProperty("mustChangePassword");
    expect(rows[0]).toHaveProperty("passwordChangedAt");
    expect(rows[0]).toHaveProperty("openSessions");
    const script = readFileSync("scripts/ops/admin-list-users.ts", "utf8");
    expect(script).not.toMatch(/sistema\/instalação/);
    expect(script).toMatch(/sem registro de criação no painel/);
  });

  it("prévia da conta-alvo do restore: avisa conta criada por OUTRA conta, recente e que nunca entrou", async () => {
    const dono = await withMfa("admin");
    const email = `sosia.do.dono.${++n}@exemplo.com`;
    await Users.createUser(dono.user, { name: "Dono (sósia)", email, roles: ["atendimento"] });
    const pv = await ops.serverAccountPreview(email) as { email: string; warnings: string[] };
    expect(pv.email).toBe(email);
    expect(pv.warnings.join(" | ")).toMatch(/criada por outra conta/i);
    expect(pv.warnings.join(" | ")).toMatch(/menos de 30 dias/i);
    expect(pv.warnings.join(" | ")).toMatch(/nunca entrou/i);
  });

  it("resumo da auditoria: o e-mail desativado aparece inteiro (até 80 caracteres)", async () => {
    const dono = await withMfa("admin");
    const longo = `pessoa.da.equipe.com.email.longo.${++n}@exemplo.com`;
    const fin = await withMfa("financeiro", longo);
    // só a conta longa fica ativa além do dono: a linha do restore lista um e-mail
    await db.user.updateMany({ where: { id: { notIn: [dono.id, fin.id] } }, data: { isActive: false } });
    const since = new Date(Date.now() - 60_000);
    await serverRestoreOwner(dono.email, "Teste — B4-5");
    const txt = Audit.formatSecurityAudit(await Audit.securityAuditSummary({ since, until: new Date(Date.now() + 60_000) }));
    const linha = txt.split("\n").find((l) => l.includes("desativados ("));   // a linha do `auth.owner_restored`
    expect(linha).toBeDefined();
    expect(linha).toContain(longo);
    await reactivateAll();
  });

  it("o comando confere o e-mail de novo (terminal ou --confirmar) e diz o prazo da senha", () => {
    const s = readFileSync("scripts/ops/admin-restore-owner.ts", "utf8");
    expect(s).toMatch(/isTTY/);
    expect(s).toMatch(/--confirmar/);
    expect(s).toMatch(/15 minutos/);
    expect(s).toMatch(/serverAccountPreview/);
  });
});
