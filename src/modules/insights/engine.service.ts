/**
 * MOTOR DE INSIGHTS EXPLICÁVEIS — Etapa 23D.1. Determinístico, sem IA.
 * DADOS (analytics.service 23C.2 + view do Financeiro) → DETECÇÃO (regras) → EVIDÊNCIA (números) →
 * CONFIANÇA (amostra + tamanho do efeito + consistência) → AÇÃO SUGERIDA (texto; nada é alterado).
 * Linguagem: associação, nunca causa. Amostra abaixo do mínimo → "Dados insuficientes para conclusão".
 * Limiares: config/insights.ts (só o servidor lê).
 */
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { INSIGHT_THRESHOLDS as T } from "@config/insights";
import { analyticsInput, productStats, funnelFor, moneyByProduct, type ProductStat } from "@/modules/analytics/analytics.service";
import { resolveRange, previousRange, type Range } from "@/modules/insights/insights.service";
import { getSetting } from "@/modules/settings/settings.service";
import { computeSearchInsights, type SearchEvidence } from "@/modules/search/search-insights.service";

export const INSIGHT_TYPES = ["interesse_sem_conversao", "carrinho_sem_compra", "gargalo_checkout", "interesse_crescendo", "queda",
  "risco_estoque", "estoque_sem_giro", "diferenca_canais", "possivel_frete",
  // 24B.2.5 — busca (modules/search/search-insights.service.ts)
  "busca_sem_resultado", "alias_candidato", "oportunidade_catalogo", "busca_pouco_clique", "anomalia_busca"] as const;
export type InsightType = (typeof INSIGHT_TYPES)[number];
export const INSIGHT_TYPE_LABEL: Record<InsightType, string> = {
  interesse_sem_conversao: "Alto interesse, baixa conversão", carrinho_sem_compra: "Carrinho sem compra", gargalo_checkout: "Gargalo no checkout",
  interesse_crescendo: "Interesse crescendo", queda: "Queda de interesse ou conversão", risco_estoque: "Risco de estoque",
  estoque_sem_giro: "Estoque sem giro", diferenca_canais: "Diferença entre canais", possivel_frete: "Possível gargalo no frete",
  busca_sem_resultado: "Busca sem resultado", alias_candidato: "Possível termo para a busca", oportunidade_catalogo: "Possível oportunidade de catálogo",
  busca_pouco_clique: "Busca com poucos cliques", anomalia_busca: "Possível anomalia na busca",
};
export type Severity = "informacao" | "atencao" | "importante";
export const SEVERITY_LABEL: Record<Severity, string> = { importante: "Importante", atencao: "Atenção", informacao: "Informação" };
export type Confidence = "baixa" | "media" | "alta";

export type Evidence = { label: string; value: string; previous?: string };
export type Insight = {
  id: string; type: InsightType; title: string; description: string; severity: Severity;
  product?: { id: string; name: string; sku: string }; channel?: "site" | "mercado_livre" | "todos";
  period: string; evidence: Evidence[]; confidence: Confidence; confidenceReason: string; suggestedAction: string; href: string;
  /** Números que originaram o insight, para o Centro de Atenção (23D.3A). Margem só com costs.read. */
  metrics?: InsightMetrics;
  /** identidade do assunto quando não é produto/canal (ex.: a consulta de busca) — separa itens no Centro de Atenção */
  subject?: string;
  /** evidência estruturada de busca (drill-down e contexto da IA) */
  search?: SearchEvidence;
};
export type InsightMetrics = { sessions?: number; revenueCents?: number; unitsSold?: number; rate?: number; changeRel?: number; daysOfCover?: number; available?: number; priceDiffRel?: number; marginDiffPp?: number };
export type Insufficient = { type: InsightType; subject: string; reason: string };

export const insightsInput = analyticsInput.extend({
  severidade: z.enum(["informacao", "atencao", "importante"]).optional().catch(undefined),
  tipo: z.enum(INSIGHT_TYPES).optional().catch(undefined),
});
export type InsightsInput = z.infer<typeof insightsInput>;

