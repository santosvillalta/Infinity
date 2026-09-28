/**
 * SUGESTÕES DE PROMOÇÃO (Etapa 26A.4) — determinísticas e EXPLICÁVEIS. Nenhuma é aplicada sozinha: o CTA leva ao
 * assistente PRÉ-PREENCHIDO (a pessoa revisa a prévia de impacto e confirma) ou à tela certa (Preços, para faixa por
 * quantidade). Sem IA, sem texto de cliente.
 *
 * Fontes (as mesmas do resto do painel): `productStats` (visitas/carrinho/conversão por sessão + vendas da view do
 * Financeiro + estoque), vendas por período, pares comprados juntos (`order_items`), preço regular do site, custo
 * vigente, calendário comercial. Parâmetros em `config/promotions.ts: suggestionConfig` (propostas — NEEDS_REVIEW).
 *
 * Desconto sugerido: padrão, limitado pelo teto e pela MARGEM MÍNIMA da loja quando há custo (`maxPercentForMargin`);
 * sem custo → desconto conservador + risco "margem desconhecida"; sem espaço de margem → a sugestão NÃO aparece.
 * Impacto: "custo do desconto no ritmo atual" (quanto a loja deixa de receber se NÃO vier venda extra) e "vendas extras
 * para empatar o lucro" — nunca "aumento de vendas garantido".
 */
import { db } from "@/lib/db";
import { percentOf } from "@/lib/money";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { costAt } from "@/modules/costs/costs.service";
import { getMinMarginPercent, getTaxRatePercent } from "@/modules/settings/settings.service";
import { analyticsInput, productStats, type ProductStat } from "@/modules/analytics/analytics.service";
import { previousRange, type Range } from "@/modules/insights/insights.service";
import { suggestionConfig as C } from "@config/promotions";
import { maxPercentForMargin, promoUnitPrice } from "./promotion-model";
import { listCalendar } from "./calendar";
import type { SUGGESTION_TYPES } from "./promotions.service";

export type SuggestionType = (typeof SUGGESTION_TYPES)[number];
export const SUGGESTION_LABEL: Record<SuggestionType, string> = {
  champion: "Produto campeão", stale: "Estoque parado", conversion: "Boa conversão", cart: "Carrinho sem compra", pair: "Kit complementar",
  bulk: "Promoção de quantidade", reactivation: "Reativação", flash: "Oferta relâmpago", category: "Promoção por categoria", seasonal: "Data comercial próxima",
};
export type Suggestion = {
  key: string; type: SuggestionType; title: string; reason: string; evidence: string[];
  products: { id: string; name: string; sku: string }[]; category: { id: string; name: string } | null;
  period: { start: string; end: string; days: number };
  discount: { type: "percent"; value: number; maxSafePercent: number | null } | null;
  impact: { baselineUnits: number; baselineRevenueCents: number | null; discountCostCents: number | null; breakEvenExtraUnits: number | null; note: string };
  risk: { level: "baixo" | "médio" | "alto"; reason: string };
  notes: string[];
  cta: { kind: "wizard" | "prices"; href: string; label: string };
};

