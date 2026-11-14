/**
 * MERCADO LIVRE — AVISOS (webhook), PR C da Etapa 1 (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §4.3, §5.3, §5.5 e §21).
 * O ML NÃO assina o aviso (R-160): o corpo é só um "toque", tratado como NÃO confiável.
 *  - Receber: interruptor `notificationsEnabled` (desligado ⇒ 200 e descarta); corpo ≤ 8 KB; JSON; `topic` na lista; `resource` com
 *    formato FECHADO por tópico (impede caminho arbitrário/SSRF); `application_id` = nosso app e `user_id` = conta conectada (senão
 *    `ignored`); limite por IP confiável e TETO GLOBAL por minuto (sem IP confiável, o teto global ainda vale — M-5); chave
 *    `sha256(topic|resource|sent)` descarta repetição idêntica. Nenhuma chamada ao ML durante a requisição.
 *  - Processar (worker-ml, tick): busca o RECURSO na API com o nosso token e só grava o que a API devolveu, conferindo que é da nossa
 *    conta (`seller.id`/`seller_id`). Falha passageira ⇒ espera gravada; muitas falhas ⇒ `failed` (o `poll` de 10 min cobre — R-174).
 *  - `signature_valid` é sempre `false` para o ML e NUNCA prova nada.
 * Nada aqui escreve no ML, registra no Financeiro ou mexe em estoque.
 */
import { createHash } from "node:crypto";
import { db, Prisma } from "@/lib/db";
import { env } from "@config/env";
import { channelsConfig } from "@config/channels";
import { createRateLimiter } from "@/lib/rate-limit";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { ChannelError } from "./ports/sales-channel";
import { recordOpsSignal } from "@/modules/ops/ops-signals";
import { ML_PROVIDER } from "./ml-connection.service";
import { getMirrorReader, mirrorReaderOverridden, upsertMirrorListing, upsertMirrorOrder } from "./ml-mirror.service";

/** o leitor de TESTE (setMirrorReaderForTests) conta como conta conectada nos testes do tick */
const getMirrorOverrideActive = () => mirrorReaderOverridden();

export const ML_INBOX_PROVIDER = "mercado_livre";
export const ML_NOTIFICATION_MAX_BYTES = 8 * 1024;
/** teto global de avisos NÃO processados gravados por minuto (M-5): acima, responde 200 e não grava — o `poll` cobre */
export const ML_NOTIFICATION_GLOBAL_PER_MINUTE = 300;
const MAX_ATTEMPTS = 8;
/** fichas do balde que o `ml-inbox` deixa para o poll, a varredura e a renovação (r228 M-4 c) */
export const ML_INBOX_MIN_TOKENS = 15;
/** linhas JÁ RESOLVIDAS (processed/ignored/failed) do ML mais velhas que isto saem (r228 M-4 e; R-47) */
export const ML_INBOX_RETENTION_DAYS = 14;
/** tópicos que a Etapa 1 processa e o formato FECHADO do `resource` de cada um */
const RESOURCE: Record<string, RegExp> = { orders_v2: /^\/orders\/(\d{1,20})$/, items: /^\/items\/(MLB\d{1,15})$/ };
const ipLimiter = createRateLimiter({ max: 120, windowMs: 60_000 });
export function resetMlNotificationLimitsForTests(ip: string) { ipLimiter.reset(`ml-ip:${ip}`); }

let enabledOverride: boolean | null = null;
/** Só para testes: o interruptor de verdade é `channelsConfig.mercadoLivre.notificationsEnabled` (código, PR revisado). */
export function setMlNotificationsEnabledForTests(v: boolean | null) { enabledOverride = v; }
const enabled = () => enabledOverride ?? channelsConfig.mercadoLivre.notificationsEnabled;

export type AcceptResult = { httpStatus: 200 | 400 | 413; stored: boolean; reason: string };
const idOf = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? String(v) : typeof v === "string" && /^\d{1,20}$/.test(v) ? v : null);

async function connectedAccountId(): Promise<string | null> {
  const row = await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { accountInfo: true, configEncrypted: true } });
  const id = (row?.accountInfo as { id?: unknown } | null)?.id;
  return row?.configEncrypted && typeof id === "string" ? id : null;
}

