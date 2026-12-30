/**
 * VISÃO GERAL E DRILL-DOWN — Etapa 23C.1.
 * Regras:
 *  - Só dados reais. Números financeiros vêm da MESMA view do financeiro (`v_sale_lines_profit`) com os MESMOS
 *    filtros: o total do card é, por construção, a soma das linhas do detalhe.
 *  - Custo ausente → custo/lucro/margem NULL (nunca zero).
 *  - Toda entrada (período, canal, produto, UF, status) passa por allowlist/Zod; período máximo de 366 dias;
 *    listagens paginadas com teto.
 *  - Permissões por dado: financeiro exige `finance.read`; custo por linha exige `costs.read`;
 *    operação/pedido exige `orders.read`; endereço completo nunca sai daqui (só cidade/UF).
 */
import { unconfirmedRefundCount } from "@/modules/payments/refunds.service";
import { unconfirmedPaymentCount } from "@/modules/payments/payment-creation.service";
import { openPaymentExceptionCount } from "@/modules/payments/payment-exceptions.service";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { productRevenueSql, saleMoneyCols } from "@/modules/finance/product-revenue";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { civilDayBounds } from "@/lib/dates";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getSetting } from "@/modules/settings/settings.service";
import { getStock, kitsOnSaleWithoutParts } from "@/modules/inventory/inventory.service";
import { pendingAfterSalesCount } from "@/modules/after-sales/after-sales.service";
import { supportQueueSummary, waitingStaffCount } from "@/modules/support/support.service";
import { nextActionFor } from "@/modules/orders/next-step";

// ------------------------------------------------------------------ período
const DAY = 86_400_000;
const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo (UTC−3, sem horário de verão desde 2019)
export const MAX_PERIOD_DAYS = 366;
export const PAGE_SIZE_MAX = 100;

export const PRESETS = ["hoje", "7d", "30d", "mes", "ano", "personalizado"] as const;
export type Preset = (typeof PRESETS)[number];
export const PRESET_LABEL: Record<Preset, string> = { hoje: "Hoje", "7d": "Últimos 7 dias", "30d": "Últimos 30 dias", mes: "Este mês", ano: "Este ano", personalizado: "Personalizado" };

export const periodInput = z.object({
  periodo: z.enum(PRESETS).catch("30d"),
  de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  canal: z.enum(["all", "site", "mercado_livre"]).catch("all"),
  produto: z.string().uuid().optional().catch(undefined),
  /** 26A.3: filtro por categoria (categoria EXATA do produto), válido nos cards e no detalhe — o total segue = soma das linhas */
  categoria: z.string().uuid().optional().catch(undefined),
  pagina: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type PeriodInput = z.infer<typeof periodInput>;
export type Range = { from: Date; to: Date; label: string; days: number };

/** Início do dia em São Paulo, em UTC. */
function spDayStart(d: Date) { const local = new Date(d.getTime() - SP_OFFSET_MS); return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + SP_OFFSET_MS); }

export function resolveRange(i: PeriodInput, now = new Date()): Range {
  const today = spDayStart(now);
  const local = new Date(now.getTime() - SP_OFFSET_MS);
  let from: Date; let to: Date = now;
  switch (i.periodo) {
    case "hoje": from = today; break;
    case "7d": from = new Date(today.getTime() - 6 * DAY); break;
    case "mes": from = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) + SP_OFFSET_MS); break;
    case "ano": from = new Date(Date.UTC(local.getUTCFullYear(), 0, 1) + SP_OFFSET_MS); break;
    case "personalizado": {
      if (!i.de || !i.ate) throw new ValidationError("Informe as duas datas do período.", "de");
      try { from = civilDayBounds(i.de).start; to = civilDayBounds(i.ate).end; } catch { throw new ValidationError("Período inválido.", "de"); }
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) throw new ValidationError("Período inválido.", "de");
      break;
    }
    default: from = new Date(today.getTime() - 29 * DAY);
  }
  const days = Math.ceil((to.getTime() - from.getTime()) / DAY);
  if (days > MAX_PERIOD_DAYS) throw new ValidationError(`O período máximo é de ${MAX_PERIOD_DAYS} dias.`, "de");
  const fmt = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return { from, to, days, label: i.periodo === "personalizado" ? `${fmt(from)} a ${fmt(to)}` : PRESET_LABEL[i.periodo] };
}
/** Período imediatamente anterior, de mesma duração (para comparação). */
export function previousRange(r: Range): Range {
  const len = r.to.getTime() - r.from.getTime();
  return { from: new Date(r.from.getTime() - len - 1), to: new Date(r.from.getTime() - 1), days: r.days, label: "período anterior" };
}