const pct = (r: number | null | undefined) => (r == null ? "—" : `${(r * 100).toFixed(1).replace(".", ",")}%`);
const signedPct = (r: number) => `${r >= 0 ? "+" : ""}${Math.round(r * 100)}%`;
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** preço por unidade pode ter frações de centavo (ex.: pixel a R$ 0,50): 2 a 4 casas conforme o valor */
const brlUnit = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: c < 100 ? 4 : 2 });
const fmtPack = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));
const rel = (cur: number, prev: number) => (prev > 0 ? (cur - prev) / prev : null);

/**
 * Confiança explicável: amostra (0–2) + tamanho do efeito (0–1) + consistência (0–1).
 * ≥ 3 alta · 2 média · senão baixa. O motivo lista cada fator.
 */
export function confidenceOf(n: number, effectVsThreshold: number, consistent: boolean | null): { level: Confidence; reason: string } {
  const amostra = n >= T.confidenceHighN ? 2 : n >= T.confidenceMediumN ? 1 : 0;
  const efeito = effectVsThreshold >= T.strongEffectFactor ? 1 : 0;
  const consist = consistent ? 1 : 0;
  const pts = amostra + efeito + consist;
  const partes = [
    `amostra de ${n} sessão(ões)${amostra === 2 ? " (grande)" : amostra === 1 ? " (moderada)" : " (pequena)"}`,
    efeito ? "diferença bem acima do limite" : "diferença perto do limite",
    ...(consistent === null ? [] : [consistent ? "outra métrica aponta na mesma direção" : "outras métricas não confirmam"]),
  ];
  return { level: pts >= 3 ? "alta" : pts === 2 ? "media" : "baixa", reason: partes.join("; ") };
}

/** Links preservam só o período (e o produto quando faz sentido). */
function linkQs(f: InsightsInput, extra: Record<string, string | undefined> = {}) {
  const u = new URLSearchParams();
  if (f.periodo !== "30d") u.set("periodo", f.periodo);
  if (f.periodo === "personalizado") { if (f.de) u.set("de", f.de); if (f.ate) u.set("ate", f.ate); }
  for (const [k, v] of Object.entries(extra)) if (v) u.set(k, v);
  const s = u.toString(); return s ? `&${s}` : "";
}
const productLink = (id: string, f: InsightsInput, aba = "desempenho") => `/admin/produtos/${id}?aba=${aba}${linkQs(f)}`;

// ------------------------------------------------------------------ regras
function ruleInterestNoConversion(rows: ProductStat[], siteConversion: number | null, siteSessions: number, f: InsightsInput, r: Range, out: Insight[], ins: Insufficient[]) {
  if (siteConversion === null || siteSessions < T.minSessions) { ins.push({ type: "interesse_sem_conversao", subject: "site", reason: `O site teve ${siteSessions} sessão(ões) com visualização — menos que ${T.minSessions}, sem referência de conversão.` }); return; }
  for (const p of rows) {
    if (p.viewSessions < T.highInterestSessions) continue;
    const conv = p.conversion ?? 0;
    const limite = siteConversion * T.lowConversionVsSite;
    if (conv >= limite) continue;
    const effect = limite > 0 ? (limite - conv) / limite / T.lowConversionVsSite + 1 : 2;
    const c = confidenceOf(p.viewSessions, effect, (p.cartRate ?? 0) < siteConversion ? true : null);
    out.push({ id: `interesse_sem_conversao:${p.productId}`, type: "interesse_sem_conversao", severity: "atencao", product: prodRef(p), channel: "site", period: r.label,
      title: `${p.name}: muito interesse, pouca compra`,
      description: `${p.viewSessions} sessões viram o produto, mas a conversão foi ${pct(conv)} — abaixo da metade da média do site (${pct(siteConversion)}).`,
      evidence: [{ label: "Sessões que viram", value: String(p.viewSessions) }, { label: "Conversão do produto", value: pct(conv) }, { label: "Conversão média do site", value: pct(siteConversion) }, { label: "Adicionaram ao carrinho", value: `${p.cartSessions} (${pct(p.cartRate)})` }],
      confidence: c.level, confidenceReason: c.reason,
      suggestedAction: "Pode merecer revisão da página do produto: preço, fotos, descrição e disponibilidade. Compare com produtos de conversão maior.",
      href: productLink(p.productId, f), metrics: { sessions: p.viewSessions, rate: conv, revenueCents: p.revenueCents, unitsSold: p.unitsSold } });
  }
}

