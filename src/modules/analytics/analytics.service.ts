/**
 * MÉTRICAS DE ANALYTICS — Etapa 23C.2. Só leitura; fontes:
 *  - comportamento do SITE: `analytics_events` (bots excluídos);
 *  - dinheiro de TODOS os canais: `v_sale_lines_profit` (a mesma view do Financeiro e da 23C.1).
 * Funil ESTRITO por sessão: uma sessão só conta na etapa N se também passou pela etapa N-1
 * (no mesmo produto, quando filtrado) — as taxas nunca passam de 100%.
 * Vocabulário: "sessões" (estimativa de visitas), "visualizações" (eventos), "unidades", "pedidos". Nunca "pessoas".
 * Amostra pequena (< MIN_SAMPLE sessões na etapa de base) → taxa exibida com aviso e fora dos rankings por taxa.
 * Período ≤ 366 dias, filtros por allowlist, listas paginadas com teto. Permissões por dado.
 */
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { productRevenueSql } from "@/modules/finance/product-revenue";
import { NotFoundError } from "@/lib/errors";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { periodInput, resolveRange, previousRange, type Range } from "@/modules/insights/insights.service";
import { brand } from "@config/brand-text";

export const MIN_SAMPLE = 30;
export const COMPARE_PAGE = 50;
export const FUNNEL_STEPS = [
  { key: "view", type: "product_view", label: "Visualizou produto" },
  { key: "cart", type: "add_to_cart", label: "Adicionou ao carrinho" },
  { key: "checkout", type: "checkout_started", label: "Iniciou checkout" },
  { key: "payment", type: "payment_started", label: "Iniciou pagamento" },
  { key: "purchase", type: "purchase_completed", label: "Comprou" },
] as const;
export type StepKey = (typeof FUNNEL_STEPS)[number]["key"];

export const analyticsInput = periodInput.extend({
  categoria: z.string().uuid().optional().catch(undefined),
  dispositivo: z.enum(["mobile", "tablet", "desktop", "unknown"]).optional().catch(undefined),
  origem: z.enum(["direct", "search", "social", "referral", "internal", "unknown"]).optional().catch(undefined),
  ordem: z.enum(["visualizacoes", "carrinho", "vendidos", "conversao", "abandono", "receita", "lucro", "cobertura"]).catch("visualizacoes"),
});
export type AnalyticsInput = z.infer<typeof analyticsInput>;

export const DEVICE_LABEL: Record<string, string> = { mobile: "Celular", tablet: "Tablet", desktop: "Computador", unknown: "Não identificado" };
export const SOURCE_LABEL: Record<string, string> = { direct: "Direto", search: "Busca", social: "Redes sociais", referral: "Outros sites", internal: "Navegação interna", unknown: "Não identificada" };

const num = (v: unknown) => (v == null ? 0 : Number(v));
const rate = (a: number, b: number) => (b > 0 ? a / b : null);

/** Recorte de eventos (sempre site, sem bots). Dispositivo/origem definem a COORTE pela visualização. */
function eventScope(f: AnalyticsInput, r: Range) {
  const parts: Prisma.Sql[] = [Prisma.sql`e.occurred_at >= ${r.from} AND e.occurred_at <= ${r.to}`, Prisma.sql`NOT e.is_bot`, Prisma.sql`e.session_id IS NOT NULL`, Prisma.sql`e.channel = 'site'`];
  if (f.produto) parts.push(Prisma.sql`e.product_id = ${f.produto}::uuid`);
  if (f.categoria) parts.push(Prisma.sql`e.product_id IN (SELECT id FROM products WHERE category_id = ${f.categoria}::uuid)`);
  if (f.dispositivo || f.origem) {
    const coorte: Prisma.Sql[] = [Prisma.sql`v.type = 'product_view'`, Prisma.sql`NOT v.is_bot`, Prisma.sql`v.occurred_at >= ${r.from} AND v.occurred_at <= ${r.to}`];
    if (f.dispositivo) coorte.push(Prisma.sql`v.device = ${f.dispositivo}`);
    if (f.origem) coorte.push(Prisma.sql`v.source = ${f.origem}`);
    parts.push(Prisma.sql`e.session_id IN (SELECT v.session_id FROM analytics_events v WHERE ${Prisma.join(coorte, " AND ")})`);
  }
  return Prisma.join(parts, " AND ");
}

