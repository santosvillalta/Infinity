import { describe, expect, it } from "vitest";
import { etaLabel, formatZipInput, MAX_QUANTITY, perUnitLabel, physicalUnits, quantityNoun, savingsPercent, shippingPriceLabel, snapQuantity, stepQuantity } from "../purchase-model";

describe("página de produto — quantidade (ajuda; o servidor é a autoridade)", () => {
  it("ajusta ao mínimo e ao passo", () => {
    expect(snapQuantity(0, 1, 1)).toBe(1);
    expect(snapQuantity(-5, 2, 2)).toBe(2);
    expect(snapQuantity(3, 2, 2)).toBe(4);          // 3 não é válido com mínimo 2 e passo 2
    expect(snapQuantity(7, 5, 5)).toBe(5);
    expect(snapQuantity(Number.NaN, 3, 1)).toBe(3);
    expect(snapQuantity(10 ** 9, 1, 1)).toBe(MAX_QUANTITY);
  });
  it("−/+ andam um passo sem sair da faixa", () => {
    expect(stepQuantity(2, -1, 2, 2)).toBe(2);
    expect(stepQuantity(2, 1, 2, 2)).toBe(4);
    expect(stepQuantity(1, 1, 1, 1)).toBe(2);
    expect(stepQuantity(MAX_QUANTITY, 1, 1, 1)).toBe(MAX_QUANTITY);
  });
  it("o seletor conta pacotes (pack) ou unidades (oferta unitária); o total é em unidades", () => {
    const un = { one: "unidade", many: "unidades" };
    expect([quantityNoun(1, 500, un), physicalUnits(1, 500, un)]).toEqual(["pacote", "500 unidades"]);      // 1 pacote → 500
    expect([quantityNoun(2, 500, un), physicalUnits(2, 500, un)]).toEqual(["pacotes", "1.000 unidades"]);   // 2 pacotes → 1.000
    expect([quantityNoun(1, 1, un), quantityNoun(2, 1, un)]).toEqual(["unidade", "unidades"]);              // oferta unitária
  });
  it("pack mostra a quantidade física (é o mesmo produto)", () => {
    const un = { one: "unidade", many: "unidades" };
    expect(physicalUnits(2, 100, un)).toBe("200 unidades");
    expect(physicalUnits(1, 1000, un)).toBe("1.000 unidades");
    expect(physicalUnits(1, 1, un)).toBe("1 unidade");
  });
});

describe("página de produto — preço por unidade (só exibição)", () => {
  it("deriva do preço do pack que o servidor devolveu; sem pack não mostra", () => {
    const un = { one: "unidade" };
    expect(perUnitLabel(4975, 100, un)).toMatch(/≈ R\$\s?0,50 por unidade/);
    expect(perUnitLabel(34935, 1000, un)).toMatch(/≈ R\$\s?0,35 por unidade/);
    expect(perUnitLabel(300, 10000, un)).toMatch(/≈ R\$\s?0,0003 por unidade/);   // muito barato: não vira "R$ 0,00"
    expect(perUnitLabel(30000, 1, un)).toBeNull();
    expect(perUnitLabel(0, 100, un)).toBeNull();
  });
});

describe("página de produto — preço e frete", () => {
  it("economia só com promoção real (atual < regular)", () => {
    expect(savingsPercent(4500, 5000)).toBe(10);
    expect(savingsPercent(5000, 5000)).toBeNull();
    expect(savingsPercent(5200, 5000)).toBeNull();
    expect(savingsPercent(100, 0)).toBeNull();
  });
  it("frete: zero só é 'Grátis' se o servidor disse; sem cotação é 'A combinar'", () => {
    expect(shippingPriceLabel({ priceCents: 0, priceStatus: "free" })).toBe("Grátis");
    expect(shippingPriceLabel({ priceCents: 0, priceStatus: "not_quoted" })).toBe("A combinar");
    expect(shippingPriceLabel({ priceCents: 2590, priceStatus: "quoted" })).toMatch(/25,90/);
  });
  it("prazo e máscara de CEP", () => {
    expect(etaLabel(null, false)).toBeNull();
    expect(etaLabel(1, false)).toBe("até 1 dia útil");
    expect(etaLabel(5, true)).toBe("até 5 dias úteis (estimativa)");
    expect(formatZipInput("01310100")).toBe("01310-100");
    expect(formatZipInput("0131a0-1009999")).toBe("01310-100");
  });
});
