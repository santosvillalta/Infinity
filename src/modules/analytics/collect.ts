/**
 * COLETA DE ANALYTICS — Etapa 23C.2. Único ponto que grava `analytics_events`.
 *
 * Confiança:
 *  - navegador → só NAVEGAÇÃO (product_view, cart_view, checkout_started, shipping_calculated,
 *    shipping_option_selected). Qualquer outro tipo vindo do navegador é descartado (e o banco também recusa).
 *  - servidor → add_to_cart / remove_from_cart (na action real), order_placed, payment_started e
 *    purchase_completed (na transição real do pedido para "pago"). Receita nunca vem de evento.
 * Qualidade: event_id único (replay), visualização repetida do mesmo produto na mesma sessão em 30 min = 1,
 *  limite por sessão+IP, bots marcados e excluídos das métricas.
 * Privacidade: sem IP, sem User-Agent bruto, sem query string, sem dado pessoal; sessão pseudônima de 30 min;
 *  Sec-GPC/DNT respeitados; chave `analytics.enabled`. Falhas nunca propagam para a loja.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { createRateLimiter } from "@/lib/rate-limit";
import { getSetting } from "@/modules/settings/settings.service";
import { issueByCode } from "@config/maintenance";
import { SUPPORT_CATEGORY_CODES } from "@config/support";
import { ingestSearchEvent } from "@/modules/search/search-events";
import { statsChoiceFromCookieHeader } from "./stats-choice";

export const BROWSER_TYPES = ["product_view", "cart_view", "checkout_started", "shipping_calculated", "shipping_option_selected",
  // 24A.4 — manutenção guiada: só códigos categóricos (sintoma, grupo, etapa, nº de fotos). Nunca PII/texto/arquivo.
  "maintenance_view", "maintenance_issue_selected", "maintenance_form_started", "maintenance_media_added",
  // 24B.2.5 — busca: só com RECIBO do servidor (modules/search/search-events.ts); zero-result e reformulação são derivados lá
  "search_submitted", "search_result_clicked", "search_suggestion_clicked",
  // 24B.3 — pós-compra: só o CÓDIGO do tópico / o fato de ter aberto o rastreio. Nunca nº do pedido, texto ou contato.
  "support_topic_selected", "tracking_opened"] as const;
export const SERVER_TYPES = ["add_to_cart", "remove_from_cart", "order_placed", "payment_started", "purchase_completed", "maintenance_request_submitted",
  // conta do cliente (24B.2): só servidor, categóricos — nunca e-mail, nome, código ou id de pedido/cliente
  "account_login_started", "account_login_completed", "account_created", "account_dashboard_view", "customer_orders_view", "customer_order_opened",
  // 24B.3 — pós-venda: tipo/motivo (códigos) e tipo de documento; nunca texto do cliente, nº do pedido ou dados pessoais
  "after_sales_submitted", "document_downloaded",
  // Etapa 25 — pós-venda operacional (funil solicitação → devolução → recebimento → inspeção → estorno) e rastreio.
  // Só códigos/contagens: nunca texto do cliente, nome de arquivo, código de rastreio, valor por cliente ou contato.
  "after_sales_attachment_added", "cancellation_executed", "return_authorized", "return_label_downloaded", "return_received",
  "return_inspected", "refund_requested", "refund_completed", "tracking_synced",
  // Etapa 26 — atendimento: só categoria/origem/autor/contagem. Nunca texto, e-mail, nome, arquivo ou nº do atendimento/pedido.
  "support_case_created", "support_reply_sent", "support_case_resolved", "support_case_reopened"] as const;
export type BrowserType = (typeof BROWSER_TYPES)[number];
export type ServerType = (typeof SERVER_TYPES)[number];

export const SESSION_COOKIE = "infinity_sid";
export const SESSION_TTL_SECONDS = 30 * 60;
const VIEW_DEDUP_MS = 30 * 60 * 1000;

// ------------------------------------------------------------------ classificação (sem guardar o dado bruto)
const BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|curl|wget|python-requests|axios|node-fetch|go-http|java\//i;
export const isBotUA = (ua: string | null | undefined) => !ua || BOT_UA.test(ua);
export function deviceOf(ua: string | null | undefined): "mobile" | "tablet" | "desktop" | "unknown" {
  if (!ua) return "unknown";
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) return "tablet";
  if (/mobi|iphone|android/i.test(ua)) return "mobile";
  if (/windows|macintosh|linux|cros/i.test(ua)) return "desktop";
  return "unknown";
}
const SEARCH = /(^|\.)(google|bing|yahoo|duckduckgo|ecosia|yandex|baidu)\./i;
const SOCIAL = /(^|\.)(facebook|instagram|t\.co|twitter|x\.com|linkedin|tiktok|youtube|pinterest|whatsapp|wa\.me|lnkd\.in)/i;
/** Origem por CATEGORIA a partir do host do referrer; o host em si não é guardado. */
export function sourceOf(referrerHost: string | null | undefined, siteHost: string | null | undefined): "direct" | "search" | "social" | "referral" | "internal" | "unknown" {
  const h = (referrerHost ?? "").toLowerCase().replace(/^www\./, "");
  if (!h) return "direct";
  if (!/^[a-z0-9.-]{1,253}$/.test(h)) return "unknown";
  const site = (siteHost ?? "").toLowerCase().replace(/^www\./, "");
  if (site && (h === site || h.endsWith(`.${site}`) || h === "localhost")) return "internal";
  if (SEARCH.test(h)) return "search";
  if (SOCIAL.test(h)) return "social";
  return "referral";
}

