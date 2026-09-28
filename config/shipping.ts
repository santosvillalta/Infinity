export const shippingConfig = {
  /** Ordem de consulta. `internal_table` é o fallback obrigatório; `pickup` só ativa com endereço em settings. */
  providers: ["melhorenvio", "internal_table", "pickup"] as const,
  quoteTimeoutMs: 6000,
  quoteCacheTtlSeconds: 1800,
  /** Empacotamento: 1 volume por item até termos as embalagens reais — [CONFIGURAR_EMBALAGENS] */
  packaging: { strategy: "one_volume_per_item" as const, note: "[CONFIGURAR_EMBALAGENS]" },
} as const;
