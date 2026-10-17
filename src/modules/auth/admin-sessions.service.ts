/**
 * SESSÃO DO PAINEL NO SERVIDOR (B1 — R-02, R-125; docs/05-seguranca/R-02_2FA_PAINEL.md §3 e §4.1).
 * O JWT do Auth.js carrega só o id da sessão (`sid`). Aqui ficam: a criação da sessão pendente com bilhete de uso único (fim do
 * login, todos os fatores conferidos), o consumo do bilhete pelo `authorize` (a ÚNICA porta do Auth.js), a validação a cada
 * requisição (prazo de 30 min parada / 8 h, revogação, invariante do 2FA) e a revogação.
 * Por que no servidor: o Auth.js reemite o JWT com `iat` novo a cada requisição — a regra antiga `passwordChangedAt > iat`
 * deixava a sessão antiga voltar depois da troca de senha (R-125). Revogar aqui não depende do token.
 */
import { createHash, randomBytes } from "node:crypto";
import { db, type Prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { adminSecurity as C } from "@config/admin-security";
import { deviceLabel, requiresMfa, sessionVerdict, shouldTouch } from "./admin-security-rules";
import { loadSessionUser } from "./session-user";
import { requirePermission, type SessionUser } from "./rbac";

type Tx = Prisma.TransactionClient;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** Token aleatório de 256 bits (bilhete, desafio, aparelho). */
export const newToken = () => randomBytes(32).toString("base64url");
export const isTokenShape = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);

export type RevokeReason = "logout" | "idle" | "expired" | "password_changed" | "password_reset" | "deactivated" | "mfa_enrolled" | "mfa_reset"
  | "user_revoked" | "other_sessions" | "all_sessions" | "step_up_failed";

/** Usuário do painel com a sessão do servidor: o que as páginas, as actions e a reautenticação usam. */
export type AdminSessionUser = SessionUser & {
  sessionId: string;
  /** última reautenticação desta sessão (o login com código conta); null = nunca */
  stepUpAt: Date | null;
  mfaEnabled: boolean;
  /** papel com 2FA obrigatório e sem 2FA ativo: sem permissões, só a ativação */
  mustEnrollMfa: boolean;
};

/** Sessão PENDENTE + bilhete (fim do login). O bilhete só existe em memória do servidor; no banco, só o hash. */
export async function createPendingSession(tx: Tx, p: { userId: string; deviceId: string | null; mfa: boolean; ip: string | null; userAgent: string | null; now: Date }) {
  const ticket = newToken();
  const s = await tx.adminSession.create({ data: {
    userId: p.userId, deviceId: p.deviceId, mfa: p.mfa, ticketHash: sha256(ticket), ticketExpiresAt: new Date(p.now.getTime() + C.session.ticketSeconds * 1000),
    lastSeenAt: p.now, expiresAt: new Date(p.now.getTime() + C.session.absoluteHours * 3_600_000), stepUpAt: p.mfa ? p.now : null,
    ip: p.ip, deviceLabel: deviceLabel(p.userAgent), createdAt: p.now,
  }, select: { id: true } });
  return { sessionId: s.id, ticket };
}

/**
 * Bilhete → sessão ativa, numa instrução só (uso único mesmo com consumos simultâneos). Vencido, já usado, revogado ou
 * inventado → null. É o que o `authorize` do Auth.js chama: sem bilhete, nenhuma sessão nasce.
 */
export async function consumeLoginTicket(ticket: unknown, now = new Date()): Promise<{ userId: string; sessionId: string } | null> {
  if (!isTokenShape(ticket)) return null;
  const rows = await db.$queryRaw<{ id: string; user_id: string }[]>`
    UPDATE admin_sessions SET activated_at = ${now}, ticket_hash = NULL, ticket_expires_at = NULL, last_seen_at = ${now}
    WHERE ticket_hash = ${sha256(ticket)} AND activated_at IS NULL AND revoked_at IS NULL AND ticket_expires_at > ${now}
      AND created_at >= COALESCE((SELECT password_changed_at FROM users WHERE users.id = admin_sessions.user_id), '-infinity'::timestamptz)
      -- 3ª revisão do #72 (B-1): bilhete de conta inativa não ativa (nem se ela for reativada antes de o bilhete vencer)
      AND EXISTS (SELECT 1 FROM users WHERE users.id = admin_sessions.user_id AND users.is_active)
    RETURNING id::text, user_id::text`;
  const r = rows[0];
  return r ? { userId: r.user_id, sessionId: r.id } : null;
}

