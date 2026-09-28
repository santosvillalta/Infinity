/**
 * Disponibilidade PÚBLICA por oferta/pack (24A.3B) — pura, sem banco.
 * Fonte de verdade: estoque do PRODUTO em unidade base (`inventory.getStock`, já descontadas as reservas).
 * Não existe estoque por pack: a oferta está disponível se o disponível cobre a MENOR compra válida dela
 * (`minQty × packQty`), mesma conta do carrinho (`assertAddable`). Nunca devolve número — só o estado.
 */
export type OfferAvailability = "in_stock" | "out_of_stock" | "backorder" | "quote_only";

export type OfferStockInput = {
  /** unidade base disponível (on hand − reservado); interno, nunca sai para o cliente */
  availableBaseUnits: number;
  saleMode: "direct" | "quote" | "both" | string;
  allowBackorder: boolean;
  offer: { packQty: number; minQty: number; isActive: boolean };
  hasPrice: boolean;
};

export function offerAvailability(i: OfferStockInput): OfferAvailability {
  if (i.saleMode === "quote" || !i.hasPrice || !i.offer.isActive) return "quote_only";
  const smallestPurchase = Math.max(1, i.offer.minQty) * Math.max(1, i.offer.packQty);
  if (i.availableBaseUnits >= smallestPurchase) return "in_stock";
  return i.allowBackorder ? "backorder" : "out_of_stock";
}

/** Comprável pela página: tem preço, não é só orçamento e há estoque (ou encomenda permitida). */
export const offerPurchasable = (a: OfferAvailability) => a === "in_stock" || a === "backorder";
