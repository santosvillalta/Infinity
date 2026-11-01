/**
 * A oferta que a loja mostra ao Google — UMA escolha só, usada pelo feed do Merchant Center e pelo JSON-LD da página do produto.
 * (Revisão do #202, ALTA-1: o feed e o JSON-LD escolhiam ofertas diferentes e o Google via preço e disponibilidade diferentes.)
 *
 * Regra = a do painel de compra da página (`purchase-panel.tsx`): a oferta PADRÃO com preço; senão a primeira com preço. É o preço que o
 * cliente vê quando a página abre. Produto sem nenhuma oferta com preço não tem oferta para o Google.
 */
import type { OfferSeo } from "./seo.service";

export type GoogleOfferInput = {
  isDefault: boolean; packQty: number; label: string; minQty: number;
  price: { unitPriceCents: number } | null;
  /** estado da OFERTA (não do produto): `offerAvailability` */
  availability: string;
};

export function offerForGoogle<T extends Pick<GoogleOfferInput, "isDefault" | "price">>(offers: readonly T[]): T | null {
  return offers.find((o) => o.isDefault && o.price) ?? offers.find((o) => o.price) ?? null;
}

/**
 * Oferta do JSON-LD (`Offer`): preço e disponibilidade da MESMA oferta do feed. A faixa "poucas unidades" do selo do produto (`low_stock`) só
 * vale quando a oferta escolhida está em estoque — o Google a trata como em estoque, igual ao feed.
 */
export function jsonLdOffer(view: { offers: readonly GoogleOfferInput[]; availability: string }): OfferSeo | null {
  const offer = offerForGoogle(view.offers);
  if (!offer?.price) return null;
  const a = offer.availability;
  const availability: OfferSeo["availability"] | null = a === "in_stock" ? (view.availability === "low_stock" ? "low_stock" : "in_stock")
    : a === "out_of_stock" || a === "backorder" || a === "quote_only" ? a : null;
  return availability ? { priceCents: offer.price.unitPriceCents, availability } : null;
}
