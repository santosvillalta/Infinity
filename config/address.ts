/**
 * Busca de endereço (24B.1 — fechamento). Conveniência do checkout: NUNCA fonte de verdade nem requisito para comprar.
 * Todos os limites/tempos ficam aqui. O provedor é escolhido por `ADDRESS_LOOKUP_PROVIDER` (config/env).
 */
export const addressLookup = {
  /** Provedor externo: host FIXO (nada do usuário vira URL além de segmentos validados e codificados — sem SSRF). */
  viacep: { baseUrl: "https://viacep.com.br/ws" },
  /** Corte da chamada externa; depois disso o cliente segue preenchendo à mão. */
  timeoutMs: 4_000,
  /** Resposta externa maior que isto é descartada (o ViaCEP devolve no máximo 50 itens pequenos). */
  maxResponseBytes: 200_000,
  cache: { postalCodeTtlMs: 24 * 60 * 60_000, searchTtlMs: 60 * 60_000, notFoundTtlMs: 10 * 60_000, maxEntries: 1_000 },
  /** Por IP (instância única — ver lib/rate-limit). Digitação normal com debounce fica bem abaixo. */
  rate: { postalCode: { max: 30, windowMs: 60_000 }, search: { max: 60, windowMs: 60_000 } },
  search: {
    /** O ViaCEP exige UF + cidade (≥ 3) + logradouro (≥ 3). */
    minStreetChars: 3, minCityChars: 3, maxStreetChars: 80, maxCityChars: 60, maxResults: 10,
    /** Espera após a última tecla antes de consultar (navegador). */
    debounceMs: 350,
  },
} as const;

export const BR_STATES = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"] as const;