export type Funnel = {
  steps: { key: StepKey; label: string; sessions: number; rateFromPrevious: number | null; dropFromPrevious: number | null; lowSample: boolean }[];
  finalConversion: number | null; lowSample: boolean;
  views: number; unitsAddedToCart: number; unitsPurchased: number; ordersPurchased: number;
};

export async function funnelFor(f: AnalyticsInput, r: Range): Promise<Funnel> {
  const [row] = await db.$queryRaw<Record<string, bigint>[]>`
    WITH ev AS (SELECT e.session_id, e.type, e.quantity, e.order_id FROM analytics_events e WHERE ${eventScope(f, r)}),
    s AS (SELECT session_id, BOOL_OR(type = 'product_view') v, BOOL_OR(type = 'add_to_cart') a, BOOL_OR(type = 'checkout_started') c,
                 BOOL_OR(type = 'payment_started') p, BOOL_OR(type = 'purchase_completed') b FROM ev GROUP BY session_id)
    SELECT (SELECT COUNT(*) FROM s WHERE v) AS s_view,
           (SELECT COUNT(*) FROM s WHERE v AND a) AS s_cart,
           (SELECT COUNT(*) FROM s WHERE v AND a AND c) AS s_checkout,
           (SELECT COUNT(*) FROM s WHERE v AND a AND c AND p) AS s_payment,
           (SELECT COUNT(*) FROM s WHERE v AND a AND c AND p AND b) AS s_purchase,
           (SELECT COUNT(*) FROM ev WHERE type = 'product_view') AS views,
           (SELECT COALESCE(SUM(quantity), 0) FROM ev WHERE type = 'add_to_cart') AS units_cart,
           (SELECT COALESCE(SUM(quantity), 0) FROM ev WHERE type = 'purchase_completed') AS units_purchased,
           (SELECT COUNT(DISTINCT order_id) FROM ev WHERE type = 'purchase_completed') AS orders_purchased`;
  const counts = [num(row.s_view), num(row.s_cart), num(row.s_checkout), num(row.s_payment), num(row.s_purchase)];
  const steps = FUNNEL_STEPS.map((st, i) => {
    const prev = i === 0 ? null : counts[i - 1];
    const r1 = prev === null ? null : rate(counts[i], prev);
    return { key: st.key, label: st.label, sessions: counts[i], rateFromPrevious: r1, dropFromPrevious: r1 === null ? null : 1 - r1, lowSample: prev !== null && prev < MIN_SAMPLE };
  });
  return { steps, finalConversion: rate(counts[4], counts[0]), lowSample: counts[0] < MIN_SAMPLE,
    views: num(row.views), unitsAddedToCart: num(row.units_cart), unitsPurchased: num(row.units_purchased), ordersPurchased: num(row.orders_purchased) };
}