/**
 * Valida e GRAVA um aviso (sem chamar o ML). `raw` = corpo já lido com teto. `fromMissedFeeds`: veio do `GET /missed_feeds` (sem IP).
 * Respostas: 200 em tudo que é aviso bem formado (inclusive ignorado/repetido/acima do teto — o ML desativa tópicos que falham);
 * 400 só para corpo que nem é JSON; 413 acima do tamanho.
 */
export async function acceptMercadoLivreNotification(raw: string, ctx: { ip: string | null; fromMissedFeeds?: boolean; now?: Date } = { ip: null }): Promise<AcceptResult> {
  const now = ctx.now ?? new Date();
  if (!enabled()) return { httpStatus: 200, stored: false, reason: "disabled" };
  if (Buffer.byteLength(raw, "utf8") > ML_NOTIFICATION_MAX_BYTES) return { httpStatus: 413, stored: false, reason: "too_large" };
  let body: Record<string, unknown>;
  try { const j = JSON.parse(raw) as unknown; if (!j || typeof j !== "object" || Array.isArray(j)) return { httpStatus: 400, stored: false, reason: "invalid_json" }; body = j as Record<string, unknown>; }
  catch { return { httpStatus: 400, stored: false, reason: "invalid_json" }; }
  const topic = typeof body.topic === "string" ? body.topic : "";
  const resource = typeof body.resource === "string" ? body.resource : "";
  const pattern = RESOURCE[topic];
  if (!pattern) return { httpStatus: 200, stored: false, reason: "topic_not_handled" };
  if (!pattern.test(resource)) return { httpStatus: 200, stored: false, reason: "resource_shape" };
  if (!ctx.fromMissedFeeds && ctx.ip && !ipLimiter.hit(`ml-ip:${ctx.ip}`).allowed) return { httpStatus: 200, stored: false, reason: "ip_limited" };
  // r228 M-4 (d): o teto global conta TODA linha do provedor no minuto (inclusive as "ignored": aviso forjado não é de graça) e vira sinal de
  // operação (§5.3 item 5). Acima dele: 200 e não grava — o poll de 10 min cobre
  const recent = await db.webhookInbox.count({ where: { provider: ML_INBOX_PROVIDER, receivedAt: { gte: new Date(now.getTime() - 60_000) } } });
  if (recent >= ML_NOTIFICATION_GLOBAL_PER_MINUTE) { void recordOpsSignal("webhook_rejected", { key: "mercadolivre", status: 200 }); return { httpStatus: 200, stored: false, reason: "global_limited" }; }
  const appOk = !!env.ML_CLIENT_ID && idOf(body.application_id) === env.ML_CLIENT_ID;
  const account = await connectedAccountId();
  const userOk = !!account && idOf(body.user_id) === account;
  const sent = typeof body.sent === "string" ? body.sent.slice(0, 40) : "";
  const externalId = createHash("sha256").update(`${topic}|${resource}|${sent}`).digest("hex");
  const status = appOk && userOk ? "received" : "ignored";
  // só o que se usa: nada de cabeçalho, IP ou campo extra do corpo
  const minimal = { topic, resource, user_id: idOf(body.user_id), application_id: idOf(body.application_id), sent: sent || null, attempts: typeof body.attempts === "number" ? body.attempts : null };
  // r228 M-4 (a): COALESCER — já há um aviso pendente do mesmo recurso (mesmo topic+resource)? Não grava outro: o worker relê o recurso
  // uma vez, com o estado de agora (o "sent" variando não enche a fila)
  if (status === "received" && await db.webhookInbox.findFirst({ where: { provider: ML_INBOX_PROVIDER, status: "received", AND: [{ body: { path: ["topic"], equals: topic } }, { body: { path: ["resource"], equals: resource } }] }, select: { id: true } }))
    return { httpStatus: 200, stored: false, reason: "coalesced" };
  // chave única (provider, external_id): repetição idêntica não grava de novo e não gera erro no log
  const r = await db.webhookInbox.createMany({ skipDuplicates: true, data: [{ provider: ML_INBOX_PROVIDER, externalId, headers: {} as Prisma.InputJsonValue, body: minimal as Prisma.InputJsonValue,
    signatureValid: false, status, receivedAt: now, ...(status === "ignored" ? { processedAt: now, error: !appOk ? "application_id" : "user_id" } : {}) }] });
  if (r.count === 0) return { httpStatus: 200, stored: false, reason: "duplicate" };
  return { httpStatus: 200, stored: true, reason: status };
}

