/**
 * "Comprar agora" (R-210, docs/03-funcionalidades/R-210_COMPRAR_AGORA.md): o item vai para o carrinho (`setItemForBuyNow`) e o cliente
 * segue para o checkout de sempre. O parâmetro `via` só decide se o checkout mostra o aviso de que o pedido inclui os outros itens do
 * carrinho — não traz dado pessoal e não muda preço, frete, reserva nem pedido. Funções puras (sem Next, sem banco).
 */
export const BUY_NOW_VIA = "comprar-agora";
export const BUY_NOW_CHECKOUT_HREF = `/checkout?via=${BUY_NOW_VIA}`;
export const BUY_NOW_OTHERS_NOTICE = "Este pedido também inclui os outros itens que já estavam no seu carrinho. Para comprar só este produto, volte ao carrinho e remova os outros.";

/** O aviso aparece só quando o cliente veio do "Comprar agora" E o carrinho tem mais de um item. */
export function showBuyNowOthersNotice(via: unknown, lineCount: number): boolean {
  return via === BUY_NOW_VIA && lineCount > 1;
}
