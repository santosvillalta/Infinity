/**
 * B1 (R-02) — correções da revisão completa do PR #69 (docs/05-seguranca/R-02_2FA_PAINEL.md §11), no banco: 2FA obrigatório
 * derivado das ações críticas (P-1), ações de acesso com código digitado agora e ativação presa à sessão (P-3), erros de
 * reautenticação por sessão, recuperação com o código bloqueado, break-glass com senha nova e redefinição que zera o bloqueio
 * (P-5), ramo de repetição (P-9) e permissão antes do código (B-7). Relógio injetado: cada `tick()` = um passo novo de 30 s.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { hashPassword } from "@/lib/password";
import { resetAdminLoginLimitsForTests } from "@/modules/auth/auth.service";
import { loadSessionUser } from "@/modules/auth/session-user";
import { beginAdminLogin, completeAdminLogin } from "@/modules/auth/admin-login.service";
import { consumeLoginTicket, resolveAdminSession } from "@/modules/auth/admin-sessions.service";
import { breakGlassResetMfa, confirmMfaEnrollment, enrollmentView, startMfaEnrollment } from "@/modules/auth/admin-mfa.service";
import { requireStepUp, StepUpError } from "@/modules/auth/step-up";
import { totpCode } from "@/modules/auth/totp";
import { ForbiddenError } from "@/modules/auth/rbac";
import { resetUserPassword } from "@/modules/users/users.service";

const ctx = { ip: null, limitKey: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36" };
const SENHA = "Senha-Forte-Do-Painel-2026!";

const T0 = Math.floor(Date.now() / 30_000) * 30_000;
let k = 0;
const tick = () => new Date(T0 + (++k) * 30_000);
const at = (d: Date, ms: number) => new Date(d.getTime() + ms);
/** Código que NÃO vale agora (passo distante, fora da janela de ±1). */
const wrong = (secret: string, now: Date) => totpCode(secret, now.getTime() + 20 * 60_000);