/** Funil de compra do site, com o período anterior de mesma duração e as compras que não passaram pelo rastreio. */
export async function getFunnel(user: SessionUser, raw: unknown) {
  requirePermission(user, "finance.read");
  const f = analyticsInput.parse(raw ?? {});
  const r = resolveRange(f); const pr = previousRange(r);
  const [current, previous] = await Promise.all([funnelFor(f, r), funnelFor(f, pr)]);
  // transparência: pedidos pagos do site no período que NÃO têm sessão rastreada (ex.: recusa de rastreio, outro dispositivo)
  const [untracked] = await db.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(DISTINCT e.order_id) AS n FROM analytics_events e
    WHERE e.type = 'purchase_completed' AND e.session_id IS NULL AND e.occurred_at >= ${r.from} AND e.occurred_at <= ${r.to}
      ${f.produto ? Prisma.sql`AND e.product_id = ${f.produto}::uuid` : Prisma.empty}`;
  return { filters: f, range: r, current, previous, untrackedPurchases: num(untracked.n) };
}

/** Detalhe de uma etapa do funil: de onde vêm as sessões (produto, dispositivo, origem, dia). Sem sessões individuais. */
export async function getStepBreakdown(user: SessionUser, stepRaw: string, raw: unknown) {
  requirePermission(user, "finance.read");
  const step = FUNNEL_STEPS.find((s) => s.key === z.enum(["view", "cart", "checkout", "payment", "purchase"]).parse(stepRaw))!;
  const f = analyticsInput.parse(raw ?? {});
  const r = resolveRange(f);
  const scope = eventScope(f, r);
  const [byProduct, byDevice, bySource, byDay] = await Promise.all([
    db.$queryRaw<{ product_id: string; name: string; sku: string; sessions: bigint; events: bigint }[]>`
      SELECT e.product_id, p.name, p.sku, COUNT(DISTINCT e.session_id) AS sessions, COUNT(*) AS events
      FROM analytics_events e JOIN products p ON p.id = e.product_id
      WHERE ${scope} AND e.type = ${step.type} GROUP BY e.product_id, p.name, p.sku ORDER BY sessions DESC, p.name LIMIT ${COMPARE_PAGE}`,
    db.$queryRaw<{ k: string; sessions: bigint }[]>`SELECT e.device AS k, COUNT(DISTINCT e.session_id) AS sessions FROM analytics_events e WHERE ${scope} AND e.type = ${step.type} GROUP BY e.device ORDER BY sessions DESC`,
    db.$queryRaw<{ k: string; sessions: bigint }[]>`
      SELECT v.source AS k, COUNT(DISTINCT e.session_id) AS sessions FROM analytics_events e
      JOIN LATERAL (SELECT source FROM analytics_events x WHERE x.session_id = e.session_id AND x.type = 'product_view' ORDER BY x.occurred_at LIMIT 1) v ON TRUE
      WHERE ${scope} AND e.type = ${step.type} GROUP BY v.source ORDER BY sessions DESC`,
    db.$queryRaw<{ d: Date; sessions: bigint }[]>`
      SELECT date_trunc('day', e.occurred_at AT TIME ZONE 'America/Sao_Paulo') AS d, COUNT(DISTINCT e.session_id) AS sessions
      FROM analytics_events e WHERE ${scope} AND e.type = ${step.type} GROUP BY 1 ORDER BY 1`,
  ]);
  const [tot] = await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(DISTINCT e.session_id) AS n FROM analytics_events e WHERE ${scope} AND e.type = ${step.type}`;
  return { step, filters: f, range: r, totalSessions: num(tot.n),
    byProduct: byProduct.map((x) => ({ productId: x.product_id, name: x.name, sku: x.sku, sessions: num(x.sessions), events: num(x.events) })),
    byDevice: byDevice.map((x) => ({ key: x.k, label: DEVICE_LABEL[x.k] ?? "Não identificado", sessions: num(x.sessions) })),
    bySource: bySource.map((x) => ({ key: x.k, label: SOURCE_LABEL[x.k] ?? "Não identificada", sessions: num(x.sessions) })),
    byDay: byDay.map((x) => ({ day: x.d, sessions: num(x.sessions) })) };
}

// ------------------------------------------------------------------ dinheiro por produto (mesma view do Financeiro)
/**
 * Por PRODUTO vale a receita dos ITENS (itens − desconto − estorno da linha), sem o frete cobrado, e o lucro não desconta o frete
 * pago: o frete é do pedido, não do produto (revisão do PR #77, A2 — com o frete dentro, o preço por unidade e a margem mudavam com
 * o frete, e quem recomenda — alerta site × Mercado Livre, promoção, sugestões, IA — dava conselho errado). O frete fica no
 * resultado do pedido e do canal (Financeiro, Visão Geral, `moneyByChannel`).
 */