// ------------------------------------------------------------------ contexto da requisição
export type RequestContext = { sessionId: string | null; userAgent: string | null; optOut: boolean; ip: string | null; siteHost: string | null };
/** Recusa do próprio navegador (Sec-GPC / DNT). */
export const optedOutByBrowser = (h: { get(n: string): string | null }) => h.get("sec-gpc") === "1" || h.get("dnt") === "1";
/**
 * Recusa por qualquer caminho: o navegador (Sec-GPC / DNT) OU o botão "Recusar estatística" da loja (cookie `infinity_stats=off`,
 * LGPD parte 1 — R-08 §12). É a MESMA chave de sempre: quem recusa não gera evento de navegação nem sessão de estatística.
 */
export const optedOut = (h: { get(n: string): string | null }) => optedOutByBrowser(h) || statsChoiceFromCookieHeader(h.get("cookie")) === "off";

let enabledCache: { v: boolean; at: number } | null = null;
export async function analyticsEnabled() {
  if (enabledCache && Date.now() - enabledCache.at < 60_000) return enabledCache.v;
  const v = (await getSetting<boolean>("analytics.enabled", true).catch(() => true)) !== false;
  enabledCache = { v, at: Date.now() };
  return v;
}
export function resetAnalyticsCacheForTests() { enabledCache = null; }

// limite por sessão+IP (o IP só é usado na chave em memória, nunca gravado)
// (o mapa de janelas é compartilhado entre limitadores: as chaves levam o prefixo "analytics:")
export const ANALYTICS_RATE = { max: 120, windowMs: 10 * 60_000 };
const limiter = createRateLimiter(ANALYTICS_RATE);
const limitKey = (sessionId: string, ip: string | null) => `analytics:${sessionId}|${ip ?? "?"}`;
export function resetAnalyticsLimiterForTests(sessionId: string, ip: string | null) { limiter.reset(limitKey(sessionId, ip)); }

