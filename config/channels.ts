export const channelsConfig = {
  enabled: ["site", "mercado_livre"] as const,
  /** No MVP o ML é somente leitura. Push de preço/estoque exige flag + confirmação explícita (Etapa 20). */
  mercadoLivre: { syncPriceEnabled: false, syncStockEnabled: false, mode: "read_only" as const },
} as const;
