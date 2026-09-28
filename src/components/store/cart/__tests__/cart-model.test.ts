import { describe, expect, it } from "vitest";
import { compactLine, itemsLabel, physicalText, quantityText, unitPriceText } from "../cart-model";

const un = { one: "unidade", many: "unidades" };
const pack = { quantity: 2, packQty: 500, baseUnit: un, unitPriceCents: 18573, offerLabel: "500 unidades" };
const unit = { quantity: 3, packQty: 1, baseUnit: un, unitPriceCents: 35000, offerLabel: "Unidade" };

describe("24B.1 — linha do carrinho sem ambiguidade", () => {
  it("pack conta pacotes e mostra o total físico", () => {
    expect(quantityText(pack)).toBe("2 pacotes");
    expect(physicalText(pack)).toBe("1.000 unidades");
    expect(unitPriceText(pack)).toMatch(/185,73 por pacote$/);
    expect(compactLine(pack)).toBe("2 pacotes de 500 unidades · 1.000 unidades");
    expect(quantityText({ ...pack, quantity: 1 })).toBe("1 pacote");
  });
  it("oferta unitária conta unidades", () => {
    expect(quantityText(unit)).toBe("3 unidades");
    expect(unitPriceText(unit)).toMatch(/350,00 por unidade$/);
    expect(compactLine(unit)).toBe("3 unidades");
    expect(unitPriceText({ ...unit, unitPriceCents: null })).toBeNull();
  });
  it("resumo conta itens (linhas), não mistura pacotes com unidades", () => {
    expect(itemsLabel(1)).toBe("1 item"); expect(itemsLabel(2)).toBe("2 itens");
  });
});