function ruleCartNoPurchase(rows: ProductStat[], f: InsightsInput, r: Range, out: Insight[], ins: Insufficient[]) {
  for (const p of rows) {
    if (p.cartSessions === 0) continue;
    if (p.cartSessions < T.cartMinSessions) { if (p.cartSessions >= 5) ins.push({ type: "carrinho_sem_compra", subject: p.name, reason: `${p.cartSessions} sessão(ões) com carrinho — menos que ${T.cartMinSessions}.` }); continue; }
    const taxa = p.purchaseSessions / p.cartSessions;
    if (taxa > T.cartToPurchaseMax) continue;
    const c = confidenceOf(p.cartSessions, taxa === 0 ? 2 : T.cartToPurchaseMax / taxa, p.checkoutSessions < p.cartSessions * 0.5);
    out.push({ id: `carrinho_sem_compra:${p.productId}`, type: "carrinho_sem_compra", severity: "atencao", product: prodRef(p), channel: "site", period: r.label,
      title: `${p.name}: vai ao carrinho e não é comprado`,
      description: `${p.cartSessions} sessões adicionaram ao carrinho e ${p.purchaseSessions} compraram (${pct(taxa)}).`,
      evidence: [{ label: "Sessões com carrinho", value: String(p.cartSessions) }, { label: "Iniciaram checkout", value: String(p.checkoutSessions) }, { label: "Compraram", value: String(p.purchaseSessions) }, { label: "Carrinho → compra", value: pct(taxa) }],
      confidence: c.level, confidenceReason: c.reason,
      suggestedAction: "Há associação entre o carrinho e o abandono. Pode valer revisar frete, prazo e preço final exibidos no carrinho e no checkout.",
      href: `/admin/analytics/etapa/cart?produto=${p.productId}${linkQs(f)}`, metrics: { sessions: p.cartSessions, rate: taxa, revenueCents: p.revenueCents, unitsSold: p.unitsSold } });
  }
}

function ruleCheckout(steps: { key: string; sessions: number }[], f: InsightsInput, r: Range, out: Insight[], ins: Insufficient[]) {
  const s = Object.fromEntries(steps.map((x) => [x.key, x.sessions])) as Record<string, number>;
  const pares = [["checkout", "payment", "Do início do checkout ao pagamento"], ["payment", "purchase", "Do pagamento iniciado à compra aprovada"]] as const;
  for (const [a, b, label] of pares) {
    const base = s[a] ?? 0;
    if (base < T.checkoutMinSessions) { if (base > 0) ins.push({ type: "gargalo_checkout", subject: label, reason: `${base} sessão(ões) na etapa — menos que ${T.checkoutMinSessions}.` }); continue; }
    const taxa = (s[b] ?? 0) / base;
    if (taxa >= T.checkoutStepMax) continue;
    const c = confidenceOf(base, taxa === 0 ? 2 : T.checkoutStepMax / taxa, null);
    out.push({ id: `gargalo_checkout:${a}`, type: "gargalo_checkout", severity: "importante", channel: "site", period: r.label,
      title: `Possível gargalo: ${label.toLowerCase()}`,
      description: `${base} sessões chegaram a esta etapa e ${s[b] ?? 0} passaram para a seguinte (${pct(taxa)}).`,
      evidence: [{ label: "Sessões na etapa", value: String(base) }, { label: "Seguiram adiante", value: String(s[b] ?? 0) }, { label: "Taxa", value: pct(taxa) }],
      confidence: c.level, confidenceReason: c.reason,
      suggestedAction: a === "checkout" ? "Pode merecer revisão do formulário de checkout e das opções de entrega." : "Pode merecer revisão do meio de pagamento (recusas, PIX expirado, configuração).",
      href: `/admin/analytics/etapa/${b}${linkQs(f).replace(/^&/, "?")}`, metrics: { sessions: base, rate: taxa } });
  }
}

