/**
 * O PREÇO COM A PARCERIA (Arq 49, PR 3 — docs/03-funcionalidades/LINK_PARCEIRO.md §17). Puro e único: nenhuma tela faz conta de % por conta própria.
 *
 *  - `partnerPrice`: antes do carrinho (cartões, produto, caixa fixa). O MESMO `percentOf` do motor de cupom, sobre o valor que se paga (o total da
 *    quantidade, já com a promoção). Com um produto só no carrinho, é exatamente o que o motor dá.
 *  - `splitDiscount`: carrinho, checkout e pedido. NÃO recalcula desconto: reparte entre as linhas o desconto que o motor JÁ deu, para a soma das
 *    linhas ser sempre o total dos produtos. Uma linha pode diferir em 1 centavo da página do produto (decisão da coordenação, 21/12).
 *
 * Só apresentação: o valor cobrado continua vindo do pedido (`placeOrder`).
 */
import { formatBRL, percentOf } from "@/lib/money";

export type PartnerPrice = { fullCents: number; discountCents: number; finalCents: number };

/** null = sem preço da parceria a mostrar (sob consulta, valor zero, % inválido ou desconto que arredonda para zero): a tela mostra o preço normal. */
export function partnerPrice(fullCents: number | null | undefined, percent: number): PartnerPrice | null {
  if (fullCents == null || fullCents <= 0 || !(percent > 0) || percent >= 100) return null;
  const discountCents = percentOf(fullCents, percent);
  return discountCents > 0 ? { fullCents, discountCents, finalCents: fullCents - discountCents } : null;
}

/** Reparte `discountCents` entre as linhas, na proporção do valor; os centavos que sobram vão para as maiores frações (empate: a primeira linha). */
export function splitDiscount(lineTotals: readonly number[], discountCents: number): number[] {
  const total = lineTotals.reduce((s, v) => s + v, 0);
  if (discountCents <= 0 || total <= 0) return lineTotals.map(() => 0);
  const d = BigInt(Math.min(discountCents, total)); const t = BigInt(total);      // BigInt: valor × desconto passa do inteiro seguro em pedido enorme
  const parts = lineTotals.map((v, i) => ({ i, base: Number((BigInt(v) * d) / t), rest: (BigInt(v) * d) % t }));
  let left = Number(d) - parts.reduce((s, p) => s + p.base, 0);
  const out = parts.map((p) => p.base);
  for (const p of [...parts].sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1))) { if (left <= 0) break; out[p.i] += 1; left -= 1; }
  return out;
}

/**
 * As linhas do carrinho/checkout/pedido com a parceria: uma posição por linha, null = mostrar o preço normal. `partnerDiscount`: o desconto que VALE
 * é o do parceiro (com cupom digitado no lugar, nenhuma linha é riscada). Linha fora do total (0) não recebe desconto.
 */
export function partnerLines(lineTotals: readonly number[], d: { partnerDiscount: boolean; discountCents: number }): (PartnerPrice | null)[] {
  if (!d.partnerDiscount) return lineTotals.map(() => null);
  const split = splitDiscount(lineTotals, d.discountCents);
  return lineTotals.map((v, i) => (split[i] > 0 ? { fullCents: v, discountCents: split[i], finalCents: v - split[i] } : null));
}

/** "R$ 44,77 por pacote" a partir do total da quantidade; "≈" quando o total não divide exato (nunca um valor que, multiplicado, contradiga o total). */
export function eachText(totalCents: number, quantity: number, noun: string): string {
  const each = Math.round(totalCents / quantity);
  return `${each * quantity === totalCents ? "" : "≈ "}${formatBRL(each)} por ${noun}`;
}
