/**
 * B1 (R-02) — verificação em duas etapas do painel, no banco: login em dois passos, ativação obrigatória do administrador,
 * anti-repetição, bloqueio progressivo, códigos de recuperação, aparelho novo, reautenticação, redefinição por administrador,
 * break-glass e a trava ADMIN_MFA da prontidão. docs/05-seguranca/R-02_2FA_PAINEL.md.
 * Avisos por e-mail (aparelho novo, bloqueio, código de recuperação usado, 2FA redefinido): o B1 GRAVA a auditoria
 * (`auth.login.new_device`, `auth.mfa.*`) e os alertas da sessão de E-mails (R-23) mandam o e-mail — aqui se prova a auditoria.
 * Relógio: os serviços recebem `now` — cada código usa um passo de 30 s próprio (o mesmo código não vale duas vezes).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { hashPassword } from "@/lib/password";
import { resetAdminLoginLimitsForTests } from "@/modules/auth/auth.service";
import { loadSessionUser } from "@/modules/auth/session-user";
import { beginAdminLogin, completeAdminLogin } from "@/modules/auth/admin-login.service";
import { consumeLoginTicket, resolveAdminSession } from "@/modules/auth/admin-sessions.service";
import { breakGlassResetMfa, confirmMfaEnrollment, regenerateRecoveryCodes, resetUserMfa, startMfaEnrollment } from "@/modules/auth/admin-mfa.service";
import { requireStepUp, StepUpError } from "@/modules/auth/step-up";
import { totpCode } from "@/modules/auth/totp";
import { ForbiddenError } from "@/modules/auth/rbac";
import { runReadiness } from "@/modules/ops/readiness";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const UA_CEL = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ctx = { ip: null, limitKey: null, userAgent: UA };
const SENHA = "Senha-Forte-Do-Painel-2026!";
const ADMIN_EMAIL = "admin@infinity.local";
const SEED_PW = "dev-only-change-me";

/** Relógio dos testes: passos de 30 s a partir de um instante alinhado (cada `tick()` = um código novo). */
const T0 = Math.floor(Date.now() / 30_000) * 30_000;
let k = 0;
const tick = () => new Date(T0 + (++k) * 30_000);
const at = (d: Date, ms: number) => new Date(d.getTime() + ms);

async function staff(email: string, role: "admin" | "financeiro" | "estoque" | "atendimento", password = SENHA) {
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  const u = await db.user.create({ data: { email, name: `Pessoa ${email.split("@")[0]}`, passwordHash: await hashPassword(password), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: r.id } });
  return u.id;
}
/** Login completo SEM 2FA: senha → bilhete → sessão (no relógio dos testes: a sessão não "envelhece" à toa). */
async function loginNoMfa(email: string, password = SENHA, ua = UA, now = tick()) {
  resetAdminLoginLimitsForTests(null, email);
  const r = await beginAdminLogin({ email, password }, { ...ctx, userAgent: ua }, null, now);
  if (r.kind !== "session") throw new Error(`esperava sessão, veio ${r.kind}`);
  const t = await consumeLoginTicket(r.ticket, now);
  return { ...t!, deviceToken: r.deviceToken };
}
async function sessionUser(userId: string, sessionId: string, now = new Date()) {
  const s = await resolveAdminSession(userId, sessionId, now);
  if (!s) throw new Error("sessão recusada");
  return s;
}
/** Ativa o 2FA de quem está numa sessão; devolve o segredo e os códigos de recuperação. */
async function enroll(userId: string, sessionId: string) {
  const now = tick();
  const u = await sessionUser(userId, sessionId, now);
  const { secret } = await startMfaEnrollment(u, now);
  const { recoveryCodes } = await confirmMfaEnrollment(u, totpCode(secret, now.getTime()), now);
  return { secret, recoveryCodes };
}
/** Login completo COM 2FA (código do passo `now`). */
async function loginMfa(email: string, secret: string, opts: { password?: string; device?: string | null; ua?: string; now?: Date } = {}) {
  resetAdminLoginLimitsForTests(null, email);
  const now = opts.now ?? tick();
  const b = await beginAdminLogin({ email, password: opts.password ?? SENHA }, { ...ctx, userAgent: opts.ua ?? UA }, opts.device ?? null, now);
  if (b.kind !== "second_factor") throw new Error(`esperava desafio, veio ${b.kind}`);
  const c = await completeAdminLogin(b.challengeToken, totpCode(secret, now.getTime()), { ...ctx, userAgent: opts.ua ?? UA }, opts.device ?? null, now);
  if (c.kind !== "session") throw new Error(`esperava sessão, veio ${JSON.stringify(c)}`);
  const t = await consumeLoginTicket(c.ticket, now);
  return { ...t!, deviceToken: c.deviceToken, newDevice: c.newDevice, now };
}
const audits = (action: string, entityId?: string) => db.auditLog.findMany({ where: { action, ...(entityId ? { entityId } : {}) }, orderBy: { createdAt: "asc" } });

