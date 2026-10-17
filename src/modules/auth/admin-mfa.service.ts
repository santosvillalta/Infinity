/**
 * VERIFICAÇÃO EM DUAS ETAPAS do painel (B1 — R-02; docs/05-seguranca/R-02_2FA_PAINEL.md §4.3–4.7): ativação (QR + confirmação),
 * conferência do 2º fator (TOTP com anti-repetição, código de recuperação de uso único, bloqueio progressivo com aviso),
 * códigos novos, redefinição por administrador e break-glass.
 * Concorrência: toda conferência trava a linha do usuário (`FOR UPDATE`) — dois envios do mesmo código, ou do mesmo código de
 * recuperação, ao mesmo tempo → só um passa. Falhas são GRAVADAS (contagem, bloqueio, auditoria) mesmo quando a resposta é "erro".
 * E-mails de segurança (bloqueio, código de recuperação usado, 2FA redefinido): saem dos ALERTAS (sessão de E-mails, R-23), que
 * leem a auditoria `auth.mfa.*` gravada aqui.
 */
import { createHmac } from "node:crypto";
import { db, type Prisma } from "@/lib/db";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { serverSecret } from "@/lib/access-grant";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { storeDefaults } from "@config/store";
import { adminSecurity as C } from "@config/admin-security";
import { requirePermission, type SessionUser } from "./rbac";
import { accountKey } from "./auth.service";
import { formatSecretForHumans, generateTotpSecret, matchTotp, otpauthUri } from "./totp";
import { generateRecoveryCodes, lockUntilAfterFailure, looksLikeRecoveryCode, looksLikeTotpCode, normalizeRecoveryCode } from "./admin-security-rules";
import { markStepUp, revokeAllAdminSessionsInTx, revokeSession, revokeUserSessions } from "./admin-sessions.service";
import { hashPassword, verifyPassword } from "@/lib/password";
import { generateTemporaryPassword, lockActorLive } from "@/modules/users/users.service";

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

/**
 * 3ª revisão do #69 (R3-1/R3-2): o banco guarda o HMAC-SHA256 do código de recuperação com o segredo do servidor (o mesmo dos
 * códigos de acesso do cliente, com rótulo próprio), não argon2. O código tem 50 bits aleatórios: adivinhar pela tela é inviável (5
 * tentativas por desafio, e cada desafio pede a senha) e o banco vazado sozinho não basta (falta o segredo). Conferir vira UMA
 * instrução, sem custo de CPU — então não há teto por pessoa (que deixava quem tem só a senha trancar o dono fora).
 * Girar o AUTH_SECRET invalida os códigos: gerar novos em Segurança (R-02_2FA_PAINEL.md §13).
 */
export const recoveryCodeHash = (userId: string, normalizedCode: string) =>
  createHmac("sha256", serverSecret()).update(`admin-recovery|${userId}|${normalizedCode}`).digest("hex");
const hashesFor = (userId: string, codes: string[]) => codes.map((c) => recoveryCodeHash(userId, normalizeRecoveryCode(c)!));

// ---------------------------------------------------------------- conferência do 2º fator
export type VerifyOk = { ok: true; via: "totp" | "recovery" };
export type VerifyFail = { ok: false; reason: "invalid" | "replay" | "locked" | "no_mfa"; lockedUntil?: Date };
export type VerifyResult = VerifyOk | VerifyFail;

type UserRow = { id: string; is_active: boolean; totp_secret: Uint8Array | null; totp_enabled_at: Date | null; totp_last_step: bigint | null; mfa_failed_count: number; mfa_locked_until: Date | null;
  password_changed_at: Date | null };
export const lockUserRow = async (tx: Tx, userId: string) => (await tx.$queryRaw<UserRow[]>`
  SELECT id::text, is_active, totp_secret, totp_enabled_at, totp_last_step, mfa_failed_count, mfa_locked_until, password_changed_at FROM users WHERE id = ${userId}::uuid FOR UPDATE`)[0] ?? null;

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
 * Recuperação (no login; na reautenticação, só em "Trocar de celular" e "Gerar novos códigos", junto com a senha — 4ª e 5ª
 * revisões): um código ainda não usado. Repetição de um código já aceito não conta como erro. `countFailure: false` (reautenticação):
 * NENHUM erro toca o bloqueio do login — o erro é da sessão (5ª revisão, A-1).
 */