const channelSql = (c: string) => (c === "all" ? Prisma.sql`TRUE` : Prisma.sql`channel_code = ${c}`);
const productSql = (p?: string, cat?: string) => Prisma.sql`${p ? Prisma.sql`product_id = ${p}::uuid` : Prisma.sql`TRUE`} AND ${cat ? Prisma.sql`product_id IN (SELECT id FROM products WHERE category_id = ${cat}::uuid)` : Prisma.sql`TRUE`}`;
const n = (v: unknown) => (v == null ? 0 : Number(v));

// ------------------------------------------------------------------ métricas (fonte: v_sale_lines_profit)
export const METRICS = ["faturamento", "pedidos", "itens", "ticket", "lucro", "margem"] as const;
export type Metric = (typeof METRICS)[number];
export const METRIC_LABEL: Record<Metric, string> = { faturamento: "Faturamento", pedidos: "Pedidos", itens: "Itens vendidos", ticket: "Ticket médio", lucro: "Lucro", margem: "Margem" };

type Totals = { revenueCents: number; costCents: number | null; feesCents: number; shippingCostCents: number; taxCents: number; profitCents: number | null; marginRatio: number | null; orders: number; items: number; ticketCents: number | null; missingCostLines: number;
  /** R-229: linhas de venda importada com o custo de hoje — o lucro é estimado. */
  estimatedCostLines: number };

/** Totais do período (fonte única: v_sale_lines_profit). Exportado para a Visão Geral 26A.3 (mesma conta dos cards). */
export async function periodTotals(r: Range, canal: string, produto?: string, categoria?: string): Promise<Totals> { return totals(r, canal, produto, categoria); }
/**
 * Revisão do PR #77 (M1): com filtro de PRODUTO ou CATEGORIA, a receita é a do produto (itens, sem o frete) e o lucro não desconta o
 * frete pago — o mesmo número do card do produto e de `moneyByProduct`. Sem filtro, o resultado da loja (com o frete). Fonte única:
 * `saleMoneyCols` (também usada pelo gráfico da Visão Geral — conferência final, N-1).
 */
