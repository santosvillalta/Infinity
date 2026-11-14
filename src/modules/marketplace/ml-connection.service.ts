/**
 * MERCADO LIVRE — CONEXÃO DA CONTA (Etapa 1, PR E1-a; docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §5.1, §5.4 e §19).
 * - "Conectar com o Mercado Livre": `state` aleatório (só o HASH no banco) + PKCE S256 (verificador CIFRADO), de USO ÚNICO, preso ao
 *   usuário E à sessão do painel, com prazo de minutos. A volta gasta o `state` num UPDATE de uma linha (clique duplo, duas abas,
 *   link roubado: só uma volta vale, e só na mesma sessão).
 * - Conta conferida ANTES de guardar (R-159): site MLB, nunca conta de teste em produção, e `ML_EXPECTED_USER_ID` quando definido.
 *   Conta errada ⇒ nada é guardado; auditoria `integration.connect_refused` com o motivo (sem token).
 * - Tokens cifrados (AES-256-GCM) em `integrations.config_encrypted`; a conta (sem segredo) em `account_info`. Nunca em log,
 *   auditoria, erro ou tela.
 * - Renovação sob `pg_advisory_xact_lock` (R-158), relendo o token dentro da trava; `invalid_grant` ⇒ "Reconectar" + sinal de operação
 *   (alerta por e-mail do R-23), sem laço.
 * - Balde de taxa no BANCO (M-4), uma instrução por ficha (commit antes do HTTP — B-R2).
 * - O painel NÃO chama o ML ao abrir (§5.4): `getMercadoLivreConnection` lê só o banco.
 * Nada aqui escreve no Mercado Livre.
 */
import { createHash, randomBytes } from "node:crypto";
import { db, Prisma } from "@/lib/db";
import { env } from "@config/env";
import { channelsConfig } from "@config/channels";
import { ValidationError } from "@/lib/errors";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { isProductionRuntime } from "@/lib/runtime-env";
import { audit } from "@/modules/audit/audit.service";
import { recordOpsSignal } from "@/modules/ops/ops-signals";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { ChannelError } from "./ports/sales-channel";
import type { ChannelAuth, ChannelTokens, ChannelTokenStore, ExternalAccountInfo, RateGate } from "./ports/channel-auth";
import { MercadoLivreAuth } from "@/integrations/marketplace/mercadolivre/mercadolivre-auth";
import { FixtureMercadoLivreAuth } from "@/integrations/marketplace/mercadolivre/fixture/fixture-ml";

export const ML_PROVIDER = "mercado_livre";
/** trava única da renovação (e da gravação na conexão), por provedor — `pg_advisory_xact_lock` */
export const ML_TOKEN_LOCK = 37_158;
const C = channelsConfig.mercadoLivre;
/** no máximo N "Conectar" pendentes por pessoa (um robô com sessão não enche a tabela) */
const MAX_PENDING_PER_USER = 5;

const sha256hex = (s: string) => createHash("sha256").update(s).digest("hex");
export const pkceS256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
export const mlRedirectUri = () => `${env.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "")}${C.callbackPath}`;

// ---------------------------------------------------------------------------------------------------------------- adapters
let authOverride: ChannelAuth | null = null;
/** Só para testes (recusado em produção). */
export function setMercadoLivreAuthForTests(a: ChannelAuth | null) {
  if (a && isProductionRuntime(process.env)) throw new Error("setMercadoLivreAuthForTests é só para testes: recusado em produção.");
  authOverride = a;
}
/** Modo de TESTE ligado e permitido (nunca em produção). */
export const mlFixtureMode = () => env.ML_CHANNEL_MODE === "fixture" && !isProductionRuntime(process.env);

export function mercadoLivreAuth(): ChannelAuth {
  if (authOverride) return authOverride;
  if (env.ML_CHANNEL_MODE === "fixture") return mlFixtureMode() ? new FixtureMercadoLivreAuth() : new MercadoLivreAuth(undefined, undefined);
  return new MercadoLivreAuth(env.ML_CLIENT_ID, env.ML_CLIENT_SECRET, fetch, mercadoLivreRateGate());
}

