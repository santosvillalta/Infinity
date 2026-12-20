/** Arq 51: os textos do desconto do parceiro no carrinho e no checkout (leitor de tela lê o mesmo texto; nada depende de cor). */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { discountRowLabel, partnerNoteText } from "../partner-ui";

describe("textos do parceiro", () => {
  it("linha do desconto: parceiro com nome e %; cupom com o código; senão 'Desconto'", () => {
    expect(discountRowLabel({ code: null, partner: { name: "RGBTech", percent: 10 } })).toBe("Desconto parceiro RGBTech (10%)");
    expect(discountRowLabel({ code: "VOLTEI10", partner: null })).toBe("Desconto (cupom VOLTEI10)");
    expect(discountRowLabel(null)).toBe("Desconto");
  });
  it("aviso: automático, ou o cupom digitado valendo no lugar (um desconto por pedido)", () => {
    expect(partnerNoteText({ name: "RGBTech", percent: 10, applied: true, overriddenBy: null })).toMatch(/aplicado automaticamente/);
    expect(partnerNoteText({ name: "RGBTech", percent: 10, applied: false, overriddenBy: "VOLTEI10" })).toBe(
      "Seu cupom VOLTEI10 está valendo no lugar do desconto RGBTech. Vale um desconto por pedido: para usar o desconto RGBTech (10%), remova o cupom.");
    expect(partnerNoteText(null)).toBeNull();
    expect(partnerNoteText({ name: "RGBTech", percent: 10, applied: false, overriddenBy: null })).toBeNull();
  });
  it("a faixa não é fixa (fica no fluxo: não cobre cabeçalho, botões nem a caixa de compra) e é rotulada", () => {
    const src = readFileSync("src/components/store/partner/partner-welcome.tsx", "utf8");
    expect(src).not.toMatch(/\b(fixed|sticky)\b/);
    expect(src).toMatch(/<section aria-label=/);
    expect(src).toMatch(/aria-expanded/);
  });
});