// ------------------------------------------------------------------ navegador
const uuid = z.string().uuid();
const browserSchema = z.object({
  type: z.enum(BROWSER_TYPES),
  eventId: uuid,
  productId: uuid.optional(),
  offerId: uuid.optional(),
  referrerHost: z.string().max(253).optional(),
  // metadado allowlisted: só o código do serviço de frete escolhido (ex.: "internal_table:table")
  shippingOption: z.string().regex(/^[a-z_]{1,30}:[a-z0-9_]{1,30}$/).optional(),
  optionsCount: z.number().int().min(0).max(50).optional(),
  // manutenção: códigos da taxonomia (validados contra config/maintenance.ts abaixo), etapa e contagem de fotos
  issueCode: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/).optional(),
  groupCode: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/).optional(),
  step: z.number().int().min(1).max(4).optional(),
  mediaCount: z.number().int().min(0).max(10).optional(),
  // busca: id do recibo emitido pelo servidor, posição clicada, tipo de sugestão e slug de categoria sugerida
  searchId: uuid.optional(),
  rank: z.number().int().min(1).max(500).optional(),
  suggestionKind: z.enum(["product", "category", "term"]).optional(),
  categorySlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60).optional(),
  // pós-compra: código do tópico de ajuda (lista fechada em config/after-sales.ts)
  topic: z.enum(SUPPORT_CATEGORY_CODES).optional(),   // fonte única: config/support.ts
}).strict();

/** Metadado dos eventos de manutenção — montado AQUI a partir de códigos conhecidos; qualquer outra coisa é inválida. */
function maintenanceMeta(e: z.infer<typeof browserSchema>): Record<string, string | number> | null | undefined {
  if (e.type === "maintenance_view") return undefined;
  if (e.type === "maintenance_issue_selected") {
    const issue = e.issueCode ? issueByCode(e.issueCode) : null;
    return issue ? { issue: issue.code, group: issue.group } : null;
  }
  if (e.type === "maintenance_form_started") return e.step != null ? { step: e.step } : null;
  if (e.type === "maintenance_media_added") return e.mediaCount != null ? { count: e.mediaCount } : null;
  return undefined;
}

export type IngestResult = { accepted: boolean; reason?: "disabled" | "opt_out" | "invalid" | "rate_limited" | "duplicate" | "bot" | "error" };

