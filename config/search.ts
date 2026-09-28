/**
 * BUSCA E INTELIGÊNCIA DE BUSCA (24B.2.5) — único lugar dos pesos, limiares e janelas. Só o servidor lê.
 * Mudou um número aqui → rode o golden set (tests/db/search-golden.test.ts) antes de publicar.
 */
export const SEARCH = {
  /** versão do algoritmo gravada em cada evento de busca (comparação entre versões) */
  engineVersion: "v2.0",
  maxQueryLength: 80,
  /** candidatos buscados no banco antes do ranking (catálogo pequeno; o banco filtra, o TS só ordena) */
  candidateLimit: 200,
  /** Pesos do ranking — níveis bem separados: um sinal fraco nunca alcança um nível acima.
   *  Popularidade NÃO entra (ver `popularityBoostMax`). Custo, margem e tarifa nunca entram. */
  weights: {
    codeExact: 1000,       // SKU / GTIN / modelo / código antigo idêntico (forma canônica)
    aliasExact: 800,       // termo do vocabulário aprovado apontando para o produto
    modelPrefix: 650,      // "MRV208" → modelo "MRV208-N"
    identifierExact: 600,  // identificador não-código de product_aliases (ex.: título de anúncio) idêntico
    nameExact: 500,
    nameAllTokens: 300,    // todos os termos da consulta aparecem no nome
    categoryMatch: 200,    // consulta = categoria (ou vocabulário → categoria)
    pitchMatch: 150,       // pitch pedido = pitch do produto (atributo ou nome)
    brandMatch: 120,
    attributeMatch: 100,   // ex.: ambiente outdoor/indoor
    tokenCoverage: 120,    // fração dos termos cobertos (nome + categoria + marca + atributos) × peso
    aliasPartial: 80,      // identificador parecido
    fuzzyName: 150,        // similaridade × peso, só acima do limiar (0,4 → 60 = o mínimo para aparecer)
    relatedTerm: 40,       // vocabulário "relacionado": aproxima, nunca iguala
  },
  /** score mínimo para aparecer (corta ruído de fuzzy fraco) */
  minScore: 60,
  /** fuzzy: consultas curtas exigem mais — "DH" nunca vira dezenas de resultados vagos */
  fuzzy: { minLength: 4, shortMaxLength: 5, shortThreshold: 0.55, threshold: 0.35 },
  /** "você quis dizer": distância máxima (Damerau) em códigos; só sugere, nunca troca o resultado */
  didYouMean: { codeMaxDistance: 1, textMinSimilarity: 0.45 },
  /** reservado: boost de popularidade (0 = desligado). Se ligado, é pequeno e NUNCA supera um nível de peso. */
  popularityBoostMax: 0,
  /** autocomplete */
  suggest: { minChars: 2, products: 6, categories: 3, terms: 3, debounceMs: 200 },
  /** limites suaves por IP (em memória, por processo) — digitação normal nunca chega perto */
  rate: { searchPerIp: { max: 120, windowMs: 60_000 }, suggestPerIp: { max: 240, windowMs: 60_000 } },
  /** recibos de busca (anti-poisoning): só evento com recibo emitido pelo servidor é aceito */
  receipts: { ttlMs: 30 * 60_000, max: 20_000 },
  /** encadeamento na sessão */
  attribution: { reformulationWindowMs: 5 * 60_000, cartAfterClickMs: 30 * 60_000, checkoutAfterClickMs: 60 * 60_000, purchaseAfterClickMs: 24 * 3_600_000 },
} as const;

/**
 * LIMIARES DOS SEARCH INSIGHTS — conservadores para um catálogo/tráfego inicial pequeno.
 * Contam SESSÕES distintas (não eventos) e exigem dias distintos: repetição de um mesmo visitante/bot não vira sinal.
 */
export const SEARCH_INSIGHTS = {
  /** consulta sem resultado: sessões distintas e dias distintos mínimos */
  zeroMinSessions: 10, zeroMinDays: 3,
  /** candidato a alias: sessões que reformularam e depois clicaram no mesmo destino */
  aliasMinSessions: 8, aliasMinDays: 3, aliasMinClickShare: 0.3,
  /** termos com poucos cliques: buscas com resultado e CTR máximo */
  lowCtrMinSessions: 20, lowCtrMax: 0.1,
  /** oportunidade de catálogo: consulta sem resultado relevante com esse volume */
  opportunityMinSessions: 15,
  /** anomalias: janela recente × linha de base (mesma duração em semanas cheias → mesmo mix de dias da semana) */
  recentDays: 7, baselineDays: 28,
  /** mínimo de buscas-com-resultado por segmento (atual e base) para comparar CTR */
  anomalyMinRecent: 30, anomalyMinBaseline: 60,
  /** queda relativa de CTR que chama atenção; o outro segmento precisa ficar estável (±) */
  ctrDropRel: 0.5, stableBand: 0.25,
  /** pico de "sem resultado": vezes a base E pontos percentuais */
  zeroSpikeFactor: 2, zeroSpikeMinPp: 0.1, zeroSpikeMinSearches: 50,
  /** sessão que busca mais que isto no período é tratada como suspeita (não conta para aprendizado) */
  suspiciousSearchesPerSession: 40,
  /** teto de itens por tipo */
  maxPerType: 15,
} as const;
