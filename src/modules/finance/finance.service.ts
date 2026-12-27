/**
 * FINANCEIRO — Etapa 17.
 * Tudo vem das views unificadas já definidas (`v_sale_lines_profit`, `v_weekly_kpis`, `v_orders_summary`,
 * `v_products_without_cost`, `v_low_stock`) — site ∪ marketplace, sem cálculo paralelo.
 * Regras preservadas: lucro = receita − custo − tarifa de canal − taxa de gateway − frete − imposto;
 * custo ausente → custo/lucro/margem NULL (nunca zero); pedidos são distintos (não itens);
 * frete negativo do ML é somado como está; semana começa na segunda; centavos inteiros.
 * Pacote financeiro (docs/03-funcionalidades/PACOTE_FINANCEIRO.md; R-130/R-131): na loja própria, receita = itens − desconto do
 * pedido + frete cobrado − estorno CONFIRMADO (a view rateia por linha, soma exata). Lucro com custo de frete não registrado ou
 * com estorno sem resultado confirmado continua calculado, mas sai como ESTIMADO, com as contagens (nunca apresentado como exato).
 * RBAC: `finance.read` para KPIs e relatórios; custo, lucro e margem por produto também exigem `costs.read` (R-132).
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { productRevenueSql } from "./product-revenue";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getTaxRatePercent } from "@/modules/settings/settings.service";
import { civilDayBounds, weekStart } from "@/lib/dates";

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
  /** De onde vem o faturamento: itens − desconto do pedido + frete cobrado − estorno confirmado (= `revenueCents`). */
  itemsRevenueCents: number; discountCents: number; shippingChargedCents: number; refundedCents: number;
  /** R-131: pedidos da loja própria sem custo de frete registrado (contam R$ 0 no frete pago). */
  ordersWithoutShippingCost: number;
  /** Pedidos com estorno sem resultado confirmado (ou pagamento ambíguo): nada foi abatido deles. */
  ordersWithRefundPending: number;
  /** R-229: vendas importadas com o custo de hoje (estimado). */
  ordersWithEstimatedCost: number;
  /** Lucro calculado, mas com custo de frete ausente ou estorno não confirmado: é ESTIMADO (a tela mostra as contagens). */
  profitEstimated: boolean;
};

/** Pedidos que deixam o lucro "estimado" (a mesma marca nas três leituras: KPIs, série e canais). */
const ESTIMATED = Prisma.sql`(NOT shipping_cost_known OR NOT refund_settled OR order_ref IN (SELECT channel_order_id FROM channel_order_items WHERE cost_estimated))`;
/** R-229: venda importada com o custo de HOJE (anterior ao primeiro custo). */
const ESTIMATED_COST = Prisma.sql`order_ref IN (SELECT channel_order_id FROM channel_order_items WHERE cost_estimated)`;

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
           COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing_cost_lines,
           COALESCE(SUM(items_revenue_cents),0) AS items_revenue_cents, COALESCE(SUM(discount_cents),0) AS discount_cents,
           COALESCE(SUM(shipping_charged_cents),0) AS shipping_charged_cents, COALESCE(SUM(refunded_cents),0) AS refunded_cents,
           COUNT(DISTINCT order_ref) FILTER (WHERE NOT shipping_cost_known) AS without_shipping_cost,
           COUNT(DISTINCT order_ref) FILTER (WHERE NOT refund_settled) AS refund_pending,
           COUNT(DISTINCT order_ref) FILTER (WHERE ${ESTIMATED_COST}) AS estimated_cost_orders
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
  const withoutShippingCost = n(row?.without_shipping_cost); const refundPending = n(row?.refund_pending);
  return {
    from, to, channel: p.channel,
    revenueCents: revenue, costCents: cost, channelFeeCents: n(row?.channel_fee_cents), gatewayFeeCents: Math.round(n(row?.gateway_fee_cents)),
    shippingCostCents: Math.round(shipping), taxCents: tax,
    profitCents: profit, marginRatio: profit === null || revenue <= 0 ? null : profit / revenue,
    ordersCount: orders, itemsCount: n(row?.items_count), lineCount: n(row?.line_count),
    avgTicketCents: orders > 0 ? Math.round(revenue / orders) : null,
    missingCostLines: missing, taxRatePercent: await getTaxRatePercent(),
    itemsRevenueCents: n(row?.items_revenue_cents), discountCents: n(row?.discount_cents),
    shippingChargedCents: n(row?.shipping_charged_cents), refundedCents: n(row?.refunded_cents),
    ordersWithoutShippingCost: withoutShippingCost, ordersWithRefundPending: refundPending,
    ordersWithEstimatedCost: n(row?.estimated_cost_orders),
    profitEstimated: profit !== null && (withoutShippingCost > 0 || refundPending > 0 || n(row?.estimated_cost_orders) > 0),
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
           COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing_cost_lines,
           COUNT(DISTINCT order_ref) FILTER (WHERE ${ESTIMATED}) AS estimated_orders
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
      marginRatio: profit === null || revenue <= 0 ? null : profit / revenue, missingCostLines: missing,
      estimatedOrders: n(r.estimated_orders) };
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
           COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing_cost_lines,
           COUNT(DISTINCT order_ref) FILTER (WHERE ${ESTIMATED}) AS estimated_orders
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
      avgTicketCents: orders > 0 ? Math.round(revenue / orders) : null, missingCostLines: missing,
      estimatedOrders: n(r.estimated_orders) };
  });
}

