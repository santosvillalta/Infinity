/**
 * VISÃO GERAL — LEITURA DE NEGÓCIO (Etapa 26A.3). Somente leitura; junta fontes QUE JÁ EXISTEM (nenhuma fórmula nova):
 *  - dinheiro: `v_sale_lines_profit` (mesma view dos cards e do Financeiro) — séries por dia/semana/mês e por canal;
 *  - comportamento do site: `funnelFor`/`productStats` (23C.2);
 *  - leituras: motor de insights (23D.1), estoque/cadastro, promoções (26A.4) e sugestões (26A.4, só com products.write).
 * Permissões por dado: dinheiro exige `finance.read`; lucro/margem exigem também `costs.read` (regra da 23C.2 para
 * análises; o card agregado de lucro segue a regra da Etapa 17). Filtros por allowlist (`analyticsInput`), período ≤ 366 d.
 * Sem dado suficiente → o bloco diz isso; nada é inventado.
 */
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { saleMoneyCols } from "@/modules/finance/product-revenue";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";
import { analyticsInput, funnelFor, productStats, type AnalyticsInput } from "@/modules/analytics/analytics.service";
import { getInsights } from "./engine.service";
import { periodTotals, previousRange, resolveRange, type Range } from "./insights.service";
import { promotionsSummary } from "@/modules/promotions/promotion-performance";
import { getSuggestions, type Suggestion } from "@/modules/promotions/suggestions";

const DAY = 86_400_000;
const n = (v: unknown) => (v == null ? 0 : Number(v));

export type Bucket = "day" | "week" | "month";
export type SeriesPoint = { key: string; label: string; from: string; to: string; revenueCents: number; orders: number; profitCents: number | null; marginRatio: number | null; site: number; ml: number; costEstimated: boolean };

function bucketOf(days: number): Bucket { return days <= 62 ? "day" : days <= 200 ? "week" : "month"; }

/** Série do período, com TODOS os buckets (zeros explícitos — um dia sem venda é um dado, não um buraco). */
async function series(r: Range, f: AnalyticsInput, bucket: Bucket, withProfit: boolean): Promise<SeriesPoint[]> {
  const trunc = bucket === "day" ? "day" : bucket === "week" ? "week" : "month";
  // conferência final do PR #77 (N-1): com filtro de produto/categoria, o gráfico soma o mesmo que o card (receita do produto, sem
  // o frete; lucro sem o frete pago) — `saleMoneyCols`, a fonte dos indicadores; sem filtro, o resultado da loja, como antes
  const c = saleMoneyCols(f.produto, f.categoria);
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT date_trunc(${trunc}, ordered_at AT TIME ZONE 'America/Sao_Paulo')::date AS b, COUNT(DISTINCT order_ref) AS orders, COALESCE(SUM(${c.revenue}),0) AS revenue,
           SUM(${c.profit}) AS profit, COUNT(*) FILTER (WHERE cost_cents IS NULL) AS missing,
           BOOL_OR(order_ref IN (SELECT channel_order_id FROM channel_order_items WHERE cost_estimated)) AS estimated,
           COALESCE(SUM(${c.revenue}) FILTER (WHERE channel_code = 'site'),0) AS site, COALESCE(SUM(${c.revenue}) FILTER (WHERE channel_code <> 'site'),0) AS ml
    FROM v_sale_lines_profit WHERE ordered_at >= ${r.from} AND ordered_at <= ${r.to}
      ${f.canal !== "all" ? Prisma.sql`AND channel_code = ${f.canal}` : Prisma.empty}
      ${f.produto ? Prisma.sql`AND product_id = ${f.produto}::uuid` : Prisma.empty}
      ${f.categoria ? Prisma.sql`AND product_id IN (SELECT id FROM products WHERE category_id = ${f.categoria}::uuid)` : Prisma.empty}
    GROUP BY 1 ORDER BY 1`;
  const by = new Map(rows.map((x) => [new Date(String(x.b)).toISOString().slice(0, 10), x]));
  const out: SeriesPoint[] = [];
  const start = new Date(new Date(r.from.getTime() - 3 * 3_600_000).toISOString().slice(0, 10) + "T00:00:00Z");
  const cur = new Date(start);
  if (bucket === "week") { const wd = (cur.getUTCDay() + 6) % 7; cur.setUTCDate(cur.getUTCDate() - wd); }                // semana começa na segunda (regra 8)
  if (bucket === "month") cur.setUTCDate(1);
  const endIso = new Date(r.to.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  let guard = 0;
  while (cur.toISOString().slice(0, 10) <= endIso && guard++ < 400) {
    const key = cur.toISOString().slice(0, 10);
    const next = new Date(cur); if (bucket === "day") next.setUTCDate(next.getUTCDate() + 1); else if (bucket === "week") next.setUTCDate(next.getUTCDate() + 7); else next.setUTCMonth(next.getUTCMonth() + 1);
    const x = by.get(key); const revenue = n(x?.revenue); const missing = n(x?.missing);
    const profit = withProfit && x && missing === 0 && x.profit != null ? Math.round(n(x.profit)) : withProfit && !x ? 0 : null;
    const label = bucket === "month" ? cur.toLocaleDateString("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" }) : `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    out.push({ key, label, from: key, to: new Date(next.getTime() - DAY).toISOString().slice(0, 10), revenueCents: revenue, orders: n(x?.orders),
      profitCents: profit, marginRatio: profit != null && revenue > 0 ? profit / revenue : null, site: n(x?.site), ml: n(x?.ml), costEstimated: withProfit && !!x?.estimated });
    cur.setTime(next.getTime());
  }
  return out;
}

