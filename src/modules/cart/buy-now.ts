/**
 * "Comprar agora" (R-210, docs/03-funcionalidades/R-210_COMPRAR_AGORA.md): o item vai para o carrinho (`setItemForBuyNow`) e o cliente
 * segue para o checkout de sempre. Os parâmetros (`via`, e `item`/`antes` quando a mesma opção já estava no carrinho com outra quantidade)
 * só decidem os AVISOS do checkout — não trazem dado pessoal e não mudam preço, frete, reserva nem pedido. A quantidade ATUAL do aviso vem
 * sempre do carrinho (servidor); da URL vem só a anterior, para o texto. Funções puras (sem Next, sem banco).
 */
import { quantityLimits } from "@config/quantity-limits";

export const BUY_NOW_VIA = "comprar-agora";
export const BUY_NOW_CHECKOUT_HREF = `/checkout?via=${BUY_NOW_VIA}`;
export const BUY_NOW_OTHERS_NOTICE = "Este pedido também inclui os outros itens que já estavam no seu carrinho. Para comprar só este produto, volte ao carrinho e remova os outros.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_QTY = quantityLimits.maxPerLine;   // o mesmo teto da linha do carrinho

/** O aviso aparece só quando o cliente veio do "Comprar agora" E o carrinho tem mais de um item. */
export function showBuyNowOthersNotice(via: unknown, lineCount: number): boolean {
  return via === BUY_NOW_VIA && lineCount > 1;
}

/**
 * Destino depois do "Comprar agora". M-1 (r218): se a mesma opção já estava no carrinho com OUTRA quantidade, leva junto qual opção e a
 * quantidade anterior, para o checkout avisar a troca (ex.: tinha 10, agora 1).
 */
export function buyNowCheckoutHref(r: { offerId: string; previousQuantity: number; quantity: number }): string {
  if (!(r.previousQuantity > 0 && r.previousQuantity !== r.quantity && UUID.test(r.offerId))) return BUY_NOW_CHECKOUT_HREF;
  return `${BUY_NOW_CHECKOUT_HREF}&item=${encodeURIComponent(r.offerId)}&antes=${r.previousQuantity}`;
}

type NoticeLine = { offerId: string; productName: string; quantity: number; packQty: number };
const noun = (packQty: number, n: number) => (packQty > 1 ? (n === 1 ? "pacote" : "pacotes") : n === 1 ? "unidade" : "unidades");

/**
 * M-1 (r218): "Você já tinha N … no carrinho; agora são M". Só com `via` do Comprar agora, opção que ESTÁ no carrinho e quantidade
 * anterior válida e diferente da atual (a atual é a do carrinho, não da URL). Qualquer parâmetro estranho → sem aviso.
 */
export function buyNowQuantityNotice(params: { via?: unknown; item?: unknown; antes?: unknown }, lines: readonly NoticeLine[]): string | null {
  if (params.via !== BUY_NOW_VIA || typeof params.item !== "string" || typeof params.antes !== "string" || !UUID.test(params.item) || !/^\d{1,6}$/.test(params.antes)) return null;
  const before = Number(params.antes);
  const line = lines.find((l) => l.offerId.toLowerCase() === (params.item as string).toLowerCase());
  if (!line || before < 1 || before > MAX_QTY || before === line.quantity) return null;
  const n = (q: number) => `${q.toLocaleString("pt-BR")} ${noun(line.packQty, q)}`;
  return `Você já tinha ${n(before)} de ${line.productName} no carrinho; agora são ${n(line.quantity)}, a quantidade que você escolheu. Se quiser outra quantidade, ajuste no carrinho antes de pagar.`;
}