let adminId = ""; let finId = ""; let admin2Id = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = SEED_PW;
  await truncateAll(); await runSeed();
  adminId = (await db.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL } })).id;
  await db.user.update({ where: { id: adminId }, data: { passwordHash: await hashPassword(SENHA), mustChangePassword: false } });
  finId = await staff("financeiro@exemplo.com", "financeiro");
  admin2Id = await staff("admin2@exemplo.com", "admin");
  await staff("estoque@exemplo.com", "estoque");
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("1º acesso e ativação obrigatória do administrador", () => {
  it("administrador sem 2FA entra só com a senha, mas a sessão sai SEM permissões e com ativação obrigatória", async () => {
    const s = await loginNoMfa(ADMIN_EMAIL);
    const u = await sessionUser(s.userId, s.sessionId);
    expect(u.mustEnrollMfa).toBe(true);
    expect(u.permissions).toEqual([]);
    expect(u.roles).toEqual(["admin"]);
    expect(u.mfaEnabled).toBe(false);
  });

  it("revisão do #69 (P-1): Financeiro sem 2FA também cai na ativação obrigatória, SEM permissões (estorno é ação crítica)", async () => {
    const s = await loginNoMfa("financeiro@exemplo.com");
    const u = await sessionUser(s.userId, s.sessionId);
    expect(u.mustEnrollMfa).toBe(true);
    expect(u.permissions).toEqual([]);
    expect(u.mfaEnabled).toBe(false);
  });

  it("código errado não ativa (e conta para o bloqueio); ativação pendente vencida (15 min) é recusada", async () => {
    const s = await loginNoMfa("admin2@exemplo.com");
    const now = tick();
    const u = await sessionUser(s.userId, s.sessionId, now);
    const { secret } = await startMfaEnrollment(u, now);
    const certo = totpCode(secret, now.getTime());
    const errado = String((Number(certo) + 1) % 1_000_000).padStart(6, "0");
    await expect(confirmMfaEnrollment(u, errado, now)).rejects.toThrow(/código/i);
    expect((await db.user.findUniqueOrThrow({ where: { id: admin2Id } })).totpEnabledAt).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: admin2Id } })).mfaFailedCount).toBe(1);
    const tarde = at(now, 16 * 60_000);
    await expect(confirmMfaEnrollment(u, totpCode(secret, tarde.getTime()), tarde)).rejects.toThrow(/venceu|de novo/i);
    expect((await db.user.findUniqueOrThrow({ where: { id: admin2Id } })).totpEnabledAt).toBeNull();
    await db.user.update({ where: { id: admin2Id }, data: { mfaFailedCount: 0 } });
  });

  it("código certo ativa: 10 códigos de recuperação (só o HMAC no banco — 3ª revisão, R3-1), sessão atual com 2FA e reautenticada, OUTRAS sessões encerradas", async () => {
    const outra = await loginNoMfa(ADMIN_EMAIL, SENHA, UA_CEL);
    const atual = await loginNoMfa(ADMIN_EMAIL);
    const now = tick();
    const u = await sessionUser(atual.userId, atual.sessionId, now);
    const { secret, uri } = await startMfaEnrollment(u, now);
    expect(uri).toContain(`secret=${secret}`);
    const { recoveryCodes } = await confirmMfaEnrollment(u, totpCode(secret, now.getTime()), now);
    expect(recoveryCodes).toHaveLength(10);
    const row = await db.user.findUniqueOrThrow({ where: { id: adminId } });
    expect(row.totpEnabledAt).not.toBeNull();
    expect(row.totpPendingSecret).toBeNull();
    expect(Buffer.from(row.totpSecret!).toString("latin1")).not.toContain(secret);        // cifrado
    const hashes = await db.adminRecoveryCode.findMany({ where: { userId: adminId } });
    expect(hashes).toHaveLength(10);
    for (const h of hashes) { expect(h.codeHash).toMatch(/^[0-9a-f]{64}$/); for (const c of recoveryCodes) expect(h.codeHash).not.toContain(c.replace("-", "")); }
    const depois = await sessionUser(atual.userId, atual.sessionId, now);
    expect(depois).toMatchObject({ mustEnrollMfa: false, mfaEnabled: true });
    expect(depois.permissions.length).toBeGreaterThan(10);
    expect(depois.stepUpAt?.getTime()).toBe(now.getTime());
    expect(await resolveAdminSession(outra.userId, outra.sessionId, now)).toBeNull();
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: outra.sessionId } })).revokeReason).toBe("mfa_enrolled");
    expect(await db.auditLog.count({ where: { action: "auth.mfa.enabled", entityId: adminId } })).toBe(1);
    secrets.admin = secret; recovery.admin = recoveryCodes;
  });
});

