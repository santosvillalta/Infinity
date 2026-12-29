import { describe, expect, it } from "vitest";
import { offerPackage, offerShippingWeightGrams, productHasShippingData } from "../offer-package";
import { unitWeightGramsFromGrams } from "@/modules/products/weight-input";

/** R-216 (docs/03-funcionalidades/PESO_DO_PACOTE.md): a regra única do volume da opção de venda para o frete. */
const unidade = { weightGrams: 90, heightMm: 5, widthMm: 5, lengthMm: 5 };
const semPacote = { packageWeightGrams: null, packageHeightMm: null, packageWidthMm: null, packageLengthMm: null };
const pacote = { packageWeightGrams: 90, packageHeightMm: 50, packageWidthMm: 100, packageLengthMm: 150 };

describe("offerPackage", () => {
  it("pacote preenchido vence a regra da unidade", () => {
    expect(offerPackage({ packQty: 1000, ...pacote, product: unidade })).toEqual({ weightGrams: 90, heightMm: 50, widthMm: 100, lengthMm: 150, source: "package" });
  });
  it("sem pacote: unidade × pacote, medidas da unidade (a regra de sempre)", () => {
    expect(offerPackage({ packQty: 1000, ...semPacote, product: unidade })).toEqual({ weightGrams: 90_000, heightMm: 5, widthMm: 5, lengthMm: 5, source: "unit" });
  });
  it("sem pacote e sem medida da unidade: null (o caminho 'sem peso e medidas', R-209)", () => {
    expect(offerPackage({ packQty: 10, ...semPacote, product: { ...unidade, lengthMm: null } })).toBeNull();
    expect(offerPackage({ packQty: 10, ...pacote, product: { weightGrams: null, heightMm: null, widthMm: null, lengthMm: null } })?.source).toBe("package");
  });
  it("pacote parcial (o banco não aceita, mas por garantia) não conta como pacote", () => {
    expect(offerPackage({ packQty: 2, ...semPacote, packageWeightGrams: 90, product: unidade })?.source).toBe("unit");
  });
  it("peso do feed segue a mesma precedência", () => {
    expect(offerShippingWeightGrams({ packQty: 1000, packageWeightGrams: 90 }, 90)).toBe(90);
    expect(offerShippingWeightGrams({ packQty: 1000, packageWeightGrams: null }, 90)).toBe(90_000);
    expect(offerShippingWeightGrams({ packQty: 1000, packageWeightGrams: null }, null)).toBeNull();
  });
  it("productHasShippingData: unidade OU toda opção à venda com pacote", () => {
    const nada = { weightGrams: null, heightMm: null, widthMm: null, lengthMm: null };
    expect(productHasShippingData(unidade, [])).toBe(true);
    expect(productHasShippingData(nada, [pacote, pacote])).toBe(true);
    expect(productHasShippingData(nada, [pacote, semPacote])).toBe(false);
    expect(productHasShippingData(nada, [])).toBe(false);
  });
});

describe("unitWeightGramsFromGrams (aba Frete e medidas — R-235: em gramas; testes completos em products/__tests__/weight-input.test.ts)", () => {
  it("gramas inteiros e vazio, como antes (só a unidade mudou de kg para g)", () => {
    expect(unitWeightGramsFromGrams("250")).toEqual({ grams: 250 });
    expect(unitWeightGramsFromGrams("1")).toEqual({ grams: 1 });
    expect(unitWeightGramsFromGrams("")).toEqual({ grams: null });
    expect(unitWeightGramsFromGrams("abc")).toHaveProperty("error");
  });
});
