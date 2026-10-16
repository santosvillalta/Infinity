/**
 * VERIFICAÇÃO EM DUAS ETAPAS do painel (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md §4.3–4.7): ativação (QR + confirmação),
 * conferência do 2º fator (TOTP com anti-repetição, código de recuperação de uso único, bloqueio progressivo com aviso),
 * códigos novos, redefinição por administrador e break-glass.
 * Concorrência: toda conferência trava a linha do usuário (`FOR UPDATE`) — dois envios do mesmo código, ou do mesmo código de
 * recuperação, ao mesmo tempo → só um passa. Falhas são GRAVADAS (contagem, bloqueio, auditoria) mesmo quando a resposta é "erro".
 * E-mails de segurança (bloqueio, código de recuperação usado, 2FA redefinido): saem dos ALERTAS (sessão de E-mails, R-23), que
 * leem a auditoria `auth.mfa.*` gravada aqui.
 */
import { hash, verify } from "@node-rs/argon2";
import { db, type Prisma } from "@/lib/db";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { ARGON2_OPTIONS } from "@/lib/password";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { storeDefaults } from "@config/store";
import { adminSecurity as C } from "@config/admin-security";
import { requirePermission, type SessionUser } from "./rbac";
import { accountKey } from "./auth.service";
import { formatSecretForHumans, generateTotpSecret, matchTotp, otpauthUri } from "./totp";
import { generateRecoveryCodes, lockUntilAfterFailure, looksLikeTotpCode, normalizeRecoveryCode } from "./admin-security-rules";
import { markStepUp, revokeUserSessions } from "./admin-sessions.service";
import { hashPassword } from "@/lib/password";
import { generateTemporaryPassword } from "@/modules/users/users.service";

type Tx = Prisma.TransactionClient;
const TX_OPTS = { timeout: 20_000, maxWait: 10_000 } as const;

/** Segredo TOTP cifrado como o banco guarda (APP_ENCRYPTION_KEY). Exportado só para o preparo do E2E (admin de teste com 2FA). */
export const sealTotpSecret = (secret: string) => encryptJson({ s: secret });
const unseal = (payload: Uint8Array | null | undefined) => decryptJson<{ s: string }>(payload)?.s ?? null;
/**
 * Ativação PENDENTE presa à sessão que a começou (revisão do #69, P-3): o id da sessão vai junto do segredo, cifrado. Outra
 * sessão da mesma pessoa não vê o QR nem confirma.
 */
const sealPending = (secret: string, sid: string | undefined) => encryptJson({ s: secret, sid: sid ?? null });
const unsealPending = (payload: Uint8Array | null | undefined) => { const p = decryptJson<{ s: string; sid?: string | null }>(payload); return p?.s ? { secret: p.s, sid: p.sid ?? null } : null; };
const OTHER_SESSION = "Esta ativação foi começada em outra sessão do painel. Comece de novo aqui: um QR code novo vai aparecer.";

// ---------------------------------------------------------------- conferência do 2º fator
export type VerifyOk = { ok: true; via: "totp" | "recovery"; recoveryCodeId?: string };
export type VerifyFail = { ok: false; reason: "invalid" | "replay" | "locked" | "no_mfa"; lockedUntil?: Date };
export type VerifyResult = VerifyOk | VerifyFail;

type UserRow = { id: string; is_active: boolean; totp_secret: Uint8Array | null; totp_enabled_at: Date | null; totp_last_step: bigint | null; mfa_failed_count: number; mfa_locked_until: Date | null };
export const lockUserRow = async (tx: Tx, userId: string) => (await tx.$queryRaw<UserRow[]>`
  SELECT id::text, is_active, totp_secret, totp_enabled_at, totp_last_step, mfa_failed_count, mfa_locked_until FROM users WHERE id = ${userId}::uuid FOR UPDATE`)[0] ?? null;