function ruleTrends(cur: ProductStat[], prev: Map<string, ProductStat>, f: InsightsInput, r: Range, out: Insight[], ins: Insufficient[]) {
  for (const p of cur) {
    const q = prev.get(p.productId);
    const pv = q?.viewSessions ?? 0;
    if (pv < T.trendMinPrevious) { if (p.viewSessions >= T.trendMinPrevious) ins.push({ type: "interesse_crescendo", subject: p.name, reason: `Período anterior com ${pv} sessão(ões) — menos que ${T.trendMinPrevious}, sem base de comparação.` }); continue; }
    const d = rel(p.viewSessions, pv)!;
    const diff = p.viewSessions - pv;
    const carts = rel(p.cartSessions, q!.cartSessions);
    if (d >= T.growthMin && diff >= T.trendMinAbsolute) {
      const c = confidenceOf(Math.min(p.viewSessions, pv), d / T.growthMin, carts !== null ? carts > 0 : null);
      out.push({ id: `interesse_crescendo:${p.productId}`, type: "interesse_crescendo", severity: "informacao", product: prodRef(p), channel: "site", period: r.label,
        title: `${p.name}: interesse ${signedPct(d)}`,
        description: `Sessões que viram o produto passaram de ${pv} para ${p.viewSessions}${p.conversion != null && q!.conversion != null ? `; a conversão foi de ${pct(q!.conversion)} para ${pct(p.conversion)}` : ""}.`,
        evidence: [{ label: "Sessões que viram", value: String(p.viewSessions), previous: String(pv) }, { label: "Sessões com carrinho", value: String(p.cartSessions), previous: String(q!.cartSessions) }, { label: "Compras (sessões)", value: String(p.purchaseSessions), previous: String(q!.purchaseSessions) }],
        confidence: c.level, confidenceReason: c.reason,
        suggestedAction: `Confira se o estoque acompanha a demanda (disponível: ${p.available}).`,
        href: productLink(p.productId, f), metrics: { sessions: p.viewSessions, changeRel: d, revenueCents: p.revenueCents, unitsSold: p.unitsSold, available: p.available } });
    } else if (d <= -T.dropMin && -diff >= T.trendMinAbsolute) {
      const c = confidenceOf(Math.min(p.viewSessions, pv), -d / T.dropMin, carts !== null ? carts < 0 : null);
      out.push({ id: `queda:interesse:${p.productId}`, type: "queda", severity: "atencao", product: prodRef(p), channel: "site", period: r.label,
        title: `${p.name}: interesse ${signedPct(d)}`, description: `Sessões que viram o produto caíram de ${pv} para ${p.viewSessions}.`,
        evidence: [{ label: "Sessões que viram", value: String(p.viewSessions), previous: String(pv) }, { label: "Sessões com carrinho", value: String(p.cartSessions), previous: String(q!.cartSessions) }],
        confidence: c.level, confidenceReason: c.reason, suggestedAction: "Pode merecer revisão de visibilidade: publicação, preço, estoque e destaque na loja.", href: productLink(p.productId, f),
        metrics: { sessions: p.viewSessions, changeRel: d, revenueCents: p.revenueCents, unitsSold: p.unitsSold } });
    }
    // queda de conversão: exige base mínima nos dois períodos
    if (p.viewSessions >= T.minSessions && pv >= T.minSessions && p.conversion != null && q!.conversion != null && q!.conversion > 0) {
      const dc = (p.conversion - q!.conversion) / q!.conversion;
      if (dc <= -T.conversionDropRel && q!.conversion - p.conversion >= T.conversionDropPp) {
        const c = confidenceOf(Math.min(p.viewSessions, pv), -dc / T.conversionDropRel, d > 0 ? true : null);
        out.push({ id: `queda:conversao:${p.productId}`, type: "queda", severity: "atencao", product: prodRef(p), channel: "site", period: r.label,
          title: `${p.name}: conversão caiu de ${pct(q!.conversion)} para ${pct(p.conversion)}`,
          description: `${d >= 0 ? `O produto recebeu ${signedPct(d)} de sessões, mas` : "Além disso,"} a conversão caiu ${Math.round(-dc * 100)}% em relação ao período anterior.`,
          evidence: [{ label: "Conversão", value: pct(p.conversion), previous: pct(q!.conversion) }, { label: "Sessões que viram", value: String(p.viewSessions), previous: String(pv) }],
          confidence: c.level, confidenceReason: c.reason, suggestedAction: "Pode merecer revisão do que mudou no período: preço, frete, estoque ou página.", href: productLink(p.productId, f),
          metrics: { sessions: p.viewSessions, changeRel: dc, rate: p.conversion, revenueCents: p.revenueCents, unitsSold: p.unitsSold } });
      }
    }
  }
}