/**
 * Tick do worker-ml (`ml-inbox`): pega um lote ELEGÍVEL com `FOR UPDATE SKIP LOCKED` (dois worker-ml nunca pegam a mesma linha) e
 * marca um "aluguel" de 2 min; busca o recurso na API e grava no espelho; confere a conta dona do recurso.
 */
export async function processMercadoLivreInboxTick(o: { now?: Date; batch?: number; maxMs?: number } = {}) {
  const now = o.now ?? new Date(); const started = Date.now(); const maxMs = o.maxMs ?? 20_000;
  const account = await connectedAccountId();
  if (!account && !getMirrorOverrideActive()) return { skipped: "not_connected" };
  // r228 M-4 (c): reserva do balde — com poucas fichas, o tick de avisos pula (o poll, a varredura e a renovação do token têm prioridade)
  const left = await db.$queryRaw<{ tokens: number }[]>`SELECT tokens FROM ml_rate_bucket WHERE provider = ${ML_PROVIDER}`;
  if (left[0] && left[0].tokens < ML_INBOX_MIN_TOKENS) return { skipped: "bucket_reserved" };
  const claimed = await db.$queryRaw<{ id: string; body: { topic?: string; resource?: string } }[]>`
    UPDATE webhook_inbox SET attempts = attempts + 1, next_attempt_at = ${new Date(now.getTime() + 120_000)}
    WHERE id IN (SELECT id FROM webhook_inbox WHERE provider = ${ML_INBOX_PROVIDER} AND status = 'received'
                 AND (next_attempt_at IS NULL OR next_attempt_at <= ${now}) ORDER BY received_at LIMIT ${o.batch ?? 20} FOR UPDATE SKIP LOCKED)
    RETURNING id, body`;
  if (claimed.length === 0) return { processed: 0 };
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" }, select: { id: true } });
  const reader = getMirrorReader();
  let processed = 0, ignored = 0, retried = 0, failed = 0;
  for (const row of claimed) {
    if (Date.now() - started > maxMs) break;                         // o resto volta em 2 min (aluguel)
    const topic = row.body?.topic ?? ""; const resource = row.body?.resource ?? "";
    const m = RESOURCE[topic]?.exec(resource);
    if (!m) { await finish(row.id, "failed", "resource_shape", now); failed += 1; continue; }
    try {
      if (topic === "orders_v2") {
        const ord = await reader.getOrder(m[1]!);
        // r228 B-1: o dono do recurso tem de ser a nossa conta — sem `sellerId` conhecido, NÃO grava (falha FECHADA)
        if (!account || ord.sellerId !== account) { await finish(row.id, "ignored", ord.sellerId ? "seller" : "seller_unknown", now); ignored += 1; continue; }
        await upsertMirrorOrder(channel.id, ord, now);
      } else {
        const r = await reader.getListings([m[1]!]);
        const l = r.ok[0];
        if (!l) throw new ChannelError("invalid_response", "Anúncio não devolvido.");
        if (!account || l.sellerId !== account) { await finish(row.id, "ignored", l.sellerId ? "seller" : "seller_unknown", now); ignored += 1; continue; }
        await upsertMirrorListing(channel.id, l, now);
      }
      await finish(row.id, "processed", null, now); processed += 1;
    } catch (e) {
      const kind = e instanceof ChannelError ? e.kind : "unexpected";
      const cur = await db.webhookInbox.findUnique({ where: { id: row.id }, select: { attempts: true } });
      // r228 M-4 (b): recurso que não existe (404), sem permissão (403) ou resposta inválida = falha DEFINITIVA na 1ª tentativa
      if (["invalid_response", "not_found", "unauthorized"].includes(kind) || (cur?.attempts ?? 0) >= MAX_ATTEMPTS) { await finish(row.id, "failed", kind, now); failed += 1; continue; }
      // falha passageira (429, fora do ar, tempo): espera gravada — exponencial com teto de 15 min, ou o Retry-After
      const wait = e instanceof ChannelError && e.retryAfterSeconds ? Math.min(e.retryAfterSeconds, 900) : Math.min(30 * 2 ** Math.min(cur?.attempts ?? 1, 5), 900);
      await db.webhookInbox.update({ where: { id: row.id }, data: { nextAttemptAt: new Date(now.getTime() + wait * 1000), error: kind } });
      retried += 1;
      if (kind === "rate_limited") break;                              // não insiste no mesmo minuto
    }
  }
  return { processed, ignored, retried, failed };
}

