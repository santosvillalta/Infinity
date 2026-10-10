/**
 * FINANCEIRO — Etapa 17.
 * Tudo vem das views unificadas já definidas (`v_sale_lines_profit`, `v_weekly_kpis`, `v_orders_summary`,
 * `v_products_without_cost`, `v_low_stock`) — site ∪ marketplace, sem cálculo paralelo.
 * Regras preservadas: lucro = receita − custo − tarifa de canal − taxa de gateway − frete − imposto;
 * custo ausente → custo/lucro/margem NULL (nunca zero); pedidos são distintos (não itens);
 * frete negativo do ML é somado como está; semana começa na segunda; centavos inteiros.
 * RBAC: `finance.read` para KPIs e relatórios; custo por produto também exige `costs.read`.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getTaxRatePercent } from "@/modules/settings/settings.service";
import { weekStart } from "@/lib/dates";

export type Money = number | null;
const n = (v: unknown): number => (v == null ? 0 : Number(v));
const nOrNull = (v: unknown): Money => (v == null ? null : Number(v));

export const periodSchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  channel: z.enum(["all", "site", "mercado_livre"]).default("all"),
});
export type Period = z.infer<typeof periodSchema>;

/** Intervalo padrão: últimos 30 dias (fim exclusivo no próximo instante). */
function range(p: Period) {
  const to = p.to ?? new Date();
  const from = p.from ?? new Date(to.getTime() - 30 * 86_400_000);
  return { from, to, channelFilter: p.channel === "all" ? Prisma.sql`TRUE` : Prisma.sql`channel_code = ${p.channel}` };
}

export type FinanceKpis = {
  from: Date; to: Date; channel: string;
  revenueCents: number; costCents: Money; channelFeeCents: number; gatewayFeeCents: number; shippingCostCents: number; taxCents: number;
  profitCents: Money; marginRatio: number | null;
  ordersCount: number; itemsCount: number; lineCount: number; avgTicketCents: Money;
  missingCostLines: number; taxRatePercent: number;
};

/**
 * KPIs do período. `cost`, `profit` e `margin` ficam NULL quando alguma linha está sem custo —
 * a contagem `missingCostLines` diz quantas, para o painel avisar em vez de mostrar número errado.
 */
