/**
 * A conta ÚNICA da trava de uma linha de venda (RG-3/RG-5, revisão do #184): preço final > 0 e tetos de valor e de unidades. Usada pelo
 * carrinho (`assertAddable`/`getCart`), pelo orçamento (criação e edição do item) e pela conversão do orçamento em pedido — para o site
 * e o orçamento nunca discordarem. Pura (sem banco); devolve a mensagem para a pessoa, ou null quando a linha está dentro dos limites.
 */
import { formatBRL } from "@/lib/money";
import { quantityLimits } from "@config/quantity-limits";

export const ZERO_PRICE_MSG = "O preço precisa ser maior que R$ 0,00. Para tirar o item da venda, desative a opção de venda.";
export const overLineValueMessage = () => `Esta compra passa do valor máximo para uma linha do pedido online (${formatBRL(quantityLimits.maxLineTotalCents)}). Para quantidades assim, peça um orçamento.`;
export const overLineUnitsMessage = () => `Esta compra passa da quantidade máxima para uma linha do pedido (${quantityLimits.maxBaseUnitsPerLine.toLocaleString("pt-BR")} unidades). Para quantidades assim, peça um orçamento.`;

export function lineLimitProblem(i: { unitPriceCents: number; quantity: number; packQty: number }): string | null {
  if (i.unitPriceCents <= 0) return ZERO_PRICE_MSG;
  if (i.quantity * Math.max(1, i.packQty) > quantityLimits.maxBaseUnitsPerLine) return overLineUnitsMessage();
  if (i.unitPriceCents * i.quantity > quantityLimits.maxLineTotalCents) return overLineValueMessage();
  return null;
}