const secrets: Record<string, string> = {};
const recovery: Record<string, string[]> = {};

describe("login com 2FA", () => {
  it("senha certa sozinha NÃO dá sessão: só um desafio; bilhete inventado ou o próprio desafio não servem ao Auth.js", async () => {
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    const antes = await db.adminSession.count();
    const b = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, tick());
    expect(b.kind).toBe("second_factor");
    expect(await db.adminSession.count()).toBe(antes);
    expect(await consumeLoginTicket("bilhete-inventado")).toBeNull();
    if (b.kind === "second_factor") expect(await consumeLoginTicket(b.challengeToken)).toBeNull();
  });

  it("senha errada: mesma resposta de sempre, sem desafio", async () => {
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    expect(await beginAdminLogin({ email: ADMIN_EMAIL, password: "errada-errada" }, ctx, null, tick())).toEqual({ kind: "error", reason: "invalid" });
  });

  it("código certo → sessão com 2FA e reautenticação; o desafio não vale de novo", async () => {
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    const now = tick();
    const b = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now);
    if (b.kind !== "second_factor") throw new Error(b.kind);
    const c = await completeAdminLogin(b.challengeToken, totpCode(secrets.admin, now.getTime()), ctx, null, now);
    expect(c.kind).toBe("session");
    if (c.kind !== "session") return;
    const t = (await consumeLoginTicket(c.ticket, now))!;
    const u = await sessionUser(t.userId, t.sessionId, now);
    expect(u).toMatchObject({ mfaEnabled: true, mustEnrollMfa: false });
    expect(u.stepUpAt?.getTime()).toBe(now.getTime());
    expect(await consumeLoginTicket(c.ticket, now)).toBeNull();                       // bilhete: uso único
    const later = tick();
    expect(await completeAdminLogin(b.challengeToken, totpCode(secrets.admin, later.getTime()), ctx, null, later)).toMatchObject({ kind: "error", reason: "challenge_invalid" });
  });

  it("o mesmo código não vale duas vezes — nem em dois envios simultâneos (clique duplo / duas abas)", async () => {
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    const now = tick();
    const b1 = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now);
    const b2 = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now);
    if (b1.kind !== "second_factor" || b2.kind !== "second_factor") throw new Error("sem desafio");
    const code = totpCode(secrets.admin, now.getTime());
    const rs = await Promise.all([completeAdminLogin(b1.challengeToken, code, ctx, null, now), completeAdminLogin(b2.challengeToken, code, ctx, null, now)]);
    expect(rs.filter((r) => r.kind === "session")).toHaveLength(1);
    expect(rs.find((r) => r.kind === "error")).toMatchObject({ reason: "replay" });
    // e um código de um passo JÁ superado também não (anti-repetição pelo passo, não pelo texto)
    const b3 = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now);
    if (b3.kind !== "second_factor") throw new Error(b3.kind);
    expect(await completeAdminLogin(b3.challengeToken, totpCode(secrets.admin, now.getTime() - 30_000), ctx, null, now)).toMatchObject({ kind: "error", reason: "replay" });
  });

  it("desafio vence em 5 min e aceita no máximo 5 tentativas", async () => {
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    const now = tick();
    const b = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now);
    if (b.kind !== "second_factor") throw new Error(b.kind);
    const tarde = at(now, 5 * 60_000 + 1000);
    expect(await completeAdminLogin(b.challengeToken, totpCode(secrets.admin, tarde.getTime()), ctx, null, tarde)).toMatchObject({ kind: "error", reason: "challenge_invalid" });
  });

  it("5 erros seguidos → bloqueio de 15 min + auditoria auth.mfa.locked (o alerta ao dono lê); no bloqueio nem o código certo entra; depois volta e zera", async () => {
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    const now = tick();
    const b = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now);
    if (b.kind !== "second_factor") throw new Error(b.kind);
    const certo = totpCode(secrets.admin, now.getTime());
    const errado = String((Number(certo) + 7) % 1_000_000).padStart(6, "0");
    const rs = [];
    for (let i = 0; i < 5; i++) rs.push(await completeAdminLogin(b.challengeToken, errado, ctx, null, now));
    expect(rs.slice(0, 4).every((r) => r.kind === "error" && r.reason === "invalid_code")).toBe(true);
    expect(rs[4]).toMatchObject({ kind: "error", reason: "locked" });
    const row = await db.user.findUniqueOrThrow({ where: { id: adminId } });
    expect(row.mfaLockedUntil?.getTime()).toBe(now.getTime() + 15 * 60_000);
    // auditoria (fonte do alerta "alguém acertou a senha e errou o código"): uma linha, com a contagem e o fim do bloqueio; sem código
    const lk = await audits("auth.mfa.locked", adminId);
    expect(lk).toHaveLength(1);
    expect(lk[0].after).toMatchObject({ failures: 5 });
    expect(JSON.stringify(lk[0].after)).not.toContain(certo);
    expect(JSON.stringify(lk[0].after)).not.toContain(errado);
    // a pessoa nada vê do bloqueio por e-mail aqui: o B1 não enfileira entrega (os alertas é que mandam)
    expect(await db.notificationDelivery.count()).toBe(0);
    // durante o bloqueio: novo desafio + código certo → recusado
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    const now2 = at(now, 5 * 60_000);
    const b2 = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now2);
    if (b2.kind !== "second_factor") throw new Error(b2.kind);
    expect(await completeAdminLogin(b2.challengeToken, totpCode(secrets.admin, now2.getTime()), ctx, null, now2)).toMatchObject({ kind: "error", reason: "locked" });
    // depois do bloqueio: entra e o contador zera
    k += 40;                                                             // 20 min à frente
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin);
    expect(s.sessionId).toBeTruthy();
    expect((await db.user.findUniqueOrThrow({ where: { id: adminId } })).mfaFailedCount).toBe(0);
  });
});