function ruleStockRisk(rows: ProductStat[], f: InsightsInput, r: Range, out: Insight[], ins: Insufficient[]) {
  for (const p of rows) {
    if (p.status !== "active" || p.unitsSold === 0) continue;
    if (p.unitsSold < T.stockMinUnitsSold) { if (p.available > 0) ins.push({ type: "risco_estoque", subject: p.name, reason: `${p.unitsSold} unidade(s) vendida(s) — menos que ${T.stockMinUnitsSold}, ritmo não estimável.` }); continue; }
    if (p.daysOfCover == null || p.daysOfCover > T.stockRiskDays) continue;
    const critico = p.daysOfCover <= T.stockCriticalDays;
    const c = confidenceOf(p.unitsSold * 10, T.stockRiskDays / Math.max(1, p.daysOfCover), null);
    out.push({ id: `risco_estoque:${p.productId}`, type: "risco_estoque", severity: critico ? "importante" : "atencao", product: prodRef(p), period: r.label,
      title: `${p.name}: estoque para cerca de ${p.daysOfCover} dia(s)`,
      description: `No ritmo do período (${p.unitsSold} unidade(s) em ${r.days} dia(s)), o disponível (${p.available}) dura cerca de ${p.daysOfCover} dia(s). É uma estimativa pelo ritmo passado, não uma previsão.`,
      evidence: [{ label: "Disponível", value: String(p.available) }, { label: "Vendidas no período", value: String(p.unitsSold) }, { label: "Ritmo", value: `${(p.unitsSold / Math.max(1, r.days)).toFixed(1).replace(".", ",")} un./dia` }],
      confidence: c.level, confidenceReason: `${c.reason}; baseado em ${p.unitsSold} unidade(s) vendida(s)`,
      suggestedAction: "Avalie repor o estoque ou ajustar o estoque mínimo.", href: productLink(p.productId, f, "estoque"),
      metrics: { unitsSold: p.unitsSold, daysOfCover: p.daysOfCover, revenueCents: p.revenueCents, available: p.available } });
  }
}