/** Recebe um evento do navegador. Nunca lança: a loja não pode quebrar por causa de analytics. */
export async function ingestBrowserEvent(ctx: RequestContext, raw: unknown, cartProducts?: { productId: string; offerId: string; quantity: number }[]): Promise<IngestResult> {
  try {
    if (!(await analyticsEnabled())) return { accepted: false, reason: "disabled" };
    if (ctx.optOut) return { accepted: false, reason: "opt_out" };
    const p = browserSchema.safeParse(raw);
    if (!p.success || !ctx.sessionId) return { accepted: false, reason: "invalid" };
    const e = p.data;
    if (!limiter.hit(limitKey(ctx.sessionId, ctx.ip)).allowed) return { accepted: false, reason: "rate_limited" };
    const bot = isBotUA(ctx.userAgent);
    const base = { origin: "browser", sessionId: ctx.sessionId, channel: "site", device: deviceOf(ctx.userAgent), source: sourceOf(e.referrerHost, ctx.siteHost), isBot: bot, occurredAt: new Date() };

    if (e.type === "product_view") {
      if (!e.productId) return { accepted: false, reason: "invalid" };
      const p2 = await db.product.findFirst({ where: { id: e.productId, status: "active", deletedAt: null }, select: { id: true } });
      if (!p2) return { accepted: false, reason: "invalid" };                   // só produto publicado existe para o público
      const recente = await db.analyticsEvent.findFirst({ where: { type: "product_view", sessionId: ctx.sessionId, productId: e.productId, occurredAt: { gte: new Date(Date.now() - VIEW_DEDUP_MS) } }, select: { id: true } });
      if (recente) return { accepted: false, reason: "duplicate" };             // refresh repetido não vira "mais pessoas"
      const offerOk = e.offerId ? !!(await db.productOffer.findFirst({ where: { id: e.offerId, productId: e.productId }, select: { id: true } })) : false;
      const r = await db.analyticsEvent.createMany({ data: [{ ...base, eventId: e.eventId, type: e.type, productId: e.productId, offerId: offerOk ? e.offerId : null }], skipDuplicates: true });
      return r.count ? { accepted: !bot, reason: bot ? "bot" : undefined } : { accepted: false, reason: "duplicate" };
    }
    if (e.type === "checkout_started" && cartProducts && cartProducts.length) {
      // o CONTEÚDO vem do carrinho lido no servidor, não do navegador: uma linha por produto
      const r = await db.analyticsEvent.createMany({ skipDuplicates: true,
        data: cartProducts.slice(0, 50).map((c) => ({ ...base, eventId: `${e.eventId}:${c.productId}`, type: e.type, productId: c.productId, offerId: c.offerId, quantity: c.quantity })) });
      return r.count ? { accepted: !bot, reason: bot ? "bot" : undefined } : { accepted: false, reason: "duplicate" };
    }
    if (e.type === "search_submitted" || e.type === "search_result_clicked" || e.type === "search_suggestion_clicked") {
      const r = await ingestSearchEvent(base, { type: e.type, eventId: e.eventId, searchId: e.searchId, productId: e.productId, rank: e.rank, suggestionKind: e.suggestionKind, categorySlug: e.categorySlug });
      return r === "accepted" ? { accepted: !bot, reason: bot ? "bot" : undefined } : { accepted: false, reason: r };
    }
    if (e.type === "support_topic_selected" || e.type === "tracking_opened") {
      if (e.type === "support_topic_selected" && !e.topic) return { accepted: false, reason: "invalid" };
      const r = await db.analyticsEvent.createMany({ data: [{ ...base, eventId: e.eventId, type: e.type, ...(e.topic ? { meta: { topic: e.topic } } : {}) }], skipDuplicates: true });
      return r.count ? { accepted: !bot, reason: bot ? "bot" : undefined } : { accepted: false, reason: "duplicate" };
    }
    if (e.type.startsWith("maintenance_")) {
      const m = maintenanceMeta(e);
      if (m === null) return { accepted: false, reason: "invalid" };
      const r = await db.analyticsEvent.createMany({ data: [{ ...base, eventId: e.eventId, type: e.type, ...(m ? { meta: m } : {}) }], skipDuplicates: true });
      return r.count ? { accepted: !bot, reason: bot ? "bot" : undefined } : { accepted: false, reason: "duplicate" };
    }
    const meta = e.type === "shipping_option_selected" && e.shippingOption ? { option: e.shippingOption } : e.type === "shipping_calculated" && e.optionsCount != null ? { options: e.optionsCount } : undefined;
    const r = await db.analyticsEvent.createMany({ data: [{ ...base, eventId: e.eventId, type: e.type, ...(meta ? { meta } : {}) }], skipDuplicates: true });
    return r.count ? { accepted: !bot, reason: bot ? "bot" : undefined } : { accepted: false, reason: "duplicate" };
  } catch (err) {
    console.error("[analytics] ingest", (err as Error).name);          // sem payload no log
    return { accepted: false, reason: "error" };
  }
}

// ------------------------------------------------------------------ servidor
export type ServerEvent = { type: ServerType; eventId?: string; productId?: string | null; offerId?: string | null; orderId?: string | null; quantity?: number | null;
  /** só categórico (ex.: grupos de sintoma, contagens) — nunca PII, texto livre ou id de orçamento */
  meta?: Record<string, string | number | string[]> };