export async function verifyLocked(tx: Tx, u: UserRow, code: string, opts: { allowRecovery: boolean; now: Date; countFailure?: boolean;
  /** reautenticação (2ª revisão do #69, N-2): tem o próprio limite por sessão; o bloqueio do LOGIN não a trava */
  ignoreLock?: boolean }): Promise<VerifyResult> {
  const { now } = opts;
  if (!u.totp_enabled_at) return { ok: false, reason: "no_mfa" };
  const typed = String(code ?? "").trim();
  // revisão do #69 (P-5): o bloqueio barra o código do APLICATIVO; o código de recuperação (no login; na reautenticação, só em
  // "Trocar de celular" e "Gerar novos códigos" — 4ª revisão, M-1) continua entrando —
  // quem tem só a senha não tranca o dono errando códigos (3ª revisão, R3-2: sem teto por pessoa; o limite é o do desafio)
  const recoveryAttempt = opts.allowRecovery && !looksLikeTotpCode(typed) && !!normalizeRecoveryCode(typed);
  if (!opts.ignoreLock && !recoveryAttempt && u.mfa_locked_until && u.mfa_locked_until.getTime() > now.getTime()) return { ok: false, reason: "locked", lockedUntil: u.mfa_locked_until };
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
  if (!opts.allowRecovery) return { ok: false, reason: "invalid" };      // reautenticação das demais ações: só o código do aplicativo
  if (rc) {
    // 3ª revisão do #69 (R3-1): conferir e marcar numa instrução só, pelo HMAC (sem argon2), com a linha da pessoa travada — dois
    // envios do mesmo código ao mesmo tempo: só um passa
    const used = await tx.adminRecoveryCode.updateMany({ where: { userId: u.id, codeHash: recoveryCodeHash(u.id, rc), usedAt: null }, data: { usedAt: now } });
    if (used.count >= 1) {
      await tx.user.update({ where: { id: u.id }, data: { mfaFailedCount: 0, mfaLockedUntil: null } });
      const remaining = await tx.adminRecoveryCode.count({ where: { userId: u.id, usedAt: null } });
      await audit({ actorType: "user", actorId: u.id, action: "auth.mfa.recovery_used", entityType: "user", entityId: u.id, after: { remaining } }, tx);
      return { ok: true, via: "recovery" };
    }
    // tentativa errada de recuperação (R3-2): fica na auditoria (alertas), mas NÃO soma no bloqueio do código do aplicativo — o
    // limite de palpites é o do desafio (5 por desafio; cada desafio pede a senha)
    await tx.auditLog.create({ data: { actorType: "system", action: "auth.mfa.recovery_failed", entityType: "user", entityId: u.id, createdAt: now } });
    return { ok: false, reason: "invalid" };
  }
  // 5ª revisão do #69 (A-1): texto que não é código do aplicativo nem de recuperação ("abc", "0189"): na reautenticação é erro DA
  // SESSÃO — somar aqui deixava uma sessão roubada (ou o dono digitando 0/1/8/9) trancar o código do aplicativo no login
  if (opts.countFailure === false) return { ok: false, reason: "invalid" };
  return registerFailure(tx, u, now);
}

export type StepUpVerifyResult = VerifyResult | { ok: false; reason: "session_limit" | "session_revoked" };

/**
 * REAUTENTICAÇÃO (2ª revisão do #69, N-1/N-6/N-2), numa transação com a linha da pessoa TRAVADA — todas as reautenticações dela
 * ficam em fila, então a contagem é exata também numa rajada de envios ao mesmo tempo:
 *  - conta os erros DESTA sessão desde a última confirmação certa (o login também conta) — "5 seguidos";
 *  - com 5, RECUSA SEM AVALIAR o código (nenhum palpite a mais é conferido);
 *  - o erro é gravado na mesma transação; o bloqueio do LOGIN não vale aqui (N-2: quem só tem a senha não trava o dono);
 *  - certo: marca a reautenticação na sessão (um 2º envio do mesmo código já a encontra marcada).
 * O encerramento da sessão vem logo depois do commit. Se ele falhar (banco local que aplicou a versão antiga da migration, com o
 * CHECK sem `step_up_failed`), as tentativas seguintes continuam recusadas pela contagem: o caminho fica fechado.
 */
