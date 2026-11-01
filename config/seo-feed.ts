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
  /** Teto de produtos no arquivo. Acima disso o feed deve passar a ler em lote (hoje cada produto usa a mesma leitura da página). */
  maxItems: number;
};

export const merchantFeed: MerchantFeedConfig = { brandFallback: "none", maxItems: 2000 };
