/**
 * DESEMPENHO DE PROMOÇÃO (Etapa 26A.4) — somente leitura. Janela da promoção (início → fim ou agora) × BASE de mesma
 * duração imediatamente antes do início, nos produtos do escopo, canal SITE (onde a promoção vale).
 *  - Visitas/conversão: `analytics_events` (sessões distintas, sem robôs).
 *  - Vendas/receita/margem: `v_sale_lines_profit` (a mesma fonte do Financeiro) — margem só com `costs.read`.
 *  - "Com a promoção": itens com o snapshot `order_items.promotion_id` (só pedidos a partir da 26A.4; antes = não registrado).
 * Recomendação determinística (`promotion-model.recommend`), em linguagem de associação — nunca "a promoção causou".
 */
import { db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { moneyByProduct } from "@/modules/analytics/analytics.service";
import { getMinMarginPercent } from "@/modules/settings/settings.service";
import { influencedByPromotion } from "./promotions.service";
import { recommend, statusOf } from "./promotion-model";

const DAY = 86_400_000;
const num = (v: unknown) => (v == null ? 0 : Number(v));

async function behavior(productIds: string[], from: Date, to: Date) {
  if (!productIds.length) return { viewSessions: 0, purchaseSessions: 0 };
  const [row] = await db.$queryRaw<{ v: bigint; b: bigint }[]>`
    SELECT COUNT(DISTINCT session_id) FILTER (WHERE type = 'product_view') AS v, COUNT(DISTINCT session_id) FILTER (WHERE type = 'purchase_completed') AS b
    FROM analytics_events WHERE product_id = ANY(${productIds}::uuid[]) AND NOT is_bot AND session_id IS NOT NULL AND channel = 'site'
      AND occurred_at >= ${from} AND occurred_at <= ${to}`;
  return { viewSessions: num(row?.v), purchaseSessions: num(row?.b) };
}

function sumMoney(m: Awaited<ReturnType<typeof moneyByProduct>>, canCost: boolean) {
  let units = 0, revenue = 0, profit: number | null = 0, orders = 0;
  for (const v of m.values()) { units += v.units; revenue += v.revenueCents; orders += v.orders; profit = profit == null || v.profitCents == null ? null : profit + v.profitCents; }
  return { units, revenueCents: revenue, orders, profitCents: canCost ? profit : null, marginRatio: canCost && profit != null && revenue > 0 ? profit / revenue : null };
}

export async function promotionPerformance(user: SessionUser, id: string, now = new Date()) {
  requirePermission(user, "products.read");
  const p = await db.promotion.findUnique({ where: { id }, include: { items: { select: { productId: true } } } });
  if (!p) throw new NotFoundError("Promoção");
  const canFin = hasPermission(user, "finance.read"); const canCost = canFin && hasPermission(user, "costs.read");
  const status = statusOf(p, now);
  const minMargin = (await getMinMarginPercent()) / 100;
  const productIds = (await db.product.findMany({ where: { deletedAt: null, ...(p.scope === "category" ? { categoryId: p.categoryId! } : p.scope === "products" ? { id: { in: p.items.map((x) => x.productId) } } : {}) }, select: { id: true } })).map((x) => x.id);
  const started = p.publishedAt && p.startsAt <= now;
  const from = p.startsAt; const to = new Date(Math.min((p.endsAt ?? now).getTime(), now.getTime()));
  const days = started ? Math.max(1, Math.ceil((to.getTime() - from.getTime()) / DAY)) : 0;
  const base = { from: new Date(from.getTime() - (to.getTime() - from.getTime())), to: new Date(from.getTime() - 1) };
  if (!started) return { status, days: 0, window: null, base: null, current: null, baseline: null, influenced: null, perProduct: [], recommendation: recommend({ days: 0, viewSessions: 0, baseViewSessions: 0, units: 0, baseUnits: 0, marginRatio: null, minMargin, status }), visibility: { canFin, canCost } };
  const [bCur, bBase, mCur, mBase, infl] = await Promise.all([
    behavior(productIds, from, to), behavior(productIds, base.from, base.to),
    moneyByProduct({ from, to, days, label: "" }, productIds, "site"), moneyByProduct({ from: base.from, to: base.to, days, label: "" }, productIds, "site"),
    influencedByPromotion([p.id], { from, to }),
  ]);
  const cur = sumMoney(mCur, canCost); const bas = sumMoney(mBase, canCost);
  const names = new Map((await db.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, sku: true } })).map((x) => [x.id, x]));
  const perProduct = productIds.map((pid) => ({ product: names.get(pid)!, units: mCur.get(pid)?.units ?? 0, baseUnits: mBase.get(pid)?.units ?? 0,
    revenueCents: canFin ? mCur.get(pid)?.revenueCents ?? 0 : null, marginRatio: canCost ? mCur.get(pid)?.marginRatio ?? null : null }))
    .filter((x) => x.product && (x.units || x.baseUnits)).sort((a, b) => b.units - a.units).slice(0, 50);
  const conv = (b: { viewSessions: number; purchaseSessions: number }) => (b.viewSessions > 0 ? b.purchaseSessions / b.viewSessions : null);
  return { status, days, window: { from, to }, base,
    current: { ...bCur, conversion: conv(bCur), units: cur.units, orders: cur.orders, revenueCents: canFin ? cur.revenueCents : null, profitCents: cur.profitCents, marginRatio: cur.marginRatio },
    baseline: { ...bBase, conversion: conv(bBase), units: bas.units, orders: bas.orders, revenueCents: canFin ? bas.revenueCents : null, profitCents: bas.profitCents, marginRatio: bas.marginRatio },
    influenced: infl.get(p.id) ?? { orders: 0, units: 0, revenueCents: 0, discountCents: 0 },
    perProduct,
    recommendation: recommend({ days, viewSessions: bCur.viewSessions, baseViewSessions: bBase.viewSessions, units: cur.units, baseUnits: bas.units, marginRatio: cur.marginRatio, minMargin, status }),
    visibility: { canFin, canCost } };
}