export async function moneyByProduct(r: Range, productIds?: string[] | null, canal?: string) {
  const rows = await db.$queryRaw<{ product_id: string; units: bigint; base_units: bigint; orders: bigint; revenue: bigint; cost: bigint | null; missing: bigint; fees: bigint; tax: bigint; estimated: boolean }[]>`
    SELECT product_id, SUM(quantity) AS units, SUM(base_units) AS base_units, COUNT(DISTINCT order_ref) AS orders,
           SUM(${productRevenueSql()}) AS revenue, SUM(cost_cents) AS cost,
           COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing, SUM(channel_fee_cents + gateway_fee_cents) AS fees, SUM(tax_cents) AS tax,
           BOOL_OR(EXISTS (SELECT 1 FROM channel_order_items x WHERE x.channel_order_id = l.order_ref AND x.product_id = l.product_id AND x.cost_estimated)) AS estimated
    FROM v_sale_lines_profit l WHERE ordered_at >= ${r.from} AND ordered_at <= ${r.to}
      ${canal && canal !== "all" ? Prisma.sql`AND channel_code = ${canal}` : Prisma.empty}
      ${productIds ? Prisma.sql`AND product_id = ANY(${productIds}::uuid[])` : Prisma.empty}
    GROUP BY product_id`;
  return new Map(rows.map((x) => {
    const revenue = num(x.revenue); const cost = num(x.missing) > 0 || x.cost === null ? null : num(x.cost);
    const profit = cost === null ? null : revenue - cost - num(x.fees) - num(x.tax);
    return [x.product_id, { units: num(x.units), baseUnits: num(x.base_units), orders: num(x.orders), revenueCents: revenue, costCents: cost, profitCents: profit, marginRatio: profit === null || revenue <= 0 ? null : profit / revenue, costEstimated: !!x.estimated }];
  }));
}

/** Desempenho de UM produto: funil do produto, vendas (todos os canais), estoque e comparação com o período anterior. */
export async function getProductAnalytics(user: SessionUser, productId: string, raw: unknown) {
  requirePermission(user, "products.read");
  const id = z.string().uuid().parse(productId);
  const p = await db.product.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true, sku: true, stockOnHandCached: true, stockReservedCached: true } });
  if (!p) throw new NotFoundError("Produto");
  const f = analyticsInput.parse({ ...(raw as object ?? {}), produto: id });
  const r = resolveRange(f); const pr = previousRange(r);
  // lucro/margem são resultado financeiro: exigem ver o faturamento (finance.read) E o custo (costs.read)
  const canFin = hasPermission(user, "finance.read"); const canCost = canFin && hasPermission(user, "costs.read");
  const [cur, prev, mCur, mPrev] = await Promise.all([funnelFor(f, r), funnelFor(f, pr), moneyByProduct(r, [id]), moneyByProduct(pr, [id])]);
  const money = (m: Map<string, Awaited<ReturnType<typeof moneyByProduct>> extends Map<string, infer V> ? V : never>) => {
    const v = m.get(id);
    if (!v) return { units: 0, orders: 0, revenueCents: canFin ? 0 : null, costCents: null, profitCents: null, marginRatio: null, costEstimated: false };
    return { units: v.units, orders: v.orders, revenueCents: canFin ? v.revenueCents : null,
      costCents: canCost ? v.costCents : null, profitCents: canCost ? v.profitCents : null, marginRatio: canCost ? v.marginRatio : null, costEstimated: canCost && v.costEstimated };
  };
  return { product: { id: p.id, name: p.name, sku: p.sku }, filters: f, range: r,
    stock: { onHand: p.stockOnHandCached, reserved: p.stockReservedCached, available: p.stockOnHandCached - p.stockReservedCached },
    current: { funnel: cur, sales: money(mCur) }, previous: { funnel: prev, sales: money(mPrev) }, visibility: { canFin, canCost } };
}