/**
 * Usuário da sessão, relido do banco a cada requisição (usado por `currentUser()` e pelo middleware). null = fora do painel:
 * sessão inexistente, de outra pessoa, pendente, revogada, vencida (8 h) ou parada (30 min) — as duas últimas ficam marcadas —,
 * usuário inativo, ou pessoa com 2FA numa sessão aberta sem o 2º fator (invariante).
 */
export async function resolveAdminSession(userId: string | null | undefined, sessionId: string | null | undefined, now = new Date()): Promise<AdminSessionUser | null> {
  if (!userId || !sessionId || !UUID.test(userId) || !UUID.test(sessionId)) return null;
  const s = await db.adminSession.findUnique({ where: { id: sessionId },
    select: { id: true, userId: true, mfa: true, activatedAt: true, revokedAt: true, expiresAt: true, lastSeenAt: true, stepUpAt: true, createdAt: true,
      user: { select: { totpEnabledAt: true, passwordChangedAt: true } } } });
  if (!s || s.userId !== userId) return null;
  // 2ª revisão do #72 (N-2): sessão nascida antes da última troca de senha não vale (defesa além da revogação na troca)
  if (s.user.passwordChangedAt && s.createdAt.getTime() < s.user.passwordChangedAt.getTime()) return null;
  const verdict = sessionVerdict(s, now);
  if (verdict !== "ok") {
    if (verdict === "idle" || verdict === "expired") await revokeSession(s.id, verdict, now);
    return null;
  }
  const mfaEnabled = !!s.user.totpEnabledAt;
  if (mfaEnabled && !s.mfa) return null;
  const base = await loadSessionUser(userId);
  if (!base) return null;
  if (shouldTouch(s.lastSeenAt, now))
    await db.adminSession.updateMany({ where: { id: s.id, revokedAt: null, lastSeenAt: { lte: new Date(now.getTime() - C.session.touchEverySeconds * 1000) } }, data: { lastSeenAt: now } });
  const mustEnrollMfa = !mfaEnabled && requiresMfa(base.permissions);   // revisão do #69 (P-1): pelas permissões de ação crítica
  return { ...base, permissions: mustEnrollMfa ? [] : base.permissions, sessionId: s.id, stepUpAt: s.mfa ? s.stepUpAt : null, mfaEnabled, mustEnrollMfa };
}

/** Revoga uma sessão (idempotente: a 1ª revogação e o motivo dela ficam). */
export async function revokeSession(sessionId: string, reason: RevokeReason, now = new Date(), tx: Tx | typeof db = db) {
  if (!UUID.test(sessionId)) return 0;
  return (await tx.adminSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: now, revokeReason: reason } })).count;
}

/** Revoga todas as sessões de uma pessoa (menos `except`). Use DENTRO da transação da mudança (senha, desativação, 2FA). */
export async function revokeUserSessions(userId: string, reason: RevokeReason, opts: { except?: string; tx?: Tx; now?: Date } = {}) {
  const tx = opts.tx ?? db; const now = opts.now ?? new Date();
  // revisão do #72 (M-4): o login que estava NO MEIO (código ainda não digitado) também cai — senão a troca de senha, a redefinição
  // e o 2FA deixavam um desafio "de reserva" aberto por até 5 min
  await tx.adminLoginChallenge.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: now } });
  return (await tx.adminSession.updateMany({ where: { userId, revokedAt: null, ...(opts.except ? { id: { not: opts.except } } : {}) },
    data: { revokedAt: now, revokeReason: reason } })).count;
}

/** Marca a reautenticação na sessão (código conferido agora). */
export async function markStepUp(sessionId: string, now: Date, tx: Tx | typeof db = db) {
  await tx.adminSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { stepUpAt: now } });
}

export type OwnSession = { id: string; device: string; createdAt: Date; lastSeenAt: Date; mfa: boolean; ip: string | null; current: boolean };

/** Sessões ABERTAS da própria conta (tela Segurança). Nunca bilhete, hash ou o user-agent inteiro. */
export async function listOwnSessions(user: Pick<AdminSessionUser, "id"> & { sessionId?: string }, now = new Date()): Promise<OwnSession[]> {
  const rows = await db.adminSession.findMany({ where: { userId: user.id, revokedAt: null, activatedAt: { not: null }, expiresAt: { gt: now } }, orderBy: { lastSeenAt: "desc" },
    select: { id: true, deviceLabel: true, createdAt: true, lastSeenAt: true, mfa: true, ip: true, activatedAt: true, revokedAt: true, expiresAt: true } });
  return rows.filter((r) => sessionVerdict(r, now) === "ok")
    .map((r) => ({ id: r.id, device: r.deviceLabel ?? "Navegador não identificado", createdAt: r.createdAt, lastSeenAt: r.lastSeenAt, mfa: r.mfa, ip: r.ip, current: r.id === user.sessionId }));
}

