import { describe, expect, it } from "vitest";
import { partnersConfig } from "@config/partners";
import { belowOrderMinimum, minimumBasis } from "../order-minimum";

/** C-1 (dono, 20/12/2026 — LINK_PARCEIRO.md §15): a conta única do pedido mínimo. */
const base = { subtotalCents: 10_000, discountCents: 1_000 };
describe("pedido mínimo", () => {
  it("a decisão do dono está ligada: o desconto do parceiro não conta", () => expect(partnersConfig.discountCountsForMinimum).toBe(false));
  it("parceiro: compara o valor dos produtos, no limite exato", () => {
    expect(belowOrderMinimum({ ...base, partnerDiscount: true }, 10_000)).toBe(false);
    expect(belowOrderMinimum({ ...base, partnerDiscount: true }, 10_001)).toBe(true);
  });
  it("cupom digitado: compara o valor já com o desconto, no limite exato", () => {
    expect(belowOrderMinimum({ ...base, partnerDiscount: false }, 9_000)).toBe(false);
    expect(belowOrderMinimum({ ...base, partnerDiscount: false }, 9_001)).toBe(true);
  });
  it("mínimo desligado (0) nunca bloqueia", () => {
    for (const partnerDiscount of [true, false]) expect(belowOrderMinimum({ subtotalCents: 500, discountCents: 500, partnerDiscount }, 0)).toBe(false);
  });
  it("chave de volta: com `discountCountsForMinimum` ligado, a conta e a frase são as antigas", () => {
    expect(belowOrderMinimum({ ...base, partnerDiscount: true }, 9_001, true)).toBe(true);
    expect(minimumBasis({ ...base, partnerDiscount: true }, true)).toMatch(/já com o desconto/);
  });
  it("a frase diz a conta que foi feita", () => {
    expect(minimumBasis({ ...base, partnerDiscount: true })).toMatch(/sem tirar o desconto do parceiro/);
    expect(minimumBasis({ ...base, partnerDiscount: false })).toMatch(/já com o desconto/);
  });
});
