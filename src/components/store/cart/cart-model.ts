/**
 * Apresentação de uma linha do carrinho/checkout (24B.1) — puro, testável. Mesma semântica da página de
 * produto: `quantity` conta ofertas (PACOTES num pack, unidades numa oferta unitária); unidades físicas =
 * quantity × packQty. Valores vêm sempre do servidor; aqui só se escreve o texto.
 */
import { formatBRL } from "@/lib/money";
import { physicalUnits, quantityNoun } from "@/components/store/product/purchase-model";

type Line = { quantity: number; packQty: number; baseUnit: { one: string; many: string }; unitPriceCents: number | null; offerLabel: string };

export const isPack = (l: { packQty: number }) => l.packQty > 1;

/** "2 pacotes" / "3 unidades" */
export const quantityText = (l: Line) => `${l.quantity.toLocaleString("pt-BR")} ${quantityNoun(l.quantity, l.packQty, l.baseUnit)}`;

/** "1.000 unidades" — total físico que chega ao cliente */
export const physicalText = (l: Line) => physicalUnits(l.quantity, l.packQty, l.baseUnit);

/** Preço de referência da oferta: "R$ 185,73 por pacote" / "R$ 350,00 por unidade". */
export function unitPriceText(l: Line): string | null {
  if (l.unitPriceCents == null) return null;
  return `${formatBRL(l.unitPriceCents)} por ${isPack(l) ? "pacote" : l.baseUnit.one}`;
}

/**
 * Resumo compacto de uma linha (checkout, revisão e página do carrinho por link): "3 unidades"; "1 pacote de 500 unidades" (com 1 pacote o
 * total físico só repetiria o rótulo); "2 pacotes de 500 unidades · 1.000 unidades".
 */
export function offerText(l: Line): string {
  if (!isPack(l)) return quantityText(l);
  const pack = `${quantityText(l)} de ${l.offerLabel}`;
  return l.quantity === 1 ? pack : `${pack} · ${physicalText(l)}`;
}

/** Contagem do resumo: nº de itens (linhas) — não mistura pacotes com unidades. */
export const itemsLabel = (n: number) => `${n} ${n === 1 ? "item" : "itens"}`;

/**
 * Estoque caiu com o item já no carrinho: para quanto ajustar (null = não mexer). Só ajusta para BAIXO até o teto quando ele ainda
 * é comprável (≥ mínimo); sem estoque nenhum o item continua na linha com o aviso "sem estoque" — nada é apagado em silêncio.
 */
export function stockAdjustment(l: { quantity: number; maxQuantity: number | null; minQty: number }): number | null {
  if (l.maxQuantity == null || l.maxQuantity < Math.max(1, l.minQty)) return null;
  return l.quantity > l.maxQuantity ? l.maxQuantity : null;
}