/** Erro do 2º fator: soma e bloqueia a cada N seguidos (auditoria `auth.mfa.locked` → alerta ao dono). */
async function registerFailure(tx: Tx, u: Pick<UserRow, "id" | "mfa_failed_count">, now: Date): Promise<VerifyResult> {
  const count = u.mfa_failed_count + 1;
  const lockedUntil = lockUntilAfterFailure(count, now);
  await tx.user.update({ where: { id: u.id }, data: { mfaFailedCount: count, ...(lockedUntil ? { mfaLockedUntil: lockedUntil } : {}) } });
  if (!lockedUntil) return { ok: false, reason: "invalid" };
  await audit({ actorType: "system", action: "auth.mfa.locked", entityType: "user", entityId: u.id, after: { failures: count, lockedUntil } }, tx);
  return { ok: false, reason: "locked", lockedUntil };
}

/**
 * Confere o código com a linha do usuário JÁ travada (`lockUserRow`). TOTP: passo novo (> último aceito) dentro da janela.
 * Recuperação (só no login): um código ainda não usado. Repetição de um código já aceito não conta como erro.
 */
export async function verifyLocked(tx: Tx, u: UserRow, code: string, opts: { allowRecovery: boolean; now: Date; countFailure?: boolean }): Promise<VerifyResult> {
  const { now } = opts;
  if (!u.totp_enabled_at) return { ok: false, reason: "no_mfa" };
  const typed = String(code ?? "").trim();
  // revisão do #69 (P-5): o bloqueio barra o código do APLICATIVO; o código de recuperação (só no login) continua entrando —
  // quem tem só a senha não tranca o dono para sempre errando códigos
  const recoveryAttempt = opts.allowRecovery && !looksLikeTotpCode(typed) && !!normalizeRecoveryCode(typed);
  if (!recoveryAttempt && u.mfa_locked_until && u.mfa_locked_until.getTime() > now.getTime()) return { ok: false, reason: "locked", lockedUntil: u.mfa_locked_until };
  if (looksLikeTotpCode(typed)) {
    const secret = unseal(u.totp_secret);
    const step = secret ? matchTotp(secret, typed, now.getTime()) : null;
    if (step !== null && u.totp_last_step !== null && BigInt(step) <= u.totp_last_step) return { ok: false, reason: "replay" };
    if (step !== null) {
      await tx.user.update({ where: { id: u.id }, data: { totpLastStep: BigInt(step), mfaFailedCount: 0, mfaLockedUntil: null } });
      return { ok: true, via: "totp" };
    }
    // reautenticação (revisão do #69, P-5): o erro conta por SESSÃO (step-up.ts), não no bloqueio do login
    if (opts.countFailure === false) return { ok: false, reason: "invalid" };
    return registerFailure(tx, u, now);
  }
  const rc = normalizeRecoveryCode(typed);
  if (!opts.allowRecovery) return { ok: false, reason: "invalid" };      // reautenticação: só o código do aplicativo
  if (rc) {
    const codes = await tx.adminRecoveryCode.findMany({ where: { userId: u.id, usedAt: null }, select: { id: true, codeHash: true } });
    for (const c of codes) {
      if (await verify(c.codeHash, rc).catch(() => false)) {
        const used = await tx.adminRecoveryCode.updateMany({ where: { id: c.id, usedAt: null }, data: { usedAt: now } });
        if (used.count !== 1) break;
        await tx.user.update({ where: { id: u.id }, data: { mfaFailedCount: 0, mfaLockedUntil: null } });
        await audit({ actorType: "user", actorId: u.id, action: "auth.mfa.recovery_used", entityType: "user", entityId: u.id, after: { remaining: codes.length - 1 } }, tx);
        return { ok: true, via: "recovery", recoveryCodeId: c.id };
      }
    }
  }
  return registerFailure(tx, u, now);
}

/**
 * Conferência avulsa (reautenticação): trava, confere e grava numa transação; `onOk` roda na MESMA transação quando o código
 * vale (ex.: marcar a reautenticação na sessão — um 2º envio simultâneo do mesmo código já a encontra marcada).
 */