/**
 * Frete COBRADO do cliente na loja própria, no período (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md — leitura nova
 * autorizada pela coordenação): SÓ soma `orders.shipping_cents` dos MESMOS pedidos que os KPIs contam (`v_sale_lines_profit`:
 * canal site, pedido pago/em preparação/enviado/entregue, pela data do pedido). Nenhuma regra muda; o frete PAGO pela loja
 * continua em `getKpis` (custo real registrado na expedição). Filtro só Mercado Livre → null (não há frete da loja própria).
 * `ordersWithoutShippingCost` (rodada de correção do #63, M-2): quantos desses pedidos NÃO têm nenhuma expedição com custo
 * informado (sem expedição, ou custo NULL; custo 0 informado conta como informado). A view conta esse custo ausente como R$ 0 em
 * "frete pago pela loja"; a tela usa a contagem para NÃO concluir "sobra" sobre um custo desconhecido. Só leitura.
 */
export async function getSiteShippingCharged(user: SessionUser, raw: unknown): Promise<{ ordersCount: number; chargedCents: number; ordersWithoutShippingCost: number } | null> {
  requirePermission(user, "finance.read");
  const p = periodSchema.parse(raw ?? {});
  if (p.channel === "mercado_livre") return null;
  const { from, to } = range(p);
  const [row] = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT COUNT(*) AS orders_count, COALESCE(SUM(o.shipping_cents),0) AS charged_cents,
           COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.cost_cents IS NOT NULL)) AS without_shipping_cost
      FROM orders o
     WHERE o.id IN (SELECT DISTINCT order_ref FROM v_sale_lines_profit WHERE channel_code = 'site' AND ordered_at >= ${from} AND ordered_at <= ${to})`;
  return { ordersCount: n(row?.orders_count), chargedCents: n(row?.charged_cents), ordersWithoutShippingCost: n(row?.without_shipping_cost) };
}

/**
 * Desempenho por produto: mais vendidos, melhores e piores margens. Custo, lucro e MARGEM exigem `costs.read` (R-132: da margem
 * e do faturamento se deduz o custo); sem ela, as listas por margem vêm vazias (a ordem já revelaria a margem).
 */
export async function getProductPerformance(user: SessionUser, raw: unknown, limit = 10) {
  requirePermission(user, "finance.read");
  const p = periodSchema.parse(raw ?? {});
  const { from, to, channelFilter } = range(p);
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT l.product_id, p.sku, p.name, COALESCE(SUM(l.quantity),0) AS items_count,
           COUNT(DISTINCT l.order_ref) AS orders_count,
           -- revisão do PR #77 (A2): por produto, a receita dos ITENS (sem o frete) e o lucro sem o frete pago — o frete é do pedido
           COALESCE(SUM(${productRevenueSql("l.")}),0) AS revenue_cents,
           SUM(l.cost_cents) AS cost_cents, COALESCE(SUM(l.channel_fee_cents + l.gateway_fee_cents),0) AS fee_cents,
           COALESCE(SUM(l.tax_cents),0) AS tax_cents,
           COUNT(*) FILTER (WHERE l.cost_cents IS NULL) AS missing_cost_lines,
           BOOL_OR(EXISTS (SELECT 1 FROM channel_order_items x WHERE x.channel_order_id = l.order_ref AND x.product_id = l.product_id AND x.cost_estimated)) AS cost_estimated
      FROM v_sale_lines_profit l JOIN products p ON p.id = l.product_id
     WHERE l.ordered_at >= ${from} AND l.ordered_at <= ${to} AND ${channelFilter}
     GROUP BY 1, 2, 3`;
  const canSeeCost = user.permissions.includes("costs.read");
  const items = rows.map((r) => {
    const revenue = n(r.revenue_cents); const missing = n(r.missing_cost_lines);
    const cost = missing > 0 ? null : n(r.cost_cents);
    const profit = cost === null ? null : Math.round(revenue - cost - n(r.fee_cents) - n(r.tax_cents));
    return { productId: String(r.product_id), sku: String(r.sku), name: String(r.name),
      itemsCount: n(r.items_count), ordersCount: n(r.orders_count), revenueCents: revenue,
      costCents: canSeeCost ? cost : null, profitCents: canSeeCost ? profit : null,
      marginRatio: !canSeeCost || profit === null || revenue <= 0 ? null : profit / revenue, missingCostLines: missing, costEstimated: r.cost_estimated === true };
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

/** Resumo do dashboard: hoje, semana atual (segunda→hoje) e mês atual, no fuso da loja. */
export async function getDashboard(user: SessionUser) {
  requirePermission(user, "finance.read");
  const now = new Date();
  const civil = (d: string) => civilDayBounds(d).start;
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
