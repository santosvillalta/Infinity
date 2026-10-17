/**
 * LOGIN DO PAINEL EM DOIS PASSOS (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md §4.2).
 *  1. `beginAdminLogin`: senha pelo `loginWithCredentials` de sempre (limites R-01, mesma resposta para conta inexistente).
 *     Com 2FA → só um DESAFIO (token aleatório; no banco, só o hash; 5 min; até 5 tentativas). Sem 2FA → a sessão.
 *  2. `completeAdminLogin`: desafio + código (TOTP ou recuperação). Tudo numa transação: tentativa contada, código conferido
 *     (linha do usuário travada), desafio consumido, aparelho registrado, sessão pendente criada.
 * Aparelho novo → auditoria `auth.login.new_device` na mesma transação; o E-MAIL ao dono sai dos ALERTAS (sessão de E-mails,
 * R-23), que leem a auditoria — o login não depende de e-mail.
 * O resultado de sucesso é um BILHETE de uso único que a server action entrega ao Auth.js (`signIn("credentials", { ticket })`)
 * dentro do próprio servidor — o navegador nunca vê o bilhete.
 */
import { db, type Prisma } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import { adminSecurity as C } from "@config/admin-security";
import { accountKey, loginWithCredentials } from "./auth.service";
import { deviceLabel, looksLikeTotpCode, normalizeRecoveryCode, requiresMfa } from "./admin-security-rules";
import { createPendingSession, isTokenShape, newToken, sha256 } from "./admin-sessions.service";
import { lockUserRow, recoveryPrecheck, verifyLocked } from "./admin-mfa.service";

type Tx = Prisma.TransactionClient;
export type LoginCtx = { ip?: string | null; limitKey?: string | null; userAgent?: string | null };
/** Para onde a pessoa vai depois de entrar: troca da senha provisória, ativação obrigatória do 2FA ou o painel. */
export type Landing = "change_password" | "enroll_mfa" | "panel";
export type SessionOut = { kind: "session"; ticket: string; deviceToken: string; newDevice: boolean; landing: Landing };
export type BeginResult = { kind: "error"; reason: "invalid" | "inactive" | "rate_limited" } | { kind: "second_factor"; challengeToken: string; expiresAt: Date } | SessionOut;
export type CompleteResult = { kind: "error"; reason: "invalid_code" | "replay" | "locked" | "challenge_invalid"; lockedUntil?: Date; attemptsLeft?: number }
  | (SessionOut & { via: "totp" | "recovery" });

async function landingFor(userId: string): Promise<Landing> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { mustChangePassword: true, totpEnabledAt: true,
    roles: { select: { role: { select: { permissions: { select: { permission: { select: { code: true } } } } } } } } } });
  if (u?.mustChangePassword) return "change_password";
  if (u && !u.totpEnabledAt && requiresMfa(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code)))) return "enroll_mfa";
  return "panel";
}

/** Mesma "versão" da senha (hora da última troca) que o 1º passo viu ANTES de conferir a senha — 2ª revisão do #72 (N-2). */
const sameVersion = (a: Date | null | undefined, b: Date | null | undefined) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** Fim do login (fatores conferidos): aparelho conhecido ou novo (+ auditoria), sessão pendente com bilhete. */
async function finishLogin(tx: Tx, userId: string, p: { mfa: boolean; method: "password" | "totp" | "recovery"; ctx: LoginCtx; deviceToken: string | null | undefined; now: Date }) {
  const token = isTokenShape(p.deviceToken) ? p.deviceToken : newToken();
  const tokenHash = sha256(token);
  const label = deviceLabel(p.ctx.userAgent);
  const created = await tx.adminDevice.createMany({ data: [{ userId, tokenHash, label, createdAt: p.now, lastSeenAt: p.now }], skipDuplicates: true });
  const device = await tx.adminDevice.update({ where: { userId_tokenHash: { userId, tokenHash } }, data: { lastSeenAt: p.now, label }, select: { id: true } });
  const newDevice = created.count === 1;
  const { ticket } = await createPendingSession(tx, { userId, deviceId: device.id, mfa: p.mfa, ip: p.ctx.ip ?? null, userAgent: p.ctx.userAgent ?? null, now: p.now });
  // formato combinado com os alertas (sessão de E-mails): nada de segredo, código, token ou hash
  if (newDevice) await audit({ actorType: "user", actorId: userId, action: "auth.login.new_device", entityType: "user", entityId: userId,
    ip: p.ctx.ip ?? null, userAgent: p.ctx.userAgent ?? null, after: { method: p.method, device: label } }, tx);
  return { ticket, deviceToken: token, newDevice };
}