/** Comparação entre produtos: volume SEMPRE ao lado das taxas; ranking por taxa ignora amostra pequena. */
/**
 * Indicadores por produto num período (comportamento do site + dinheiro da view do Financeiro + estoque).
 * Base compartilhada da comparação de produtos (23C.2) e do motor de insights (23D.1) — uma única fonte.
 */
export async function productStats(f: AnalyticsInput, r: Range, canCost: boolean) {
  const behav = await db.$queryRaw<Record<string, unknown>[]>`
    WITH ev AS (SELECT e.product_id, e.session_id, e.type FROM analytics_events e WHERE ${eventScope({ ...f, produto: undefined }, r)} AND e.product_id IS NOT NULL),
    s AS (SELECT product_id, session_id, BOOL_OR(type = 'product_view') v, BOOL_OR(type = 'add_to_cart') a, BOOL_OR(type = 'checkout_started') c,
                 BOOL_OR(type = 'payment_started') p, BOOL_OR(type = 'purchase_completed') b FROM ev GROUP BY product_id, session_id)
    SELECT product_id, COUNT(*) FILTER (WHERE v) AS s_view, COUNT(*) FILTER (WHERE v AND a) AS s_cart, COUNT(*) FILTER (WHERE v AND a AND c) AS s_checkout,
           COUNT(*) FILTER (WHERE v AND a AND c AND p AND b) AS s_purchase,
           (SELECT COUNT(*) FROM ev x WHERE x.product_id = s.product_id AND x.type = 'product_view') AS views
    FROM s GROUP BY product_id`;
  const money = await moneyByProduct(r, null, f.canal);
  const ids = [...new Set([...behav.map((b) => String(b.product_id)), ...money.keys()])];
  const products = await db.product.findMany({ where: { id: { in: ids }, deletedAt: null, ...(f.categoria ? { categoryId: f.categoria } : {}) },
    select: { id: true, name: true, sku: true, status: true, createdAt: true, stockOnHandCached: true, stockReservedCached: true } });
  const bmap = new Map(behav.map((b) => [String(b.product_id), b]));
  const rows = products.map((p) => {
    const b = bmap.get(p.id); const m = money.get(p.id);
    const sView = num(b?.s_view), sCart = num(b?.s_cart), sCheckout = num(b?.s_checkout), sPurchase = num(b?.s_purchase);
    const available = p.stockOnHandCached - p.stockReservedCached;
    const unitsPerDay = m && m.units > 0 ? m.units / Math.max(1, r.days) : null;
    return { productId: p.id, name: p.name, sku: p.sku, status: p.status, createdAt: p.createdAt,
      views: num(b?.views), viewSessions: sView, cartSessions: sCart, checkoutSessions: sCheckout, purchaseSessions: sPurchase,
      cartRate: rate(sCart, sView), conversion: rate(sPurchase, sView), abandonment: sCart > 0 ? 1 - (rate(sPurchase, sCart) ?? 0) : null,
      lowSample: sView < MIN_SAMPLE,
      unitsSold: m?.units ?? 0, orders: m?.orders ?? 0, revenueCents: m?.revenueCents ?? 0,
      profitCents: canCost ? m?.profitCents ?? null : null, marginRatio: canCost ? m?.marginRatio ?? null : null, costEstimated: canCost && !!m?.costEstimated,
      available, daysOfCover: unitsPerDay ? Math.floor(available / unitsPerDay) : null };
  });
  return rows;
}
export type ProductStat = Awaited<ReturnType<typeof productStats>>[number];