// ---------------------------------------------------------------------------------------------------------------- balde (§5.4)
/**
 * Uma ficha por chamada ao ML, para TODOS os processos (app e worker-ml). Recarga proporcional ao tempo até o teto. Duas instruções
 * curtas e independentes (cria a linha se faltar; consome) — nenhuma transação fica aberta durante o HTTP. Sem ficha ⇒ `rate_limited`
 * com a espera calculada; ficha consumida em chamada que falhou não volta (lado conservador).
 */
export function mercadoLivreRateGate(perMinute: number = C.rateLimitPerMinute, provider = ML_PROVIDER): RateGate {
  const cap = Math.max(1, Math.floor(perMinute));
  return {
    async take() {
      await db.$executeRaw`INSERT INTO ml_rate_bucket (provider, tokens, refilled_at) VALUES (${provider}, ${cap}::float8, now()) ON CONFLICT (provider) DO NOTHING`;
      const got = await db.$queryRaw<{ tokens: number }[]>`
        UPDATE ml_rate_bucket SET tokens = LEAST(${cap}::float8, tokens + EXTRACT(EPOCH FROM (clock_timestamp() - refilled_at)) * ${cap}::float8 / 60.0) - 1,
          refilled_at = clock_timestamp()
        WHERE provider = ${provider}
          AND LEAST(${cap}::float8, tokens + EXTRACT(EPOCH FROM (clock_timestamp() - refilled_at)) * ${cap}::float8 / 60.0) >= 1
        RETURNING tokens`;
      if (got.length === 1) return;
      throw new ChannelError("rate_limited", "Limite de consultas ao Mercado Livre atingido nesta loja. Tente em instantes.", Math.ceil(60 / cap));
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------- tokens (R-158)
async function markReconnectRequired(reason: string) {
  await db.integration.updateMany({ where: { provider: ML_PROVIDER },
    data: { configEncrypted: null, status: "reconnect_required", lastError: "A autorização do Mercado Livre venceu ou foi revogada: clique em Conectar de novo.", lastCheckedAt: new Date() } });
  await audit({ actorType: "system", action: "integration.reconnect_required", entityType: "integration", entityId: ML_PROVIDER, after: { provider: ML_PROVIDER, reason } });
  await recordOpsSignal("ml_reconnect_required", { key: ML_PROVIDER });
}

/** Cifra presente que NÃO decifra (APP_ENCRYPTION_KEY trocada — R-77): "Reconectar", nunca um "Conectado" falso (r227 B-3). */
async function decryptOrMark(cipher: Uint8Array | null | undefined): Promise<ChannelTokens | null> {
  if (!cipher) return null;
  const t = decryptJson<ChannelTokens>(cipher);
  if (!t?.accessToken) { await markReconnectRequired("undecryptable"); return null; }
  return t;
}

/**
 * Tempos da renovação (r227 M-1). O `timeout` do Prisma conta DESDE O INÍCIO da transação, inclusive a espera na trava: se a espera
 * comesse a janela, o refresh (uso único) seria gasto no ML e o token novo se perderia no rollback ⇒ "Reconectar". Por isso:
 *  - a espera na trava tem teto PRÓPRIO (`lock_timeout`), bem menor que a janela; passou ⇒ sai SEM chamar o ML (o próximo relê);
 *  - depois de pegar a trava, só chama o ML se ainda sobrar a janela inteira do HTTP (8 s) mais folga para gravar.
 */
export const ML_REFRESH_TIMING = { lockWaitMs: 12_000, txTimeoutMs: 45_000, httpMs: 8_000, saveMarginMs: 10_000 };

/** Guarda dos tokens: decifra só aqui; a renovação só dentro da trava, relendo a linha sob ela. */
export function mercadoLivreTokenStore(timing: Partial<typeof ML_REFRESH_TIMING> = {}): ChannelTokenStore {
  const T = { ...ML_REFRESH_TIMING, ...timing };
  return {
    async load() {
      const row = await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { configEncrypted: true } });
      return decryptOrMark(row?.configEncrypted);
    },
    async withRefreshLock(fn) {
      return db.$transaction(async (tx) => {
        const started = Date.now();
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${Math.max(1, Math.floor(T.lockWaitMs))}ms'`);
        try { await tx.$queryRaw`SELECT pg_advisory_xact_lock(${ML_TOKEN_LOCK})::text AS locked`; }
        catch { throw new ChannelError("timeout", "Outra renovação da autorização do Mercado Livre está demorando; a loja tenta de novo em instantes."); }
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = 0`);
        if (Date.now() - started > T.txTimeoutMs - T.httpMs - T.saveMarginMs)
          throw new ChannelError("timeout", "A renovação esperou demais pela vez; a loja tenta de novo sem gastar a autorização.");
        const row = await tx.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { configEncrypted: true } });
        const current = await decryptOrMark(row?.configEncrypted);
        // gravado na MESMA transação: o commit acontece antes de o token novo ser usado por quem chamou
        return fn(current, async (t) => {
          await tx.integration.update({ where: { provider: ML_PROVIDER }, data: { configEncrypted: encryptJson(t), status: "connected", lastError: null, lastCheckedAt: new Date() } });
        });
      }, { timeout: T.txTimeoutMs, maxWait: 20_000 });
    },
    markReconnectRequired,
  };
}

// ---------------------------------------------------------------------------------------------------------------- conectar (§5.1)
type PanelUser = SessionUser & { sessionId?: string };

/** Início do "Conectar": cria o `state` de uso único e devolve a URL do site do ML. A ação já pediu o 2FA (`ml.connect`). */
export async function startMercadoLivreConnect(user: PanelUser, now = new Date()): Promise<{ url: string }> {
  requirePermission(user, "integrations.write");
  if (!user.sessionId) throw new ValidationError("Sessão do painel inválida. Saia e entre de novo.", "session");
  const auth = mercadoLivreAuth();
  if (!auth.isConfigured()) throw new ValidationError("Mercado Livre não configurado: falta a chave do aplicativo no servidor (ML_CLIENT_ID / ML_CLIENT_SECRET).", "credentials");
  if (!env.APP_ENCRYPTION_KEY) throw new ValidationError("APP_ENCRYPTION_KEY é obrigatória para guardar a autorização com segurança.", "encryption");
  await db.mlOauthState.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] } });
  const pending = await db.mlOauthState.count({ where: { userId: user.id, usedAt: null, expiresAt: { gt: now } } });
  if (pending >= MAX_PENDING_PER_USER) throw new ValidationError("Muitas tentativas de conexão abertas. Espere alguns minutos e tente de novo.", "limit");
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");          // 64 caracteres (o PKCE pede de 43 a 128)
  await db.mlOauthState.create({ data: { stateHash: sha256hex(state), codeVerifierEncrypted: encryptJson({ v: verifier }), userId: user.id,
    adminSessionId: user.sessionId, createdAt: now, expiresAt: new Date(now.getTime() + C.oauthStateTtlMinutes * 60_000) } });
  await audit({ actorType: "user", actorId: user.id, action: "integration.connect_started", entityType: "integration", entityId: ML_PROVIDER, after: { provider: ML_PROVIDER } });
  return { url: auth.buildAuthorizeUrl({ state, codeChallenge: pkceS256(verifier), redirectUri: mlRedirectUri() }) };
}

export type MlConnectResult = "connected" | "connected_unverified" | "wrong_account" | "wrong_site" | "test_account" | "denied" | "invalid_state" | "failed" | "not_configured"
  | "no_offline_access" | "different_account";

async function refuse(user: SessionUser, result: MlConnectResult, extra: Record<string, unknown> = {}) {
  await audit({ actorType: "user", actorId: user.id, action: "integration.connect_refused", entityType: "integration", entityId: ML_PROVIDER, after: { provider: ML_PROVIDER, reason: result, ...extra } });
  return { result };
}

/**
 * Volta do ML (callback). Ordem: chave → `state` (gasto ANTES de qualquer chamada ao ML) → recusa do dono → troca do `code` com o
 * PKCE → conta (site, teste, conta esperada) → grava tokens e conta SOB A TRAVA, com auditoria na mesma transação. Qualquer falha:
 * nada guardado, resultado neutro para a tela, motivo na auditoria (sem token).
 */
export async function finishMercadoLivreConnect(user: PanelUser, q: { code?: string | null; state?: string | null; error?: string | null }, now = new Date()): Promise<{ result: MlConnectResult; accountId?: string }> {
  requirePermission(user, "integrations.write");
  const auth = mercadoLivreAuth();
  if (!auth.isConfigured()) return { result: "not_configured" };
  if (!user.sessionId || typeof q.state !== "string" || !/^[A-Za-z0-9_-]{20,200}$/.test(q.state)) return refuse(user, "invalid_state");
  const rows = await db.$queryRaw<{ code_verifier_encrypted: Uint8Array }[]>`
    UPDATE ml_oauth_states SET used_at = ${now}
    WHERE state_hash = ${sha256hex(q.state)} AND used_at IS NULL AND expires_at > ${now}
      AND user_id = ${user.id}::uuid AND admin_session_id = ${user.sessionId}::uuid
    RETURNING code_verifier_encrypted`;
  if (rows.length !== 1) return refuse(user, "invalid_state");
  if (q.error) return refuse(user, "denied", { providerError: String(q.error).replace(/[^a-z_]/gi, "").slice(0, 40) });
  if (typeof q.code !== "string" || q.code.length < 4 || q.code.length > 512) return refuse(user, "failed", { step: "code" });
  const verifier = decryptJson<{ v: string }>(Buffer.from(rows[0]!.code_verifier_encrypted))?.v;
  if (!verifier) return refuse(user, "failed", { step: "verifier" });

  let tokens: ChannelTokens; let me: ExternalAccountInfo;
  try {
    tokens = await auth.exchangeCode({ code: q.code, codeVerifier: verifier, redirectUri: mlRedirectUri() });
    me = await auth.whoAmI(tokens.accessToken);
  } catch (e) {
    return refuse(user, "failed", { step: "exchange", kind: e instanceof ChannelError ? e.kind : "unexpected" });
  }
  if (tokens.userId && tokens.userId !== me.id) return refuse(user, "failed", { step: "account_mismatch" });
  // r227 M-2: sem refresh_token a conexão morreria em 6 h sem aviso — o app do DevCenter precisa da permissão offline_access
  if (!tokens.refreshToken) return refuse(user, "no_offline_access", { accountId: me.id });
  if (me.siteId !== "MLB") return refuse(user, "wrong_site", { accountId: me.id, siteId: me.siteId });
  if (me.isTestUser && isProductionRuntime(process.env)) return refuse(user, "test_account", { accountId: me.id });
  const expected = env.ML_EXPECTED_USER_ID ?? null;
  if (expected && me.id !== expected) return refuse(user, "wrong_account", { accountId: me.id });
  // r227 B-4: sem conta esperada, reconectar com OUTRA conta não troca em silêncio (o espelho é da conta anterior): desconectar antes
  const previous = readAccount((await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { accountInfo: true } }))?.accountInfo);
  if (!expected && previous && previous.id !== me.id) return refuse(user, "different_account", { accountId: me.id, previousAccountId: previous.id });

  const accountInfo = { id: me.id, nickname: me.nickname, siteId: me.siteId, isTestUser: me.isTestUser, connectedAt: now.toISOString(), connectedBy: user.id };
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${ML_TOKEN_LOCK})::text AS locked`;
    const data = { configEncrypted: encryptJson({ ...tokens, userId: me.id }), isEnabled: true, status: "connected", lastError: null, lastCheckedAt: now, accountInfo };
    await tx.integration.upsert({ where: { provider: ML_PROVIDER }, update: data, create: { provider: ML_PROVIDER, kind: "channel", ...data } });
    await audit({ actorType: "user", actorId: user.id, action: "integration.connected", entityType: "integration", entityId: ML_PROVIDER,
      after: { provider: ML_PROVIDER, accountId: me.id, siteId: me.siteId, expectedDefined: !!expected, method: "oauth_pkce" } }, tx);
  });
  return { result: expected ? "connected" : "connected_unverified", accountId: me.id };
}

/** Desconectar: apaga a autorização local (o dono revoga o app no ML — §5.1) e os `state` pendentes. */
export async function disconnectMercadoLivreAccount(user: SessionUser) {
  requirePermission(user, "integrations.write");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${ML_TOKEN_LOCK})::text AS locked`;
    await tx.integration.updateMany({ where: { provider: ML_PROVIDER }, data: { configEncrypted: null, accountInfo: Prisma.DbNull, isEnabled: false, status: "not_connected", lastError: null } });
    await tx.mlOauthState.deleteMany({});
    await audit({ actorType: "user", actorId: user.id, action: "integration.disconnected", entityType: "integration", entityId: ML_PROVIDER, after: { provider: ML_PROVIDER } }, tx);
  });
}

// ---------------------------------------------------------------------------------------------------------------- situação (§5.4, §6.2)
export type MlConnectionState = "not_configured" | "not_connected" | "connected" | "reconnect_required" | "wrong_account"
  | "token_expired" | "unauthorized" | "rate_limited" | "timeout" | "unavailable" | "invalid_response";
export type MlConnectionView = {
  state: MlConnectionState; fixture: boolean;
  account: { id: string; nickname: string | null; siteId: string | null } | null;
  /** `ML_EXPECTED_USER_ID` definido no servidor; `expectedMatches` só faz sentido com conta conectada */
  expectedDefined: boolean; expectedMatches: boolean | null;
  lastCheckedAt: Date | null; lastError: string | null;
};

type AccountInfo = { id?: unknown; nickname?: unknown; siteId?: unknown };
const readAccount = (v: unknown) => {
  const a = (v && typeof v === "object" ? v : null) as AccountInfo | null;
  return a && typeof a.id === "string" ? { id: a.id, nickname: typeof a.nickname === "string" ? a.nickname : null, siteId: typeof a.siteId === "string" ? a.siteId : null } : null;
};

/** Só o banco: nunca chama o ML, nunca decifra o token para mostrar. Erros externos gravados viram estado. */
export async function getMercadoLivreConnection(user: SessionUser): Promise<MlConnectionView> {
  requirePermission(user, "integrations.write");
  const expected = env.ML_EXPECTED_USER_ID ?? null;
  const row = await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { configEncrypted: true, status: true, lastCheckedAt: true, lastError: true, accountInfo: true } });
  const account = readAccount(row?.accountInfo);
  const base = { fixture: mlFixtureMode(), account, expectedDefined: !!expected, expectedMatches: account && expected ? account.id === expected : null,
    lastCheckedAt: row?.lastCheckedAt ?? null, lastError: row?.lastError ?? null };
  if (!mercadoLivreAuth().isConfigured()) return { ...base, state: "not_configured" };
  if (row?.status === "reconnect_required" && !row.configEncrypted) return { ...base, state: "reconnect_required" };
  if (!row?.configEncrypted) return { ...base, state: "not_connected", account: null, expectedMatches: null };
  if (expected && account && account.id !== expected) return { ...base, state: "wrong_account" };
  const known: MlConnectionState[] = ["token_expired", "unauthorized", "rate_limited", "timeout", "unavailable", "invalid_response", "reconnect_required"];
  const st = (known as string[]).includes(row.status ?? "") ? (row.status as MlConnectionState) : "connected";
  return { ...base, state: st };
}

/**
 * Antes de LER com a conta guardada (anúncios, pedidos): com `ML_EXPECTED_USER_ID` definido, a conta conectada tem de ser ela
 * (o dono pode ter definido a conta esperada depois de conectar outra). Diferente ⇒ recusa, nada é lido.
 */
export async function assertExpectedMercadoLivreAccount(): Promise<void> {
  const expected = env.ML_EXPECTED_USER_ID;
  if (!expected) return;
  const row = await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { accountInfo: true } });
  const account = readAccount(row?.accountInfo);
  if (account && account.id !== expected) throw new ChannelError("unauthorized", "A conta do Mercado Livre conectada não é a conta da loja (ML_EXPECTED_USER_ID). Desconecte e conecte a conta certa.");
}
