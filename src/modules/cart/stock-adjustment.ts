/**
 * Estoque caiu com o item já no carrinho: para quanto ajustar (null = não mexer). Só ajusta para BAIXO até o teto quando ele ainda
 * é comprável (≥ mínimo); sem estoque nenhum o item continua na linha com o aviso "sem estoque" — nada é apagado em silêncio.
 * Puro: a tela usa para escrever o aviso e o servidor para gravar, com a mesma conta.
 */
export function stockAdjustment(l: { quantity: number; maxQuantity: number | null; minQty: number }): number | null {
  if (l.maxQuantity == null || l.maxQuantity < Math.max(1, l.minQty)) return null;
  return l.quantity > l.maxQuantity ? l.maxQuantity : null;
}
