/**
 * B1 (R-02) — verificação em duas etapas do painel, no banco: login em dois passos, ativação obrigatória do administrador,
 * anti-repetição, bloqueio progressivo com aviso, códigos de recuperação, aparelho novo, reautenticação, redefinição por
 * administrador, break-glass e a trava ADMIN_MFA da prontidão. docs/05-seguranca/R-02_2FA_PAINEL.md.
 * Relógio: os serviços recebem `now` — cada código usa um passo de 30 s próprio (o mesmo código não vale duas vezes).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { hashPassword } from "@/lib/password";
import { RecordingSender } from "./helpers/stage26";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { deliver } from "@/modules/notifications/deliveries.service";
import { resetAdminLoginLimitsForTests } from "@/modules/auth/auth.service";
import { loadSessionUser } from "@/modules/auth/session-user";
import { beginAdminLogin, completeAdminLogin } from "@/modules/auth/admin-login.service";
import { consumeLoginTicket, resolveAdminSession } from "@/modules/auth/admin-sessions.service";
import { breakGlassResetMfa, confirmMfaEnrollment, regenerateRecoveryCodes, resetUserMfa, startMfaEnrollment } from "@/modules/auth/admin-mfa.service";
import { requireStepUp, StepUpError } from "@/modules/auth/step-up";
import { setSecurityNoticeDispatchForTests } from "@/modules/auth/admin-security-notices";
import { totpCode } from "@/modules/auth/totp";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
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
/** Login completo SEM 2FA: senha → bilhete → sessão. */
async function loginNoMfa(email: string, password = SENHA, ua = UA) {
  resetAdminLoginLimitsForTests(null, email);
  const r = await beginAdminLogin({ email, password }, { ...ctx, userAgent: ua }, null);
  if (r.kind !== "session") throw new Error(`esperava sessão, veio ${r.kind}`);
  const t = await consumeLoginTicket(r.ticket);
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
const deliveries = (template: string) => db.notificationDelivery.findMany({ where: { template }, orderBy: { createdAt: "asc" } });

let adminId = ""; let finId = ""; let admin2Id = ""; let estoqueId = "";
const sender = new RecordingSender();

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = SEED_PW;
  await truncateAll(); await runSeed();
  adminId = (await db.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL } })).id;
  await db.user.update({ where: { id: adminId }, data: { passwordHash: await hashPassword(SENHA), mustChangePassword: false } });
  finId = await staff("financeiro@exemplo.com", "financeiro");
  admin2Id = await staff("admin2@exemplo.com", "admin");
  estoqueId = await staff("estoque@exemplo.com", "estoque");
  setEmailSenderForTests(sender);
  setSecurityNoticeDispatchForTests(false);          // o teste entrega à mão (sem envio em segundo plano disputando a fila)
});
beforeEach(() => { sender.sent = []; sender.fail = false; });
afterAll(async () => { setEmailSenderForTests(null); setSecurityNoticeDispatchForTests(true); await truncateAll(); await db.$disconnect(); });