export async function verifySecondFactor(userId: string, code: string, opts: { allowRecovery: boolean; now?: Date; countFailure?: boolean; onOk?: (tx: Tx) => Promise<void> }): Promise<VerifyResult> {
  const now = opts.now ?? new Date();
  const r = await db.$transaction(async (tx) => {
    const u = await lockUserRow(tx, userId);
    if (!u || !u.is_active) return { ok: false as const, reason: "no_mfa" as const };
    const v = await verifyLocked(tx, u, code, { allowRecovery: opts.allowRecovery, now, countFailure: opts.countFailure });
    if (v.ok && opts.onOk) await opts.onOk(tx);
    return v;
  }, TX_OPTS);
  return r;
}

/** Texto para a pessoa a partir do motivo (sem dizer nada além do necessário). */
export function verifyFailMessage(r: VerifyFail): string {
  if (r.reason === "locked") return `Muitos códigos errados seguidos. Por segurança, o código fica bloqueado até ${r.lockedUntil?.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) ?? "daqui a pouco"}. Fica registrado para o dono; se perdeu o celular, use um código de recuperação.`;
  if (r.reason === "replay") return "Este código já foi usado. Espere o próximo aparecer no aplicativo (a cada 30 segundos) e digite de novo.";
  if (r.reason === "no_mfa") return "Ative a verificação em duas etapas (menu Segurança) para fazer esta ação.";
  return "Código incorreto. Confira os 6 dígitos do aplicativo autenticador (e se a hora do celular está automática).";
}

// ---------------------------------------------------------------- ativação
export type EnrollmentView = { secret: string; formatted: string; uri: string; account: string; expiresAt: Date; change: boolean };

function viewFor(user: Pick<SessionUser, "email">, secret: string, pendingAt: Date, change: boolean): EnrollmentView {
  return { secret, formatted: formatSecretForHumans(secret), uri: otpauthUri({ secret, account: user.email, issuer: storeDefaults.name }), account: user.email,
    expiresAt: new Date(pendingAt.getTime() + C.enrollment.pendingMinutes * 60_000), change };
}

/**
 * Gera (ou troca) o segredo PENDENTE. Com 2FA já ativo, só pelo "Trocar de celular" (`change: true`, que a action protege com
 * reautenticação); o 2FA antigo continua valendo até a confirmação do novo.
 */
export async function startMfaEnrollment(user: Pick<SessionUser, "id" | "email"> & { sessionId?: string }, now = new Date(), opts: { change?: boolean } = {}): Promise<EnrollmentView> {
  const row = await db.user.findUnique({ where: { id: user.id }, select: { totpEnabledAt: true, isActive: true } });
  if (!row || !row.isActive) throw new NotFoundError("Usuário");
  if (row.totpEnabledAt && !opts.change) throw new ConflictError("A verificação em duas etapas já está ativa. Para usar outro celular, use “Trocar de celular”.");
  const secret = generateTotpSecret();
  await db.user.update({ where: { id: user.id }, data: { totpPendingSecret: sealPending(secret, user.sessionId), totpPendingAt: now } });
  await audit({ actorType: "user", actorId: user.id, action: opts.change ? "auth.mfa.change_started" : "auth.mfa.enroll_started", entityType: "user", entityId: user.id });
  return viewFor(user, secret, now, !!row.totpEnabledAt);
}

/**
 * Tela de ativação: reaproveita a ativação pendente ainda válida (o QR não muda a cada recarga); sem pendente e sem 2FA, começa
 * uma; com 2FA ativo e sem troca em andamento, null (nada a mostrar).
 */
export async function enrollmentView(user: Pick<SessionUser, "id" | "email"> & { sessionId?: string }, now = new Date()): Promise<EnrollmentView | null> {
  const row = await db.user.findUnique({ where: { id: user.id }, select: { totpEnabledAt: true, totpPendingSecret: true, totpPendingAt: true } });
  if (!row) return null;
  const fresh = row.totpPendingAt && now.getTime() - row.totpPendingAt.getTime() < C.enrollment.pendingMinutes * 60_000;
  const pending = fresh ? unsealPending(row.totpPendingSecret) : null;
  // só a sessão que começou vê o QR (P-3); a 1ª ativação aberta noutra sessão começa uma nova aqui (a anterior deixa de valer)
  if (pending && row.totpPendingAt && pending.sid === (user.sessionId ?? null)) return viewFor(user, pending.secret, row.totpPendingAt, !!row.totpEnabledAt);
  if (row.totpEnabledAt) return null;
  return startMfaEnrollment(user, now);
}