/** 1º passo: e-mail e senha. `deviceToken` = cookie do aparelho (ou nada). */
export async function beginAdminLogin(raw: unknown, ctx: LoginCtx, deviceToken?: string | null, now = new Date()): Promise<BeginResult> {
  // 2ª revisão do #72 (N-2): a hora da última troca de senha é lida ANTES de conferir a senha; o desafio (ou a sessão) só nasce se
  // ela não mudou no meio — um login que conferiu a senha antiga não sobrevive à troca feita pela própria pessoa
  const email = (raw && typeof raw === "object" && typeof (raw as { email?: unknown }).email === "string") ? accountKey((raw as { email: string }).email) : null;
  const seen = email ? (await db.user.findUnique({ where: { email }, select: { passwordChangedAt: true } }))?.passwordChangedAt ?? null : null;
  const r = await loginWithCredentials(raw, ctx);
  if (!r.ok) return { kind: "error", reason: r.reason };
  const u = await db.user.findUnique({ where: { id: r.user.id }, select: { totpEnabledAt: true } });
  if (u?.totpEnabledAt) {
    const challengeToken = newToken();
    const expiresAt = new Date(now.getTime() + C.challenge.minutes * 60_000);
    const created = await db.$transaction(async (tx) => {
      const row = await lockUserRow(tx, r.user.id);
      if (!row || !sameVersion(row.password_changed_at, seen)) return false;
      await tx.adminLoginChallenge.create({ data: { userId: r.user.id, tokenHash: sha256(challengeToken), expiresAt, createdAt: now } });
      return true;
    });
    if (!created) return { kind: "error", reason: "invalid" };
    await audit({ actorType: "user", actorId: r.user.id, action: "auth.login.second_factor_required", entityType: "user", entityId: r.user.id, ip: ctx.ip ?? null, userAgent: ctx.userAgent });
    return { kind: "second_factor", challengeToken, expiresAt };
  }
  const out = await db.$transaction(async (tx) => {
    const row = await lockUserRow(tx, r.user.id);
    if (!row || !sameVersion(row.password_changed_at, seen)) return null;                     // N-2: a senha mudou no meio
    return finishLogin(tx, r.user.id, { mfa: false, method: "password", ctx, deviceToken, now });
  });
  if (!out) return { kind: "error", reason: "invalid" };
  return { kind: "session", ticket: out.ticket, deviceToken: out.deviceToken, newDevice: out.newDevice, landing: await landingFor(r.user.id) };
}

/** 2º passo: código do aplicativo (ou de recuperação) para um desafio aberto. */
export async function completeAdminLogin(challengeToken: unknown, code: string, ctx: LoginCtx, deviceToken?: string | null, now = new Date()): Promise<CompleteResult> {
  if (!isTokenShape(challengeToken)) return { kind: "error", reason: "challenge_invalid" };
  // 2ª revisão do #69 (N-4): tentativa com cara de código de recuperação — teto por hora e argon2 FORA da transação, antes de travar
  // a linha da pessoa (quem só tem a senha não segura a linha do dono nem gasta argon2 sem limite)
  let recoveryCandidateId: string | null | undefined;
  const typed = String(code ?? "").trim();
  if (!looksLikeTotpCode(typed) && normalizeRecoveryCode(typed)) {
    const ch = await db.adminLoginChallenge.findFirst({ where: { tokenHash: sha256(challengeToken), consumedAt: null, expiresAt: { gt: now } }, select: { userId: true } });
    if (!ch) return { kind: "error", reason: "challenge_invalid" };
    const pre = await recoveryPrecheck(ch.userId, typed, now);
    if ("blockedUntil" in pre) {
      await audit({ actorType: "system", action: "auth.login.second_factor_failed", entityType: "user", entityId: ch.userId, after: { reason: "recovery_limit" }, ip: ctx.ip ?? null, userAgent: ctx.userAgent });
      return { kind: "error", reason: "locked", lockedUntil: pre.blockedUntil };
    }
    recoveryCandidateId = pre.candidateId;
  }
  const r = await db.$transaction(async (tx): Promise<{ out: CompleteResult; userId: string }> => {
    // uma tentativa a menos, numa instrução só (dois envios simultâneos não passam do teto)
    const claim = (await tx.$queryRaw<{ id: string; user_id: string; attempts: number; created_at: Date }[]>`
      UPDATE admin_login_challenges SET attempts = attempts + 1
      WHERE token_hash = ${sha256(challengeToken)} AND consumed_at IS NULL AND expires_at > ${now} AND attempts < ${C.challenge.maxAttempts}
      RETURNING id::text, user_id::text, attempts, created_at`)[0];
    if (!claim) return { out: { kind: "error", reason: "challenge_invalid" }, userId: "" };
    const u = await lockUserRow(tx, claim.user_id);
    if (!u || !u.is_active) return { out: { kind: "error", reason: "challenge_invalid" }, userId: "" };
    // N-2: desafio aberto antes da última troca de senha não vale (a senha que o abriu já não é a da pessoa)
    if (u.password_changed_at && claim.created_at.getTime() < u.password_changed_at.getTime()) return { out: { kind: "error", reason: "challenge_invalid" }, userId: "" };
    const v = await verifyLocked(tx, u, code, { allowRecovery: true, now, recoveryCandidateId });
    if (!v.ok) {
      await audit({ actorType: "system", action: "auth.login.second_factor_failed", entityType: "user", entityId: u.id, after: { reason: v.reason }, ip: ctx.ip ?? null, userAgent: ctx.userAgent }, tx);
      const reason = v.reason === "replay" ? "replay" : v.reason === "locked" ? "locked" : v.reason === "no_mfa" ? "challenge_invalid" : "invalid_code";
      return { out: { kind: "error", reason, lockedUntil: v.lockedUntil, attemptsLeft: Math.max(0, C.challenge.maxAttempts - claim.attempts) }, userId: u.id };
    }
    await tx.adminLoginChallenge.update({ where: { id: claim.id }, data: { consumedAt: now } });
    const fin = await finishLogin(tx, u.id, { mfa: true, method: v.via, ctx, deviceToken, now });
    await audit({ actorType: "user", actorId: u.id, action: "auth.login.second_factor_ok", entityType: "user", entityId: u.id, after: { via: v.via, newDevice: fin.newDevice }, ip: ctx.ip ?? null, userAgent: ctx.userAgent }, tx);
    return { out: { kind: "session", ticket: fin.ticket, deviceToken: fin.deviceToken, newDevice: fin.newDevice, via: v.via, landing: "panel" }, userId: u.id };
  }, { timeout: 20_000, maxWait: 10_000 });
  if (r.out.kind === "session") r.out.landing = await landingFor(r.userId);
  return r.out;
}
