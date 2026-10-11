/**
 * R-102 (revisão do PR #43, M2) — impressão digital dos VALORES que o cliente vê e aprova: itens (id, descrição, produto,
 * opção, quantidade e preço unitário), desconto e frete. O total sai deles. A página manda a impressão que mostrou; a aprovação
 * recalcula sob a trava e compara. Trocar um item por outro do mesmo preço, ou mudar quantidade e preço mantendo o total,
 * também muda a impressão — conferir só o total não pegava isso. A conversão confere a mesma impressão na foto do aceite.
 */
import { createHash } from "node:crypto";

export type QuoteValues = {
  discountCents: number; shippingCents: number | null;
  items: { id: string; description: string; productId: string | null; offerId: string | null; quantity: number; unitPriceCents: number | null }[];
};

export function quoteValuesFingerprint(v: QuoteValues): string {
  const items = [...v.items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((i) => [i.id, i.description, i.productId, i.offerId, i.quantity, i.unitPriceCents]);
  return createHash("sha256").update(JSON.stringify(["quote-values/v1", v.discountCents, v.shippingCents, items])).digest("hex");
}
