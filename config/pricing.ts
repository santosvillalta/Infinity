/** Precedência ao resolver o preço de uma oferta em um canal (ver modules/pricing). */
export const pricingConfig = {
  /** Regras de PREÇO UNITÁRIO em ordem de precedência (R11). Cupom é nível de pedido e fica fora daqui. */
  unitPrecedence: ["promotion", "tier", "wholesale", "promo_price", "regular"] as const,
  /** "strict_precedence": primeira regra aplicável vence (padrão documentado). "lowest_price": menor candidato vence. Decisão D-9 pendente. */
  strategy: "strict_precedence" as "strict_precedence" | "lowest_price",
  /** Alerta (não bloqueio) quando a margem estimada fica abaixo disto; valor real em settings.pricing.min_margin_percent */
  minMarginPercentFallback: 10,
  maxDiscountPercentFallback: 50,
  rounding: "cents" as const,
} as const;