const DAY = 86_400_000;
const spToday = (now: Date) => new Date(now.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type PriceBasis = { offerId: string; packQty: number; regularCents: number; unitCostCents: number | null };

/** Opção de venda de referência por produto: a de menor pacote com preço ativo no site. */
async function priceBasis(productIds: string[]): Promise<Map<string, PriceBasis>> {
  if (!productIds.length) return new Map();
  const rows = await db.channelPrice.findMany({ where: { productId: { in: productIds }, isActive: true, channel: { code: "site" }, offer: { isActive: true } },
    select: { productId: true, regularPriceCents: true, offer: { select: { id: true, packQty: true } } }, orderBy: { offer: { packQty: "asc" } } });
  const out = new Map<string, PriceBasis>();
  for (const r of rows) if (r.offer && !out.has(r.productId)) out.set(r.productId, { offerId: r.offer.id, packQty: r.offer.packQty, regularCents: r.regularPriceCents, unitCostCents: await costAt(r.productId) });
  return out;
}

type Ctx = { taxRate: number; feeRate: number; feeFixed: number; minMargin: number; canCost: boolean; basis: Map<string, PriceBasis> };

/** Desconto seguro e impacto de UM produto no ritmo atual. null = não há espaço de margem para desconto. */
function econ(ctx: Ctx, productId: string, unitsInPeriod: number, periodDays: number, lookbackDays: number, wanted: number) {
  const b = ctx.basis.get(productId);
  if (!b) return null;
  const packCost = b.unitCostCents == null ? null : b.unitCostCents * b.packQty;
  const maxSafe = maxPercentForMargin(b.regularCents, packCost, ctx.taxRate, ctx.feeRate + (b.regularCents > 0 ? ctx.feeFixed / b.regularCents : 0), ctx.minMargin);
  let pct = packCost == null ? C.unknownCostPercent : Math.min(wanted, C.maxPercent, maxSafe ?? 0);
  if (pct < C.minPercent) return null;
  pct = Math.round(pct);
  const promo = promoUnitPrice(b.regularCents, "percent", pct);
  const expectedUnits = (unitsInPeriod / Math.max(1, lookbackDays)) * periodDays;
  const profitAt = (price: number) => (packCost == null ? null : price - packCost - percentOf(price, ctx.taxRate * 100) - (percentOf(price, ctx.feeRate * 100) + ctx.feeFixed));
  const p0 = profitAt(b.regularCents), p1 = profitAt(promo);
  return { pct, maxSafe, packCost, regular: b.regularCents, promo, expectedUnits,
    discountCost: Math.round((b.regularCents - promo) * expectedUnits),
    breakEven: p0 != null && p1 != null && p1 > 0 && expectedUnits > 0 ? Math.max(0, Math.ceil(expectedUnits * (p0 / p1) - expectedUnits)) : null };
}

function build(ctx: Ctx, t: SuggestionType, key: string, title: string, reason: string, evidence: string[], products: { id: string; name: string; sku: string }[], start: string, days: number,
  lookbackDays: number, unitsById: Map<string, number>, wanted: number, extraNotes: string[] = [], category: Suggestion["category"] = null): Suggestion | null {
  const ec = products.map((p) => ({ p, e: econ(ctx, p.id, unitsById.get(p.id) ?? 0, days, lookbackDays, wanted) })).filter((x) => x.e);
  if (!ec.length) return null;
  const pct = Math.min(...ec.map((x) => x.e!.pct));
  const maxSafe = ec.some((x) => x.e!.maxSafe == null) ? null : Math.min(...ec.map((x) => x.e!.maxSafe!));
  const baselineUnits = Math.round(ec.reduce((s, x) => s + x.e!.expectedUnits, 0) * 10) / 10;
  const unknownCost = ec.some((x) => x.e!.packCost == null);
  const discountCost = ec.reduce((s, x) => s + x.e!.discountCost, 0);
  const breakEven = ec.every((x) => x.e!.breakEven != null) ? ec.reduce((s, x) => s + x.e!.breakEven!, 0) : null;
  const notes = [...extraNotes];
  if (ec.length < products.length) notes.push(`${products.length - ec.length} produto(s) ficaram de fora: sem preço no site ou sem margem para desconto.`);
  if (unknownCost) notes.push("Há produto sem custo cadastrado: a margem com desconto é desconhecida (desconto conservador).");
  const risk: Suggestion["risk"] = unknownCost ? { level: "médio", reason: "Margem desconhecida em parte dos produtos." }
    : maxSafe != null && pct >= maxSafe - 2 ? { level: "médio", reason: `Desconto perto do limite que mantém a margem mínima (${maxSafe}%).` }
    : baselineUnits < 1 ? { level: "baixo", reason: "Pouca venda no ritmo atual: o desconto custa pouco, mas o efeito é incerto." }
    : { level: "baixo", reason: "Desconto dentro da margem mínima da loja." };
  const end = addDaysIso(start, days - 1);
  const q = new URLSearchParams({ sugestao: key });
  return { key, type: t, title, reason, evidence, products: ec.map((x) => x.p), category, period: { start, end, days },
    discount: { type: "percent", value: pct, maxSafePercent: ctx.canCost ? maxSafe : null },
    impact: { baselineUnits, baselineRevenueCents: null, discountCostCents: discountCost, breakEvenExtraUnits: ctx.canCost ? breakEven : null,
      note: `Estimativa pelo ritmo das últimas semanas (${baselineUnits.toLocaleString("pt-BR")} un. em ${days} dia(s) sem promoção). Se não vier venda extra, o desconto custa cerca de ${brl(discountCost)}${ctx.canCost && breakEven != null ? `; para empatar o lucro seriam necessárias ~${breakEven} venda(s) a mais` : ""}. Não é previsão de aumento.` },
    risk: ctx.canCost ? risk : { level: risk.level, reason: unknownCost ? risk.reason : "Avaliado pela margem mínima da loja." }, notes,
    cta: { kind: "wizard", href: `/admin/promocoes/nova?${q.toString()}`, label: "Pré-configurar promoção" } };
}

/** Todas as sugestões do momento (ou só uma, por chave — para pré-preencher o assistente). Somente leitura. */
export async function getSuggestions(user: SessionUser, opts: { now?: Date; onlyKey?: string } = {}): Promise<{ suggestions: Suggestion[]; empty: { type: SuggestionType; reason: string }[] }> {
  requirePermission(user, "products.write");
  const now = opts.now ?? new Date();
  const canCost = hasPermission(user, "costs.read");
  const t0 = spToday(now); const tomorrow = addDaysIso(t0, 1);
  const r: Range = { from: new Date(now.getTime() - C.lookbackDays * DAY), to: now, days: C.lookbackDays, label: `últimos ${C.lookbackDays} dias` };
  const pr = previousRange(r);
  const f = analyticsInput.parse({});
  const [stats, prevStats, taxPct, minMarginPct, site] = await Promise.all([productStats(f, r, canCost), productStats(f, pr, canCost), getTaxRatePercent(), getMinMarginPercent(), db.salesChannel.findUnique({ where: { code: "site" }, select: { id: true } })]);
  const fee = site ? await db.channelFeeRule.findFirst({ where: { channelId: site.id, validFrom: { lte: now } }, orderBy: { validFrom: "desc" } }) : null;
  const active = await db.promotion.findMany({ where: { isActive: true, publishedAt: { not: null }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, select: { scope: true, items: { select: { productId: true } } } });
  const inPromo = new Set(active.flatMap((a) => a.items.map((x) => x.productId)));
  const storeWide = active.some((a) => a.scope === "all");
  const published = await db.product.findMany({ where: { status: "active", deletedAt: null }, select: { id: true, name: true, sku: true, categoryId: true, stockOnHandCached: true, stockReservedCached: true, category: { select: { id: true, name: true } } } });
  const pub = new Map(published.map((p) => [p.id, p]));
  const basis = await priceBasis(published.map((p) => p.id));
  const ctx: Ctx = { taxRate: taxPct / 100, feeRate: fee ? Number(fee.feePercent) / 100 : 0, feeFixed: fee?.feeFixedCents ?? 0, minMargin: minMarginPct / 100, canCost, basis };
  const units = new Map(stats.map((s) => [s.productId, s.unitsSold]));
  const ref = (id: string) => { const p = pub.get(id)!; return { id: p.id, name: p.name, sku: p.sku }; };
  const eligible = (s: ProductStat) => pub.has(s.productId) && !inPromo.has(s.productId) && basis.has(s.productId);
  const out: Suggestion[] = []; const empty: { type: SuggestionType; reason: string }[] = [];
  const push = (t: SuggestionType, list: (Suggestion | null)[], emptyReason: string) => { const ok = list.filter((x): x is Suggestion => !!x).slice(0, C.perType); if (ok.length) out.push(...ok); else empty.push({ type: t, reason: emptyReason }); };
  const pctMargin = (s: ProductStat) => (s.marginRatio == null ? "margem —" : `margem ${(s.marginRatio * 100).toFixed(0)}%`);

  // 1. campeão: entre os mais vendidos, com folga de margem (ou sem custo, com risco)
  const champions = stats.filter((s) => eligible(s) && s.unitsSold >= 3).sort((a, b) => b.unitsSold - a.unitsSold).slice(0, C.championTop)
    .filter((s) => s.marginRatio == null || s.marginRatio * 100 >= minMarginPct + C.championMarginBufferPp);
  push("champion", champions.map((s) => build(ctx, "champion", `champion:${s.productId}`, `${s.name}: produto campeão — vale promover para ganhar volume`,
    `Está entre os mais vendidos dos ${C.lookbackDays} dias${s.marginRatio != null ? " e tem margem acima do mínimo com folga" : ""}. Um desconto moderado pode aumentar o volume sem comprometer o resultado.`,
    [`${s.unitsSold} un. vendidas em ${C.lookbackDays} dias`, pctMargin(s), `${s.viewSessions} sessão(ões) de visita`], [ref(s.productId)], tomorrow, C.durations.champion, C.lookbackDays, units, C.defaultPercent)),
    "Nenhum produto com vendas suficientes (≥ 3 un. no período) e margem com folga.");

  // 2. estoque parado: com estoque e sem venda há staleDays
  const staleSince = new Date(now.getTime() - C.staleDays * DAY);
  const recentSales = new Set((await db.$queryRaw<{ product_id: string }[]>`SELECT DISTINCT product_id::text FROM v_sale_lines_profit WHERE ordered_at >= ${staleSince}`).map((x) => x.product_id));
  const stale = published.filter((p) => !recentSales.has(p.id) && !inPromo.has(p.id) && basis.has(p.id) && p.stockOnHandCached - p.stockReservedCached >= C.staleMinAvailable)
    .sort((a, b) => (b.stockOnHandCached - b.stockReservedCached) - (a.stockOnHandCached - a.stockReservedCached));
  push("stale", stale.slice(0, C.perType).map((p) => build(ctx, "stale", `stale:${p.id}`, `${p.name}: estoque parado — desconto controlado`,
    `Tem ${p.stockOnHandCached - p.stockReservedCached} un. disponíveis e nenhuma venda nos últimos ${C.staleDays} dias. Um desconto por tempo limitado pode girar o estoque.`,
    [`Disponível: ${p.stockOnHandCached - p.stockReservedCached} un.`, `0 venda em ${C.staleDays} dias`], [ref(p.id)], tomorrow, C.durations.stale, C.lookbackDays, units, 15,
    ["Antes de dar desconto, confira se o problema não é preço, foto ou descrição (visitas baixas indicam visibilidade)."])),
    `Nenhum produto publicado com estoque e sem venda há ${C.staleDays} dias.`);

  // 3. boa conversão: tentar promoção curta
  const conv = stats.filter((s) => eligible(s) && !s.lowSample && s.viewSessions >= C.goodConversionMinSessions && (s.conversion ?? 0) >= C.goodConversionRate)
    .sort((a, b) => (b.conversion ?? 0) - (a.conversion ?? 0));
  push("conversion", conv.map((s) => build(ctx, "conversion", `conversion:${s.productId}`, `${s.name}: boa conversão — teste uma promoção curta`,
    `Quem visita costuma comprar (${((s.conversion ?? 0) * 100).toFixed(1).replace(".", ",")}% das sessões). Uma promoção curta pode trazer mais volume enquanto o interesse existe.`,
    [`${s.viewSessions} sessões de visita`, `conversão ${((s.conversion ?? 0) * 100).toFixed(1).replace(".", ",")}%`], [ref(s.productId)], tomorrow, C.durations.conversion, C.lookbackDays, units, 8)),
    `Sem produto com conversão ≥ ${C.goodConversionRate * 100}% e ao menos ${C.goodConversionMinSessions} sessões (dados de visita insuficientes).`);

  // 4. carrinho sem compra
  const cart = stats.filter((s) => eligible(s) && s.cartSessions >= C.cartMinSessions && (s.abandonment ?? 0) >= C.cartAbandonRate).sort((a, b) => b.cartSessions - a.cartSessions);
  push("cart", cart.map((s) => build(ctx, "cart", `cart:${s.productId}`, `${s.name}: vai ao carrinho, mas não fecha`,
    `${s.cartSessions} sessões colocaram no carrinho e ${Math.round((s.abandonment ?? 0) * 100)}% não compraram. Um desconto curto pode destravar — confira também frete e prazo.`,
    [`${s.cartSessions} sessões com carrinho`, `abandono ${Math.round((s.abandonment ?? 0) * 100)}%`], [ref(s.productId)], tomorrow, C.durations.cart, C.lookbackDays, units, 7,
    ["Abandono alto pode ser frete ou prazo, não preço — veja “Funil de compra” antes."])),
    `Sem produto com ≥ ${C.cartMinSessions} sessões de carrinho e abandono ≥ ${C.cartAbandonRate * 100}%.`);

  // 5. kit complementar: comprados juntos
  const pairs = await db.$queryRaw<{ a: string; b: string; n: bigint }[]>`
    SELECT a.product_id::text AS a, b.product_id::text AS b, COUNT(DISTINCT a.order_id) AS n
    FROM order_items a JOIN order_items b ON a.order_id = b.order_id AND a.product_id < b.product_id JOIN orders o ON o.id = a.order_id
    WHERE o.status IN ('paid','preparing','shipped','delivered') AND o.placed_at >= ${new Date(now.getTime() - 180 * DAY)}
    GROUP BY 1, 2 HAVING COUNT(DISTINCT a.order_id) >= ${C.pairMinOrders} ORDER BY n DESC LIMIT 10`;
  push("pair", pairs.filter((x) => pub.has(x.a) && pub.has(x.b) && !inPromo.has(x.a) && !inPromo.has(x.b)).map((x) => build(ctx, "pair", `pair:${x.a}:${x.b}`,
    `${pub.get(x.a)!.name} + ${pub.get(x.b)!.name}: comprados juntos`, `Aparecem juntos em ${Number(x.n)} pedidos nos últimos 180 dias. Uma promoção nos dois pode aumentar o ticket.`,
    [`${Number(x.n)} pedidos com os dois`], [ref(x.a), ref(x.b)], tomorrow, C.durations.pair, C.lookbackDays, units, 6,
    ["Hoje a promoção dá desconto em cada item separadamente — desconto só na compra conjunta (kit) ainda não existe (preparado para o futuro)."])),
    `Nenhum par de produtos comprado junto em ≥ ${C.pairMinOrders} pedidos nos últimos 180 dias.`);

  // 6. quantidade: vende em vários pacotes → faixa de preço (tela de Preços)
  const bulk = await db.$queryRaw<{ product_id: string; orders: bigint; bulk: bigint }[]>`
    SELECT oi.product_id::text, COUNT(DISTINCT oi.order_id) AS orders, COUNT(DISTINCT oi.order_id) FILTER (WHERE oi.quantity >= ${C.bulkMinQty}) AS bulk
    FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status IN ('paid','preparing','shipped','delivered') AND o.placed_at >= ${new Date(now.getTime() - 90 * DAY)}
    GROUP BY 1 HAVING COUNT(DISTINCT oi.order_id) >= ${C.bulkMinOrders}`;
  const bulkOk = bulk.filter((b) => pub.has(b.product_id) && Number(b.bulk) / Number(b.orders) >= C.bulkShare);
  if (bulkOk.length) for (const b of bulkOk.slice(0, C.perType)) {
    const p = pub.get(b.product_id)!; const basisOffer = basis.get(p.id);
    out.push({ key: `bulk:${p.id}`, type: "bulk", title: `${p.name}: clientes compram em quantidade`, reason: `${Math.round((Number(b.bulk) / Number(b.orders)) * 100)}% dos pedidos levam ${C.bulkMinQty}+ pacotes. Uma FAIXA de preço por quantidade (em Preços) premia o volume sem baixar o preço de quem compra pouco.`,
      evidence: [`${Number(b.bulk)} de ${Number(b.orders)} pedidos com ${C.bulkMinQty}+ pacotes (90 dias)`], products: [{ id: p.id, name: p.name, sku: p.sku }], category: null,
      period: { start: tomorrow, end: tomorrow, days: 0 }, discount: null,
      impact: { baselineUnits: 0, baselineRevenueCents: null, discountCostCents: null, breakEvenExtraUnits: null, note: "Faixa por quantidade é preço permanente, não campanha — o impacto aparece na tela de Preços." },
      risk: { level: "baixo", reason: "Só quem compra mais paga menos." }, notes: ["Atenção: pela regra atual, uma promoção ativa vence a faixa por quantidade."],
      cta: { kind: "prices", href: basisOffer ? `/admin/precos/${basisOffer.offerId}` : "/admin/precos", label: "Revisar faixas em Preços" } });
  } else empty.push({ type: "bulk", reason: `Sem produto com ≥ ${C.bulkMinOrders} pedidos em 90 dias e ≥ ${C.bulkShare * 100}% deles com ${C.bulkMinQty}+ pacotes.` });

  // 7. reativação: vendia no período anterior, parou agora
  const prevUnits = new Map(prevStats.map((s) => [s.productId, s.unitsSold]));
  const reac = [...prevUnits.entries()].filter(([id, u]) => u >= C.reactivationMinPastUnits && (units.get(id) ?? 0) === 0 && pub.has(id) && !inPromo.has(id) && basis.has(id));
  push("reactivation", reac.map(([id, u]) => build(ctx, "reactivation", `reactivation:${id}`, `${pub.get(id)!.name}: parou de vender`,
    `Vendeu ${u} un. nos ${C.lookbackDays} dias anteriores e nenhuma nos últimos ${C.lookbackDays}. Uma campanha curta pode reativar a demanda.`,
    [`${u} un. antes · 0 agora`], [ref(id)], tomorrow, C.durations.reactivation, C.lookbackDays, prevUnits, 8)),
    `Nenhum produto que vendia (≥ ${C.reactivationMinPastUnits} un.) e parou.`);

  // 8. oferta relâmpago: o campeão de maior conversão, 1 dia
  const flash = stats.filter((s) => eligible(s) && s.unitsSold >= 3).sort((a, b) => (b.conversion ?? 0) - (a.conversion ?? 0) || b.unitsSold - a.unitsSold)[0];
  push("flash", [flash ? build(ctx, "flash", `flash:${flash.productId}`, `${flash.name}: oferta relâmpago de 1 dia`,
    "Produto que vende bem: um desconto de um dia gera senso de oportunidade. Divulgue antes (e-mail/redes) para funcionar.",
    [`${flash.unitsSold} un. vendidas`, `conversão ${flash.conversion == null ? "—" : `${(flash.conversion * 100).toFixed(1).replace(".", ",")}%`}`], [ref(flash.productId)], tomorrow, C.durations.flash, C.lookbackDays, units, 12) : null],
    "Sem produto com vendas suficientes para uma oferta relâmpago.");

  // 9. categoria com vários parados
  const byCat = new Map<string, typeof stale>();
  for (const p of stale) if (p.category) byCat.set(p.category.id, [...(byCat.get(p.category.id) ?? []), p]);
  push("category", [...byCat.entries()].filter(([, l]) => l.length >= 3).map(([cid, l]) => { const cat = l[0].category!;
    const s = build(ctx, "category", `category:${cid}`, `${cat.name}: vários produtos parados`, `${l.length} produtos da categoria estão com estoque e sem venda há ${C.staleDays} dias. Uma promoção da categoria dá visibilidade ao conjunto.`,
      [`${l.length} produtos parados`], l.slice(0, 20).map((p) => ref(p.id)), tomorrow, C.durations.category, C.lookbackDays, units, 10, [], { id: cid, name: cat.name });
    return s; }), "Nenhuma categoria com 3+ produtos parados.");

  // 10. sazonal: datas na janela de preparação
  if (!storeWide) {
    const cal = (await listCalendar(user, now, 60)).filter((e) => e.phase !== "futuro").slice(0, 3);
    const top = stats.filter((s) => eligible(s) && s.unitsSold > 0).sort((a, b) => b.unitsSold - a.unitsSold).slice(0, 5);
    push("seasonal", cal.map((e) => top.length ? build(ctx, "seasonal", `seasonal:${e.key}`, `${e.name}: prepare uma campanha`,
      `${e.phase === "em_andamento" ? "A data está em andamento" : `Faltam ${e.daysToStart} dia(s)`} — é a janela de preparação. Sugestão: os produtos que mais vendem, com desconto moderado.${e.note ? ` ${e.note}` : ""}`,
      [`${e.start === e.end ? e.start.split("-").reverse().join("/") : `${e.start.split("-").reverse().join("/")} a ${e.end.split("-").reverse().join("/")}`}`], top.map((s) => ref(s.productId)), e.start <= t0 ? tomorrow : e.start,
      Math.max(1, Math.min(C.durations.seasonal, Math.round((Date.parse(`${e.end}T00:00:00Z`) - Date.parse(`${e.start <= t0 ? tomorrow : e.start}T00:00:00Z`)) / DAY) + 1)), C.lookbackDays, units, C.defaultPercent) : null),
      top.length ? "Nenhuma data comercial na janela de preparação nos próximos 60 dias." : "Sem produtos com venda para compor uma campanha sazonal.");
  }
  const list = opts.onlyKey ? out.filter((s) => s.key === opts.onlyKey) : out;
  return { suggestions: list, empty: opts.onlyKey ? [] : empty };
}