export async function verifyStepUp(userId: string, sessionId: string, code: string, now = new Date(),
  /**
   * 4ª revisão do #69 (M-1): só "Trocar de celular" e "Gerar novos códigos" aceitam um código de recuperação (que é gasto).
   * 5ª revisão (A-2): e só JUNTO COM A SENHA da conta (`password`) — sessão roubada + 1 código não troca o 2FA.
   */
  opts: { allowRecovery?: boolean; password?: string | null } = {}): Promise<StepUpVerifyResult> {
  const recoveryTyped = opts.allowRecovery === true && looksLikeRecoveryCode(String(code ?? "").trim());
  // A-2: a senha é conferida (argon2) FORA da transação travada, depois de uma conferência barata — sessão encerrada ou já com 5
  // erros não gasta argon2 (a transação abaixo recusa de novo, com a contagem exata)
  let passwordOk = false; let changedAt: number | null = null;
  if (recoveryTyped && opts.password) {
    const pre = await db.adminSession.findUnique({ where: { id: sessionId }, select: { userId: true, revokedAt: true, stepUpAt: true } });
    const since = new Date(Math.max(now.getTime() - C.session.absoluteHours * 3_600_000, pre?.stepUpAt?.getTime() ?? 0));
    const alive = !!pre && pre.userId === userId && !pre.revokedAt
      && (await db.auditLog.count({ where: { action: "auth.stepup.failed", entityType: "admin_session", entityId: sessionId, createdAt: { gt: since } } })) < C.stepUp.maxFailuresPerSession;
    if (alive) {
      const row = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true, passwordChangedAt: true } });
      passwordOk = !!row && await verifyPassword(row.passwordHash, opts.password).catch(() => false);
      changedAt = row?.passwordChangedAt?.getTime() ?? null;
    }
  }
  const r = await db.$transaction(async (tx): Promise<StepUpVerifyResult & { failures?: number }> => {
    const u = await lockUserRow(tx, userId);
    if (!u || !u.is_active) return { ok: false, reason: "no_mfa" };
    const s = await tx.adminSession.findUnique({ where: { id: sessionId }, select: { userId: true, revokedAt: true, stepUpAt: true } });
    if (!s || s.userId !== userId || s.revokedAt) return { ok: false, reason: "session_revoked" };
    const since = new Date(Math.max(now.getTime() - C.session.absoluteHours * 3_600_000, s.stepUpAt?.getTime() ?? 0));
    const failures = await tx.auditLog.count({ where: { action: "auth.stepup.failed", entityType: "admin_session", entityId: sessionId, createdAt: { gt: since } } });
    if (failures >= C.stepUp.maxFailuresPerSession) return { ok: false, reason: "session_limit", failures };
    if (recoveryTyped) {
      // A-2: senha errada (ou trocada entre a conferência e aqui) → erro da sessão, e o código de recuperação NÃO é gasto
      const pc = (await tx.$queryRaw<{ password_changed_at: Date | null }[]>`SELECT password_changed_at FROM users WHERE id = ${userId}::uuid`)[0];
      if (!passwordOk || (pc?.password_changed_at?.getTime() ?? null) !== changedAt) {
        await tx.auditLog.create({ data: { actorType: "user", actorId: userId, action: "auth.stepup.failed", entityType: "admin_session", entityId: sessionId, createdAt: now } });
        return { ok: false, reason: "invalid", failures: failures + 1 };
      }
    }
    const v = await verifyLocked(tx, u, code, { allowRecovery: opts.allowRecovery === true, now, countFailure: false, ignoreLock: true });
    if (v.ok) { await markStepUp(sessionId, now, tx); return v; }
    if (v.reason === "invalid") {
      await tx.auditLog.create({ data: { actorType: "user", actorId: userId, action: "auth.stepup.failed", entityType: "admin_session", entityId: sessionId, createdAt: now } });
      return { ...v, failures: failures + 1 };
    }
    return v;
  }, TX_OPTS);
  if (!r.ok && (r.reason === "session_limit" || (r.reason === "invalid" && (r.failures ?? 0) >= C.stepUp.maxFailuresPerSession))) {
    try {
      if (await revokeSession(sessionId, "step_up_failed", now))
        await audit({ actorType: "system", action: "auth.stepup.session_revoked", entityType: "admin_session", entityId: sessionId, after: { userId, failures: r.failures ?? null } });
    } catch { /* fechado mesmo assim: a contagem já recusa os próximos */ }
    return { ok: false, reason: "session_limit" };
  }
  if (!r.ok) return r.reason === "invalid" ? { ok: false, reason: "invalid" } : r;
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
  const hashes = hashesFor(user.id, recoveryCodes);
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
  const hashes = hashesFor(user.id, recoveryCodes);
  await db.$transaction(async (tx) => {
    await tx.adminRecoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.adminRecoveryCode.createMany({ data: hashes.map((codeHash) => ({ userId: user.id, codeHash, createdAt: now })) });
    await audit({ actorType: "user", actorId: user.id, action: "auth.mfa.recovery_regenerated", entityType: "user", entityId: user.id }, tx);
  }, TX_OPTS);
  return { recoveryCodes };
}

