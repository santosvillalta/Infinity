/**
 * B1 (R-02) — 2ª revisão do PR #69 (docs/05-seguranca/R-02_2FA_PAINEL.md §12), no banco: o limite de erros da reautenticação
 * conferido DENTRO da trava e antes de avaliar o código, "5 seguidos" (N-1/N-6); a reautenticação independente do bloqueio do
 * login e a troca da própria senha zerando o bloqueio (N-2); teto das tentativas de código de recuperação antes de qualquer argon2
 * (N-4). Relógio injetado: cada `tick()` = um passo novo de 30 s.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const argon = vi.hoisted(() => ({ verifyCalls: 0 }));
vi.mock("@node-rs/argon2", async (orig) => {
  const m = await orig<typeof import("@node-rs/argon2")>();
  return { ...m, verify: async (...a: Parameters<typeof m.verify>) => { argon.verifyCalls++; return m.verify(...a); } };
});

const { db, truncateAll } = await import("./setup");
const { runSeed } = await import("../../prisma/seed/seed");
const { hashPassword } = await import("@/lib/password");
const { resetAdminLoginLimitsForTests } = await import("@/modules/auth/auth.service");
const { beginAdminLogin, completeAdminLogin } = await import("@/modules/auth/admin-login.service");
const { consumeLoginTicket, resolveAdminSession } = await import("@/modules/auth/admin-sessions.service");
const { confirmMfaEnrollment, startMfaEnrollment } = await import("@/modules/auth/admin-mfa.service");
const { requireStepUp } = await import("@/modules/auth/step-up");
const { totpCode } = await import("@/modules/auth/totp");
const { changeOwnPassword } = await import("@/modules/users/users.service");

const ctx = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const SENHA = "Senha-Forte-Do-Painel-2026!";
const T0 = Math.floor(Date.now() / 30_000) * 30_000;
let k = 0;
const tick = () => new Date(T0 + (++k) * 30_000);
const at = (d: Date, ms: number) => new Date(d.getTime() + ms);
const wrong = (secret: string, now: Date) => totpCode(secret, now.getTime() + 20 * 60_000);
let n = 0;

async function staff(role: "admin" | "financeiro") {
  const email = `${role}.rev2.${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}
async function withMfa(role: "admin" | "financeiro") {
  const p = await staff(role);
  const now = tick();
  resetAdminLoginLimitsForTests(null, p.email);
  const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null, now);
  if (b.kind !== "session") throw new Error(b.kind);
  const t = (await consumeLoginTicket(b.ticket, now))!;
  const u = (await resolveAdminSession(t.userId, t.sessionId, now))!;
  const { secret } = await startMfaEnrollment(u, now);
  const { recoveryCodes } = await confirmMfaEnrollment(u, totpCode(secret, now.getTime()), now);
  return { ...p, secret, recoveryCodes };
}
async function loginMfa(email: string, secret: string, now = tick()) {
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (b.kind !== "second_factor") throw new Error(b.kind);
  const c = await completeAdminLogin(b.challengeToken, totpCode(secret, now.getTime()), ctx, null, now);
  if (c.kind !== "session") throw new Error(JSON.stringify(c));
  return { ...(await consumeLoginTicket(c.ticket, now))!, now };
}
async function challenge(email: string, now = tick()) {
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (b.kind !== "second_factor") throw new Error(b.kind);
  return { token: b.challengeToken, now };
}
const failures = (sessionId: string) => db.auditLog.count({ where: { action: "auth.stepup.failed", entityId: sessionId } });

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); }, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("N-1 / N-6 — limite de erros da reautenticação dentro da trava", () => {
  it("rajada de 20 envios errados AO MESMO TEMPO na mesma sessão: no máximo 5 códigos avaliados e a sessão encerrada", async () => {
    const p = await withMfa("admin");
    const s = await loginMfa(p.email, p.secret);
    const depois = at(s.now, 6 * 60_000);
    const users = await Promise.all(Array.from({ length: 20 }, () => resolveAdminSession(s.userId, s.sessionId, depois)));
    const r = await Promise.allSettled(users.map((u) => requireStepUp(u!, wrong(p.secret, depois), "refund.execute", depois)));
    expect(r.every((x) => x.status === "rejected")).toBe(true);
    expect(await failures(s.sessionId)).toBeLessThanOrEqual(5);
    expect(await resolveAdminSession(s.userId, s.sessionId, depois)).toBeNull();
  });

  it("depois de 5 erros, nem o código CERTO é avaliado (não é gasto) — a sessão já caiu", async () => {
    const p = await withMfa("admin");
    const s = await loginMfa(p.email, p.secret);
    const depois = at(s.now, 6 * 60_000);
    const u = (await resolveAdminSession(s.userId, s.sessionId, depois))!;
    for (let i = 0; i < 5; i++) await expect(requireStepUp(u, wrong(p.secret, depois), "refund.execute", depois)).rejects.toThrow();
    const antes = (await db.user.findUniqueOrThrow({ where: { id: p.id }, select: { totpLastStep: true } })).totpLastStep;
    const certo = at(depois, 60_000);
    await expect(requireStepUp(u, totpCode(p.secret, certo.getTime()), "refund.execute", certo)).rejects.toThrow(/encerrada|entre de novo/i);
    expect((await db.user.findUniqueOrThrow({ where: { id: p.id }, select: { totpLastStep: true } })).totpLastStep).toBe(antes);
  });

  it("'5 SEGUIDOS': 4 erros, um acerto e mais 4 erros não derrubam a sessão", async () => {
    const p = await withMfa("admin");
    const s = await loginMfa(p.email, p.secret);
    const t1 = at(s.now, 6 * 60_000);
    const u = (await resolveAdminSession(s.userId, s.sessionId, t1))!;
    for (let i = 0; i < 4; i++) await expect(requireStepUp(u, wrong(p.secret, t1), "refund.execute", t1)).rejects.toThrow(/incorreto/i);
    const t2 = at(t1, 60_000);
    await expect(requireStepUp(u, totpCode(p.secret, t2.getTime()), "refund.execute", t2)).resolves.toBeUndefined();
    const t3 = at(t2, 6 * 60_000);
    u.stepUpAt = (await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } })).stepUpAt;
    for (let i = 0; i < 4; i++) await expect(requireStepUp(u, wrong(p.secret, t3), "refund.execute", t3)).rejects.toThrow(/incorreto/i);
    expect(await resolveAdminSession(s.userId, s.sessionId, t3)).not.toBeNull();
    k += 40;
  });
});

describe("N-2 — quem só tem a senha não trava a reautenticação do dono", () => {
  it("com o código do aplicativo BLOQUEADO por erros no login, a sessão do dono ainda reautentica com um código novo", async () => {
    const p = await withMfa("admin");
    const s = await loginMfa(p.email, p.secret);
    let last = s.now;
    for (let i = 0; i < 5; i++) { const c = await challenge(p.email); last = c.now; await completeAdminLogin(c.token, wrong(p.secret, c.now), ctx, null, c.now); }
    expect((await db.user.findUniqueOrThrow({ where: { id: p.id } })).mfaLockedUntil).not.toBeNull();
    const depois = at(last, 60_000);
    const u = (await resolveAdminSession(s.userId, s.sessionId, depois))!;
    await expect(requireStepUp(u, totpCode(p.secret, depois.getTime()), "access.mfa_change", depois)).resolves.toBeUndefined();
    k += 10;
  });

  it("trocar a própria senha zera o bloqueio do código", async () => {
    const p = await withMfa("financeiro");
    await db.user.update({ where: { id: p.id }, data: { mfaFailedCount: 9, mfaLockedUntil: new Date(Date.now() + 3_600_000) } });
    await changeOwnPassword({ id: p.id }, { currentPassword: SENHA, newPassword: "Outra-Senha-Forte-2026!rev2", confirmPassword: "Outra-Senha-Forte-2026!rev2" });
    const row = await db.user.findUniqueOrThrow({ where: { id: p.id } });
    expect([row.mfaFailedCount, row.mfaLockedUntil]).toEqual([0, null]);
  });
});

describe("N-4 — tentativas com cara de código de recuperação: teto antes do argon2", () => {
  it("a tentativa errada conta no bloqueio e fica na auditoria (auth.mfa.recovery_failed)", async () => {
    const p = await withMfa("admin");
    const c = await challenge(p.email);
    expect(await completeAdminLogin(c.token, "aaaaa-bbbbb", ctx, null, c.now)).toMatchObject({ kind: "error", reason: "invalid_code" });
    expect((await db.user.findUniqueOrThrow({ where: { id: p.id } })).mfaFailedCount).toBe(1);
    expect(await db.auditLog.count({ where: { action: "auth.mfa.recovery_failed", entityId: p.id } })).toBe(1);
  });

  it("com 5 tentativas erradas de recuperação na última hora, a 6ª é recusada SEM nenhum argon2", async () => {
    const p = await withMfa("admin");
    for (let i = 0; i < 5; i++) { const c = await challenge(p.email); await completeAdminLogin(c.token, "aaaaa-bbbbb", ctx, null, c.now); }
    const c = await challenge(p.email);
    argon.verifyCalls = 0;
    const r = await completeAdminLogin(c.token, p.recoveryCodes[0], ctx, null, c.now);
    expect(r).toMatchObject({ kind: "error", reason: "locked" });
    expect(argon.verifyCalls).toBe(0);
    expect(await db.adminRecoveryCode.count({ where: { userId: p.id, usedAt: { not: null } } })).toBe(0);
  });
});