export type Reading = { key: string; tone: "success" | "warning" | "danger" | "info"; title: string; detail: string; href?: string; cta?: string };

export async function getBusinessOverview(user: SessionUser, raw: unknown) {
  const f = analyticsInput.parse(raw ?? {});
  const r = resolveRange(f); const pr = previousRange(r);
  const canFin = hasPermission(user, "finance.read"); const canCost = canFin && hasPermission(user, "costs.read");
  const canProducts = hasPermission(user, "products.read"); const canWrite = hasPermission(user, "products.write");
  const bucket = bucketOf(r.days);
  if (!canFin) return { filters: f, range: r, bucket, charts: null, readings: [] as Reading[], suggestions: [] as Suggestion[], stock: null, promos: null, visibility: { canFin, canCost } };

  const [cur, prev, stats, prevStats, funnel, cats] = await Promise.all([
    series(r, f, bucket, canCost), series(pr, f, bucket, canCost),
    productStats({ ...f, produto: undefined }, r, canCost), productStats({ ...f, produto: undefined }, pr, canCost),
    f.canal !== "mercado_livre" ? funnelFor(f, r) : Promise.resolve(null),
    db.category.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const [tCur, tPrev] = await Promise.all([periodTotals(r, f.canal, f.produto, f.categoria), periodTotals(pr, f.canal, f.produto, f.categoria)]);
  const scoped = f.produto ? stats.filter((s) => s.productId === f.produto) : stats;
  const top = [...scoped].filter((s) => s.unitsSold > 0).sort((a, b) => b.revenueCents - a.revenueCents).slice(0, 8);
  const prevBy = new Map(prevStats.map((s) => [s.productId, s]));

  // ---------------- estoque parado / risco (fatos do cadastro e do ritmo)
  const published = canProducts ? await db.product.findMany({ where: { status: "active", deletedAt: null, ...(f.categoria ? { categoryId: f.categoria } : {}) },
    select: { id: true, name: true, stockOnHandCached: true, stockReservedCached: true } }) : [];
  const soldIds = new Set((await db.$queryRaw<{ id: string }[]>`SELECT DISTINCT product_id::text AS id FROM v_sale_lines_profit WHERE ordered_at >= ${new Date(Date.now() - 60 * DAY)}`).map((x) => x.id));
  const stale = published.filter((p) => p.stockOnHandCached - p.stockReservedCached > 0 && !soldIds.has(p.id)).map((p) => ({ id: p.id, name: p.name, available: p.stockOnHandCached - p.stockReservedCached }))
    .sort((a, b) => b.available - a.available);
  const outOfStock = published.filter((p) => p.stockOnHandCached - p.stockReservedCached <= 0);
  const withSitePrice = new Set((await db.channelPrice.findMany({ where: { isActive: true, channel: { code: "site" }, productId: { in: published.map((p) => p.id) } }, select: { productId: true } })).map((x) => x.productId));
  const noPrice = published.filter((p) => !withSitePrice.has(p.id));
  const lowCover = scoped.filter((s) => s.daysOfCover != null && s.daysOfCover <= 14 && s.unitsSold >= 3).sort((a, b) => a.daysOfCover! - b.daysOfCover!);

  // ---------------- leituras de negócio (cada uma com o número que a sustenta)
  const R: Reading[] = [];
  const dRev = tPrev.revenueCents > 0 ? (tCur.revenueCents - tPrev.revenueCents) / tPrev.revenueCents : null;
  if (dRev != null && dRev >= 0.1) R.push({ key: "receita_sobe", tone: "success", title: `Faturamento ${Math.round(dRev * 100)}% acima do período anterior`, detail: "Mesma duração, mesmos filtros. Veja quais produtos puxaram.", href: `/admin/indicadores/faturamento`, cta: "Ver pedidos" });
  if (dRev != null && dRev <= -0.3 && tPrev.revenueCents > 0) R.push({ key: "queda", tone: "danger", title: `Queda de ${Math.round(-dRev * 100)}% no faturamento`, detail: "Queda anormal vs o período anterior de mesma duração. Compare canais e produtos antes de agir.", href: `/admin/canais`, cta: "Comparar canais" });
  const growing = scoped.map((s) => ({ s, p: prevBy.get(s.productId)?.unitsSold ?? 0 })).filter((x) => x.s.unitsSold >= 3 && x.p > 0 && (x.s.unitsSold - x.p) / x.p >= 0.3).sort((a, b) => b.s.unitsSold - a.s.unitsSold).slice(0, 3);
  for (const g of growing) R.push({ key: `cresce:${g.s.productId}`, tone: "success", title: `${g.s.name}: vendas em alta`, detail: `${g.s.unitsSold} un. agora × ${g.p} no período anterior (+${Math.round(((g.s.unitsSold - g.p) / g.p) * 100)}%).`, href: `/admin/produtos/${g.s.productId}?aba=desempenho`, cta: "Ver produto" });
  const falling = scoped.map((s) => ({ s, p: prevBy.get(s.productId)?.unitsSold ?? 0 })).filter((x) => x.p >= 5 && x.s.unitsSold <= x.p * 0.5).sort((a, b) => b.p - a.p).slice(0, 3);
  for (const g of falling) R.push({ key: `cai:${g.s.productId}`, tone: "warning", title: `${g.s.name}: vendas caíram pela metade`, detail: `${g.s.unitsSold} un. agora × ${g.p} no período anterior.`, href: `/admin/produtos/${g.s.productId}?aba=desempenho`, cta: "Investigar" });
  if (noPrice.length) R.push({ key: "sem_preco", tone: "danger", title: `${noPrice.length} produto(s) publicado(s) sem preço no site`, detail: noPrice.slice(0, 3).map((p) => p.name).join(", "), href: "/admin/precos", cta: "Definir preços" });
  if (outOfStock.length) R.push({ key: "sem_estoque", tone: "warning", title: `${outOfStock.length} produto(s) publicado(s) sem estoque`, detail: outOfStock.slice(0, 3).map((p) => p.name).join(", "), href: "/admin/estoque?low=1", cta: "Ver estoque" });
  for (const s of lowCover.slice(0, 2)) R.push({ key: `cobertura:${s.productId}`, tone: "warning", title: `${s.name}: estoque para ~${s.daysOfCover} dia(s)`, detail: `No ritmo do período (${s.unitsSold} un.). Estimativa, não previsão.`, href: `/admin/produtos/${s.productId}?aba=estoque`, cta: "Repor" });
  const siteConv = funnel?.finalConversion ?? null;
  const lowConv = scoped.filter((s) => !s.lowSample && s.viewSessions >= 30 && siteConv != null && (s.conversion ?? 0) < siteConv * 0.5).sort((a, b) => b.viewSessions - a.viewSessions).slice(0, 2);
  for (const s of lowConv) R.push({ key: `conv_baixa:${s.productId}`, tone: "warning", title: `${s.name}: muitas visitas, pouca compra`, detail: `${s.viewSessions} sessões e conversão ${((s.conversion ?? 0) * 100).toFixed(1).replace(".", ",")}% (site: ${((siteConv ?? 0) * 100).toFixed(1).replace(".", ",")}%). Pode merecer revisão de preço, frete ou página.`, href: `/admin/analytics/produtos`, cta: "Comparar" });
  const goodConv = scoped.filter((s) => !s.lowSample && s.viewSessions >= 30 && (s.conversion ?? 0) >= 0.05).sort((a, b) => (b.conversion ?? 0) - (a.conversion ?? 0)).slice(0, 2);
  for (const s of goodConv) R.push({ key: `conv_boa:${s.productId}`, tone: "info", title: `${s.name}: boa conversão`, detail: `${((s.conversion ?? 0) * 100).toFixed(1).replace(".", ",")}% das visitas compram — potencial para promoção curta ou upsell.`, href: canWrite ? "/admin/promocoes?aba=sugestoes" : `/admin/produtos/${s.productId}`, cta: canWrite ? "Ver sugestões" : "Ver produto" });
  const insights = await getInsights(user, { ...f, canal: f.canal }).catch(() => null);
  for (const i of (insights?.insights ?? []).filter((x) => x.severity === "importante").slice(0, 2)) R.push({ key: `insight:${i.id}`, tone: "danger", title: i.title, detail: i.suggestedAction, href: i.href, cta: "Ver insight" });

  const [promos, sug] = await Promise.all([
    canProducts ? Promise.all([promotionsSummary(user, r), db.promotion.count({ where: { isActive: true, publishedAt: { not: null }, startsAt: { lte: new Date() }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] } })]) : Promise.resolve(null),
    canWrite ? getSuggestions(user).catch(() => null) : Promise.resolve(null),
  ]);
  const TONE_ORDER = { danger: 0, warning: 1, success: 2, info: 3 } as const;
  return {
    filters: f, range: r, bucket, categories: cats, visibility: { canFin, canCost },
    totals: { current: tCur, previous: tPrev },
    charts: { current: cur, previous: prev,
      channels: { site: cur.reduce((s, x) => s + x.site, 0), ml: cur.reduce((s, x) => s + x.ml, 0) },
      top: top.map((s) => ({ id: s.productId, name: s.name, units: s.unitsSold, revenueCents: s.revenueCents, marginRatio: canCost ? s.marginRatio : null })),
      funnel },
    readings: R.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]),
    stock: canProducts ? { stale: stale.slice(0, 6), staleCount: stale.length, outOfStock: outOfStock.length, noPrice: noPrice.length } : null,
    promos: promos ? { summary: promos[0], active: promos[1] } : null,
    suggestions: sug?.suggestions.slice(0, 3) ?? [],
  };
}
export type BusinessOverview = Awaited<ReturnType<typeof getBusinessOverview>>;