const moneyCols = saleMoneyCols;
async function totals(r: Range, canal: string, produto?: string, categoria?: string): Promise<Totals> {
  const c = moneyCols(produto, categoria);
  const [row] = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT COUNT(DISTINCT order_ref) AS orders, COALESCE(SUM(quantity),0) AS items, COALESCE(SUM(${c.revenue}),0) AS revenue,
           SUM(cost_cents) AS cost, COALESCE(SUM(channel_fee_cents + gateway_fee_cents),0) AS fees, COALESCE(SUM(${c.shipping}),0) AS shipping,
           COALESCE(SUM(tax_cents),0) AS tax, COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing,
           COUNT(*) FILTER (WHERE order_ref IN (SELECT channel_order_id FROM channel_order_items WHERE cost_estimated)) AS estimated_cost
      FROM v_sale_lines_profit WHERE ordered_at >= ${r.from} AND ordered_at <= ${r.to} AND ${channelSql(canal)} AND ${productSql(produto, categoria)}`;
  const revenue = n(row?.revenue); const missing = n(row?.missing); const orders = n(row?.orders);
  const cost = missing > 0 ? null : n(row?.cost);
  const fees = Math.round(n(row?.fees)); const shipping = Math.round(n(row?.shipping)); const tax = Math.round(n(row?.tax));
  const profit = cost === null ? null : Math.round(revenue - cost - fees - shipping - tax);
  return { revenueCents: revenue, costCents: cost, feesCents: fees, shippingCostCents: shipping, taxCents: tax, profitCents: profit,
    marginRatio: profit === null || revenue <= 0 ? null : profit / revenue, orders, items: n(row?.items), ticketCents: orders > 0 ? Math.round(revenue / orders) : null, missingCostLines: missing, estimatedCostLines: n(row?.estimated_cost) };
}

export function metricValue(t: Totals, m: Metric): number | null {
  return { faturamento: t.revenueCents, pedidos: t.orders, itens: t.items, ticket: t.ticketCents, lucro: t.profitCents, margem: t.marginRatio }[m];
}

/** Linha do detalhe: um pedido (site ou Mercado Livre) com os valores que compõem o card. */
export type DrillRow = { orderRef: string; channel: string; orderedAt: Date; label: string; href: string | null; items: number; revenueCents: number;
  costCents: number | null; feesCents: number; shippingCostCents: number; taxCents: number; profitCents: number | null; costEstimated: boolean };

export async function getMetricDrill(user: SessionUser, metricRaw: string, raw: unknown) {
  requirePermission(user, "finance.read");
  const metric = z.enum(METRICS).parse(metricRaw);
  const i = periodInput.parse(raw ?? {});
  const r = resolveRange(i);
  const [cur, prev] = await Promise.all([totals(r, i.canal, i.produto, i.categoria), totals(previousRange(r), i.canal, i.produto, i.categoria)]);
  const offset = (i.pagina - 1) * PAGE_SIZE_MAX;
  const c = moneyCols(i.produto, i.categoria);   // M1: o detalhe soma o mesmo que o card
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT order_ref, channel_code, MIN(ordered_at) AS ordered_at, SUM(quantity) AS items, SUM(${c.revenue}) AS revenue,
           CASE WHEN COUNT(*) FILTER (WHERE cost_cents IS NULL) > 0 THEN NULL ELSE SUM(cost_cents) END AS cost,
           SUM(channel_fee_cents + gateway_fee_cents) AS fees, SUM(${c.shipping}) AS shipping, SUM(tax_cents) AS tax,
           BOOL_OR(order_ref IN (SELECT channel_order_id FROM channel_order_items WHERE cost_estimated)) AS estimated
      FROM v_sale_lines_profit WHERE ordered_at >= ${r.from} AND ordered_at <= ${r.to} AND ${channelSql(i.canal)} AND ${productSql(i.produto, i.categoria)}
     GROUP BY order_ref, channel_code ORDER BY MIN(ordered_at) DESC, order_ref LIMIT ${PAGE_SIZE_MAX} OFFSET ${offset}`;
  const siteIds = rows.filter((x) => x.channel_code === "site").map((x) => String(x.order_ref));
  const mlIds = rows.filter((x) => x.channel_code !== "site").map((x) => String(x.order_ref));
  const [siteOrders, mlOrders] = await Promise.all([
    db.order.findMany({ where: { id: { in: siteIds } }, select: { id: true, number: true } }),
    db.channelOrder.findMany({ where: { id: { in: mlIds } }, select: { id: true, externalOrderId: true } }),
  ]);
  const canCost = hasPermission(user, "costs.read");
  const detail: DrillRow[] = rows.map((x) => {
    const ref = String(x.order_ref); const site = x.channel_code === "site";
    const revenue = n(x.revenue); const cost = x.cost == null ? null : n(x.cost);
    const fees = Math.round(n(x.fees)); const shipping = Math.round(n(x.shipping)); const tax = Math.round(n(x.tax));
    return {
      orderRef: ref, channel: site ? "Loja própria" : "Mercado Livre", orderedAt: new Date(String(x.ordered_at)), items: n(x.items), revenueCents: revenue,
      label: site ? `#${siteOrders.find((o) => o.id === ref)?.number ?? "?"}` : `ML ${mlOrders.find((o) => o.id === ref)?.externalOrderId ?? ""}`,
      href: site ? `/admin/pedidos/${ref}` : null,
      // custo por pedido só para quem vê custos; o lucro agregado continua visível a finance.read (regra da Etapa 17)
      costCents: canCost ? cost : null, feesCents: fees, shippingCostCents: shipping, taxCents: tax,
      profitCents: canCost && cost !== null ? Math.round(revenue - cost - fees - shipping - tax) : null, costEstimated: canCost && !!x.estimated,
    };
  });
  return { metric, label: METRIC_LABEL[metric], range: r, filters: i, current: cur, previous: prev,
    value: metricValue(cur, metric), previousValue: metricValue(prev, metric), rows: detail, page: i.pagina,
    hasMore: detail.length === PAGE_SIZE_MAX, canSeeCost: canCost };
}