type Role = "admin" | "financeiro" | "estoque" | "atendimento";
let n = 0;
async function staff(role: Role) {
  const email = `${role}.rev${++n}@exemplo.com`;
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${n}`, passwordHash: await hashPassword(SENHA), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return { id: u.id, email };
}
async function loginNoMfa(email: string, now = tick()) {
  resetAdminLoginLimitsForTests(null, email);
  const r = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (r.kind !== "session") throw new Error(`esperava sessão, veio ${r.kind}`);
  const t = await consumeLoginTicket(r.ticket, now);
  return { ...t!, landing: r.landing, now };
}
async function sessionUser(userId: string, sessionId: string, now = new Date()) {
  const s = await resolveAdminSession(userId, sessionId, now);
  if (!s) throw new Error("sessão recusada");
  return s;
}
async function enroll(userId: string, sessionId: string) {
  const now = tick();
  const u = await sessionUser(userId, sessionId, now);
  const { secret } = await startMfaEnrollment(u, now);
  const { recoveryCodes } = await confirmMfaEnrollment(u, totpCode(secret, now.getTime()), now);
  return { secret, recoveryCodes };
}
async function loginMfa(email: string, secret: string, now = tick()) {
  resetAdminLoginLimitsForTests(null, email);
  const b = await beginAdminLogin({ email, password: SENHA }, ctx, null, now);
  if (b.kind !== "second_factor") throw new Error(`esperava desafio, veio ${b.kind}`);
  const c = await completeAdminLogin(b.challengeToken, totpCode(secret, now.getTime()), ctx, null, now);
  if (c.kind !== "session") throw new Error(`esperava sessão, veio ${JSON.stringify(c)}`);
  const t = await consumeLoginTicket(c.ticket, now);
  return { ...t!, now };
}
/** Pessoa com 2FA ativo: devolve o segredo e os códigos de recuperação. */
async function withMfa(role: Role) {
  const p = await staff(role);
  const s = await loginNoMfa(p.email);
  return { ...p, ...(await enroll(s.userId, s.sessionId)) };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
}, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("P-1 — 2FA obrigatório para todo papel com ação crítica (derivado das chaves stepUp)", () => {
  it.each(["financeiro", "estoque", "atendimento"] as const)("%s só com a senha: vai para a ativação, sessão SEM permissões, ação crítica recusada pela permissão", async (role) => {
    const p = await staff(role);
    const s = await loginNoMfa(p.email);
    expect(s.landing).toBe("enroll_mfa");
    const u = await sessionUser(s.userId, s.sessionId, s.now);
    expect(u.mustEnrollMfa).toBe(true);
    expect(u.permissions).toEqual([]);
    const key = role === "financeiro" ? "refund.execute" : role === "estoque" ? "price.set" : "quote.send";
    await expect(requireStepUp(u, "123456", key, s.now)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("depois de ativar, a mesma pessoa volta com as permissões do papel", async () => {
    const p = await withMfa("financeiro");
    const s = await loginMfa(p.email, p.secret);
    const u = await sessionUser(s.userId, s.sessionId, s.now);
    expect(u).toMatchObject({ mustEnrollMfa: false, mfaEnabled: true });
    expect(u.permissions).toContain("refunds.execute");
  });
});

describe("P-3 — ações de acesso pedem o código digitado AGORA; ativação presa à sessão", () => {
  it("logo depois do login: access.* recusa sem código e recusa o código do login (repetição); dinheiro usa a janela; um código novo passa", async () => {
    const p = await withMfa("admin");
    const s = await loginMfa(p.email, p.secret);
    const u = await sessionUser(s.userId, s.sessionId, s.now);
    await expect(requireStepUp(u, null, "access.mfa_change", at(s.now, 1_000))).rejects.toBeInstanceOf(StepUpError);
    await expect(requireStepUp(u, totpCode(p.secret, s.now.getTime()), "access.mfa_change", at(s.now, 2_000))).rejects.toThrow(/já foi usado|espere/i);
    await expect(requireStepUp(u, null, "access.recovery_regenerate", at(s.now, 3_000))).rejects.toBeInstanceOf(StepUpError);
    await expect(requireStepUp(u, null, "access.user_create", at(s.now, 3_000))).rejects.toBeInstanceOf(StepUpError);
    await expect(requireStepUp(u, null, "refund.execute", at(s.now, 60_000))).resolves.toBeUndefined();
    const agora = tick();
    await expect(requireStepUp(u, totpCode(p.secret, agora.getTime()), "access.mfa_change", agora)).resolves.toBeUndefined();
  });

  it("troca de celular começada na sessão A: a sessão B da mesma pessoa não vê o QR nem confirma; A confirma", async () => {
    const p = await withMfa("admin");
    const a = await loginMfa(p.email, p.secret);
    const b = await loginMfa(p.email, p.secret);
    const t1 = tick();
    const uA = await sessionUser(a.userId, a.sessionId, t1);
    const uB = await sessionUser(b.userId, b.sessionId, t1);
    const v = await startMfaEnrollment(uA, t1, { change: true });
    expect(await enrollmentView(uB, t1)).toBeNull();
    const t2 = tick();
    await expect(confirmMfaEnrollment(uB, totpCode(v.secret, t2.getTime()), t2)).rejects.toThrow(/outra sessão/i);
    const t3 = tick();
    await expect(confirmMfaEnrollment(uA, totpCode(v.secret, t3.getTime()), t3)).resolves.toMatchObject({ recoveryCodes: expect.any(Array) });
  });

  it("1ª ativação: outra sessão da mesma pessoa abre a SUA ativação; o QR da primeira deixa de valer", async () => {
    const p = await staff("admin");
    const a = await loginNoMfa(p.email); const b = await loginNoMfa(p.email);
    const t1 = tick();
    const vA = await enrollmentView(await sessionUser(a.userId, a.sessionId, t1), t1);
    const vB = await enrollmentView(await sessionUser(b.userId, b.sessionId, t1), t1);
    expect(vA && vB && vA.secret !== vB.secret).toBe(true);
    const t2 = tick();
    await expect(confirmMfaEnrollment(await sessionUser(a.userId, a.sessionId, t2), totpCode(vA!.secret, t2.getTime()), t2)).rejects.toThrow(/outra sessão/i);   // 2ª revisão do #69, N-8: a trava da confirmação
  });
});

describe("P-5 — trancar o dono errando códigos", () => {
  it("erro na reautenticação conta POR SESSÃO e não no bloqueio do login; no 5º a sessão é encerrada", async () => {
    const p = await withMfa("admin");
    const s = await loginMfa(p.email, p.secret);
    const depois = at(s.now, 6 * 60_000);
    const u = await sessionUser(s.userId, s.sessionId, depois);
    for (let i = 1; i <= 4; i++) await expect(requireStepUp(u, wrong(p.secret, depois), "refund.execute", depois)).rejects.toThrow(/incorreto/i);
    await expect(requireStepUp(u, wrong(p.secret, depois), "refund.execute", depois)).rejects.toThrow(/sessão foi encerrada/i);
    expect(await resolveAdminSession(s.userId, s.sessionId, depois)).toBeNull();
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } })).revokeReason).toBe("step_up_failed");
    const row = await db.user.findUniqueOrThrow({ where: { id: p.id } });
    expect([row.mfaFailedCount, row.mfaLockedUntil]).toEqual([0, null]);
    expect(await db.auditLog.count({ where: { action: "auth.stepup.failed", entityId: s.sessionId } })).toBe(5);
    // outra sessão da mesma pessoa continua: os erros eram daquela sessão
    const outra = await loginMfa(p.email, p.secret);
    expect(await resolveAdminSession(outra.userId, outra.sessionId, outra.now)).not.toBeNull();
  });

  it("com o código do aplicativo bloqueado (erros no login), o código de recuperação ainda entra", async () => {
    const p = await withMfa("admin");
    for (let i = 0; i < 5; i++) {
      const now = tick();
      resetAdminLoginLimitsForTests(null, p.email);
      const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null, now);
      if (b.kind !== "second_factor") throw new Error(b.kind);
      await completeAdminLogin(b.challengeToken, wrong(p.secret, now), ctx, null, now);
    }
    expect((await db.user.findUniqueOrThrow({ where: { id: p.id } })).mfaLockedUntil).not.toBeNull();
    const now = tick();
    resetAdminLoginLimitsForTests(null, p.email);
    const b = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null, now);
    if (b.kind !== "second_factor") throw new Error(b.kind);
    expect(await completeAdminLogin(b.challengeToken, totpCode(p.secret, now.getTime()), ctx, null, now)).toMatchObject({ kind: "error", reason: "locked" });
    const now2 = tick();
    resetAdminLoginLimitsForTests(null, p.email);
    const b2 = await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null, now2);
    if (b2.kind !== "second_factor") throw new Error(b2.kind);
    expect(await completeAdminLogin(b2.challengeToken, p.recoveryCodes[0], ctx, null, now2)).toMatchObject({ kind: "session", via: "recovery" });
  });

  it("break-glass troca também a senha: provisória devolvida uma vez, troca obrigatória; a senha antiga não entra mais", async () => {
    const p = await withMfa("admin");
    const out = await breakGlassResetMfa(p.email, "Teste — celular e senha comprometidos");
    expect(out.temporaryPassword).toMatch(/^\S{12,}$/);
    const row = await db.user.findUniqueOrThrow({ where: { id: p.id } });
    expect(row).toMatchObject({ mustChangePassword: true, totpEnabledAt: null });
    resetAdminLoginLimitsForTests(null, p.email);
    expect(await beginAdminLogin({ email: p.email, password: SENHA }, ctx, null, tick())).toMatchObject({ kind: "error" });
    resetAdminLoginLimitsForTests(null, p.email);
    expect(await beginAdminLogin({ email: p.email, password: out.temporaryPassword }, ctx, null, tick())).toMatchObject({ kind: "session", landing: "change_password" });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "auth.mfa.reset_breakglass", entityId: p.id } });
    expect(JSON.stringify(a)).not.toContain(out.temporaryPassword);
  });

  it("a redefinição de senha pelo administrador zera o bloqueio do 2º fator", async () => {
    const p = await withMfa("financeiro");
    await db.user.update({ where: { id: p.id }, data: { mfaFailedCount: 7, mfaLockedUntil: new Date(Date.now() + 3_600_000) } });
    const dono = (await loadSessionUser((await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id))!;
    await resetUserPassword(dono, p.id);
    const row = await db.user.findUniqueOrThrow({ where: { id: p.id } });
    expect([row.mfaFailedCount, row.mfaLockedUntil]).toEqual([0, null]);
  });
});

describe("P-9 — ramo de repetição da reautenticação (clique duplo, duas abas, outra pessoa)", () => {
  it("mesma sessão, o mesmo código em dois envios simultâneos: os dois passam; outra sessão com o mesmo código: recusada", async () => {
    const p = await withMfa("admin");
    const a = await loginMfa(p.email, p.secret);
    const b = await loginMfa(p.email, p.secret);
    const now = at(tick(), 6 * 60_000); k += 12;
    const code = totpCode(p.secret, now.getTime());
    const [r1, r2] = await Promise.allSettled([
      requireStepUp(await sessionUser(a.userId, a.sessionId, now), code, "refund.execute", now),
      requireStepUp(await sessionUser(a.userId, a.sessionId, now), code, "refund.execute", now),
    ]);
    expect([r1.status, r2.status]).toEqual(["fulfilled", "fulfilled"]);
    await expect(requireStepUp(await sessionUser(b.userId, b.sessionId, now), code, "refund.execute", now)).rejects.toThrow(/já foi usado|espere/i);
  });
});

describe("B-7 — permissão antes do código", () => {
  it("quem não tem a permissão da ação recebe o erro de permissão e nada é gasto nem contado", async () => {
    const p = await withMfa("estoque");
    const s = await loginMfa(p.email, p.secret);
    const depois = at(s.now, 6 * 60_000);
    const u = await sessionUser(s.userId, s.sessionId, depois);
    const antes = await db.user.findUniqueOrThrow({ where: { id: p.id }, select: { totpLastStep: true } });
    await expect(requireStepUp(u, totpCode(p.secret, depois.getTime()), "refund.execute", depois)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.user.findUniqueOrThrow({ where: { id: p.id }, select: { totpLastStep: true } })).toEqual(antes);
    expect(await db.auditLog.count({ where: { action: "auth.stepup.failed", entityId: s.sessionId } })).toBe(0);
  });
});