async function finish(id: string, status: "processed" | "ignored" | "failed", error: string | null, now: Date) {
  await db.webhookInbox.update({ where: { id }, data: { status, processedAt: now, error, nextAttemptAt: null } });
}

/** `ml-missed-feeds` (de hora em hora): pede ao ML os avisos que falharam e os grava pelo MESMO caminho de validação. */
export async function pullMissedFeedsTick(o: { now?: Date } = {}) {
  const now = o.now ?? new Date();
  if (!enabled()) return { skipped: "disabled" };
  if (!(await connectedAccountId()) && !getMirrorOverrideActive()) return { skipped: "not_connected" };
  const reader = getMirrorReader();
  if (!reader.getMissedNotifications) return { skipped: "unsupported" };
  let stored = 0, rejected = 0;
  try {
    for (const n of await reader.getMissedNotifications()) {
      const r = await acceptMercadoLivreNotification(JSON.stringify(n ?? null).slice(0, ML_NOTIFICATION_MAX_BYTES + 1), { ip: null, fromMissedFeeds: true, now });
      if (r.stored) stored += 1; else rejected += 1;
    }
  } catch (e) { return { error: e instanceof ChannelError ? e.kind : "unexpected", stored }; }
  const channel = await db.salesChannel.findUnique({ where: { code: "mercado_livre" }, select: { id: true } });
  if (channel) await db.marketplaceSyncState.upsert({ where: { channelId: channel.id }, update: { lastMissedFeedsAt: now }, create: { channelId: channel.id, lastMissedFeedsAt: now } });
  return { stored, rejected };
}

/** Painel (§6.6): avisos de hoje, o último e os atrasados — "avisos do ML parados" quando o poll acha venda que nenhum aviso trouxe. */
export async function mercadoLivreNotificationStats(user: SessionUser, now = new Date()) {
  requirePermission(user, "integrations.write");
  const dayStart = new Date(now.getTime() - 24 * 3600_000);
  const [today, last, pending] = await Promise.all([
    db.webhookInbox.count({ where: { provider: ML_INBOX_PROVIDER, status: { not: "ignored" }, receivedAt: { gte: dayStart } } }),   // forjados (ignored) não inflam o painel
    db.webhookInbox.findFirst({ where: { provider: ML_INBOX_PROVIDER, status: { not: "ignored" } }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    db.webhookInbox.count({ where: { provider: ML_INBOX_PROVIDER, status: "received", receivedAt: { lt: new Date(now.getTime() - 30 * 60_000) } } }),
  ]);
  return { enabled: enabled(), today, lastAt: last?.receivedAt ?? null, delayed: pending };
}


/** r228 M-4 (e): apaga as linhas do ML já RESOLVIDAS com mais de 14 dias (a tabela não cresce sem fim — R-47). Só do ML; nunca as do Mercado Pago. */
export async function purgeMercadoLivreInbox(now = new Date()): Promise<{ deleted: number }> {
  const cutoff = new Date(now.getTime() - ML_INBOX_RETENTION_DAYS * 86_400_000);
  const r = await db.webhookInbox.deleteMany({ where: { provider: ML_INBOX_PROVIDER, status: { in: ["processed", "ignored", "failed"] }, receivedAt: { lt: cutoff } } });
  return { deleted: r.count };
}
