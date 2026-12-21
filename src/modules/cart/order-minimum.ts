/**
 * Pedido mínimo (`settings.checkout.min_order_cents`): a ÚNICA conta, usada pelo carrinho, pela revisão e pelo pedido (`placeOrder`), com a
 * mesma frase. Puro (sem banco). Frete não entra.
 *
 * Decisão do dono, 20/12/2026 (C-1 — docs/03-funcionalidades/LINK_PARCEIRO.md §15): o desconto AUTOMÁTICO do parceiro não conta (o cliente não
 * tem como recusá-lo); o cupom digitado continua contando. Para voltar à conta antiga: `partnersConfig.discountCountsForMinimum = true`.
 */
import { partnersConfig } from "@config/partners";

/** `partnerDiscount`: o desconto que VALE neste pedido é o do parceiro (e não o de um cupom digitado). */
export type MinimumInput = { subtotalCents: number; discountCents: number; partnerDiscount: boolean };

const ignoresDiscount = (i: MinimumInput, partnerCounts: boolean) => i.partnerDiscount && !partnerCounts;

/** O pedido está abaixo do mínimo? */
export function belowOrderMinimum(i: MinimumInput, minOrderCents: number, partnerCounts: boolean = partnersConfig.discountCountsForMinimum): boolean {
  return i.subtotalCents - (ignoresDiscount(i, partnerCounts) ? 0 : i.discountCents) < minOrderCents;
}

/** O que a conta considerou, para a frase da tela (entre parênteses). */
export const minimumBasis = (i: MinimumInput, partnerCounts: boolean = partnersConfig.discountCountsForMinimum) => (ignoresDiscount(i, partnerCounts)
  ? "conta o valor dos produtos, sem tirar o desconto do parceiro" : "conta o valor dos produtos já com o desconto");