export async function getKpis(user: SessionUser, raw: unknown): Promise<FinanceKpis> {
  requirePermission(user, "finance.read");
  const p = periodSchema.parse(raw ?? {});
  const { from, to, channelFilter } = range(p);
  const [row] = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT COUNT(DISTINCT order_ref) AS orders_count, COUNT(*) AS line_count, COALESCE(SUM(quantity),0) AS items_count,
           COALESCE(SUM(revenue_cents),0) AS revenue_cents, SUM(cost_cents) AS cost_cents,
           COALESCE(SUM(channel_fee_cents),0) AS channel_fee_cents, COALESCE(SUM(gateway_fee_cents),0) AS gateway_fee_cents,
           COALESCE(SUM(shipping_cost_cents),0) AS shipping_cost_cents, COALESCE(SUM(tax_cents),0) AS tax_cents,
           COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing_cost_lines
      FROM v_sale_lines_profit
     WHERE ordered_at >= ${from} AND ordered_at <= ${to} AND ${channelFilter}`;
  const revenue = n(row?.revenue_cents);
  const missing = n(row?.missing_cost_lines);
  const orders = n(row?.orders_count);
  const cost = missing > 0 ? null : n(row?.cost_cents);
  const fees = n(row?.channel_fee_cents) + n(row?.gateway_fee_cents);
  const shipping = n(row?.shipping_cost_cents);
  const tax = n(row?.tax_cents);
  const profit = cost === null ? null : Math.round(revenue - cost - fees - shipping - tax);
  return {
    from, to, channel: p.channel,
    revenueCents: revenue, costCents: cost, channelFeeCents: n(row?.channel_fee_cents), gatewayFeeCents: Math.round(n(row?.gateway_fee_cents)),
    shippingCostCents: Math.round(shipping), taxCents: tax,
    profitCents: profit, marginRatio: profit === null || revenue <= 0 ? null : profit / revenue,
    ordersCount: orders, itemsCount: n(row?.items_count), lineCount: n(row?.line_count),
    avgTicketCents: orders > 0 ? Math.round(revenue / orders) : null,
    missingCostLines: missing, taxRatePercent: await getTaxRatePercent(),
  };
}

/** Série diária ou semanal (semana sempre na segunda, fuso da loja). */
export async function getSeries(user: SessionUser, raw: unknown, granularity: "day" | "week" = "day") {
  requirePermission(user, "finance.read");
  const p = periodSchema.parse(raw ?? {});
  const { from, to, channelFilter } = range(p);
  const bucket = granularity === "week"
    ? Prisma.sql`week_start`
    : Prisma.sql`(ordered_at AT TIME ZONE 'America/Sao_Paulo')::date`;
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT ${bucket} AS bucket, COUNT(DISTINCT order_ref) AS orders_count,
           COALESCE(SUM(revenue_cents),0) AS revenue_cents, SUM(cost_cents) AS cost_cents,
           COALESCE(SUM(channel_fee_cents + gateway_fee_cents),0) AS fee_cents,
           COALESCE(SUM(shipping_cost_cents),0) AS shipping_cents, COALESCE(SUM(tax_cents),0) AS tax_cents,
           COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing_cost_lines
      FROM v_sale_lines_profit
     WHERE ordered_at >= ${from} AND ordered_at <= ${to} AND ${channelFilter}
     GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => {
    const revenue = n(r.revenue_cents);
    const missing = n(r.missing_cost_lines);
    const cost = missing > 0 ? null : n(r.cost_cents);
    const profit = cost === null ? null : Math.round(revenue - cost - n(r.fee_cents) - n(r.shipping_cents) - n(r.tax_cents));
    return { bucket: String(r.bucket instanceof Date ? r.bucket.toISOString().slice(0, 10) : r.bucket),
      ordersCount: n(r.orders_count), revenueCents: revenue, costCents: cost, feeCents: Math.round(n(r.fee_cents)),
      shippingCents: Math.round(n(r.shipping_cents)), taxCents: n(r.tax_cents), profitCents: profit,
      marginRatio: profit === null || revenue <= 0 ? null : profit / revenue, missingCostLines: missing };
  });
}

/** KPIs de uma semana específica (segunda-feira), do jeito que a planilha sempre olhou. */
export async function getWeekKpis(user: SessionUser, anyDateInWeek: Date, channel: "site" | "mercado_livre" | "all" = "all") {
  requirePermission(user, "finance.read");
  const monday = weekStart(anyDateInWeek);
  const filter = channel === "all" ? Prisma.sql`TRUE` : Prisma.sql`channel_code = ${channel}`;
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT channel_code, orders_count, line_count, items_count, revenue_cents, cost_cents, channel_fee_cents,
           gateway_fee_cents, shipping_cost_cents, tax_cents, profit_cents, margin_ratio, avg_ticket_cents, missing_cost_lines
      FROM v_weekly_kpis WHERE week_start = ${monday}::date AND ${filter} ORDER BY channel_code`;
  return { weekStart: monday, channels: rows.map((r) => ({
    channel: String(r.channel_code), ordersCount: n(r.orders_count), lineCount: n(r.line_count), itemsCount: n(r.items_count),
    revenueCents: n(r.revenue_cents), costCents: nOrNull(r.cost_cents), channelFeeCents: n(r.channel_fee_cents),
    gatewayFeeCents: Math.round(n(r.gateway_fee_cents)), shippingCostCents: Math.round(n(r.shipping_cost_cents)),
    taxCents: n(r.tax_cents), profitCents: nOrNull(r.profit_cents) === null ? null : Math.round(n(r.profit_cents)),
    marginRatio: nOrNull(r.margin_ratio), avgTicketCents: nOrNull(r.avg_ticket_cents) === null ? null : Math.round(n(r.avg_ticket_cents)),
    missingCostLines: n(r.missing_cost_lines),
  })) };
}