// ------------------------------------------------------------------ visão geral
export type Severity = "ok" | "atencao" | "acao";
export type AttentionItem = { key: string; label: string; count: number; severity: Severity; href: string; hint: string };

/** Cards + lista de atenção. Cada número vem com o link do seu detalhe. Itens sem permissão não aparecem. */
export async function getOverview(user: SessionUser, raw: unknown) {
  const i = periodInput.parse(raw ?? {});
  const r = resolveRange(i);
  const out: { range: Range; filters: PeriodInput; kpis: null | { current: Totals; previous: Totals }; attention: AttentionItem[] } = { range: r, filters: i, kpis: null, attention: [] };
  if (hasPermission(user, "finance.read")) out.kpis = { current: await totals(r, i.canal, i.produto, i.categoria), previous: await totals(previousRange(r), i.canal, i.produto, i.categoria) };

  const add = (x: AttentionItem) => out.attention.push(x);
  if (hasPermission(user, "orders.read")) {
    const [aPreparar, semPagar, atrasados] = await Promise.all([
      db.order.count({ where: { status: { in: ["paid", "preparing"] } } }),
      db.order.count({ where: { status: "awaiting_payment" } }),
      countLateToShip(),
    ]);
    add({ key: "atrasados", label: "Pedidos com despacho atrasado", count: atrasados, severity: atrasados ? "acao" : "ok", href: "/admin/operacao?filtro=atrasados", hint: "Prazo de despacho vencido e ainda sem postagem." });
    add({ key: "a_preparar", label: "Pedidos pagos para preparar e enviar", count: aPreparar, severity: aPreparar ? "atencao" : "ok", href: "/admin/operacao", hint: "Pagos e ainda não enviados." });
    add({ key: "sem_pagar", label: "Pedidos aguardando pagamento", count: semPagar, severity: semPagar ? "atencao" : "ok", href: "/admin/pedidos?status=awaiting_payment", hint: "A reserva de estoque expira sozinha se não pagarem." });
  }
  if (hasPermission(user, "support.read")) {
    // Etapa 26: fato objetivo (quem espera resposta da equipe) — sem SLA, sem "atrasado", sem score
    const w = await waitingStaffCount();
    add({ key: "atendimento", label: "Atendimentos aguardando a equipe", count: w, severity: w ? "atencao" : "ok", href: "/admin/atendimento", hint: "O cliente escreveu e ainda não houve resposta." });
  }
  if (hasPermission(user, "quotes.write")) {
    const q = await db.quote.count({ where: { status: { in: ["new_", "in_progress"] } } });
    add({ key: "orcamentos", label: "Orçamentos para responder", count: q, severity: q ? "atencao" : "ok", href: "/admin/orcamentos", hint: "Novos ou em análise." });
  }
  if (hasPermission(user, "products.read")) {
    const [baixo, rascunhos] = await Promise.all([
      db.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*) AS c FROM v_low_stock`.then((x) => n(x[0]?.c)).catch(() => 0),
      db.product.count({ where: { status: "draft", deletedAt: null } }),
    ]);
    add({ key: "estoque_baixo", label: "Produtos no estoque mínimo", count: baixo, severity: baixo ? "acao" : "ok", href: "/admin/estoque?low=1", hint: "Disponível igual ou abaixo do mínimo." });
    add({ key: "rascunhos", label: "Produtos em rascunho", count: rascunhos, severity: rascunhos ? "atencao" : "ok", href: "/admin/produtos?status=draft", hint: "Ainda não aparecem na loja." });
    // R-238: uma linha por kit, com o nome — o dono precisa saber QUAL conferir
    for (const k of await kitsOnSaleWithoutParts())
      add({ key: `kit_sem_pecas:${k.id}`, label: `Kit à venda sem as peças informadas: ${k.name}`, count: 1, severity: "acao", href: `/admin/produtos/${k.id}`, hint: "O cliente não consegue comprar. Abra o produto e informe as peças do kit." });
  }
  if (hasPermission(user, "costs.read")) {
    const semCusto = await db.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*) AS c FROM v_products_without_cost`.then((x) => n(x[0]?.c)).catch(() => 0);
    add({ key: "sem_custo", label: "Produtos sem custo cadastrado", count: semCusto, severity: semCusto ? "atencao" : "ok", href: "/admin/custos", hint: "Sem custo, lucro e margem ficam indisponíveis." });
  }
  const rank: Record<Severity, number> = { acao: 0, atencao: 1, ok: 2 };
  out.attention.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return out;
}

// ------------------------------------------------------------------ operação do dia
const UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"] as const;
export const opsInput = z.object({
  filtro: z.enum(["todos", "a_enviar", "atrasados", "enviados_hoje"]).catch("a_enviar"),
  uf: z.enum(UFS).optional().catch(undefined),
  pagina: z.coerce.number().int().min(1).max(10_000).catch(1),
});

/** Soma dias ÚTEIS (seg–sex) — prazo de despacho configurado pela própria loja, não estimativa inventada. */
export function addBusinessDays(start: Date, days: number) {
  const d = new Date(start); let left = days;
  while (left > 0) { d.setTime(d.getTime() + DAY); const wd = new Date(d.getTime() - SP_OFFSET_MS).getUTCDay(); if (wd !== 0 && wd !== 6) left--; }
  return d;
}

/** Prazo de despacho do pedido (fonte única: painel e aviso de venda ao dono). */
export async function shipDeadline(paidAt: Date | null, leadTimes: (number | null)[], fallback: number) {
  if (!paidAt) return null;
  const lead = Math.max(0, ...leadTimes.map((x) => x ?? fallback));
  return lead > 0 ? addBusinessDays(paidAt, lead) : null;
}

async function countLateToShip() {
  const fallback = await getSetting<number>("shipping.default_lead_time_days", 0);
  const pendentes = await db.order.findMany({ where: { status: { in: ["paid", "preparing"] }, shippedAt: null }, select: { paidAt: true, items: { select: { product: { select: { leadTimeDays: true } } } } }, take: 1000 });
  const now = Date.now(); let late = 0;
  for (const o of pendentes) { const dl = await shipDeadline(o.paidAt, o.items.map((i) => i.product.leadTimeDays), fallback); if (dl && dl.getTime() < now) late++; }
  return late;
}

export type OpsRow = {
  orderId: string; number: number; placedAt: Date; customerName: string; city: string | null; uf: string | null;
  items: { itemId: string; productId: string; name: string; sku: string; offerLabel: string | null; quantity: number; unitPriceCents: number; totalCents: number }[];
  subtotalCents: number; discountCents: number; couponCode: string | null; shippingChargedCents: number; totalCents: number;
  shippingRealCostCents: number | null; carrier: string | null; service: string | null; trackingCode: string | null; labelUrl: string | null;
  paymentStatus: string | null; shipmentStatus: string | null; orderStatus: string; shipDeadline: Date | null; late: boolean; nextAction: string;
  /** M2 da revisão do #197: por que não há "despachar até" — prazo 0 (mesmo dia, escolha do dono) ou pedido ainda sem pagamento. */
  shipDeadlineNote: "same_day" | "awaiting_payment" | null;
};


export async function getOperations(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.read");
  const i = opsInput.parse(raw ?? {});
  const fallback = await getSetting<number>("shipping.default_lead_time_days", 0);
  const today = spDayStart(new Date());
  const where: Prisma.OrderWhereInput =
    i.filtro === "enviados_hoje" ? { shippedAt: { gte: today } }
    : i.filtro === "todos" ? { status: { in: ["awaiting_payment", "paid", "preparing", "shipped"] } }
    : { status: { in: ["paid", "preparing"] } };
  const orders = await db.order.findMany({ where, orderBy: { placedAt: "asc" }, take: PAGE_SIZE_MAX, skip: (i.pagina - 1) * PAGE_SIZE_MAX,
    include: { items: { include: { product: { select: { leadTimeDays: true } } } }, shipments: { orderBy: { createdAt: "desc" }, take: 1 }, payments: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true } } } });
  const canSeeCost = hasPermission(user, "finance.read");
  const now = Date.now();
  const rows: OpsRow[] = [];
  for (const o of orders) {
    const addr = (o.shippingAddress ?? {}) as { city?: string; state?: string };
    const uf = addr.state ? String(addr.state).toUpperCase().slice(0, 2) : null;
    if (i.uf && uf !== i.uf) continue;
    const sh = o.shipments[0] ?? null; const sel = (o.shippingSelected ?? {}) as { displayName?: string; providerId?: string };
    const deadline = await shipDeadline(o.paidAt, o.items.map((x) => x.product.leadTimeDays), fallback);
    const late = !!deadline && !o.shippedAt && ["paid", "preparing"].includes(o.status) && deadline.getTime() < now;
    if (i.filtro === "atrasados" && !late) continue;
    rows.push({
      orderId: o.id, number: Number(o.number), placedAt: o.placedAt, customerName: String((o.customerSnapshot as { name?: string }).name ?? ""), city: addr.city ?? null, uf,
      items: o.items.map((x) => ({ itemId: x.id, productId: x.productId, name: x.nameSnapshot, sku: x.skuSnapshot, offerLabel: x.offerLabelSnapshot, quantity: x.quantity, unitPriceCents: x.unitPriceCents, totalCents: x.totalCents })),
      subtotalCents: o.subtotalCents, discountCents: o.discountCents, couponCode: o.couponCode, shippingChargedCents: o.shippingCents, totalCents: o.totalCents,
      shippingRealCostCents: canSeeCost ? (sh?.costCents ?? null) : null,
      carrier: sh?.provider ?? sel.providerId ?? null, service: sh?.serviceName ?? sel.displayName ?? null, trackingCode: sh?.trackingCode ?? null, labelUrl: sh?.labelUrl ?? null,
      paymentStatus: o.payments[0]?.status ?? null, shipmentStatus: sh?.status ?? null, orderStatus: o.status, shipDeadline: deadline, late,
      shipDeadlineNote: deadline ? null : !o.paidAt ? "awaiting_payment" : "same_day",
      nextAction: nextActionFor(o.status, !!sh, sh?.trackingCode ?? null, late),
    });
  }
  return { filters: i, rows, canSeeCost, hasMore: orders.length === PAGE_SIZE_MAX };
}