describe("1º acesso e ativação obrigatória do administrador", () => {
  it("administrador sem 2FA entra só com a senha, mas a sessão sai SEM permissões e com ativação obrigatória", async () => {
    const s = await loginNoMfa(ADMIN_EMAIL);
    const u = await sessionUser(s.userId, s.sessionId);
    expect(u.mustEnrollMfa).toBe(true);
    expect(u.permissions).toEqual([]);
    expect(u.roles).toEqual(["admin"]);
    expect(u.mfaEnabled).toBe(false);
  });

  it("papel sem 2FA obrigatório (Financeiro), sem 2FA: entra com as permissões do papel", async () => {
    const s = await loginNoMfa("financeiro@exemplo.com");
    const u = await sessionUser(s.userId, s.sessionId);
    expect(u.mustEnrollMfa).toBe(false);
    expect(u.permissions).toContain("refunds.execute");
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

  it("código certo ativa: 10 códigos de recuperação (só hash argon2 no banco), sessão atual com 2FA e reautenticada, OUTRAS sessões encerradas", async () => {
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
    for (const h of hashes) { expect(h.codeHash).toMatch(/^\$argon2id\$/); expect(recoveryCodes.join()).not.toContain(h.codeHash); }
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

  it("5 erros seguidos → bloqueio de 15 min + e-mail para a pessoa e para os outros administradores; no bloqueio nem o código certo entra; depois volta e zera", async () => {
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
    // aviso: uma entrega por destinatário (a pessoa + o outro administrador ativo); nada de código, senha ou IP na fila
    const avisos = await deliveries("admin_mfa_locked");
    expect(avisos.map((d) => d.eventKey.split(":").pop()).sort()).toEqual([adminId, admin2Id].sort());
    for (const d of avisos) expect(await deliver(d.id)).toBe("sent");
    expect(sender.sent.map((m) => m.to).sort()).toEqual(["admin2@exemplo.com", ADMIN_EMAIL].sort());
    expect(sender.sent[0].subject).toMatch(/código errado|bloque/i);
    expect(sender.sent[0].text).toMatch(/troque a senha/i);
    expect(sender.sent[0].text).not.toContain(certo);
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
  it("entram uma vez só (também em dois envios simultâneos) e o uso manda e-mail", async () => {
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
    expect(await deliveries("admin_recovery_used")).toHaveLength(2);       // a pessoa + o outro administrador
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
  it("1º login completo num navegador: aviso para a pessoa e os administradores ativos (uma entrega por destinatário); com o cookie, não avisa de novo; outro navegador avisa", async () => {
    await db.notificationDelivery.deleteMany({ where: { template: "admin_new_device" } });
    const inativo = await staff("admin-inativo@exemplo.com", "admin");
    await db.user.update({ where: { id: inativo }, data: { isActive: false } });
    const s1 = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: null });
    expect(s1.newDevice).toBe(true);
    expect(s1.deviceToken).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    let avisos = await deliveries("admin_new_device");
    expect(avisos.map((d) => d.eventKey.split(":").pop()).sort()).toEqual([adminId, admin2Id].sort());   // o inativo não
    const s2 = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: s1.deviceToken });
    expect(s2.newDevice).toBe(false);
    expect(s2.deviceToken).toBe(s1.deviceToken);
    expect(await deliveries("admin_new_device")).toHaveLength(2);
    const s3 = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: null, ua: UA_CEL });
    expect(s3.newDevice).toBe(true);
    avisos = await deliveries("admin_new_device");
    expect(avisos).toHaveLength(4);
    // o e-mail: quando, navegador/sistema, 2 etapas confirmadas, o que fazer — sem token, sem user-agent inteiro
    sender.sent = [];
    for (const d of avisos.slice(2)) expect(await deliver(d.id)).toBe("sent");
    const m = sender.sent.find((x) => x.to === ADMIN_EMAIL)!;
    expect(m.subject).toMatch(/novo acesso/i);
    expect(m.text).toContain("Safari no iPhone");
    expect(m.text).toMatch(/duas etapas/i);
    expect(m.text).toMatch(/não foi você/i);
    expect(m.text).not.toContain(s3.deviceToken);
    expect(m.text).not.toContain("AppleWebKit");
  });

  it("navegador compartilhado: conhecido para uma pessoa, novo para outra → aviso só para a outra", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: null });
    await db.notificationDelivery.deleteMany({ where: { template: "admin_new_device" } });
    resetAdminLoginLimitsForTests(null, "financeiro@exemplo.com");
    const r = await beginAdminLogin({ email: "financeiro@exemplo.com", password: SENHA }, ctx, s.deviceToken);
    if (r.kind !== "session") throw new Error(r.kind);
    expect(r.newDevice).toBe(true);
    expect(r.deviceToken).toBe(s.deviceToken);                           // o navegador é o mesmo
    const avisos = await deliveries("admin_new_device");
    expect(avisos.map((d) => d.eventKey.split(":").pop()).sort()).toEqual([finId, adminId, admin2Id].sort());
  });

  it("e-mail fora do ar não impede o login: a entrega fica como falha recuperável", async () => {
    sender.fail = true;
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin, { device: null, ua: UA_CEL });
    expect(s.sessionId).toBeTruthy();
    const d = (await deliveries("admin_new_device")).at(-1)!;
    expect(await deliver(d.id, { force: true })).toBe("failed");
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { id: d.id } })).lastError).toBe("send_failed");
  });
});

