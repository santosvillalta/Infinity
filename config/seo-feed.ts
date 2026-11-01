/**
 * Feed de produtos do Google Merchant Center (`GET /feeds/google-merchant.xml`) — ajustes que o dono decide.
 * Desenho e rollback: docs/03-funcionalidades/GOOGLE_MERCHANT_FEED.md.
 */
export type MerchantFeedConfig = {
  /**
   * Produto SEM marca no cadastro: `"none"` não envia marca (o Google pode reprovar o item); `"store"` envia o nome da loja como marca.
   * **A confirmar com o dono** (resposta pendente em 1/11/2026): mudar para `"store"` só depois do "sim" dele para os produtos sem marca.
   */
  brandFallback: "none" | "store";
  /**
   * Teto de produtos no arquivo. Cada produto usa a MESMA leitura completa da página (~30 consultas com 3 pacotes); com ~300 a montagem ainda é aceitável
   * (cache de 60 s). Acima disso, trocar por leitura em lote (`publicOfferPriceMany`/`publicAvailabilityMany`) — pendência pós-lançamento.
   */
  maxItems: number;
};

export const merchantFeed: MerchantFeedConfig = { brandFallback: "none", maxItems: 300 };