/** Evento gravado pelo servidor, no ponto em que a ação real aconteceu. Nunca lança. */
export async function recordServerEvent(ctx: Partial<RequestContext>, ev: ServerEvent) {
  try {
    if (!(await analyticsEnabled()) || ctx.optOut) return;
    await db.analyticsEvent.createMany({ skipDuplicates: true, data: [{
      eventId: ev.eventId ?? randomUUID(), type: ev.type, origin: "server", sessionId: ctx.sessionId ?? null,
      productId: ev.productId ?? null, offerId: ev.offerId ?? null, orderId: ev.orderId ?? null, quantity: ev.quantity ?? null,
      channel: "site", device: deviceOf(ctx.userAgent), source: "unknown", isBot: ctx.userAgent ? isBotUA(ctx.userAgent) : false,
      // 26A.7: relógio da APLICAÇÃO (como os eventos do navegador e o corte dos períodos); o default now() do banco
      // podia ficar alguns ms à frente e o evento recém-gravado caía fora do período "hoje"
      occurredAt: new Date(),
      ...(ev.meta ? { meta: ev.meta } : {}),
    }] });
  } catch (err) { console.error("[analytics] server", (err as Error).name); }
}

/** Um evento por item do pedido (checkout concluído / pagamento iniciado). Idempotente por (tipo, pedido, item). */
export async function recordOrderEvents(ctx: Partial<RequestContext>, type: "order_placed" | "payment_started", orderId: string) {
  try {
    if (!(await analyticsEnabled()) || ctx.optOut) return;
    const items = await db.orderItem.findMany({ where: { orderId }, select: { id: true, productId: true, offerId: true, quantity: true } });
    // a sessão do pagamento é a mesma do pedido (o cliente pode pagar noutro dispositivo)
    const sessionId = type === "payment_started"
      ? (await db.analyticsEvent.findFirst({ where: { orderId, type: "order_placed" }, select: { sessionId: true } }))?.sessionId ?? ctx.sessionId ?? null
      : ctx.sessionId ?? null;
    const occurredAt = new Date();                                        // relógio da aplicação (ver recordServerEvent)
    await db.analyticsEvent.createMany({ skipDuplicates: true, data: items.map((i) => ({
      eventId: `${type}:${orderId}:${i.id}`, type, origin: "server", sessionId, productId: i.productId, offerId: i.offerId, orderId, quantity: i.quantity,
      channel: "site", device: deviceOf(ctx.userAgent), source: "unknown", isBot: false, occurredAt })) });
  } catch (err) { console.error("[analytics] order", (err as Error).name); }
}

/**
 * Compra confirmada — chamada SÓ pela reconciliação de pagamento, depois que o pedido virou "pago".
 * Herda a sessão do `order_placed` (se houve rastreio); idempotente por (pedido, item).
 */
export async function recordPurchase(orderId: string) {
  try {
    if (!(await analyticsEnabled())) return;
    const o = await db.order.findUnique({ where: { id: orderId }, select: { status: true, paidAt: true, channel: { select: { code: true } }, items: { select: { id: true, productId: true, offerId: true, quantity: true } } } });
    if (!o || o.channel.code !== "site" || !["paid", "preparing", "shipped", "delivered"].includes(o.status)) return;   // só pedido realmente pago
    const placed = await db.analyticsEvent.findFirst({ where: { orderId, type: "order_placed" }, select: { sessionId: true, device: true } });
    await db.analyticsEvent.createMany({ skipDuplicates: true, data: o.items.map((i) => ({
      eventId: `purchase_completed:${orderId}:${i.id}`, type: "purchase_completed", origin: "server", occurredAt: o.paidAt ?? new Date(),
      sessionId: placed?.sessionId ?? null, productId: i.productId, offerId: i.offerId, orderId, quantity: i.quantity, channel: "site",
      device: placed?.device ?? "unknown", source: "unknown", isBot: false })) });
  } catch (err) { console.error("[analytics] purchase", (err as Error).name); }
}

/** Retenção: apaga eventos com mais de 13 meses (job diário). */
export async function purgeOldEvents(now = new Date()) {
  const limite = new Date(now); limite.setMonth(limite.getMonth() - 13);
  return (await db.analyticsEvent.deleteMany({ where: { occurredAt: { lt: limite } } })).count;
}
