/**
 * B1 (R-02) — 5ª revisão do PR #69 (docs/05-seguranca/R-02_2FA_PAINEL.md §16), no banco, escrito ANTES da correção:
 *  - A-1: texto que não é código do aplicativo nem código de recuperação em "Trocar de celular" / "Gerar novos códigos" é erro DA
 *    SESSÃO — nunca soma no bloqueio do login nem grava `auth.mfa.locked`; no 5º a sessão cai e o código do aplicativo do dono entra;
 *  - A-2: nessas duas ações o código de recuperação só vale JUNTO COM A SENHA: sem a senha → recusado sem gastar e sem contar; senha
 *    errada → erro da sessão, código não gasto; senha certa → vale (e é gasto). O código do aplicativo segue sem pedir a senha.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
const { consumeLoginTicket, resolveAdminSession } = await import("@/modules/auth/admin-sessions.service");
const { confirmMfaEnrollment, startMfaEnrollment } = await import("@/modules/auth/admin-mfa.service");
const { requireStepUp } = await import("@/modules/auth/step-up");
const { totpCode } = await import("@/modules/auth/totp");
const S = await import("@/app/(admin)/admin/seguranca/actions");

const ctx = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const SENHA = "Senha-Forte-Do-Painel-2026!rev5";
const T0 = Math.floor(Date.now() / 30_000) * 30_000;
let k = 0;
const tick = () => new Date(T0 + (++k) * 30_000);
let n = 0;

async function withMfa() {
  const email = `admin.rev5.${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: "admin" } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  const now = tick();
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (b.kind !== "session") throw new Error(b.kind);
  const t = (await consumeLoginTicket(b.ticket, now))!;
  const s = (await resolveAdminSession(t.userId, t.sessionId, now))!;
  const { secret } = await startMfaEnrollment(s, now);
  const { recoveryCodes } = await confirmMfaEnrollment(s, totpCode(secret, now.getTime()), now);
  return { id: u.id, email, secret, recoveryCodes };
}
/** Sessão do painel com o código do aplicativo (como as actions a recebem). */
async function login(email: string, secret: string) {
  const now = tick();
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (b.kind !== "second_factor") throw new Error(b.kind);
  const c = await completeAdminLogin(b.challengeToken, totpCode(secret, now.getTime()), ctx, null, now);
  if (c.kind !== "session") return null;
  const t = (await consumeLoginTicket(c.ticket, now))!;
  return (await resolveAdminSession(t.userId, t.sessionId, new Date()))!;
}
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [key, v] of Object.entries(o)) f.set(key, v); return f; };
const run = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (!String((e as Error).message).includes("NEXT_REDIRECT")) throw e; } return session.redirects.at(-1) ?? ""; };
const erro = (url: string) => decodeURIComponent(new URL(url, "http://x").searchParams.get("erro") ?? "");
const unused = (userId: string) => db.adminRecoveryCode.count({ where: { userId, usedAt: null } });
const stepUpFailures = (sessionId: string) => db.auditLog.count({ where: { action: "auth.stepup.failed", entityId: sessionId } });

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
beforeEach(() => { session.user = null; session.redirects = []; });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("A-1 — lixo no campo do código não toca o bloqueio do login", () => {
  it("'abc', '0189', '1234567', 'abcd0-efgh1' em Trocar de celular: 5 erros DA SESSÃO, a sessão cai; o login do dono segue livre", async () => {
    const p = await withMfa();
    const u = (await login(p.email, p.secret))!;
    const later = new Date(Date.now() + 60 * 60_000);   // depois da confirmação do login (o relógio do teste anda em passos de 30 s)
    for (const lixo of ["abc", "0189", "1234567", "abcd0-efgh1", "%%%"])
      await expect(requireStepUp(u, form({ stepUpCode: lixo, stepUpPassword: SENHA }), "access.mfa_change", later)).rejects.toThrow();
    const row = await db.user.findUniqueOrThrow({ where: { id: p.id }, select: { mfaFailedCount: true, mfaLockedUntil: true } });
    expect(row).toEqual({ mfaFailedCount: 0, mfaLockedUntil: null });
    expect(await db.auditLog.count({ where: { action: "auth.mfa.locked", entityId: p.id } })).toBe(0);
    expect(await stepUpFailures(u.sessionId!)).toBe(5);
    expect(await resolveAdminSession(u.id, u.sessionId!)).toBeNull();
    expect(await login(p.email, p.secret)).not.toBeNull();                       // o código do aplicativo do dono entra
    expect(await unused(p.id)).toBe(10);
  });
});

describe("A-2 — código de recuperação em Trocar de celular / Gerar códigos só junto com a senha", () => {
  it("sem a senha: recusado com mensagem própria, o código NÃO é gasto e não conta erro", async () => {
    const p = await withMfa();
    const u = (await login(p.email, p.secret))!;
    session.user = u;
    expect(erro(await run(S.startMfaChangeAction(form({ stepUpCode: p.recoveryCodes[0] }))))).toMatch(/senha/i);
    const r = await S.regenerateRecoveryCodesAction({}, form({ stepUpCode: p.recoveryCodes[1] }));
    expect(r.error).toMatch(/senha/i);
    expect(await unused(p.id)).toBe(10);
    expect(await stepUpFailures(u.sessionId!)).toBe(0);
  });

  it("senha ERRADA: erro da sessão, o código NÃO é gasto", async () => {
    const p = await withMfa();
    const u = (await login(p.email, p.secret))!;
    await expect(requireStepUp(u, form({ stepUpCode: p.recoveryCodes[0], stepUpPassword: "outra-senha-qualquer-2026" }), "access.mfa_change")).rejects.toThrow(/senha|incorret/i);
    expect(await unused(p.id)).toBe(10);
    expect(await stepUpFailures(u.sessionId!)).toBe(1);
  });

  it("senha certa + código de recuperação: vale e o código é gasto; código do aplicativo segue sem pedir a senha", async () => {
    const p = await withMfa();
    const u = (await login(p.email, p.secret))!;
    session.user = u;
    expect(await run(S.startMfaChangeAction(form({ stepUpCode: p.recoveryCodes[0], stepUpPassword: SENHA })))).toBe("/admin/seguranca/ativar");
    expect(await unused(p.id)).toBe(9);
    const v = await withMfa();
    const w = (await login(v.email, v.secret))!;
    const agora = new Date(Date.now() + 10 * 60_000);
    await requireStepUp(w, form({ stepUpCode: totpCode(v.secret, agora.getTime()) }), "access.recovery_regenerate", agora);
  });
});
