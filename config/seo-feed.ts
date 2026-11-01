/**
 * Feed de produtos do Google Merchant Center (`GET /feeds/google-merchant.xml`) — ajustes que o dono decide.
 * Desenho e rollback: docs/03-funcionalidades/GOOGLE_MERCHANT_FEED.md.
 */
export type MerchantFeedConfig = {
  /**
   * Produto SEM marca no cadastro: `"none"` não envia marca (o Google pode reprovar o item); `"store"` envia o nome da loja como marca.
   * **Decisão do dono (chat, 01/11/2026): `"store"`** — os produtos sem marca no cadastro saem com o nome da loja (`store.name`) como marca; o cadastro não é alterado e o JSON-LD da página só leva `brand` quando o cadastro tem marca.
   */
  brandFallback: "none" | "store";
  /**
   * Teto de produtos no arquivo. Cada produto usa a MESMA leitura completa da página (~30 consultas com 3 pacotes); com ~300 a montagem ainda é aceitável
   * (cache de 60 s). Acima disso, trocar por leitura em lote (`publicOfferPriceMany`/`publicAvailabilityMany`) — pendência pós-lançamento.
   */
  maxItems: number;
};

export const merchantFeed: MerchantFeedConfig = { brandFallback: "store", maxItems: 300 };