async function ruleNoSales(f: InsightsInput, out: Insight[]) {
  const desde = new Date(Date.now() - T.noSalesDays * 86_400_000);
  const rows = await db.$queryRaw<{ id: string; name: string; sku: string; available: number; published_at: Date | null; created_at: Date; last_sale: Date | null }[]>`
    WITH pub AS (
      SELECT p.*, (SELECT MAX(a.created_at) FROM audit_logs a WHERE a.entity_type = 'product' AND a.entity_id = p.id::text
                     AND a.action = 'product.status.changed' AND a.after->>'status' = 'active') AS published_at
      FROM products p WHERE p.status = 'active' AND p.deleted_at IS NULL AND p.kind = 'simple')
    SELECT p.id, p.name, p.sku, (p.stock_on_hand_cached - p.stock_reserved_cached) AS available, p.published_at, p.created_at,
           (SELECT MAX(l.ordered_at) FROM v_sale_lines_profit l WHERE l.product_id = p.id) AS last_sale
    FROM pub p
    WHERE p.stock_on_hand_cached - p.stock_reserved_cached > 0
      -- disponível na loja há mais que a janela: usa a data da ÚLTIMA publicação; sem registro, a de criação (com ressalva)
      AND COALESCE(p.published_at, p.created_at) < ${desde}
      AND NOT EXISTS (SELECT 1 FROM v_sale_lines_profit l WHERE l.product_id = p.id AND l.ordered_at >= ${desde})
      ${f.categoria ? Prisma.sql`AND p.category_id = ${f.categoria}::uuid` : Prisma.empty}
    ORDER BY available DESC LIMIT ${T.maxInsights}`;
  for (const p of rows) {
    out.push({ id: `estoque_sem_giro:${p.id}`, type: "estoque_sem_giro", severity: "informacao", product: { id: p.id, name: p.name, sku: p.sku }, period: `últimos ${T.noSalesDays} dias`,
      title: `${p.name}: ${p.available} unidade(s) sem venda há ${T.noSalesDays} dias ou mais`,
      description: `Produto na loja há mais de ${T.noSalesDays} dias, com estoque e nenhuma venda (em nenhum canal) no período. ${p.last_sale ? `Última venda: ${p.last_sale.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.` : "Nenhuma venda registrada."}`,
      evidence: [{ label: "Disponível", value: String(p.available) }, { label: "Vendas nos últimos dias", value: `0 em ${T.noSalesDays}` },
        { label: p.published_at ? "Publicado desde" : "Cadastrado desde (sem registro de publicação)", value: (p.published_at ?? p.created_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) }],
      confidence: p.published_at ? "alta" : "media",
      confidenceReason: p.published_at ? `critério objetivo: zero vendas em ${T.noSalesDays} dias, publicado antes da janela` : `zero vendas em ${T.noSalesDays} dias, mas sem registro da data de publicação (usada a data de cadastro)`,
      suggestedAction: "Pode merecer revisão de preço, visibilidade ou promoção.", href: productLink(p.id, f), metrics: { available: Number(p.available), unitsSold: 0, revenueCents: 0 } });
  }
}

async function ruleChannels(r: Range, f: InsightsInput, canCost: boolean, out: Insight[], ins: Insufficient[]) {
  const [site, ml] = await Promise.all([moneyByProduct(r, null, "site"), moneyByProduct(r, null, "mercado_livre")]);
  const ids = [...site.keys()].filter((id) => ml.has(id));
  if (!ids.length) return;
  const names = new Map((await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, sku: true } })).map((p) => [p.id, p]));
  for (const id of ids) {
    const s = site.get(id)!, m = ml.get(id)!, p = names.get(id);
    if (!p) continue;
    if (s.units < T.channelMinUnits || m.units < T.channelMinUnits) { ins.push({ type: "diferenca_canais", subject: p.name, reason: `Vendas insuficientes em um dos canais (site ${s.units}, Mercado Livre ${m.units}; mínimo ${T.channelMinUnits}).` }); continue; }
    // Produto ≠ Oferta ≠ Anúncio: o site pode vender unidade e o ML pacote de 100. Compara-se o preço por UNIDADE-BASE
    // (unidades físicas gravadas em cada venda); pacotes de tamanhos diferentes viram ressalva, não equivalência.
    if (!s.baseUnits || !m.baseUnits) { ins.push({ type: "diferenca_canais", subject: p.name, reason: "Ofertas não diretamente comparáveis: sem unidades-base nas vendas." }); continue; }
    const precoS = s.revenueCents / s.baseUnits, precoM = m.revenueCents / m.baseUnits;
    const dPreco = Math.abs(precoS - precoM) / Math.min(precoS, precoM);
    const pacoteS = s.baseUnits / s.units, pacoteM = m.baseUnits / m.units;
    const pacotesDiferentes = Math.max(pacoteS, pacoteM) / Math.min(pacoteS, pacoteM) >= 2;
    const dMargem = canCost && s.marginRatio != null && m.marginRatio != null ? Math.abs(s.marginRatio - m.marginRatio) : null;
    if (dPreco < T.channelPriceDiff && (dMargem == null || dMargem < T.channelMarginDiffPp)) continue;
    const c = confidenceOf(Math.min(s.units, m.units) * 10, Math.max(dPreco / T.channelPriceDiff, dMargem != null ? dMargem / T.channelMarginDiffPp : 0), null);
    out.push({ id: `diferenca_canais:${id}`, type: "diferenca_canais", severity: "informacao", product: p, channel: "todos", period: r.label,
      title: `${p.name}: resultado diferente entre Site e Mercado Livre`,
      description: `Preço realizado por unidade: ${brlUnit(precoS)} no site × ${brlUnit(precoM)} no Mercado Livre${dMargem != null ? `; margem ${pct(s.marginRatio)} × ${pct(m.marginRatio)}` : ""}.${pacotesDiferentes ? ` Os canais vendem pacotes de tamanhos diferentes (média ${fmtPack(pacoteS)} × ${fmtPack(pacoteM)} un.), o que pode refletir desconto por volume.` : ""} Não indica qual canal é melhor — tarifas, frete e público diferem.`,
      evidence: [{ label: "Unidades físicas (site / ML)", value: `${s.baseUnits} / ${m.baseUnits}` }, { label: "Pedidos/itens (site / ML)", value: `${s.units} / ${m.units}` },
        { label: "Preço por unidade (site / ML)", value: `${brlUnit(precoS)} / ${brlUnit(precoM)}` }, { label: "Receita (site / ML)", value: `${brl(s.revenueCents)} / ${brl(m.revenueCents)}` },
        ...(canCost ? [{ label: "Margem (site / ML)", value: `${pct(s.marginRatio)} / ${pct(m.marginRatio)}` }] : [])],
      confidence: c.level, confidenceReason: c.reason, suggestedAction: "Compare tarifas e frete de cada canal antes de mudar preço.", href: `/admin/canais${linkQs(f).replace(/^&/, "?")}`,
      metrics: { unitsSold: s.baseUnits + m.baseUnits, revenueCents: s.revenueCents + m.revenueCents, priceDiffRel: dPreco, ...(dMargem != null ? { marginDiffPp: dMargem } : {}) } });
  }
}