// ------------------------------------------------------------------ contexto de um item vendido
export async function getOrderItemContext(user: SessionUser, orderId: string, itemId: string) {
  requirePermission(user, "orders.read");
  const ids = z.object({ orderId: z.string().uuid(), itemId: z.string().uuid() }).parse({ orderId, itemId });
  const item = await db.orderItem.findUnique({ where: { id: ids.itemId }, include: { order: { include: { payments: { where: { status: { in: ["approved", "partially_refunded", "refunded"] } } }, shipments: { orderBy: { createdAt: "desc" }, take: 1 } } } } });
  // anti-IDOR: o item precisa pertencer ao pedido da URL
  if (!item || item.orderId !== ids.orderId) throw new NotFoundError("Item do pedido");
  const o = item.order;
  const canCost = hasPermission(user, "costs.read"); const canFin = hasPermission(user, "finance.read");
  const [line] = canFin ? await db.$queryRaw<Record<string, unknown>[]>`
      SELECT SUM(revenue_cents) AS revenue, CASE WHEN COUNT(*) FILTER (WHERE cost_cents IS NULL) > 0 THEN NULL ELSE SUM(cost_cents) END AS cost,
             SUM(channel_fee_cents + gateway_fee_cents) AS fees, SUM(shipping_cost_cents) AS shipping, SUM(tax_cents) AS tax
        FROM v_sale_lines_profit WHERE order_ref = ${o.id}::uuid AND product_id = ${item.productId}::uuid` : [null];
  const addr = (o.shippingAddress ?? {}) as { city?: string; state?: string };
  const revenue = n(line?.revenue); const cost = line?.cost == null ? null : n(line.cost);
  const fees = Math.round(n(line?.fees)); const shipping = Math.round(n(line?.shipping)); const tax = Math.round(n(line?.tax));
  const profit = canCost && cost !== null && line ? Math.round(revenue - cost - fees - shipping - tax) : null;
  return {
    order: { id: o.id, number: Number(o.number), status: o.status, placedAt: o.placedAt },
    product: { id: item.productId, name: item.nameSnapshot, sku: item.skuSnapshot, offerLabel: item.offerLabelSnapshot, packQty: item.packQtySnapshot, quantity: item.quantity, unitPriceCents: item.unitPriceCents, itemDiscountCents: item.discountCents, itemTotalCents: item.totalCents },
    orderMoney: { subtotalCents: o.subtotalCents, discountCents: o.discountCents, couponCode: o.couponCode, shippingChargedCents: o.shippingCents, totalCents: o.totalCents },
    finance: canFin && line ? {
      feesCents: fees, shippingRealShareCents: shipping, taxCents: tax,
      costCents: canCost ? cost : null, profitCents: profit, marginRatio: profit === null || revenue <= 0 ? null : profit / revenue,
      costKnown: cost !== null, canSeeCost: canCost,
    } : null,
    destination: { customerName: String((o.customerSnapshot as { name?: string }).name ?? ""), city: addr.city ?? null, uf: addr.state ?? null },
    shipment: o.shipments[0] ? { carrier: o.shipments[0].provider, service: o.shipments[0].serviceName, trackingCode: o.shipments[0].trackingCode, status: o.shipments[0].status,
      postedAt: o.shipments[0].postedAt, deliveredAt: o.shipments[0].deliveredAt, realCostCents: canFin ? o.shipments[0].costCents : null,
      events: Array.isArray(o.shipments[0].events) ? (o.shipments[0].events as { at?: string; status?: string; source?: string }[]).slice(-10) : [] } : null,
  };
}