describe("códigos de recuperação", () => {
  it("entram uma vez só (também em dois envios simultâneos) e o uso fica na auditoria (fonte do alerta)", async () => {
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    const now = tick();
    const b1 = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now);
    const b2 = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, now);
    if (b1.kind !== "second_factor" || b2.kind !== "second_factor") throw new Error("sem desafio");
    const code = recovery.admin[0].toUpperCase();                         // a pessoa digita como quiser
    const rs = await Promise.all([completeAdminLogin(b1.challengeToken, code, ctx, null, now), completeAdminLogin(b2.challengeToken, code, ctx, null, now)]);
    expect(rs.filter((r) => r.kind === "session")).toHaveLength(1);
    expect(rs.find((r) => r.kind === "session")).toMatchObject({ via: "recovery" });
    expect(await db.adminRecoveryCode.count({ where: { userId: adminId, usedAt: { not: null } } })).toBe(1);
    expect(await audits("auth.mfa.recovery_used", adminId)).toHaveLength(1);
    // o mesmo código de novo, num desafio novo: não
    const b3 = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, tick());
    if (b3.kind !== "second_factor") throw new Error(b3.kind);
    expect(await completeAdminLogin(b3.challengeToken, recovery.admin[0], ctx, null, tick())).toMatchObject({ kind: "error", reason: "invalid_code" });
  });

  it("gerar novos códigos invalida os antigos (e só com 2FA ativo)", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin);
    const u = await sessionUser(s.userId, s.sessionId, s.now);
    const { recoveryCodes } = await regenerateRecoveryCodes(u, s.now);
    expect(recoveryCodes).toHaveLength(10);
    expect(await db.adminRecoveryCode.count({ where: { userId: adminId } })).toBe(10);
    resetAdminLoginLimitsForTests(null, ADMIN_EMAIL);
    const b = await beginAdminLogin({ email: ADMIN_EMAIL, password: SENHA }, ctx, null, tick());
    if (b.kind !== "second_factor") throw new Error(b.kind);
    expect(await completeAdminLogin(b.challengeToken, recovery.admin[1], ctx, null, tick())).toMatchObject({ kind: "error", reason: "invalid_code" });
    recovery.admin = recoveryCodes;
    const fin = await loginNoMfa("financeiro@exemplo.com");
    await expect(regenerateRecoveryCodes(await sessionUser(fin.userId, fin.sessionId), new Date())).rejects.toThrow(/duas etapas/i);
  });
});