async function ruleShipping(r: Range, f: InsightsInput, out: Insight[], ins: Insufficient[]) {
  const [row] = await db.$queryRaw<{ calc: bigint; zero: bigint; placed_after: bigint }[]>`
    WITH calc AS (SELECT session_id, BOOL_OR((meta->>'options')::int = 0) AS zero FROM analytics_events
                  WHERE type = 'shipping_calculated' AND NOT is_bot AND session_id IS NOT NULL AND occurred_at >= ${r.from} AND occurred_at <= ${r.to} GROUP BY session_id)
    SELECT COUNT(*) AS calc, COUNT(*) FILTER (WHERE zero) AS zero,
           COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM analytics_events o WHERE o.session_id = calc.session_id AND o.type = 'order_placed' AND o.occurred_at >= ${r.from} AND o.occurred_at <= ${r.to})) AS placed_after
    FROM calc`;
  const calc = Number(row.calc), zero = Number(row.zero);
  if (calc < T.shippingMinSessions) { if (calc > 0) ins.push({ type: "possivel_frete", subject: "site", reason: `${calc} sessão(ões) calcularam frete — menos que ${T.shippingMinSessions}.` }); return; }
  const share = zero / calc;
  if (zero < T.shippingZeroOptionsMin || share < T.shippingZeroOptionsShare) return;
  const c = confidenceOf(calc, share / T.shippingZeroOptionsShare, null);
  out.push({ id: "possivel_frete:zero_opcoes", type: "possivel_frete", severity: "atencao", channel: "site", period: r.label,
    title: `${zero} sessão(ões) não receberam nenhuma opção de entrega`,
    description: `${pct(share)} das sessões que calcularam frete ficaram sem opção. Há associação com abandono no checkout, sem que isso prove a causa.`,
    evidence: [{ label: "Sessões que calcularam frete", value: String(calc) }, { label: "Sem nenhuma opção", value: String(zero) }, { label: "Criaram pedido depois", value: String(Number(row.placed_after)) }],
    confidence: c.level, confidenceReason: c.reason, suggestedAction: "Pode merecer revisão da tabela de frete e das faixas de CEP cobertas (use “Testar frete”).", href: "/admin/frete#testar",
    metrics: { sessions: calc, rate: share } });
}