/** Comparação entre canais no período (o site e o Mercado Livre lado a lado). */
export async function getChannelComparison(user: SessionUser, raw: unknown) {
  requirePermission(user, "finance.read");
  const p = periodSchema.parse({ ...(raw as object), channel: "all" });
  const { from, to } = range(p);
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT channel_code, COUNT(DISTINCT order_ref) AS orders_count, COALESCE(SUM(revenue_cents),0) AS revenue_cents,
           SUM(cost_cents) AS cost_cents, COALESCE(SUM(channel_fee_cents + gateway_fee_cents),0) AS fee_cents,
           COALESCE(SUM(shipping_cost_cents),0) AS shipping_cents, COALESCE(SUM(tax_cents),0) AS tax_cents,
           COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing_cost_lines
      FROM v_sale_lines_profit WHERE ordered_at >= ${from} AND ordered_at <= ${to}
     GROUP BY 1 ORDER BY 2 DESC`;
  return rows.map((r) => {
    const revenue = n(r.revenue_cents); const missing = n(r.missing_cost_lines);
    const cost = missing > 0 ? null : n(r.cost_cents);
    const profit = cost === null ? null : Math.round(revenue - cost - n(r.fee_cents) - n(r.shipping_cents) - n(r.tax_cents));
    const orders = n(r.orders_count);
    return { channel: String(r.channel_code), ordersCount: orders, revenueCents: revenue, costCents: cost,
      feeCents: Math.round(n(r.fee_cents)), shippingCents: Math.round(n(r.shipping_cents)), taxCents: n(r.tax_cents),
      profitCents: profit, marginRatio: profit === null || revenue <= 0 ? null : profit / revenue,
      avgTicketCents: orders > 0 ? Math.round(revenue / orders) : null, missingCostLines: missing };
  });
}

/** Desempenho por produto: mais vendidos, melhores e piores margens. Custo exige `costs.read`. */
export async function getProductPerformance(user: SessionUser, raw: unknown, limit = 10) {
  requirePermission(user, "finance.read");
  const p = periodSchema.parse(raw ?? {});
  const { from, to, channelFilter } = range(p);
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT l.product_id, p.sku, p.name, COALESCE(SUM(l.quantity),0) AS items_count,
           COUNT(DISTINCT l.order_ref) AS orders_count, COALESCE(SUM(l.revenue_cents),0) AS revenue_cents,
           SUM(l.cost_cents) AS cost_cents, COALESCE(SUM(l.channel_fee_cents + l.gateway_fee_cents),0) AS fee_cents,
           COALESCE(SUM(l.shipping_cost_cents),0) AS shipping_cents, COALESCE(SUM(l.tax_cents),0) AS tax_cents,
           COUNT(*) FILTER (WHERE l.cost_cents IS NULL) AS missing_cost_lines
      FROM v_sale_lines_profit l JOIN products p ON p.id = l.product_id
     WHERE l.ordered_at >= ${from} AND l.ordered_at <= ${to} AND ${channelFilter}
     GROUP BY 1, 2, 3`;
  const canSeeCost = user.permissions.includes("costs.read");
  const items = rows.map((r) => {
    const revenue = n(r.revenue_cents); const missing = n(r.missing_cost_lines);
    const cost = missing > 0 ? null : n(r.cost_cents);
    const profit = cost === null ? null : Math.round(revenue - cost - n(r.fee_cents) - n(r.shipping_cents) - n(r.tax_cents));
    return { productId: String(r.product_id), sku: String(r.sku), name: String(r.name),
      itemsCount: n(r.items_count), ordersCount: n(r.orders_count), revenueCents: revenue,
      costCents: canSeeCost ? cost : null, profitCents: canSeeCost ? profit : null,
      marginRatio: profit === null || revenue <= 0 ? null : profit / revenue, missingCostLines: missing };
  });
  const withMargin = items.filter((i) => i.marginRatio !== null);
  return {
    topByRevenue: [...items].sort((a, b) => b.revenueCents - a.revenueCents).slice(0, limit),
    topByMargin: [...withMargin].sort((a, b) => b.marginRatio! - a.marginRatio!).slice(0, limit),
    worstByMargin: [...withMargin].sort((a, b) => a.marginRatio! - b.marginRatio!).slice(0, limit),
  };
}

