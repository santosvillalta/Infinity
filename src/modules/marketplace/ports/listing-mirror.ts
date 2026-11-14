/**
 * Porta de LEITURA para o espelho do Mercado Livre (Etapa 1, PR E1-b — docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §6.4).
 * Amplia a leitura com variações, logística, User Products, pedidos com `pack_id` e releitura de um pedido. Nenhum método escreve.
 */

/** Cursor da varredura de anúncios: `offset` até 1.000; acima disso o ML só pagina por `scan` + `scroll_id` (vence em 5 min — §4.5). */
export type ScanCursor = { mode: "offset"; offset: number } | { mode: "scan"; scrollId: string | null };

export type ExternalVariation = {
  externalVariationId: string;
  userProductId: string | null;
  /** atributo oficial `SELLER_SKU` da variação */
  sellerSku: string | null;
  sellerCustomField: string | null;
  attributesLabel: string | null;
  priceCents: number | null;
  availableQuantity: number | null;
};

export type ExternalListingFull = {
  externalId: string; title: string; status: string | null; subStatus: string[]; permalink: string | null;
  /** dono do anúncio no ML (`seller_id`) — conferido antes de gravar algo vindo de um aviso (§5.3, passo 3) */
  sellerId?: string | null;
  listingType: string | null; logisticType: string | null; isFulfillment: boolean;
  userProductId: string | null; familyId: string | null;
  priceCents: number | null; promoPriceCents: number | null; availableQuantity: number | null;
  /** atributo oficial `SELLER_SKU` do anúncio; `sellerCustomField` fica como reserva (R-171) */
  sellerSku: string | null; sellerCustomField: string | null;
  variations: ExternalVariation[];
};

/** `/items/bulk`: cada item vem com o próprio código; os que falharam voltam aqui, sem derrubar o lote. */
export type BulkResult = { ok: ExternalListingFull[]; failed: { id: string; status: number }[] };

export type ExternalOrderItemFull = {
  externalItemId: string; externalVariationId: string | null; sellerSku: string | null; title: string;
  quantity: number; unitPriceCents: number;
  /** `sale_fee` informada no pedido; null = não veio (nunca zero inventado) */
  saleFeeCents: number | null;
};

/** LGPD (§5.7): do comprador, só o número e o apelido no ML — nada de nome, documento, telefone, e-mail ou endereço. */
export type ExternalBuyerRef = { id: string; nickname: string | null };

export type ExternalOrderFull = {
  externalOrderId: string; packId: string | null; status: string; statusDetail: string | null; tags: string[];
  /** vendedor do pedido no ML (`seller.id`) — conferido antes de gravar algo vindo de um aviso (§5.3, passo 3) */
  sellerId?: string | null;
  orderedAt: Date; closedAt: Date | null; updatedAt: Date;
  shippingId: string | null; buyer: ExternalBuyerRef | null;
  items: ExternalOrderItemFull[];
  /** r228 M-3: algum item veio sem preço/quantidade válidos ⇒ o total do pedido é DESCONHECIDO (nunca uma soma parcial) */
  itemsIncomplete?: boolean;
};

export interface ListingMirrorReader {
  listListingIds(cursor: ScanCursor): Promise<{ ids: string[]; next: ScanCursor | null; total: number | null }>;
  /** até 20 ids por chamada (`/items/bulk`) */
  getListings(ids: string[]): Promise<BulkResult>;
  getOrder(externalOrderId: string): Promise<ExternalOrderFull>;
  /** por DATA DE ATUALIZAÇÃO (a busca do vendedor esconde cancelados — §4.4) */
  searchOrders(q: { updatedFrom: Date; offset: number }): Promise<{ items: ExternalOrderFull[]; nextOffset: number | null; total: number | null }>;
  /** avisos que o ML não conseguiu entregar (guardados só 2 dias — §4.3); o corpo continua NÃO confiável */
  getMissedNotifications?(): Promise<unknown[]>;
}