// ------------------------------------------------------------------ resumo operacional do produto
export async function getProductSummary(user: SessionUser, productId: string) {
  requirePermission(user, "products.read");
  const id = z.string().uuid().parse(productId);
  const p = await db.product.findUnique({ where: { id }, select: { id: true } });
  if (!p) throw new NotFoundError("Produto");
  const stock = await getStock(id);
  const site = await db.salesChannel.findUnique({ where: { code: "site" } });
  const price = await db.channelPrice.findFirst({ where: { productId: id, channelId: site?.id, isActive: true }, orderBy: { regularPriceCents: "asc" }, include: { offer: { select: { label: true } } } });
  const canFin = hasPermission(user, "finance.read"); const canCost = hasPermission(user, "costs.read");
  let sales: { units: number; revenueCents: number; costCents: number | null; profitCents: number | null; marginRatio: number | null; costEstimated: boolean } | null = null;
  if (canFin) {
    const [row] = await db.$queryRaw<Record<string, unknown>[]>`
      -- revisão do PR #77 (A2): por produto, a receita dos ITENS (sem o frete) e sem o frete pago — o frete é do pedido
      SELECT COALESCE(SUM(base_units),0) AS units, COALESCE(SUM(${productRevenueSql()}),0) AS revenue,
             CASE WHEN COUNT(*) FILTER (WHERE cost_cents IS NULL) > 0 THEN NULL ELSE SUM(cost_cents) END AS cost,
             COALESCE(SUM(channel_fee_cents + gateway_fee_cents + tax_cents),0) AS other,
             EXISTS (SELECT 1 FROM channel_order_items WHERE product_id = ${id}::uuid AND cost_estimated) AS estimated
        FROM v_sale_lines_profit WHERE product_id = ${id}::uuid`;
    const revenue = n(row?.revenue); const cost = row?.cost == null ? null : n(row.cost);
    const profit = canCost && cost !== null && revenue > 0 ? Math.round(revenue - cost - n(row?.other)) : null;
    sales = { units: n(row?.units), revenueCents: revenue, costCents: canCost ? cost : null, profitCents: profit, marginRatio: profit === null ? null : profit / revenue, costEstimated: canCost && !!row?.estimated };
  }
  const currentCost = canCost ? await db.productCost.findFirst({ where: { productId: id, validFrom: { lte: new Date() } }, orderBy: { validFrom: "desc" }, select: { unitCostCents: true } }) : null;
  const recent = hasPermission(user, "orders.read")
    ? await db.orderItem.findMany({ where: { productId: id }, orderBy: { order: { placedAt: "desc" } }, take: 5, select: { id: true, quantity: true, totalCents: true, orderId: true, order: { select: { number: true, placedAt: true, status: true } } } })
    : null;
  return { stock, price: price ? { cents: price.regularPriceCents, offerLabel: price.offer?.label ?? null } : null, sales, currentCostCents: currentCost?.unitCostCents ?? null, canSeeCost: canCost, recentOrders: recent };
}