/**
 * Confirma a ativação com um código do segredo pendente. Sucesso, numa transação: 2FA ativo, 10 códigos de recuperação novos
 * (só o hash), sessão atual com 2º fator e reautenticada, OUTRAS sessões da pessoa encerradas (eram só com senha), auditoria.
 * Os códigos em texto voltam UMA vez (a tela mostra; nunca vão para URL, log ou banco).
 */
export async function confirmMfaEnrollment(user: Pick<SessionUser, "id"> & { sessionId?: string }, code: string, now = new Date()): Promise<{ recoveryCodes: string[] }> {
  const recoveryCodes = generateRecoveryCodes();
  const hashes = await Promise.all(recoveryCodes.map((c) => hash(c.replace("-", ""), ARGON2_OPTIONS)));
  const r = await db.$transaction(async (tx): Promise<{ ok: true } | { ok: false; error: string }> => {
    const u = await lockUserRow(tx, user.id);
    if (!u || !u.is_active) return { ok: false, error: "Usuário não encontrado." };
    const p = (await tx.user.findUnique({ where: { id: user.id }, select: { totpPendingSecret: true, totpPendingAt: true } }))!;
    if (!p.totpPendingAt || now.getTime() - p.totpPendingAt.getTime() >= C.enrollment.pendingMinutes * 60_000)
      return { ok: false, error: "A ativação venceu (15 minutos). Comece de novo: um QR code novo vai aparecer." };
    if (u.mfa_locked_until && u.mfa_locked_until.getTime() > now.getTime()) return { ok: false, error: verifyFailMessage({ ok: false, reason: "locked", lockedUntil: u.mfa_locked_until }) };
    const pending = unsealPending(p.totpPendingSecret);
    if (pending && pending.sid !== (user.sessionId ?? null)) return { ok: false, error: OTHER_SESSION };   // P-3: outra sessão não confirma
    const secret = pending?.secret ?? null;
    const step = secret ? matchTotp(secret, code, now.getTime()) : null;
    if (step === null) {
      const f = await registerFailure(tx, u, now);
      return { ok: false, error: f.ok ? "" : verifyFailMessage(f) };
    }
    const wasEnabled = !!u.totp_enabled_at;
    await tx.user.update({ where: { id: user.id }, data: { totpSecret: sealTotpSecret(secret!), totpEnabledAt: now, totpLastStep: BigInt(step), totpPendingSecret: null, totpPendingAt: null,
      mfaFailedCount: 0, mfaLockedUntil: null } });
    await tx.adminRecoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.adminRecoveryCode.createMany({ data: hashes.map((codeHash) => ({ userId: user.id, codeHash, createdAt: now })) });
    if (user.sessionId) {
      await tx.adminSession.updateMany({ where: { id: user.sessionId, userId: user.id, revokedAt: null }, data: { mfa: true } });
      await markStepUp(user.sessionId, now, tx);
    }
    await revokeUserSessions(user.id, "mfa_enrolled", { except: user.sessionId, tx, now });
    await audit({ actorType: "user", actorId: user.id, action: wasEnabled ? "auth.mfa.changed" : "auth.mfa.enabled", entityType: "user", entityId: user.id, after: { recoveryCodes: hashes.length } }, tx);
    return { ok: true };
  }, TX_OPTS);
  if (!r.ok) throw new ValidationError(r.error, "code");
  return { recoveryCodes };
}