describe("aparelho novo", () => {
  it("1º login completo num navegador: auditoria auth.login.new_device (formato combinado com os alertas); com o cookie, não registra de novo; outro navegador registra", async () => {
    await db.auditLog.deleteMany({ where: { action: "auth.login.new_device" } });
    const s1 = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: null });
    expect(s1.newDevice).toBe(true);
    expect(s1.deviceToken).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    let reg = await audits("auth.login.new_device");
    expect(reg).toHaveLength(1);
    expect(reg[0]).toMatchObject({ actorType: "user", actorId: adminId, entityType: "user", entityId: adminId, ip: null, userAgent: UA });
    expect(reg[0].after).toEqual({ method: "totp", device: "Chrome no Windows" });
    const s2 = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: s1.deviceToken });
    expect(s2.newDevice).toBe(false);
    expect(s2.deviceToken).toBe(s1.deviceToken);
    expect(await audits("auth.login.new_device")).toHaveLength(1);
    const s3 = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: null, ua: UA_CEL });
    expect(s3.newDevice).toBe(true);
    reg = await audits("auth.login.new_device");
    expect(reg).toHaveLength(2);
    expect(reg[1].after).toEqual({ method: "totp", device: "Safari no iPhone" });
    // nada de segredo, token do aparelho, código ou hash na auditoria
    for (const r of reg) for (const proibido of [s1.deviceToken, s3.deviceToken, secrets.admin]) expect(JSON.stringify(r)).not.toContain(proibido);
  });

  it("navegador compartilhado: conhecido para uma pessoa, novo para outra → registro só para a outra (login sem 2FA = method password)", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: null });
    await db.auditLog.deleteMany({ where: { action: "auth.login.new_device" } });
    resetAdminLoginLimitsForTests(null, "financeiro@exemplo.com");
    const r = await beginAdminLogin({ email: "financeiro@exemplo.com", password: SENHA }, ctx, s.deviceToken);
    if (r.kind !== "session") throw new Error(r.kind);
    expect(r.newDevice).toBe(true);
    expect(r.deviceToken).toBe(s.deviceToken);                           // o navegador é o mesmo
    const reg = await audits("auth.login.new_device");
    expect(reg.map((r) => r.entityId)).toEqual([finId]);
    expect(reg[0].after).toEqual({ method: "password", device: "Chrome no Windows" });
  });

  it("o login não depende de e-mail: nenhum aviso entra na fila de entregas pelo login", async () => {
    const antes = await db.notificationDelivery.count();
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: null, ua: UA_CEL });
    expect(s.sessionId).toBeTruthy();
    expect(await db.notificationDelivery.count()).toBe(antes);
  });
});