export async function compareProducts(user: SessionUser, raw: unknown) {
  requirePermission(user, "finance.read");
  const f = analyticsInput.parse(raw ?? {});
  const r = resolveRange(f);
  const canCost = hasPermission(user, "costs.read");
  const rows = await productStats(f, r, canCost);
  const byRate = (k: "conversion" | "abandonment") => (a: (typeof rows)[number], b: (typeof rows)[number]) =>
    Number(a.lowSample) - Number(b.lowSample) || (b[k] ?? -1) - (a[k] ?? -1) || b.viewSessions - a.viewSessions;
  const sorters: Record<AnalyticsInput["ordem"], (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = {
    visualizacoes: (a, b) => b.viewSessions - a.viewSessions, carrinho: (a, b) => b.cartSessions - a.cartSessions,
    vendidos: (a, b) => b.unitsSold - a.unitsSold, receita: (a, b) => b.revenueCents - a.revenueCents,
    lucro: (a, b) => (b.profitCents ?? -Infinity) - (a.profitCents ?? -Infinity),
    conversao: byRate("conversion"), abandono: byRate("abandonment"),
    cobertura: (a, b) => (a.daysOfCover ?? Infinity) - (b.daysOfCover ?? Infinity),
  };
  if (f.ordem === "lucro" && !canCost) requirePermission(user, "costs.read");
  rows.sort(sorters[f.ordem]);
  const start = (f.pagina - 1) * COMPARE_PAGE;
  return { filters: f, range: r, total: rows.length, page: f.pagina, pageSize: COMPARE_PAGE, rows: rows.slice(start, start + COMPARE_PAGE), minSample: MIN_SAMPLE, showCost: canCost };
}

// ------------------------------------------------------------------ canais
export const CHANNELS = ["site", "mercado_livre"] as const;
export type ChannelCode = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<ChannelCode, string> = { site: `Site ${brand.name}`, mercado_livre: "Mercado Livre" };

type Money = { revenueCents: number; orders: number; units: number; avgTicketCents: number | null; feesCents: number; shippingCostCents: number; taxCents: number; costCents: number | null; profitCents: number | null; marginRatio: number | null; /** há venda com custo estimado nesta soma (r263 M-3) */ costEstimated: boolean };
async function moneyByChannel(r: Range): Promise<Record<ChannelCode, Money>> {
  const rows = await db.$queryRaw<{ channel_code: string; revenue: bigint; orders: bigint; units: bigint; fees: bigint; ship: bigint; tax: bigint; cost: bigint | null; missing: bigint; estimated: boolean }[]>`
    SELECT channel_code, SUM(revenue_cents) AS revenue, COUNT(DISTINCT order_ref) AS orders, SUM(quantity) AS units, SUM(channel_fee_cents + gateway_fee_cents) AS fees,
           SUM(shipping_cost_cents) AS ship, SUM(tax_cents) AS tax, SUM(cost_cents) AS cost, COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing,
           BOOL_OR(order_ref IN (SELECT channel_order_id FROM channel_order_items WHERE cost_estimated)) AS estimated
    FROM v_sale_lines_profit WHERE ordered_at >= ${r.from} AND ordered_at <= ${r.to} GROUP BY channel_code`;
  const empty = (): Money => ({ revenueCents: 0, orders: 0, units: 0, avgTicketCents: null, feesCents: 0, shippingCostCents: 0, taxCents: 0, costCents: 0, profitCents: 0, marginRatio: null, costEstimated: false });
  const out: Record<ChannelCode, Money> = { site: empty(), mercado_livre: empty() };
  for (const x of rows) {
    if (!CHANNELS.includes(x.channel_code as ChannelCode)) continue;
    const revenue = num(x.revenue), orders = num(x.orders);
    const cost = num(x.missing) > 0 || x.cost === null ? null : num(x.cost);
    const profit = cost === null ? null : revenue - cost - num(x.fees) - num(x.ship) - num(x.tax);
    out[x.channel_code as ChannelCode] = { revenueCents: revenue, orders, units: num(x.units), avgTicketCents: orders ? Math.round(revenue / orders) : null,
      feesCents: num(x.fees), shippingCostCents: num(x.ship), taxCents: num(x.tax), costCents: cost, profitCents: profit, marginRatio: profit === null || revenue <= 0 ? null : profit / revenue, costEstimated: !!x.estimated };
  }
  return out;
}
function sumMoney(a: Money, b: Money): Money {
  const revenue = a.revenueCents + b.revenueCents, orders = a.orders + b.orders;
  const cost = a.costCents === null || b.costCents === null ? null : a.costCents + b.costCents;
  const profit = a.profitCents === null || b.profitCents === null ? null : a.profitCents + b.profitCents;
  return { revenueCents: revenue, orders, units: a.units + b.units, avgTicketCents: orders ? Math.round(revenue / orders) : null, feesCents: a.feesCents + b.feesCents,
    shippingCostCents: a.shippingCostCents + b.shippingCostCents, taxCents: a.taxCents + b.taxCents, costCents: cost, profitCents: profit, marginRatio: profit === null || revenue <= 0 ? null : profit / revenue, costEstimated: a.costEstimated || b.costEstimated };
}
const hideCost = (m: Money): Money => ({ ...m, costCents: null, profitCents: null, marginRatio: null, costEstimated: false });

/** Consolidado × canais. TOTAL = soma exata dos canais (mesma consulta). */
export async function getChannelsOverview(user: SessionUser, raw: unknown) {
  requirePermission(user, "finance.read");
  const f = analyticsInput.parse(raw ?? {});
  const r = resolveRange(f); const pr = previousRange(r);
  const canCost = hasPermission(user, "costs.read");
  const [cur, prev] = await Promise.all([moneyByChannel(r), moneyByChannel(pr)]);
  const pack = (m: Record<ChannelCode, Money>) => {
    const total = sumMoney(m.site, m.mercado_livre);
    return canCost ? { total, site: m.site, mercado_livre: m.mercado_livre } : { total: hideCost(total), site: hideCost(m.site), mercado_livre: hideCost(m.mercado_livre) };
  };
  return { filters: f, range: r, current: pack(cur), previous: pack(prev), showCost: canCost };
}

/** O que a integração/importação do Mercado Livre NÃO fornece hoje (exibido como indisponível, nunca estimado). */
export const ML_UNAVAILABLE = ["Visualizações dos anúncios", "Conversão", "Perguntas", "Reputação", "Tráfego e origem", "Métricas de anúncio (cliques, impressões)"] as const;

/** Página de um canal. Site: dinheiro + comportamento. Mercado Livre: só o que a importação e os anúncios trazem. */
export async function getChannelDetail(user: SessionUser, channelRaw: string, raw: unknown) {
  requirePermission(user, "finance.read");
  const channel = z.enum(CHANNELS).parse(channelRaw);
  const f = analyticsInput.parse({ ...(raw as object ?? {}), canal: channel });
  const r = resolveRange(f); const pr = previousRange(r);
  const canCost = hasPermission(user, "costs.read");
  const [cur, prev] = await Promise.all([moneyByChannel(r), moneyByChannel(pr)]);
  const money = canCost ? cur[channel] : hideCost(cur[channel]);
  const moneyPrev = canCost ? prev[channel] : hideCost(prev[channel]);
  const top = [...(await moneyByProduct(r, null, channel)).entries()].sort((a, b) => b[1].revenueCents - a[1].revenueCents).slice(0, 10);
  const names = new Map((await db.product.findMany({ where: { id: { in: top.map(([id]) => id) } }, select: { id: true, name: true, sku: true } })).map((p) => [p.id, p]));
  const topProducts = top.map(([id, m]) => ({ productId: id, name: names.get(id)?.name ?? "—", sku: names.get(id)?.sku ?? "", units: m.units, revenueCents: m.revenueCents, profitCents: canCost ? m.profitCents : null, costEstimated: canCost && m.costEstimated }));

  if (channel === "site") {
    const funnel = await funnelFor(f, r);
    const [disc] = await db.$queryRaw<{ discount: bigint; shipping: bigint }[]>`
      SELECT COALESCE(SUM(o.discount_cents), 0) AS discount, COALESCE(SUM(o.shipping_cents), 0) AS shipping FROM orders o JOIN sales_channels c ON c.id = o.channel_id
      WHERE c.code = 'site' AND o.status IN ('paid','preparing','shipped','delivered') AND o.placed_at >= ${r.from} AND o.placed_at <= ${r.to}`;
    const scope = eventScope(f, r);
    const [devices, sources] = await Promise.all([
      db.$queryRaw<{ k: string; n: bigint }[]>`SELECT e.device AS k, COUNT(DISTINCT e.session_id) AS n FROM analytics_events e WHERE ${scope} AND e.type = 'product_view' GROUP BY 1 ORDER BY n DESC`,
      db.$queryRaw<{ k: string; n: bigint }[]>`SELECT e.source AS k, COUNT(DISTINCT e.session_id) AS n FROM analytics_events e WHERE ${scope} AND e.type = 'product_view' GROUP BY 1 ORDER BY n DESC`,
    ]);
    return { channel, label: CHANNEL_LABEL[channel], filters: f, range: r, money, moneyPrevious: moneyPrev, showCost: canCost, topProducts,
      site: { funnel, discountsCents: num(disc.discount), shippingChargedCents: num(disc.shipping),
        devices: devices.map((d) => ({ key: d.k, label: DEVICE_LABEL[d.k] ?? "Não identificado", sessions: num(d.n) })),
        sources: sources.map((s) => ({ key: s.k, label: SOURCE_LABEL[s.k] ?? "Não identificada", sessions: num(s.n) })) },
      unavailable: [] as string[] };
  }

  // Mercado Livre: anúncios (≠ produto ≠ oferta) e pedidos importados; nada de visitas/conversão
  const ml = await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } });
  const [listings, byStatus] = await Promise.all([
    db.marketplaceListing.groupBy({ by: ["externalStatus"], where: { channelId: ml.id }, _count: { _all: true } }),
    db.channelOrder.groupBy({ by: ["status"], where: { channelId: ml.id, orderedAt: { gte: r.from, lte: r.to } }, _count: { _all: true } }),
  ]);
  const [review] = await db.$queryRaw<{ total: bigint; linked: bigint; review: bigint; mismatch: bigint }[]>`
    SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE product_id IS NOT NULL) AS linked, COUNT(*) FILTER (WHERE needs_review) AS review, COUNT(*) FILTER (WHERE sku_mismatch) AS mismatch
    FROM marketplace_listings WHERE channel_id = ${ml.id}::uuid`;
  const LISTING: Record<string, string> = { active: "Ativo", paused: "Pausado", closed: "Encerrado", under_review: "Em revisão", inactive: "Inativo" };
  const ORDER: Record<string, string> = { paid: "Pago", cancelled: "Cancelado", refunded: "Estornado", pending: "Pendente", imported: "Importado", confirmed: "Confirmado" };
  return { channel, label: CHANNEL_LABEL[channel], filters: f, range: r, money, moneyPrevious: moneyPrev, showCost: canCost, topProducts,
    mercadoLivre: {
      listings: { total: num(review.total), linkedToProduct: num(review.linked), needsReview: num(review.review), skuMismatch: num(review.mismatch),
        byStatus: listings.map((l) => ({ label: LISTING[l.externalStatus ?? ""] ?? "Outro / não informado", count: l._count._all })) },
      ordersByStatus: byStatus.map((s) => ({ label: ORDER[String(s.status ?? "")] ?? "Outro / não informado", count: s._count._all })),
    },
    unavailable: [...ML_UNAVAILABLE] };
}