describe("reautenticação (ações críticas)", () => {
  it("fresca (até 5 min do código) passa sem código; vencida exige o código; o código certo renova", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin);
    const u = await sessionUser(s.userId, s.sessionId, s.now);
    await expect(requireStepUp(u, null, at(s.now, 4 * 60_000))).resolves.toBeUndefined();
    const depois = at(s.now, 6 * 60_000);
    const u2 = await sessionUser(s.userId, s.sessionId, depois);
    await expect(requireStepUp(u2, null, depois)).rejects.toBeInstanceOf(StepUpError);
    await expect(requireStepUp(u2, "", depois)).rejects.toThrow(/código/i);
    k += 12;                                                             // passo novo, depois do usado no login
    const agora = tick();
    const u3 = await sessionUser(s.userId, s.sessionId, agora);
    await expect(requireStepUp(u3, totpCode(secrets.admin, agora.getTime()), agora)).resolves.toBeUndefined();
    expect((await db.adminSession.findUniqueOrThrow({ where: { id: s.sessionId } })).stepUpAt?.getTime()).toBe(agora.getTime());
  });

  it("código errado recusa e conta para o bloqueio; código de recuperação NÃO serve para reautenticar", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin);
    const depois = at(s.now, 10 * 60_000);
    const u = await sessionUser(s.userId, s.sessionId, depois);
    const certo = totpCode(secrets.admin, depois.getTime());
    await expect(requireStepUp(u, String((Number(certo) + 3) % 1_000_000).padStart(6, "0"), depois)).rejects.toThrow(/código/i);
    expect((await db.user.findUniqueOrThrow({ where: { id: adminId } })).mfaFailedCount).toBe(1);
    await expect(requireStepUp(u, recovery.admin[0], depois)).rejects.toThrow(/código/i);
    expect(await db.adminRecoveryCode.count({ where: { userId: adminId, usedAt: { not: null } } })).toBe(0);
    await db.user.update({ where: { id: adminId }, data: { mfaFailedCount: 0 } });
  });

  it("sem 2FA ativo: recusa com a orientação de ativar (Financeiro tentando estornar)", async () => {
    const fin = await loginNoMfa("financeiro@exemplo.com");
    const u = await sessionUser(fin.userId, fin.sessionId);
    await expect(requireStepUp(u, "123456")).rejects.toThrow(/ative a verificação em duas etapas/i);
  });

  it("usuário sem sessão do painel (montado à mão) nunca passa", async () => {
    const u = (await loadSessionUser(adminId))!;
    await expect(requireStepUp(u, totpCode(secrets.admin, Date.now()))).rejects.toBeInstanceOf(StepUpError);
  });
});

describe("redefinir o 2FA de outra pessoa e break-glass", () => {
  it("administrador redefine o 2FA de outro: apaga segredo e códigos, encerra as sessões dele, audita e avisa; nunca o próprio; sem users.write, recusado", async () => {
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
    expect((await deliveries("admin_mfa_reset")).map((d) => d.eventKey.split(":").pop()).sort()).toEqual([adminId, admin2Id].sort());
    // e ele volta a cair na ativação obrigatória
    const de = await loginNoMfa("admin2@exemplo.com");
    expect((await sessionUser(de.userId, de.sessionId)).mustEnrollMfa).toBe(true);
  });

  it("break-glass (servidor): apaga o 2FA de um e-mail, encerra as sessões e audita como sistema com o nome de quem fez", async () => {
    const s = await loginMfa(ADMIN_EMAIL, secrets.admin);
    await breakGlassResetMfa(ADMIN_EMAIL, "Eduardo (dono) — celular perdido");
    expect((await db.user.findUniqueOrThrow({ where: { id: adminId } })).totpEnabledAt).toBeNull();
    expect(await resolveAdminSession(s.userId, s.sessionId, tick())).toBeNull();
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "auth.mfa.reset_breakglass", entityId: adminId } });
    expect(a.actorType).toBe("system");
    expect(JSON.stringify(a.after)).toContain("Eduardo (dono)");
    await expect(breakGlassResetMfa("ninguem@exemplo.com", "x y z")).rejects.toThrow(/não encontrad/i);
    await expect(breakGlassResetMfa(ADMIN_EMAIL, "")).rejects.toThrow(/quem/i);
  });
});

describe("prontidão: trava ADMIN_MFA", () => {
  it("BLOQUEADO com administrador ativo sem 2FA; PRONTO quando todos ativaram; administrador desativado não conta", async () => {
    const check = async () => (await runReadiness({ ...process.env, NODE_ENV: "test" } as never)).checks.find((c) => c.id === "ADMIN_MFA");
    const c1 = await check();
    expect(c1).toMatchObject({ status: "BLOCKED", ref: "R-02" });
    expect(c1?.detail).toMatch(/2 administrador/);                        // admin (break-glass) e admin2 (redefinido)
    for (const email of [ADMIN_EMAIL, "admin2@exemplo.com"]) { const s = await loginNoMfa(email); await enroll(s.userId, s.sessionId); }
    expect((await check())?.status).toBe("READY");
    expect((await db.user.findUniqueOrThrow({ where: { email: "admin-inativo@exemplo.com" } })).totpEnabledAt).toBeNull();
  });
});