// ---------------------------------------------------------------- redefinição (administrador) e break-glass
/** Apaga segredo, códigos e bloqueio do 2FA e encerra as sessões da pessoa (redefinição, break-glass e `ops:admin-restore-owner`). */
export async function clearMfa(tx: Tx, userId: string, now: Date) {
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
    await lockActorLive(tx, actor);   // 4ª revisão do #72 (M4-1): quem age reconferido na transação que grava
    await clearMfa(tx, target.id, now);
    await audit({ actorType: "user", actorId: actor.id, action: "auth.mfa.reset", entityType: "user", entityId: target.id, before: { enabled: !!target.totpEnabledAt } }, tx);
  }, TX_OPTS);
}

/**
 * Break-glass (`pnpm ops:admin-reset-2fa`): mesmo efeito, rodado no servidor com acesso ao banco; auditado como sistema com o nome
 * de quem fez. Revisão do #69 (P-5) e do #72 (ALTA 1): troca também a SENHA — provisória devolvida UMA vez (o script mostra no
 * terminal; nunca vai para a auditoria — num contêiner com log centralizado, a saída pode ficar guardada: 4ª revisão, B4-4), troca
 * obrigatória no próximo acesso. Quem tinha a senha antiga não corre para cadastrar o celular dele.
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

/**
 * 3ª revisão do PR #72 (A-1) — `pnpm ops:admin-restore-owner <e-mail> "<quem — motivo>"`: devolve a loja ao dono quando o invasor o
 * desativou ou rebaixou, numa transação SÓ, com as linhas travadas (sem janela entre comandos):
 *  1. desativa TODAS as outras contas ativas do painel (4ª revisão, M4-2: administradores e equipe — ninguém redefine a senha do dono
 *     no meio, e a conta financeiro/atendimento do invasor não sobra); quem age e já passou da reautenticação espera estas travas e
 *     é recusado (M4-1, `lockActorLive`);
 *  2. restaura o dono: ativo, papel de administrador, senha provisória nova (devolvida UMA vez; troca obrigatória), 2FA zerado;
 *  3. encerra todas as sessões do painel, recusa os logins no meio e neutraliza os aparelhos (o "Encerrar todas").
 * Auditado como sistema (`auth.owner_restored`, com quem fez, quem foi desativado e o que o dono tinha antes; nunca a senha).
 * Depois, o dono reativa pela tela a equipe legítima — a tela exige senha provisória e 2FA novos antes (M4-3).
 */
