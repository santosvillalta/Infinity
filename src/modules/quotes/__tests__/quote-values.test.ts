/**
 * R-102 (revisão do PR #43, M2) — impressão digital dos valores aprovados pelo cliente: muda com qualquer valor que ele vê
 * (item, quantidade, preço, desconto, frete), inclusive quando o TOTAL continua igual; não depende da ordem dos itens.
 */
import { describe, expect, it } from "vitest";
import { computeQuoteTotals, quoteValuesFingerprint, type QuoteValues } from "../quote-values";

const base: QuoteValues = { discountCents: 500, shippingCents: 2000, items: [
  { id: "a", description: "Pixel P3.9", productId: "p1", offerId: "o1", quantity: 2, unitPriceCents: 4975 },
  { id: "b", description: "Placa", productId: "p2", offerId: "o2", quantity: 1, unitPriceCents: 1000 },
] };
const fp = quoteValuesFingerprint;

describe("impressão digital dos valores do orçamento", () => {
  it("mesmos valores → mesma impressão (64 hex), em qualquer ordem dos itens", () => {
    expect(fp(base)).toMatch(/^[a-f0-9]{64}$/);
    expect(fp({ ...base, items: [...base.items].reverse() })).toBe(fp(base));
  });
  it("muda com quantidade e preço MESMO com o total igual, e com item trocado, desconto ou frete", () => {
    const [a, b] = base.items;
    expect(fp({ ...base, items: [{ ...a, quantity: 1, unitPriceCents: 9950 }, b] })).not.toBe(fp(base));   // 2 × 49,75 = 1 × 99,50
    expect(fp({ ...base, items: [{ ...a, description: "Outro produto", productId: "p9", offerId: "o9" }, b] })).not.toBe(fp(base));
    expect(fp({ ...base, items: [{ ...a, offerId: "o1-1000" }, b] })).not.toBe(fp(base));
    expect(fp({ ...base, discountCents: 400 })).not.toBe(fp(base));
    expect(fp({ ...base, shippingCents: 0 })).not.toBe(fp(base));
    expect(fp({ ...base, shippingCents: null })).not.toBe(fp({ ...base, shippingCents: 0 }));
  });
  it("a conta do orçamento (fonte única da página, da impressão e do recálculo): desconto limitado ao subtotal; item sem preço → total null", () => {
    expect(computeQuoteTotals(base)).toMatchObject({ subtotalCents: 10950, discountCents: 500, shippingCents: 2000, totalCents: 12450, pendingItems: 0, lineTotals: [9950, 1000] });
    expect(computeQuoteTotals({ ...base, discountCents: 99_999 })).toMatchObject({ discountCents: 10950, totalCents: 2000 });
    expect(computeQuoteTotals({ ...base, items: [{ ...base.items[0]!, unitPriceCents: null }, base.items[1]!] })).toMatchObject({ totalCents: null, pendingItems: 1, lineTotals: [null, 1000] });
  });
});