// ------------------------------------------------------------------ contadores do menu (discretos)
export async function getNavBadges(user: SessionUser): Promise<Record<string, { count: number; severity: Severity; hint: string }>> {
  // 26A.1: `hint` explica o número (tooltip + texto para leitor de tela). Contador = algo que EXIGE atenção.
  const b: Record<string, { count: number; severity: Severity; hint: string }> = {};
  if (hasPermission(user, "orders.read")) {
    const c = await db.order.count({ where: { status: { in: ["paid", "preparing"] } } });
    if (c) b["/admin/operacao"] = { count: c, severity: "atencao", hint: "pedido(s) pago(s) para preparar e enviar" };
    // 24B.3/25: pós-venda aguardando a EQUIPE — mesmo critério da aba "Precisa de ação" (NEEDS_ACTION, after-sales.service)
    const pv = await pendingAfterSalesCount();
    if (pv) b["/admin/pos-venda"] = { count: pv, severity: "atencao", hint: "solicitação(ões) que precisam de ação da equipe" };
  }
  {
    // 26C.3 / R-37: estorno ou cobrança com resultado NÃO confirmado pelo gateway — dinheiro possivelmente movimentado
    const u = hasPermission(user, "refunds.execute") ? await unconfirmedRefundCount() : 0;
    const c = hasPermission(user, "orders.read") ? await unconfirmedPaymentCount() : 0;
    // R-37: pagamento RECEBIDO fora do fluxo normal (sem estoque / pedido cancelado / sem vínculo) — exige ação
    const x = hasPermission(user, "orders.read") ? await openPaymentExceptionCount() : 0;
    const hints = [u || c ? [u ? `${u} estorno(s)` : "", c ? `${c} cobrança(s)` : ""].filter(Boolean).join(" e ") + " com resultado não confirmado pelo Mercado Pago" : "",
      x ? `${x} pagamento(s) recebido(s) que exigem ação` : ""].filter(Boolean);
    if (u + c + x) b["/admin/pedidos"] = { count: u + c + x, severity: "acao", hint: `${hints.join("; ")} — verificar` };
  }
  if (hasPermission(user, "product_feedback.moderate")) {
    // PR 2: perguntas públicas esperando resposta (nada vai à loja antes de responder)
    const { pendingQuestionsCount } = await import("@/modules/product-feedback/questions.service");
    const q = await pendingQuestionsCount();
    if (q) b["/admin/perguntas"] = { count: q, severity: "atencao", hint: "pergunta(s) de cliente esperando resposta" };
    // PR 3: notas 1 e 2 ainda sem resposta da loja (o que mais pede atenção nas avaliações)
    const { lowRatingsWithoutReply } = await import("@/modules/product-feedback/reviews.service");
    const { hiddenTextEditedCount } = await import("@/modules/product-feedback/reviews.service");
    const [r, e] = await Promise.all([lowRatingsWithoutReply(), hiddenTextEditedCount()]);
    // r175 M-1: texto oculto que o cliente mudou depois de ocultado — continua oculto até alguém conferir
    const rh = [r ? `${r} avaliação(ões) com nota 1 ou 2 sem resposta da loja` : "", e ? `${e} texto(s) oculto(s) que o cliente editou — conferir` : ""].filter(Boolean);
    if (r + e) b["/admin/avaliacoes"] = { count: r + e, severity: "atencao", hint: rh.join("; ") };
  }
  if (hasPermission(user, "support.read")) {
    // Etapa 26: atendimentos aguardando a EQUIPE (fato objetivo; sem SLA nem "atrasado")
    // 26A.2: vermelho só quando o MOTOR marca alguma conversa como urgente (tipo + assunto + espera); senão âmbar
    const s = await supportQueueSummary();
    if (s.waiting) b["/admin/atendimento"] = { count: s.waiting, severity: s.urgent ? "acao" : "atencao",
      hint: `conversa(s) aguardando resposta da equipe${s.urgent ? ` · ${s.urgent} urgente(s)` : ""}` };
  }
  if (hasPermission(user, "quotes.write")) {
    const c = await db.quote.count({ where: { status: "new_" } });
    if (c) b["/admin/orcamentos"] = { count: c, severity: "atencao", hint: "orçamento(s) novo(s) para responder" };
  }
  return b;
}