describe("reautenticação (ações críticas)", () => {
  it("fresca (até 5 min do código) passa sem código; vencida exige o código; o código certo renova", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin);
    const u = await sessionUser(s.userId, s.sessionId, s.now);
    await expect(requireStepUp(u, null, "refund.execute", at(s.now, 4 * 60_000))).resolves.toBeUndefined();
    const depois = at(s.now, 6 * 60_000);
    const u2 = await sessionUser(s.userId, s.sessionId, depois);
    await expect(requireStepUp(u2, null, "refund.execute", depois)).rejects.toBeInstanceOf(StepUpError);
    await expect(requireStepUp(u2, "", "refund.execute", depois)).rejects.toThrow(/código/i);
    k += 12;                                                             // passo novo, depois do usado no login
    const agora = tick();
    const u3 = await sessionUser(s.userId, s.sessionId, agora);
    await expect(requireStepUp(u3, totpCode(secrets.admin, agora.getTime()), "refund.execute", agora)).resolves.toBeUndefined();
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } })).stepUpAt?.getTime()).toBe(agora.getTime());
  });

  it("código errado recusa e conta POR SESSÃO (revisão do #69, P-5: não no bloqueio do login); código de recuperação NÃO serve para reautenticar", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin);
    const depois = at(s.now, 10 * 60_000);
    const u = await sessionUser(s.userId, s.sessionId, depois);
    const certo = totpCode(secrets.admin, depois.getTime());
    await expect(requireStepUp(u, String((Number(certo) + 3) % 1_000_000).padStart(6, "0"), "refund.execute", depois)).rejects.toThrow(/código/i);
    expect((await db.user.findUniqueOrThrow({ where: { id: adminId } })).mfaFailedCount).toBe(0);
    expect(await db.auditLog.count({ where: { action: "auth.stepup.failed", entityId: s.sessionId } })).toBe(1);
    await expect(requireStepUp(u, recovery.admin[0], "refund.execute", depois)).rejects.toThrow(/código/i);
    expect(await db.adminRecoveryCode.count({ where: { userId: adminId, usedAt: { not: null } } })).toBe(0);
    await db.user.update({ where: { id: adminId }, data: { mfaFailedCount: 0 } });
  });

  it("sem 2FA ativo (Financeiro tentando estornar): a sessão não tem permissões — recusa pela permissão, antes do código (P-1/B-7)", async () => {
    const fin = await loginNoMfa("financeiro@exemplo.com");
    const u = await sessionUser(fin.userId, fin.sessionId);
    await expect(requireStepUp(u, "123456", "refund.execute")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("usuário sem sessão do painel (montado à mão) nunca passa", async () => {
    const u = (await loadSessionUser(adminId))!;
    await expect(requireStepUp(u, totpCode(secrets.admin, Date.now()), "refund.execute")).rejects.toBeInstanceOf(StepUpError);
  });
});

describe("redefinir o 2FA de outra pessoa e break-glass", () => {
  it("administrador redefine o 2FA de outro: apaga segredo e códigos, encerra as sessões dele e audita (o aviso por e-mail é dos alertas); nunca o próprio; sem users.write, recusado", async () => {
    const s2 = await loginNoMfa("admin2@exemplo.com");
    const { secret } = await enroll(s2.userId, s2.sessionId);
    const sessaoDele = await loginMfa("admin2@exemplo.com", secret);
    const eu = await loginMfa(ADMIN_EMAIL, secrets.admin);
    const atorAdmin = await sessionUser(eu.userId, eu.sessionId, eu.now);
    await expect(resetUserMfa(atorAdmin, adminId)).rejects.toThrow(/própri/i);
    const est = await loginNoMfa("estoque@exemplo.com");
    await expect(resetUserMfa(await sessionUser(est.userId, est.sessionId), admin2Id)).rejects.toBeInstanceOf(ForbiddenError);
    await db.notificationDelivery.deleteMany({ where: { template: "admin_mfa_reset" } });
    await resetUserMfa(atorAdmin, admin2Id);
    const row = await db.user.findUniqueOrThrow({ where: { id: admin2Id } });
    expect([row.totpSecret, row.totpEnabledAt, row.totpLastStep]).toEqual([null, null, null]);
    expect(await db.adminRecoveryCode.count({ where: { userId: admin2Id } })).toBe(0);
    expect(await resolveAdminSession(sessaoDele.userId, sessaoDele.sessionId, tick())).toBeNull();
    expect(await db.auditLog.count({ where: { action: "auth.mfa.reset", entityId: admin2Id, actorId: adminId } })).toBe(1);
    // e ele volta a cair na ativação obrigatória
    const de = await loginNoMfa("admin2@exemplo.com");
    expect((await sessionUser(de.userId, de.sessionId)).mustEnrollMfa).toBe(true);
  });

  it("break-glass (servidor): apaga o 2FA de um e-mail, troca a senha (P-5), encerra as sessões e audita como sistema com o nome de quem fez", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin);
    const { temporaryPassword } = await breakGlassResetMfa(ADMIN_EMAIL, "Eduardo (dono) — celular perdido");
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect((await db.user.findUniqueOrThrow({ where: { id: adminId } })).totpEnabledAt).toBeNull();
    expect(await resolveAdminSession(s.userId, s.sessionId, tick())).toBeNull();
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "auth.mfa.reset_breakglass", entityId: adminId } });
    expect(a.actorType).toBe("system");
    expect(JSON.stringify(a.after)).toContain("Eduardo (dono)");
    await expect(breakGlassResetMfa("ninguem@exemplo.com", "x y z")).rejects.toThrow(/não encontrad/i);
    await expect(breakGlassResetMfa(ADMIN_EMAIL, "")).rejects.toThrow(/quem/i);
    // o resto do arquivo entra com a senha de teste de novo (a provisória do break-glass é só deste cenário)
    await db.user.update({ where: { id: adminId }, data: { passwordHash: await hashPassword(SENHA), mustChangePassword: false } });
  });
});

describe("prontidão: trava ADMIN_MFA", () => {
  it("BLOQUEADO com alguém da equipe com ação crítica sem 2FA (revisão do #69, P-1); PRONTO quando todos ativaram; desativado não conta", async () => {
    const check = async () => (await runReadiness({ ...process.env, NODE_ENV: "test" } as never)).checks.find((c) => c.id === "ADMIN_MFA");
    const inativo = await staff("admin-inativo@exemplo.com", "admin");
    await db.user.update({ where: { id: inativo }, data: { isActive: false } });
    const c1 = await check();
    expect(c1).toMatchObject({ status: "BLOCKED", ref: "R-02" });
    expect(c1?.detail).toMatch(/4 pessoa/);                              // admin (break-glass), admin2 (redefinido), financeiro e estoque
    for (const email of [ADMIN_EMAIL, "admin2@exemplo.com", "financeiro@exemplo.com", "estoque@exemplo.com"]) { const s = await loginNoMfa(email); await enroll(s.userId, s.sessionId); }
    expect((await check())?.status).toBe("READY");
    expect((await db.user.findUniqueOrThrow({ where: { email: "admin-inativo@exemplo.com" } })).totpEnabledAt).toBeNull();
  });
});
