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

/**
 * Teto do seletor de quantidade (em OFERTAS: pacotes num pack, unidades numa oferta unitária) — a MESMA conta do servidor
 * (`assertAddable`: `floor(disponível ÷ packQty)`, `getStock` já com reservas descontadas e kit pelas peças), arredondada para BAIXO
 * ao último valor válido no mínimo/passo da oferta. `null` = sem teto (encomenda permitida); 0 = nenhuma quantidade válida cabe.
 * Só ajuda o cliente a não escolher o que não existe; o servidor continua a defesa final.
 */
export function maxOrderableQuantity(i: { availableBaseUnits: number; packQty: number; minQty: number; qtyStep: number; allowBackorder: boolean }): number | null {
  if (i.allowBackorder) return null;
  const packs = Math.floor(Math.max(0, i.availableBaseUnits) / Math.max(1, i.packQty));
  const min = Math.max(1, i.minQty); const step = Math.max(1, i.qtyStep);
  if (packs < min) return 0;
  return min + Math.floor((packs - min) / step) * step;
}

/**
 * O que o público vê do estoque (pedido do dono, 31/10): o dono cadastra um número alto fictício quando não sabe o estoque do fornecedor — mostrá-lo
 * ("9.999 disponíveis") engana. Até o teto (`store.stock_display_threshold`, padrão 20, medido em UNIDADES BASE do produto — `showStockNumber`) o cliente vê
 * o número real da oferta; acima, só "em estoque", e o número NÃO sai do servidor (`maxQuantity` null, `plenty` true). Sem teto de compra (encomenda) não há
 * número nem "em estoque". Oferta em que NENHUM pacote cabe (`realMax` 0) mostra 0 (indisponível), nunca "em estoque". O servidor continua recusando o que passa
 * do estoque real (`assertAddable`): acima do teto o "+" não para sozinho, e a recusa também não diz o número (`SHORTAGE_NO_NUMBER`).
 */
export function publicStockView(realMax: number | null, availableBaseUnits: number, threshold: number): { maxQuantity: number | null; plenty: boolean } {
  if (realMax == null) return { maxQuantity: null, plenty: false };
  if (realMax === 0) return { maxQuantity: 0, plenty: false };                       // nenhum pacote desta oferta cabe: "indisponível", nunca "em estoque"
  return showStockNumber(availableBaseUnits, threshold) ? { maxQuantity: realMax, plenty: false } : { maxQuantity: null, plenty: true };
}
/**
 * "Pouco" ou "muito" é decisão do PRODUTO, em UNIDADES BASE (o que o dono cadastrou), igual para todas as ofertas dele: com 9.999 unidades cadastradas,
 * a oferta de 1.000 não pode mostrar "9 pacotes" (número derivado do fictício). Até o teto o número aparece; acima, nenhum número sai em lugar nenhum
 * (nem nas recusas do servidor: `assertAddable`/`getCart` usam esta mesma regra).
 */
export function showStockNumber(availableBaseUnits: number, threshold: number): boolean {
  const t = Number.isFinite(threshold) && threshold >= 0 ? Math.floor(threshold) : STOCK_DISPLAY_THRESHOLD_DEFAULT;
  return availableBaseUnits <= t;
}
/** Recusa por falta de estoque SEM número (estoque acima do teto): o valor cadastrado, que pode ser fictício, não aparece. */
export const SHORTAGE_NO_NUMBER = "Não temos essa quantidade disponível agora. Peça uma quantidade menor ou fale com a equipe.";
/** Teto padrão do "mostrar o número" (unidades base do produto). Configurável em Painel → Estoque (`store.stock_display_threshold`). */
export const STOCK_DISPLAY_THRESHOLD_DEFAULT = 20;

/** Comprável pela página: tem preço, não é só orçamento e há estoque (ou encomenda permitida). */
export const offerPurchasable = (a: OfferAvailability) => a === "in_stock" || a === "backorder";

/**
 * Faixa pública do PRODUTO — cartão da vitrine e selo da página (Arquiteto 13). Mesma conta de `offerAvailability`: há estoque se
 * o disponível (`getStock`, kit pelas peças) cobre a menor compra válida de ALGUMA oferta ativa. "Poucas unidades" quando o
 * disponível está no mínimo do produto (ou em até 3). Preço não entra aqui: quem não tem preço já não é comprável no cartão.
 */
export type ProductAvailability = "in_stock" | "low_stock" | "out_of_stock" | "backorder" | "quote_only";
/** A menor compra válida entre as ofertas (unidades base): a mesma conta de `productAvailability` (1 sem oferta). */
export const smallestPurchase = (offers: readonly { packQty: number; minQty: number }[]) =>
  offers.length ? Math.min(...offers.map((o) => Math.max(1, o.minQty) * Math.max(1, o.packQty))) : 1;
export function productAvailability(i: { availableBaseUnits: number; saleMode: string; allowBackorder: boolean; stockMin: number;
  offers: { packQty: number; minQty: number }[] }): ProductAvailability {
  if (i.saleMode === "quote") return "quote_only";
  const smallest = smallestPurchase(i.offers);
  if (i.availableBaseUnits < smallest) return i.allowBackorder ? "backorder" : "out_of_stock";
  return i.availableBaseUnits <= Math.max(i.stockMin, 3) ? "low_stock" : "in_stock";
}
