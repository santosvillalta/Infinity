/**
 * R-102 (revisão do PR #43, M2) — impressão digital dos VALORES que o cliente vê e aprova: itens (id, descrição, produto,
 * opção, quantidade e preço unitário), desconto, frete e o total CALCULADO deles. A página manda a impressão que mostrou; a
 * aprovação recalcula sob a trava e compara. Trocar um item por outro do mesmo preço, ou mudar quantidade e preço mantendo o
 * total, também muda a impressão — conferir só o total não pegava isso. A conversão confere a mesma impressão na foto do aceite.
 *
 * Conferência do delta (D2): o total é sempre CALCULADO aqui (mesma conta do `recalcQuote`), nunca lido do que está gravado —
 * um total velho gravado fora da trava nunca chega à página do cliente nem à impressão.
 */
import { createHash } from "node:crypto";

export type QuoteValues = {
  discountCents: number; shippingCents: number | null;
  items: { id: string; description: string; productId: string | null; offerId: string | null; quantity: number; unitPriceCents: number | null }[];
};

/** Conta do orçamento (fonte única; `recalcQuote` grava o resultado e aplica o teto de valor). Item sem preço → total `null`. */
export function computeQuoteTotals(v: { discountCents: number; shippingCents: number | null; items: { quantity: number; unitPriceCents: number | null }[] }) {
  let subtotal = 0; let pending = 0;
  const lines = v.items.map((i) => (i.unitPriceCents == null ? (pending += 1, null) : i.unitPriceCents * i.quantity));
  for (const l of lines) if (l != null) subtotal += l;
  const discount = Math.min(v.discountCents, subtotal);
  const total = subtotal - discount + (v.shippingCents ?? 0);
  return { subtotalCents: subtotal, discountCents: discount, shippingCents: v.shippingCents ?? 0, totalCents: pending > 0 ? null : total, pendingItems: pending, lineTotals: lines };
}

export function quoteValuesFingerprint(v: QuoteValues): string {
  const items = [...v.items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((i) => [i.id, i.description, i.productId, i.offerId, i.quantity, i.unitPriceCents]);
  const { totalCents } = computeQuoteTotals(v);
  return createHash("sha256").update(JSON.stringify(["quote-values/v2", v.discountCents, v.shippingCents, totalCents, items])).digest("hex");
}
