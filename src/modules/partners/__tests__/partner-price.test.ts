/** Arq 49, PR 3 (LINK_PARCEIRO.md §17): o preço com a parceria. Mostrado = o que o motor de cupom dá; as linhas somam sempre o total. */
import { describe, expect, it } from "vitest";
import { percentOf } from "@/lib/money";
import { eachText, partnerLines, partnerPrice, splitDiscount } from "../partner-price";

const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
const nbsp = (s: string) => s.replace(/\u00a0/g, " ");

describe("partnerPrice", () => {
  it("valores do desenho aprovado e o meio centavo do motor (arredonda no desconto)", () => {
    expect(partnerPrice(28_069, 10)).toEqual({ fullCents: 28_069, discountCents: 2_807, finalCents: 25_262 });
    expect(partnerPrice(28_597, 10)?.finalCents).toBe(25_737);
    expect(partnerPrice(4_975, 10)).toEqual({ fullCents: 4_975, discountCents: 498, finalCents: 4_477 });
  });
  it("sem preço, zero, % fora da faixa ou desconto de 0 centavo → preço normal, sem riscado", () => {
    for (const [c, p] of [[null, 10], [undefined, 10], [0, 10], [1000, 0], [1000, -5], [1000, 100], [1000, NaN], [4, 10]] as const) expect(partnerPrice(c, p)).toBeNull();
  });
});

describe("splitDiscount", () => {
  it("dois itens de R$ 49,75: as linhas somam os R$ 89,55 do carrinho, não 2 × 44,77", () => {
    const d = percentOf(9_950, 10);
    expect(splitDiscount([4_975, 4_975], d)).toEqual([498, 497]);
  });
  it("linha fora do total não recebe; desconto zero não reparte; desconto nunca passa do total", () => {
    expect(splitDiscount([0, 1_000], 100)).toEqual([0, 100]);
    expect(splitDiscount([500, 500], 0)).toEqual([0, 0]);
    expect(splitDiscount([], 10)).toEqual([]);
    expect(splitDiscount([100, 200], 9_999)).toEqual([100, 200]);
  });
  it("valores enormes sem perder centavo", () => {
    const l = [2_000_000_001, 1_999_999_999, 7]; const d = percentOf(sum(l), 33);
    expect(sum(splitDiscount(l, d))).toBe(d);
  });
  it("5.000 carrinhos: soma exata, nenhuma linha negativa, no máximo 1 centavo da página do produto; produto único = igual", () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let k = 0; k < 5_000; k++) {
      const pct = 1 + rnd(50); const lines = Array.from({ length: 1 + rnd(8) }, () => 1 + rnd(k % 2 ? 300 : 90_000));
      const d = percentOf(sum(lines), pct); const s = splitDiscount(lines, d);
      expect(sum(s)).toBe(d);
      s.forEach((x, i) => { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(lines[i]); expect(Math.abs(x - percentOf(lines[i], pct))).toBeLessThanOrEqual(1); });
      if (lines.length === 1) expect(lines[0] - s[0]).toBe(partnerPrice(lines[0], pct)?.finalCents ?? lines[0]);
    }
  });
});

describe("partnerLines e eachText", () => {
  it("cupom digitado no lugar do parceiro → nenhuma linha riscada", () => {
    expect(partnerLines([1_000, 2_000], { partnerDiscount: false, discountCents: 450 })).toEqual([null, null]);
    expect(partnerLines([1_000, 0], { partnerDiscount: true, discountCents: 100 })).toEqual([{ fullCents: 1_000, discountCents: 100, finalCents: 900 }, null]);
  });
  it("por pacote: exato sem ≈; quando não divide, ≈", () => {
    expect(nbsp(eachText(9_000, 2, "pacote"))).toBe("R$ 45,00 por pacote");
    expect(nbsp(eachText(8_955, 2, "pacote"))).toBe("≈ R$ 44,78 por pacote");
  });
});