/** Produtos ativos sem venda no período (oportunidade de revisão comercial). */
export async function getProductsWithoutSales(user: SessionUser, raw: unknown, limit = 50) {
  requirePermission(user, "finance.read");
  const p = periodSchema.parse(raw ?? {});
  const { from, to } = range(p);
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT p.id, p.sku, p.name FROM products p
     WHERE p.deleted_at IS NULL AND p.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM v_sale_lines l WHERE l.product_id = p.id AND l.ordered_at >= ${from} AND l.ordered_at <= ${to})
     ORDER BY p.sku LIMIT ${limit}`;
  return rows.map((r) => ({ productId: String(r.id), sku: String(r.sku), name: String(r.name) }));
}

/** Alertas operacionais do painel: sem custo, estoque baixo, pedidos parados. */
export async function getAlerts(user: SessionUser) {
  requirePermission(user, "orders.read");
  const canSeeCost = user.permissions.includes("costs.read") || user.permissions.includes("finance.read");
  const [semCusto, estoqueBaixo] = await Promise.all([
    canSeeCost ? db.$queryRaw<{ sku: string; name: string; kind: string }[]>`SELECT sku, name, kind::text FROM v_products_without_cost ORDER BY sku LIMIT 20` : Promise.resolve([]),
    db.$queryRaw<{ sku: string; name: string; available: number; stock_min: number }[]>`SELECT sku, name, available, stock_min FROM v_low_stock ORDER BY available LIMIT 20`,
  ]);
  const [awaitingPayment, toShip, quotesOpen] = await Promise.all([
    db.order.count({ where: { status: "awaiting_payment" } }),
    db.order.count({ where: { status: { in: ["paid", "preparing"] } } }),
    db.quote.count({ where: { status: { in: ["new_", "in_progress", "sent"] } } }),
  ]);
  return { productsWithoutCost: semCusto.map((r) => ({ sku: r.sku, name: r.name, kind: r.kind })),
    lowStock: estoqueBaixo.map((r) => ({ sku: r.sku, name: r.name, available: Number(r.available), stockMin: Number(r.stock_min) })),
    awaitingPayment, toShip, quotesOpen };
}

/**
 * Lacunas de custo (Infinity AI R1) — onde a margem NÃO pode ser avaliada. Só leitura.
 *  - produtos sem custo vigente (`v_products_without_cost`): exige `costs.read`;
 *  - no período, linhas vendidas sem custo e o faturamento delas: exige também `finance.read` (sem isso → null).
 * Custo ausente nunca vira zero: a resposta diz QUANTO das vendas fica sem margem calculável.
 */
export async function getCostCoverage(user: SessionUser, range: { from: Date; to: Date }, limit = 20) {
  requirePermission(user, "costs.read");
  const [products, [count]] = await Promise.all([
    db.$queryRaw<{ sku: string; name: string; kind: string; status: string }[]>`SELECT sku, name, kind::text AS kind, status::text AS status FROM v_products_without_cost ORDER BY sku LIMIT ${Math.max(0, Math.min(limit, 50))}`,
    db.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*) AS c FROM v_products_without_cost`,
  ]);
  let sales: { lines: number; linesWithoutCost: number; revenueCents: number; revenueWithoutCostCents: number; productsWithoutCostSold: number } | null = null;
  if (user.permissions.includes("finance.read")) {
    const [r] = await db.$queryRaw<Record<string, unknown>[]>`
      SELECT COUNT(*) AS lines, COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing,
             COALESCE(SUM(revenue_cents),0) AS revenue, COALESCE(SUM(revenue_cents) FILTER (WHERE cost_cents IS NULL),0) AS revenue_missing,
             COUNT(DISTINCT product_id) FILTER (WHERE cost_cents IS NULL) AS products_missing
        FROM v_sale_lines_profit WHERE ordered_at >= ${range.from} AND ordered_at <= ${range.to}`;
    sales = { lines: n(r?.lines), linesWithoutCost: n(r?.missing), revenueCents: n(r?.revenue), revenueWithoutCostCents: n(r?.revenue_missing), productsWithoutCostSold: n(r?.products_missing) };
  }
  return { productsWithoutCost: products, productsWithoutCostTotal: n(count?.c), sales };
}

/**
 * Ruptura × vendas (Infinity AI R1) — OBSERVAÇÃO, não causa. Produtos simples ativos com disponível ≤ 0 AGORA e as
 * unidades vendidas (unidades-base) no período atual × anterior. Limitação explícita: não há histórico diário de
 * disponibilidade, então não dá para medir quantos dias cada produto ficou sem estoque. Só leitura.
 */