/** "Encerrar" uma sessão da PRÓPRIA conta (o id vem do formulário, mas só vale se for da pessoa logada). */
export async function revokeOwnSession(user: Pick<SessionUser, "id">, sessionId: string, now = new Date()) {
  if (!UUID.test(sessionId)) throw new NotFoundError("Sessão");
  const n = (await db.adminSession.updateMany({ where: { id: sessionId, userId: user.id, revokedAt: null }, data: { revokedAt: now, revokeReason: "user_revoked" } })).count;
  if (n === 0) throw new NotFoundError("Sessão");
}

/**
 * EMERGÊNCIA (B3 — docs/07-lancamento/PLANO_DE_EMERGENCIA.md §3.1): encerra TODAS as sessões abertas do painel, de todas as
 * pessoas (inclusive as pendentes de bilhete), numa instrução só, e audita quem fez e quantas. Idempotente (a 2ª vez encerra 0).
 * `actor` = administrador pelo painel (a action exige reautenticação); sem `actor` = servidor (`pnpm ops:admin-revoke-sessions`).
 */
export async function revokeAllAdminSessions(p: { by: string; actor?: Pick<SessionUser, "id"> }, now = new Date()): Promise<number> {
  const by = (p.by ?? "").trim();
  if (by.length < 3) throw new ValidationError("Informe quem está fazendo e por quê (ex.: \"Eduardo — alerta de aparelho novo\").", "by");
  return db.$transaction((tx) => revokeAllAdminSessionsInTx(tx, { by, actor: p.actor }, now), { timeout: 20_000, maxWait: 10_000 });
}

/**
 * O "Encerrar todas" dentro da transação de quem chama (3ª revisão do #72, A-1: `ops:admin-restore-owner` faz tudo numa transação
 * só). Devolve quantas sessões encerrou; a auditoria `auth.sessions.revoked_all` vai na mesma transação.
 */
export async function revokeAllAdminSessionsInTx(tx: Tx, p: { by: string; actor?: Pick<SessionUser, "id"> }, now: Date): Promise<number> {
  // revisão do #72 (M-4/N-2/N-3): uma BARREIRA — 1º os logins no meio (desafio do código aberto), depois as sessões (um login que
  // já tinha pegado o desafio termina antes e a sessão dele cai aqui), depois os aparelhos NEUTRALIZADOS (o cookie antigo deixa de
  // valer; linhas e vínculos ficam para a revisão): a próxima entrada de qualquer um (inclusive do invasor) é aparelho novo
  const challenges = (await tx.adminLoginChallenge.updateMany({ where: { consumedAt: null }, data: { consumedAt: now } })).count;
  const n = (await tx.adminSession.updateMany({ where: { revokedAt: null }, data: { revokedAt: now, revokeReason: "all_sessions" } })).count;
  const devices = await tx.$executeRaw`UPDATE admin_devices SET token_hash = 'neutralizado:' || id::text WHERE token_hash NOT LIKE 'neutralizado:%'`;
  await audit({ actorType: p.actor ? "user" : "system", actorId: p.actor?.id ?? null, action: "auth.sessions.revoked_all", entityType: "admin_session", entityId: null,
    after: { count: n, challenges, devices, by: p.by.trim().slice(0, 120) } }, tx);
  return n;
}

/** Pelo painel: só administrador (`users.write`); encerra também a sessão de quem clicou (todos entram de novo). */
export async function revokeAllAdminSessionsAsAdmin(actor: SessionUser, now = new Date()) {
  requirePermission(actor, "users.write");
  return revokeAllAdminSessions({ by: `${actor.name} (painel)`, actor }, now);
}

/** "Encerrar todas as outras": mantém só a sessão atual. Devolve quantas foram encerradas. */
export async function revokeOtherOwnSessions(user: Pick<AdminSessionUser, "id" | "sessionId">, now = new Date()) {
  if (!user.sessionId) throw new NotFoundError("Sessão");
  return revokeUserSessions(user.id, "other_sessions", { except: user.sessionId, now });
}