/** "Gerar novos códigos": os antigos deixam de valer (a action exige reautenticação). */
export async function regenerateRecoveryCodes(user: Pick<SessionUser, "id">, now = new Date()): Promise<{ recoveryCodes: string[] }> {
  const row = await db.user.findUnique({ where: { id: user.id }, select: { totpEnabledAt: true } });
  if (!row?.totpEnabledAt) throw new ValidationError("Ative a verificação em duas etapas primeiro (menu Segurança).");
  const recoveryCodes = generateRecoveryCodes();
  const hashes = await Promise.all(recoveryCodes.map((c) => hash(c.replace("-", ""), ARGON2_OPTIONS)));
  await db.$transaction(async (tx) => {
    await tx.adminRecoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.adminRecoveryCode.createMany({ data: hashes.map((codeHash) => ({ userId: user.id, codeHash, createdAt: now })) });
    await audit({ actorType: "user", actorId: user.id, action: "auth.mfa.recovery_regenerated", entityType: "user", entityId: user.id }, tx);
  }, TX_OPTS);
  return { recoveryCodes };
}

// ---------------------------------------------------------------- redefinição (administrador) e break-glass
async function clearMfa(tx: Tx, userId: string, now: Date) {
  await tx.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpPendingSecret: null, totpPendingAt: null, mfaFailedCount: 0, mfaLockedUntil: null } });
  await tx.adminRecoveryCode.deleteMany({ where: { userId } });
  await revokeUserSessions(userId, "mfa_reset", { tx, now });
}

/**
 * Administrador redefine o 2FA de OUTRA pessoa (celular perdido): apaga segredo e códigos, encerra as sessões dela e audita
 * (`auth.mfa.reset` → alerta ao dono). Não dá acesso a ninguém — a pessoa ativa de novo no próximo login. O próprio 2FA se troca em Segurança.
 */
export async function resetUserMfa(actor: SessionUser, targetUserId: string, now = new Date()) {
  requirePermission(actor, "users.write");
  if (targetUserId === actor.id) throw new ConflictError("Para o seu próprio 2FA, use a tela Segurança (Trocar de celular).");
  const target = await db.user.findUnique({ where: { id: targetUserId }, select: { id: true, totpEnabledAt: true } });
  if (!target) throw new NotFoundError("Usuário");
  await db.$transaction(async (tx) => {
    await clearMfa(tx, target.id, now);
    await audit({ actorType: "user", actorId: actor.id, action: "auth.mfa.reset", entityType: "user", entityId: target.id, before: { enabled: !!target.totpEnabledAt } }, tx);
  }, TX_OPTS);
}

/**
 * Break-glass (`pnpm ops:admin-reset-2fa`): mesmo efeito, rodado no servidor com acesso ao banco; auditado como sistema com o nome
 * de quem fez. Revisão do #69 (P-5) e do #72 (ALTA 1): troca também a SENHA — provisória devolvida UMA vez (o script mostra; nunca
 * vai para log ou auditoria), troca obrigatória no próximo acesso. Quem tinha a senha antiga não corre para cadastrar o celular dele.
 */
export async function breakGlassResetMfa(email: string, by: string, now = new Date()): Promise<{ temporaryPassword: string }> {
  const who = (by ?? "").trim();
  if (who.length < 3) throw new ValidationError("Informe quem está fazendo e por quê (ex.: --by \"Eduardo — celular perdido\").", "by");
  const user = await db.user.findUnique({ where: { email: accountKey(email) }, select: { id: true, totpEnabledAt: true } });
  if (!user) throw new NotFoundError("Usuário");
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await db.$transaction(async (tx) => {
    await clearMfa(tx, user.id, now);
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: true, passwordChangedAt: now } });
    await audit({ actorType: "system", action: "auth.mfa.reset_breakglass", entityType: "user", entityId: user.id, before: { enabled: !!user.totpEnabledAt },
      after: { by: who.slice(0, 120), passwordReset: true } }, tx);
  }, TX_OPTS);
  return { temporaryPassword };
}

/** Situação do 2FA para as telas (Segurança, Usuários). */
export async function mfaStatus(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true, mfaLockedUntil: true } });
  const remaining = await db.adminRecoveryCode.count({ where: { userId, usedAt: null } });
  return { enabledAt: u?.totpEnabledAt ?? null, lockedUntil: u?.mfaLockedUntil ?? null, recoveryCodesLeft: remaining };
}