export async function serverRestoreOwner(email: string, by: string, now = new Date()): Promise<{ email: string; temporaryPassword: string; deactivated: string[]; deactivatedDetail: { email: string; roles: string[] }[]; alreadyInactive: { email: string; roles: string[] }[]; sessions: number }> {
  const who = (by ?? "").trim();
  if (who.length < 3) throw new ValidationError("Informe quem está fazendo e por quê (ex.: \"Eduardo — conta tomada\").", "by");
  const owner = await db.user.findUnique({ where: { email: accountKey(email) }, select: { id: true, email: true, isActive: true, totpEnabledAt: true, roles: { select: { role: { select: { code: true } } } } } });
  if (!owner) throw new NotFoundError("Usuário");
  const adminRole = await db.role.findUniqueOrThrow({ where: { code: "admin" }, select: { id: true } });
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);   // argon2 fora da transação
  const r = await db.$transaction(async (tx) => {
    // 6ª conferência do #72 (N-3): prazo para a trava — com a tabela presa por outra gravação por mais de 5 s, o comando desiste
    // inteiro (mensagem do N-2) em vez de deixar os logins do painel na fila atrás dele
    await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
    // 5ª revisão do #72 (M5-1, "fantasma no restore"): trava a TABELA de contas antes de escolher quem desativar. Toda gravação em
    // `users` que já começou (criar, reativar) termina antes — e a seleção abaixo, feita depois, a enxerga; toda gravação que chega
    // depois espera este commit (e o escritor, reconferido sob trava, encontra a própria conta desativada). Ordem cruzada → impasse
    // (40P01): um dos dois é desfeito inteiro; se for este comando, rode de novo (plano §3.0)
    await tx.$executeRaw`LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE`;
    // trava TODAS as outras contas ativas e o dono (ordem por id: dois comandos ao mesmo tempo esperam um pelo outro). 4ª revisão do
    // #72 (M4-2): não só administradores — a conta financeiro ou atendimento do invasor também cai (o dono reativa a equipe pela tela,
    // com senha provisória e 2FA novos: M4-3)
    const others = await tx.$queryRaw<{ id: string; email: string; roles: string[] }[]>`
      SELECT u.id::text, u.email, ARRAY(SELECT r.code::text FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id ORDER BY r.code::text) AS roles
        FROM users u
       WHERE u.id <> ${owner.id}::uuid AND u.is_active
       ORDER BY u.id FOR UPDATE OF u`;
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${owner.id}::uuid FOR UPDATE`;
    // 6ª conferência do #72 (N-1): as contas que JÁ estavam inativas também aparecem (saída e auditoria) — só voltam com senha
    // provisória nova e 2FA zerado (a guarda da reativação usa este restore como marco)
    const alreadyInactive = await tx.$queryRaw<{ email: string; roles: string[] }[]>`
      SELECT u.email, ARRAY(SELECT r.code::text FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id ORDER BY r.code::text) AS roles
        FROM users u
       WHERE u.id <> ${owner.id}::uuid AND NOT u.is_active
       ORDER BY u.email`;
    for (const o of others) {
      await tx.user.update({ where: { id: o.id }, data: { isActive: false } });
      await revokeUserSessions(o.id, "deactivated", { tx, now });
      await audit({ actorType: "system", action: "user.deactivated", entityType: "user", entityId: o.id, before: { isActive: true },
        after: { isActive: false, by: who.slice(0, 120), via: "servidor", reason: "restore_owner" } }, tx);
    }
    await clearMfa(tx, owner.id, now);
    await tx.user.update({ where: { id: owner.id }, data: { isActive: true, passwordHash, mustChangePassword: true, passwordChangedAt: now } });
    await tx.userRole.createMany({ data: [{ userId: owner.id, roleId: adminRole.id }], skipDuplicates: true });
    const sessions = await revokeAllAdminSessionsInTx(tx, { by: who }, now);
    await audit({ actorType: "system", action: "auth.owner_restored", entityType: "user", entityId: owner.id,
      before: { isActive: owner.isActive, roles: owner.roles.map((x) => x.role.code), mfa: !!owner.totpEnabledAt },
      after: { by: who.slice(0, 120), via: "servidor", deactivated: others.map((o) => o.email), alreadyInactive: alreadyInactive.map((o) => o.email), sessions } }, tx);
    return { deactivated: others.map((o) => o.email), deactivatedDetail: others.map((o) => ({ email: o.email, roles: o.roles })),
      alreadyInactive: alreadyInactive.map((o) => ({ email: o.email, roles: o.roles })), sessions };
  }, TX_OPTS).catch((e: unknown) => {
    // 6ª conferência do #72 (N-2): impasse com uma gravação do painel ou tabela presa — a transação foi desfeita inteira
    if (restoreLockConflict(e)) throw new ConflictError("Impasse com uma gravação do painel (ou a tabela de contas está presa): nada foi mudado. PARE o app (plano §3.0) e rode o comando de novo.");
    throw e;
  });
  return { email: owner.email, temporaryPassword, ...r };
}

/** 6ª conferência do #72 (N-2/N-3): impasse (`40P01`, `P2034`) ou trava que não veio no prazo (`55P03`, `lock_timeout`). */
export function restoreLockConflict(e: unknown): boolean {
  const x = e as { code?: unknown; meta?: { code?: unknown } } | null;
  if (x?.code === "P2034") return true;
  if (x?.meta?.code === "40P01" || x?.meta?.code === "55P03") return true;
  return /40P01|55P03|deadlock detected|lock timeout/i.test(String((e as Error)?.message ?? ""));
}

/** Situação do 2FA para as telas (Segurança, Usuários). */
export async function mfaStatus(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true, mfaLockedUntil: true } });
  const remaining = await db.adminRecoveryCode.count({ where: { userId, usedAt: null } });
  return { enabledAt: u?.totpEnabledAt ?? null, lockedUntil: u?.mfaLockedUntil ?? null, recoveryCodesLeft: remaining };
}
