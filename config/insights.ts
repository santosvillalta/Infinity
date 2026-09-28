/**
 * LIMIARES DO MOTOR DE INSIGHTS (Etapa 23D.1) — único lugar onde ficam. Só o servidor lê;
 * nenhum valor vem do navegador. Ajuste aqui (com teste) e a regra inteira muda junto.
 */
export const INSIGHT_THRESHOLDS = {
  /** amostra mínima (sessões na etapa-base) para qualquer taxa virar insight */
  minSessions: 30,
  /** alto interesse = pelo menos isto de sessões vendo o produto */
  highInterestSessions: 50,
  /** conversão "baixa" = abaixo desta fração da conversão média do site no mesmo período */
  lowConversionVsSite: 0.5,
  /** carrinho sem compra: mínimo de sessões com carrinho e taxa carrinho→compra máxima */
  cartMinSessions: 20, cartToPurchaseMax: 0.2,
  /** gargalo de checkout: mínimo de sessões na etapa e taxa máxima para a etapa seguinte */
  checkoutMinSessions: 20, checkoutStepMax: 0.5,
  /** variação entre períodos: base mínima anterior, variação relativa e diferença absoluta mínimas */
  trendMinPrevious: 20, growthMin: 0.3, dropMin: 0.3, trendMinAbsolute: 10,
  /** queda de conversão: variação relativa mínima e mínimo em pontos percentuais */
  conversionDropRel: 0.3, conversionDropPp: 0.01,
  /** risco de estoque: vendas mínimas no período para estimar ritmo; dias de cobertura */
  stockMinUnitsSold: 5, stockRiskDays: 14, stockCriticalDays: 7,
  /** sem giro: janela sem vendas (dias) e idade mínima do produto no catálogo */
  noSalesDays: 60,
  /** diferença entre canais: unidades mínimas em cada canal; diferença relativa de preço realizado; p.p. de margem */
  channelMinUnits: 3, channelPriceDiff: 0.15, channelMarginDiffPp: 0.1,
  /** frete: mínimo de sessões que calcularam frete e parcela com zero opções */
  shippingMinSessions: 20, shippingZeroOptionsShare: 0.1, shippingZeroOptionsMin: 3,
  /** confiança: sessões para "alto" e "médio"; efeito "claro" = X vezes o limiar */
  confidenceHighN: 100, confidenceMediumN: 50, strongEffectFactor: 1.5,
  /** teto de insights devolvidos (proteção de tela e de consulta) */
  maxInsights: 100,
} as const;
export type InsightThresholds = typeof INSIGHT_THRESHOLDS;