/** Resumo da central: vendas com promoção num período (pedidos, unidades, receita, desconto dado) + margem média (costs.read). */
export async function promotionsSummary(user: SessionUser, range: { from: Date; to: Date }) {
  requirePermission(user, "products.read");
  const canFin = hasPermission(user, "finance.read"); const canCost = canFin && hasPermission(user, "costs.read");
  const [row] = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT COUNT(DISTINCT oi.order_id) AS orders, COALESCE(SUM(oi.quantity),0) AS units, COALESCE(SUM(oi.total_cents),0) AS revenue,
           COALESCE(SUM(GREATEST(0, COALESCE(oi.regular_unit_price_cents, oi.unit_price_cents) - oi.unit_price_cents) * oi.quantity),0) AS discount,
           SUM(oi.unit_cost_snapshot_cents * oi.base_units) AS cost, COUNT(*) FILTER (WHERE oi.unit_cost_snapshot_cents IS NULL) AS missing
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE oi.promotion_id IS NOT NULL AND o.status IN ('paid','preparing','shipped','delivered') AND o.placed_at >= ${range.from} AND o.placed_at <= ${range.to}`;
  const top = await db.$queryRaw<{ product_id: string; name: string; units: bigint }[]>`
    SELECT oi.product_id::text, p.name, SUM(oi.quantity) AS units FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
    WHERE oi.promotion_id IS NOT NULL AND o.status IN ('paid','preparing','shipped','delivered') AND o.placed_at >= ${range.from} AND o.placed_at <= ${range.to}
    GROUP BY oi.product_id, p.name ORDER BY units DESC LIMIT 5`;
  const revenue = num(row?.revenue); const missing = num(row?.missing);
  // margem aproximada (sem frete/taxas por item) — só como referência; o Financeiro tem o número completo
  const margin = canCost && missing === 0 && revenue > 0 && row?.cost != null ? (revenue - num(row.cost)) / revenue : null;
  return { orders: num(row?.orders), units: num(row?.units), revenueCents: canFin ? revenue : null, discountCents: canFin ? num(row?.discount) : null, grossMarginRatio: margin,
    topProducts: top.map((t) => ({ id: t.product_id, name: t.name, units: num(t.units) })), visibility: { canFin, canCost } };
}