export async function getStockoutVsSales(user: SessionUser, cur: { from: Date; to: Date }, prev: { from: Date; to: Date }, limit = 20) {
  requirePermission(user, "finance.read");
  requirePermission(user, "products.read");
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT p.sku, p.name, (p.stock_on_hand_cached - p.stock_reserved_cached) AS available,
           COALESCE((SELECT SUM(l.base_units) FROM v_sale_lines l WHERE l.product_id = p.id AND l.ordered_at >= ${cur.from} AND l.ordered_at <= ${cur.to}),0) AS units_cur,
           COALESCE((SELECT SUM(l.base_units) FROM v_sale_lines l WHERE l.product_id = p.id AND l.ordered_at >= ${prev.from} AND l.ordered_at <= ${prev.to}),0) AS units_prev
      FROM products p
     WHERE p.deleted_at IS NULL AND p.kind = 'simple' AND p.status = 'active' AND p.stock_on_hand_cached - p.stock_reserved_cached <= 0
     ORDER BY units_prev DESC, p.sku`;
  const items = rows.map((r) => ({ sku: String(r.sku), name: String(r.name), available: n(r.available), unitsCurrent: n(r.units_cur), unitsPrevious: n(r.units_prev) }));
  return { total: items.length, items: items.slice(0, Math.max(0, Math.min(limit, 50))),
    soldBeforeNotNow: items.filter((i) => i.unitsPrevious > 0 && i.unitsCurrent === 0).length,
    soldInBoth: items.filter((i) => i.unitsPrevious > 0 && i.unitsCurrent > 0).length };
}

/**
 * VENDAS BRUTAS × ESTORNOS (Infinity AI) — projeção de LEITURA com definição explícita; NÃO altera os totais dos
 * relatórios (`v_sale_lines_profit` segue igual: exclui pedidos cancelados/estornados e não desconta estorno parcial).
 * Site (pedidos do período pela data do pedido, como os relatórios):
 *  - "com pagamento confirmado" = `paid_at` preenchido (inclui pedidos depois cancelados/estornados: o dinheiro entrou);
 *  - bruto = soma de `total_cents` (mercadorias − descontos + frete + imposto cobrados); mercadorias e frete separados;
 *  - estornos CONFIRMADOS = `payment_refunds.status = 'succeeded'` desses pedidos (situação ATUAL, mesmo se o estorno foi
 *    depois do período), limitados ao total do pedido — cada estorno conta UMA vez, cancelamento não desconta de novo;
 *  - estornos NÃO confirmados (unknown/processing/manual_pending) ficam À PARTE (nunca descontados nem tratados como feitos);
 *  - "após estornos" = bruto − estornos confirmados; "sem os pedidos estornados" = bruto dos pedidos SEM estorno confirmado;
 *  - cancelados sem pagamento NÃO são venda: só contados.
 * Mercado Livre (importado): só o bruto existe (preço × quantidade das linhas); os arquivos importados NÃO trazem
 * cancelamento nem estorno → esses valores são null (indisponíveis), nunca zero.
 */
export async function getGrossAndRefunds(user: SessionUser, range: { from: Date; to: Date }, channel: "all" | "site" | "mercado_livre" = "all") {
  requirePermission(user, "finance.read");
  let site: null | { paidOrders: number; grossCents: number; merchandiseCents: number; shippingCents: number; refundedCents: number; afterRefundsCents: number;
    ordersWithRefund: number; fullyRefundedOrders: number; partiallyRefundedOrders: number; grossWithoutRefundedOrdersCents: number;
    unconfirmedRefundCents: number; unconfirmedRefundCount: number; cancelledUnpaidOrders: number; refundsCappedOrders: number } = null;
  if (channel !== "mercado_livre") {
    const [r] = await db.$queryRaw<Record<string, unknown>[]>`
      WITH paid AS (
        SELECT o.id, o.total_cents, o.subtotal_cents - o.discount_cents AS merch, o.shipping_cents,
               (SELECT COALESCE(SUM(r.amount_cents),0) FROM payment_refunds r WHERE r.order_id = o.id AND r.status = 'succeeded') AS ok_raw,
               (SELECT COALESCE(SUM(r.amount_cents),0) FROM payment_refunds r WHERE r.order_id = o.id AND r.status IN ('unknown','processing','manual_pending')) AS pend,
               (SELECT COUNT(*) FROM payment_refunds r WHERE r.order_id = o.id AND r.status IN ('unknown','processing','manual_pending')) AS pend_n
          FROM orders o JOIN sales_channels c ON c.id = o.channel_id
         WHERE c.code = 'site' AND o.paid_at IS NOT NULL AND o.placed_at >= ${range.from} AND o.placed_at <= ${range.to})
      SELECT COUNT(*) AS n, COALESCE(SUM(total_cents),0) AS gross, COALESCE(SUM(merch),0) AS merch, COALESCE(SUM(shipping_cents),0) AS ship,
             COALESCE(SUM(LEAST(ok_raw, total_cents)),0) AS refunded,
             COUNT(*) FILTER (WHERE ok_raw > 0) AS with_refund,
             COUNT(*) FILTER (WHERE ok_raw >= total_cents AND total_cents > 0) AS full_refund,
             COUNT(*) FILTER (WHERE ok_raw > 0 AND ok_raw < total_cents) AS partial_refund,
             COALESCE(SUM(total_cents) FILTER (WHERE ok_raw = 0),0) AS gross_no_refund,
             COALESCE(SUM(pend),0) AS pend, COALESCE(SUM(pend_n),0) AS pend_n,
             COUNT(*) FILTER (WHERE ok_raw > total_cents) AS capped
        FROM paid`;
    const [c] = await db.$queryRaw<{ c: bigint }[]>`
      SELECT COUNT(*) AS c FROM orders o JOIN sales_channels ch ON ch.id = o.channel_id
       WHERE ch.code = 'site' AND o.status = 'cancelled' AND o.paid_at IS NULL AND o.placed_at >= ${range.from} AND o.placed_at <= ${range.to}`;
    const gross = n(r?.gross); const refunded = n(r?.refunded);
    site = { paidOrders: n(r?.n), grossCents: gross, merchandiseCents: n(r?.merch), shippingCents: n(r?.ship), refundedCents: refunded, afterRefundsCents: gross - refunded,
      ordersWithRefund: n(r?.with_refund), fullyRefundedOrders: n(r?.full_refund), partiallyRefundedOrders: n(r?.partial_refund), grossWithoutRefundedOrdersCents: n(r?.gross_no_refund),
      unconfirmedRefundCents: n(r?.pend), unconfirmedRefundCount: n(r?.pend_n), cancelledUnpaidOrders: n(c?.c), refundsCappedOrders: n(r?.capped) };
  }
  let ml: null | { orders: number; grossCents: number; refundsAvailable: false } = null;
  if (channel !== "site") {
    const [m] = await db.$queryRaw<Record<string, unknown>[]>`
      SELECT COUNT(DISTINCT co.id) AS n, COALESCE(SUM(coi.unit_price_cents * coi.quantity),0) AS gross
        FROM channel_orders co JOIN channel_order_items coi ON coi.channel_order_id = co.id JOIN sales_channels c ON c.id = co.channel_id
       WHERE c.code = 'mercado_livre' AND co.ordered_at >= ${range.from} AND co.ordered_at <= ${range.to}`;
    ml = { orders: n(m?.n), grossCents: n(m?.gross), refundsAvailable: false };
  }
  return { site, mercadoLivre: ml };
}

/** Resumo do dashboard: hoje, semana atual (segunda→hoje) e mês atual, no fuso da loja. */
export async function getDashboard(user: SessionUser) {
  requirePermission(user, "finance.read");
  const now = new Date();
  const civil = (d: string) => new Date(`${d}T00:00:00-03:00`);
  const todayCivil = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
  const monthStart = civil(`${todayCivil.slice(0, 7)}-01`);
  const [today, week, month, channels, alerts] = await Promise.all([
    getKpis(user, { from: civil(todayCivil), to: now }),
    getKpis(user, { from: civil(weekStart(now)), to: now }),
    getKpis(user, { from: monthStart, to: now }),
    getChannelComparison(user, { from: monthStart, to: now }),
    getAlerts(user),
  ]);
  return { today, week, month, channels, alerts };
}
