import { describe, expect, it } from "vitest";
import { brand, brandForms, brandSlug } from "../brand-text";

describe("brand-text — formas da marca (Infinity = os textos que já existiam)", () => {
  it("a Infinity continua dizendo exatamente o que as telas diziam", () => {
    expect(brand.name).toBe("Infinity");
    expect(brand.the).toBe("a Infinity");
    expect(brand.The).toBe("A Infinity");
    expect(brand.with).toBe("com a Infinity");
    expect(brand.of).toBe("da Infinity");
    expect(brand.in).toBe("na Infinity");
    expect(brand.by).toBe("pela Infinity");
    expect(brand.to).toBe("à Infinity");
    expect(brand.alone).toBe("sozinha");
    expect(brandSlug).toBe("infinity");
  });
  it("frases do painel montadas com a marca saem idênticas às antigas", () => {
    expect(`Site ${brand.name} · hoje`).toBe("Site Infinity · hoje");
    expect(`Análise ${brand.of}`).toBe("Análise da Infinity");
    expect(`Resposta ${brand.of}`).toBe("Resposta da Infinity");
    expect(`Campanha ${brand.of}`).toBe("Campanha da Infinity");
    expect(`painel ${brand.of}`).toBe("painel da Infinity");
    expect(`código de 6 dígitos ${brand.of}.`).toBe("código de 6 dígitos da Infinity.");
    expect(`cadastrar ${brand.the} no aplicativo autenticador`).toBe("cadastrar a Infinity no aplicativo autenticador");
    expect(`Selo da parceria (${brand.name} + parceiro)`).toBe("Selo da parceria (Infinity + parceiro)");
    expect(`O selo mostra a logo ${brand.of}, o aperto de mão`).toBe("O selo mostra a logo da Infinity, o aperto de mão");
  });
  it("marca masculina ganha o artigo certo", () => {
    const f = brandForms({ shortName: "Luminar", article: "o" });
    expect([f.the, f.The, f.with, f.of, f.in, f.by, f.to]).toEqual(["o Luminar", "O Luminar", "com o Luminar", "do Luminar", "no Luminar", "pelo Luminar", "ao Luminar"]);
    expect(f.alone).toBe("sozinho");   // r309 O1: "O Luminar atualiza sozinho"
  });
});
