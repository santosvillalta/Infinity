import { cache } from "react";
import { currentCustomer } from "@/lib/customer-session";
import { getCart } from "@/modules/cart/cart.service";
import { readCartToken } from "@/modules/cart/cart.session";
import { currentPartner } from "@/modules/partners/partner.session";
import { partnerForPrice, type PriceSpot, type ProductPartner } from "./partner-ui";

/** O carrinho desta visita, lido UMA vez por renderização (layout e página usam a mesma leitura; o `cache` do React vive só dentro do pedido). */
export const currentCartView = cache(async () => {
  const token = await readCartToken();
  if (!token) return null;
  const [customer, partner] = await Promise.all([currentCustomer(), currentPartner()]);
  return getCart(token, customer?.id ?? null, partner);
});

/**
 * O parceiro que as telas de preço podem mostrar (Arq 49, PR 3 — LINK_PARCEIRO.md §17), ou null = preço cheio. Lê o cookie, então só existe na
 * renderização de quem o tem: nunca entra em leitura do catálogo nem em resposta compartilhada. Sem o cookie, não faz nenhuma leitura a mais.
 */
export async function currentPricePartner(spot: PriceSpot): Promise<ProductPartner | null> {
  const partner = await currentPartner();
  if (!partner?.positions[spot]) return null;
  const cart = await currentCartView();
  // o motor não reconheceu o parceiro neste carrinho: nenhuma tela promete o desconto
  return cart && !cart.partner ? null : partnerForPrice(spot, partner, cart?.partner ?? null);
}