const prodRef = (p: ProductStat) => ({ id: p.productId, name: p.name, sku: p.sku });

const SEV_ORDER: Record<Severity, number> = { importante: 0, atencao: 1, informacao: 2 };
const CONF_ORDER: Record<Confidence, number> = { alta: 0, media: 1, baixa: 2 };

/** Calcula os insights do período. Somente leitura: nenhum insight altera dado algum. */
export async function getInsights(user: SessionUser, raw: unknown) {
  requirePermission(user, "finance.read");
  const f = insightsInput.parse(raw ?? {});
  const r = resolveRange(f); const pr = previousRange(r);
  const canCost = hasPermission(user, "costs.read");
  const base = { ...f, produto: undefined };
  const [cur, prev, funnel] = await Promise.all([productStats(base, r, canCost), productStats(base, pr, canCost), funnelFor(base, r)]);
  const filtered = f.produto ? cur.filter((p) => p.productId === f.produto) : cur;
  const out: Insight[] = []; const insufficient: Insufficient[] = [];
  const siteConv = funnel.finalConversion; const siteSessions = funnel.steps[0].sessions;
  const wantChannel = f.canal;
  if (wantChannel !== "mercado_livre") {
    ruleInterestNoConversion(filtered, siteConv, siteSessions, f, r, out, insufficient);
    ruleCartNoPurchase(filtered, f, r, out, insufficient);
    if (!f.produto) { ruleCheckout(funnel.steps, f, r, out, insufficient); await ruleShipping(r, f, out, insufficient); }
    ruleTrends(filtered, new Map(prev.map((p) => [p.productId, p])), f, r, out, insufficient);
  }
  ruleStockRisk(filtered, f, r, out, insufficient);
  await ruleNoSales(f, out);
  // busca (24B.2.5): só site, sem filtro de produto/categoria; desligável por setting sem deploy
  if (wantChannel !== "mercado_livre" && !f.produto && !f.categoria && (await getSetting<boolean>("search.insights_enabled", true).catch(() => true)) !== false) {
    try { const s = await computeSearchInsights(r, f.periodo); out.push(...s.insights); insufficient.push(...s.insufficient); }
    catch (e) { console.error("[insights] busca", (e as Error)?.name ?? "erro"); }                // falha aqui não derruba os demais insights
  }
  if (wantChannel === "all") await ruleChannels(r, f, canCost, out, insufficient);

  let list = out.filter((i) => !f.produto || i.product?.id === f.produto);
  if (f.severidade) list = list.filter((i) => i.severity === f.severidade);
  if (f.tipo) list = list.filter((i) => i.type === f.tipo);
  list.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || CONF_ORDER[a.confidence] - CONF_ORDER[b.confidence] || a.title.localeCompare(b.title));
  list = list.slice(0, T.maxInsights);
  const counts = { total: list.length, importante: list.filter((i) => i.severity === "importante").length, atencao: list.filter((i) => i.severity === "atencao").length, informacao: list.filter((i) => i.severity === "informacao").length };
  const totals = { revenueCents: cur.reduce((a, p) => a + p.revenueCents, 0), siteViewSessions: siteSessions };
  return { filters: f, range: r, insights: list, counts, totals, insufficient: insufficient.filter((x) => !f.tipo || x.type === f.tipo).slice(0, 30), thresholds: T };
}
