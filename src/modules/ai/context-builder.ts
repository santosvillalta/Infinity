/**
 * CONTEXT BUILDER — Etapa 23D.2. Recebe um insight da 23D.1 e monta o contexto MÍNIMO para a IA:
 * só fatos relacionados, estruturados, autorizados e com a fonte de cada um (proveniência).
 *
 * Nunca entram: eventos brutos, sessões, dados de cliente, notas livres, descrições de produto, títulos de anúncio,
 * segredos. Texto vindo de cadastro (nome do produto, rótulo da oferta) é DADO: vai saneado e truncado.
 * Custo/lucro/margem só entram se o usuário tem finance.read E costs.read — não é só esconder na tela.
 */
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";
import { moneyByProduct, funnelFor, analyticsInput } from "@/modules/analytics/analytics.service";
import { previousRange, type Range } from "@/modules/insights/insights.service";
import { INSIGHT_TYPE_LABEL, type Insight } from "@/modules/insights/engine.service";

/** v2 (24B.2.5): + insights de busca (evidência agregada, hipóteses) e regras de alinhamento. Versão entra no hash do cache. */
export const PROMPT_VERSION = "insights-v2";
export const MAX_CONTEXT_CHARS = 8000;
const DIA = 86_400_000;

/** Texto de cadastro é não confiável: sem controle, sem marcação, curto. */
export function untrusted(text: string | null | undefined, max = 120): string {
  return String(text ?? "").replace(/[\u0000-\u001f\u007f<>`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Eventos de auditoria que contam como "memória operacional" — só a natureza do fato, sem texto livre nem autor. */
// (nomes conferidos nos serviços; preço é coberto por price_history, auditado sob a entidade channel_price)
const HISTORY_ACTIONS: Record<string, string> = {
  "product.status.changed": "situação do produto alterada", "product.updated": "cadastro alterado",
  "product.offer.added": "opção de venda criada", "product.offer.updated": "opção de venda alterada", "product.offer.reordered": "ordem das opções de venda mudada",
  "product.image.added": "foto adicionada", "product.image.removed": "foto removida", "product.image.primary": "foto principal trocada",
  "inventory.movement.recorded": "movimento de estoque", "inventory.count.recorded": "contagem de estoque",
};

export type Source = { source: string; ref: string };
export type BuiltContext = { context: Record<string, unknown>; sources: Source[]; contextHash: string; insightFingerprint: string; costScope: boolean; limitations: string[] };

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** Identidade do insight (sem consultar o banco): muda quando os números mudam. */
export function insightFingerprint(i: Insight) { return sha(stable({ id: i.id, title: i.title, evidence: i.evidence, severity: i.severity, period: i.period })); }

export async function buildInsightContext(user: SessionUser, insight: Insight, range: Range): Promise<BuiltContext> {
  const costScope = hasPermission(user, "finance.read") && hasPermission(user, "costs.read");
  const sources: Source[] = [{ source: "insight", ref: insight.id }];
  const limitations: string[] = [];
  const ctx: Record<string, unknown> = {
    insight: { tipo: INSIGHT_TYPE_LABEL[insight.type], titulo: untrusted(insight.title, 200), descricao: untrusted(insight.description, 600), severidade: insight.severity,
      periodo: insight.period, evidencias: insight.evidence.map((e) => ({ rotulo: untrusted(e.label, 80), valor: untrusted(e.value, 80), anterior: e.previous ? untrusted(e.previous, 80) : undefined })),
      confianca_do_motor: insight.confidence, motivo_da_confianca: untrusted(insight.confidenceReason, 300) },
    permissoes: { custo_e_margem_incluidos: costScope },
  };

  if (insight.product) {
    const p = await db.product.findUnique({ where: { id: insight.product.id }, select: { id: true, name: true, sku: true, status: true, createdAt: true, stockOnHandCached: true, stockReservedCached: true,
      offers: { select: { id: true, label: true, packQty: true, isActive: true, channelPrices: { where: { channel: { code: "site" }, isActive: true }, select: { regularPriceCents: true, promoPriceCents: true } } }, orderBy: { packQty: "asc" } } } });
    if (p) {
      const pub = await db.auditLog.findFirst({ where: { entityType: "product", entityId: p.id, action: "product.status.changed", after: { path: ["status"], equals: "active" } }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } });
      const disponivelDesde = pub?.createdAt ?? null;
      if (!disponivelDesde) limitations.push("Sem registro da data de publicação: não é possível afirmar há quanto tempo o produto está à venda.");
      const [precos, promos, hist, mCur, mPrev] = await Promise.all([
        db.priceHistory.findMany({ where: { productId: p.id, changedAt: { gte: new Date(Date.now() - 120 * DIA) } }, orderBy: { changedAt: "desc" }, take: 5, select: { id: true, field: true, oldCents: true, newCents: true, changedAt: true, channel: { select: { code: true } }, offer: { select: { packQty: true } } } }),
        db.promotion.findMany({ where: { isActive: true, OR: [{ endsAt: null }, { endsAt: { gte: new Date() } }], items: { some: { productId: p.id } } }, take: 3, select: { id: true, type: true, value: true, startsAt: true, endsAt: true } }),
        db.auditLog.findMany({ where: { entityType: "product", entityId: p.id, action: { in: Object.keys(HISTORY_ACTIONS) }, createdAt: { gte: new Date(Date.now() - 90 * DIA) } }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, action: true, createdAt: true } }),
        moneyByProduct(range, [p.id]), moneyByProduct(previousRange(range), [p.id]),
      ]);
      const venda = (m: Awaited<ReturnType<typeof moneyByProduct>>) => {
        const v = m.get(p.id);
        if (!v) return { unidades_fisicas: 0, pedidos: 0, receita_centavos: 0, ...(costScope ? { lucro_centavos: null, margem: null, custo_disponivel: false } : {}) };
        return { unidades_fisicas: v.baseUnits, pedidos: v.orders, receita_centavos: v.revenueCents,
          ...(costScope ? { lucro_centavos: v.profitCents, margem: v.marginRatio, custo_disponivel: v.costCents !== null } : {}) };
      };
      ctx.produto = {
        nome: untrusted(p.name), sku: untrusted(p.sku, 40), situacao: p.status,
        disponivel_desde: disponivelDesde?.toISOString().slice(0, 10) ?? null, dias_a_venda: disponivelDesde ? Math.floor((Date.now() - disponivelDesde.getTime()) / DIA) : null,
        cadastrado_em: p.createdAt.toISOString().slice(0, 10),
        estoque: { em_maos: p.stockOnHandCached, reservado: p.stockReservedCached, disponivel: p.stockOnHandCached - p.stockReservedCached },
        ofertas_site: p.offers.map((o) => ({ rotulo: untrusted(o.label, 60), unidades_por_oferta: o.packQty, ativa: o.isActive, preco_centavos: o.channelPrices[0]?.regularPriceCents ?? null, promocional_centavos: o.channelPrices[0]?.promoPriceCents ?? null })),
        mudancas_de_preco_120d: precos.map((h) => ({ em: h.changedAt.toISOString().slice(0, 10), canal: h.channel.code, campo: h.field, unidades_por_oferta: h.offer?.packQty ?? null, de_centavos: h.oldCents, para_centavos: h.newCents })),
        promocoes_ativas: promos.map((x) => ({ tipo: x.type, valor: x.value, inicio: x.startsAt.toISOString().slice(0, 10), fim: x.endsAt?.toISOString().slice(0, 10) ?? null })),
        historico_operacional_90d: hist.map((h) => ({ em: h.createdAt.toISOString().slice(0, 10), fato: HISTORY_ACTIONS[h.action] })),
        vendas_todos_os_canais: { periodo_atual: venda(mCur), periodo_anterior: venda(mPrev) },
      };
      if (!precos.length) limitations.push("Nenhuma mudança de preço registrada nos últimos 120 dias.");
      if (costScope && mCur.get(p.id) && mCur.get(p.id)!.costCents === null) limitations.push("Há venda sem custo cadastrado: lucro e margem indisponíveis.");
      sources.push({ source: "products", ref: p.id }, { source: "v_sale_lines_profit", ref: `${range.from.toISOString()}..${range.to.toISOString()}` },
        ...(pub ? [{ source: "audit_logs", ref: pub.id }] : []), ...precos.map((h) => ({ source: "price_history", ref: h.id })),
        ...promos.map((x) => ({ source: "promotions", ref: x.id })), ...hist.map((h) => ({ source: "audit_logs", ref: h.id })));

      if (insight.type === "diferenca_canais") {
        const [site, ml] = await Promise.all([moneyByProduct(range, [p.id], "site"), moneyByProduct(range, [p.id], "mercado_livre")]);
        const s = site.get(p.id), m = ml.get(p.id);
        const canal = (v: typeof s) => v ? { itens: v.units, unidades_fisicas: v.baseUnits, preco_por_unidade_centavos: v.baseUnits ? Math.round((v.revenueCents / v.baseUnits) * 100) / 100 : null, tamanho_medio_do_pacote: v.units ? Math.round((v.baseUnits / v.units) * 10) / 10 : null,
          ...(costScope ? { margem: v.marginRatio } : {}) } : null;
        const comparavel = !!(s?.baseUnits && m?.baseUnits);
        const listings = await db.marketplaceListing.groupBy({ by: ["externalStatus"], where: { productId: p.id }, _count: { _all: true } });
        ctx.comparacao_canais = { site: canal(s), mercado_livre: canal(m), comparavel_por_unidade: comparavel,
          anuncios_mercado_livre: listings.map((l) => ({ situacao: l.externalStatus ?? "desconhecida", quantidade: l._count._all })),
          observacao: "Produto ≠ oferta ≠ anúncio. Compare por unidade física; pacotes de tamanhos diferentes podem refletir desconto por volume." };
        if (!comparavel) limitations.push("Ofertas não diretamente comparáveis entre os canais.");
        sources.push({ source: "marketplace_listings", ref: p.id });
      }
    }
  }

  if (insight.type === "gargalo_checkout" || insight.type === "possivel_frete") {
    const f = analyticsInput.parse({});
    const [cur, prev] = await Promise.all([funnelFor(f, range), funnelFor(f, previousRange(range))]);
    ctx.funil_do_site = { atual: cur.steps.map((s) => ({ etapa: s.label, sessoes: s.sessions })), anterior: prev.steps.map((s) => ({ etapa: s.label, sessoes: s.sessions })), amostra_pequena: cur.lowSample };
    sources.push({ source: "analytics_events", ref: "funil agregado (sem sessões individuais)" });
  }

  if (insight.search) {
    // busca: SÓ agregados (sessões distintas, dias, destinos clicados). Consultas de clientes são DADO não confiável.
    const s = insight.search;
    ctx.busca = {
      consulta: untrusted(s.query, 80), sessoes: s.sessions, dias_com_ocorrencia: s.days, sessoes_sem_resultado: s.zeroSessions, sessoes_com_resultado: s.resultSessions, sessoes_que_clicaram: s.clickedSessions,
      resultados_hoje: s.currentResults ?? null,
      reformularam_para: (s.reformulatedTo ?? []).map((x) => ({ consulta: untrusted(x.q, 80), sessoes: x.sessions })),
      clicaram_depois_em: (s.clickedAfter ?? []).slice(0, 5).map((x) => ({ produto: untrusted(x.name), categoria: untrusted(x.category, 60), sessoes: x.sessions })),
      destino_sugerido: s.target ? { tipo: s.target.type, nome: untrusted(s.target.name) } : null,
      sessoes_com_carrinho: s.cartSessions ?? null, sessoes_com_compra: s.purchaseSessions ?? null,
      termo_e_nome_de_outra_categoria: s.termIsOtherCategory ? untrusted(s.termIsOtherCategory, 60) : null,
      nao_publicados_parecidos: (s.draftMatches ?? []).map((d) => untrusted(d, 80)), categoria_sem_produto_publicado: s.emptyCategory ? untrusted(s.emptyCategory, 60) : null,
      observacao: "Correlação entre buscar um termo e clicar num produto NÃO prova sinônimo. Considere confusão de nomes, produto relacionado, conteúdo faltando, tráfego artificial e amostra pequena.",
    };
    sources.push({ source: "analytics_events", ref: `busca agregada: ${untrusted(s.query, 40)} (sem sessões individuais)` });
    if (s.sessions < 20) limitations.push("Amostra pequena de sessões: qualquer conclusão é fraca.");
  }
  if (insight.type === "anomalia_busca") limitations.push("Não há registro de deploy/versão do site além da versão do algoritmo de busca: não atribuir causa a alterações.");

  ctx.limitacoes_conhecidas = limitations;
  // teto de tamanho: corta o histórico primeiro, nunca a evidência
  let text = stable(ctx);
  if (text.length > MAX_CONTEXT_CHARS && ctx.produto) { (ctx.produto as Record<string, unknown>).historico_operacional_90d = []; text = stable(ctx); }
  return { context: ctx, sources, contextHash: sha(`${PROMPT_VERSION}|${costScope}|${text}`), insightFingerprint: insightFingerprint(insight), costScope, limitations };
}
