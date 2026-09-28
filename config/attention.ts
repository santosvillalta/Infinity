/**
 * PRIORIDADE DO CENTRO DE ATENÇÃO (Etapa 23D.3A) — único lugar dos pesos e limites. Só o servidor lê.
 * Prioridade = impacto + urgência − esforço, com teto quando a confiança é baixa. A IA não participa.
 */
import type { InsightType } from "@/modules/insights/engine.service";

export const ATTENTION = {
  /** impacto: parte do faturamento do período ligada ao item (fração) */
  revenueShareHigh: 0.2, revenueShareMedium: 0.05,
  /** impacto: sessões envolvidas */
  sessionsHigh: 100, sessionsMedium: 30,
  /** impacto: margem (só com costs.read): diferença entre canais em pontos */
  marginPpRelevant: 0.1,
  /** urgência: dias de estoque */
  stockCriticalDays: 7, stockSoonDays: 14,
  /** urgência: variação relativa considerada "forte" */
  strongChange: 0.5,
  /** pontuação → prioridade */
  highAt: 5, mediumAt: 3,
  /** confiança baixa nunca passa de "média" */
  lowConfidenceCap: "media" as const,
  /** teto de itens */
  maxItems: 50,
};

export type Level = "alto" | "medio" | "baixo";

/** Esforço típico por tipo de problema — classificação simples, sem estimar horas. */
export const EFFORT_BY_TYPE: Record<InsightType, { level: Level; why: string }> = {
  risco_estoque: { level: "baixo", why: "repor ou ajustar o mínimo é uma decisão de compra" },
  interesse_crescendo: { level: "baixo", why: "conferir estoque e preço" },
  possivel_frete: { level: "medio", why: "revisar faixas da tabela de frete" },
  interesse_sem_conversao: { level: "medio", why: "revisar página, fotos e preço" },
  carrinho_sem_compra: { level: "medio", why: "revisar frete, prazo e preço final" },
  queda: { level: "medio", why: "investigar o que mudou no período" },
  estoque_sem_giro: { level: "medio", why: "decidir preço, visibilidade ou promoção" },
  diferenca_canais: { level: "medio", why: "comparar tarifas e frete entre canais" },
  gargalo_checkout: { level: "alto", why: "envolve checkout e meio de pagamento" },
  alias_candidato: { level: "baixo", why: "revisar evidências e adicionar um termo à busca (reversível)" },
  busca_sem_resultado: { level: "baixo", why: "ver para onde as pessoas foram e decidir vocabulário ou cadastro" },
  busca_pouco_clique: { level: "medio", why: "comparar resultados com a intenção da busca" },
  oportunidade_catalogo: { level: "medio", why: "avaliar produto oculto, categoria vazia ou lacuna de catálogo" },
  anomalia_busca: { level: "medio", why: "testar a busca no dispositivo afetado antes de concluir" },
};

/** Família do problema: só insights da MESMA família, no mesmo produto/canal e período, são agrupados. */
export const FAMILY_BY_ID_PREFIX: { prefix: string; family: string; label: string }[] = [
  { prefix: "interesse_sem_conversao:", family: "conversao", label: "Conversão baixa" },
  { prefix: "carrinho_sem_compra:", family: "conversao", label: "Conversão baixa" },
  { prefix: "queda:conversao:", family: "conversao", label: "Conversão baixa" },
  { prefix: "queda:interesse:", family: "demanda_em_queda", label: "Interesse em queda" },
  { prefix: "interesse_crescendo:", family: "demanda_em_alta", label: "Interesse em alta" },
  { prefix: "risco_estoque:", family: "ruptura", label: "Risco de ruptura" },
  { prefix: "estoque_sem_giro:", family: "estoque_parado", label: "Estoque parado" },
  { prefix: "diferenca_canais:", family: "canais", label: "Diferença entre canais" },
  { prefix: "gargalo_checkout:", family: "checkout", label: "Gargalo no checkout" },
  { prefix: "possivel_frete:", family: "frete", label: "Frete sem opção" },
  // 24B.2.5 — busca: um item por CONSULTA (o agrupamento usa `subject`)
  { prefix: "alias_candidato:", family: "busca_termo", label: "Busca: termo sem resultado" },
  { prefix: "busca_sem_resultado:", family: "busca_termo", label: "Busca: termo sem resultado" },
  { prefix: "busca_pouco_clique:", family: "busca_relevancia", label: "Busca: resultado pouco clicado" },
  { prefix: "oportunidade_catalogo:", family: "catalogo_lacuna", label: "Possível lacuna de catálogo" },
  { prefix: "anomalia_busca:", family: "busca_anomalia", label: "Possível anomalia na busca" },
];

/**
 * ACOMPANHAMENTO (Etapa 23D.3B). Estados humanos, transições permitidas e regras de nova evidência.
 * "Resolvido" = o administrador considera tratado; NÃO significa que a métrica melhorou.
 */
export const ATTENTION_STATES = ["aberto", "em_analise", "acompanhado", "resolvido", "ignorado"] as const;
export type AttentionState = (typeof ATTENTION_STATES)[number];
export const STATE_LABEL: Record<AttentionState, string> = { aberto: "Aberto", em_analise: "Em análise", acompanhado: "Acompanhado", resolvido: "Resolvido", ignorado: "Ignorado" };
export const ACTIVE_STATES: readonly AttentionState[] = ["aberto", "em_analise", "acompanhado"];

/** Transições humanas permitidas (qualquer outra é recusada no servidor). */
export const TRANSITIONS: Record<AttentionState, readonly AttentionState[]> = {
  aberto: ["em_analise", "acompanhado", "resolvido", "ignorado"],
  em_analise: ["acompanhado", "resolvido", "ignorado"],
  acompanhado: ["em_analise", "resolvido", "ignorado"],
  resolvido: ["aberto"],        // "reabrir"
  ignorado: ["aberto"],         // "reabrir"
};

export const TRACKING = {
  /** único recorte que registra observações (evita mistura de janelas diferentes) */
  observationPeriod: "30d" as const,
  /** dias com detecção registrada a partir dos quais o problema "persiste" (+1 nível de urgência) */
  persistDays: 3,
  /** item resolvido/ignorado detectado de novo após este prazo conta como nova evidência */
  reopenGraceDays: 7,
  /** mutações humanas por usuário por janela */
  mutationRate: { max: 60, windowMs: 10 * 60_000 },
  noteMax: 280,
};
