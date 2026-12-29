import { describe, expect, it } from "vitest";
import { compactLine, itemsLabel, offerText, physicalText, quantityText, stockAdjustment, unitPriceText } from "../cart-model";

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

describe("estoque caiu com o item no carrinho — ajuste automático", () => {
  it("acima do máximo (e o máximo é comprável): ajusta para o máximo", () => {
    expect(stockAdjustment({ quantity: 7, maxQuantity: 3, minQty: 1 })).toBe(3);
    expect(stockAdjustment({ quantity: 10, maxQuantity: 6, minQty: 2 })).toBe(6);
  });
  it("dentro do estoque, sem teto (encomenda) ou sem unidade suficiente para o mínimo: não mexe (o servidor/linha avisam)", () => {
    expect(stockAdjustment({ quantity: 3, maxQuantity: 3, minQty: 1 })).toBeNull();
    expect(stockAdjustment({ quantity: 2, maxQuantity: 5, minQty: 1 })).toBeNull();
    expect(stockAdjustment({ quantity: 9, maxQuantity: null, minQty: 1 })).toBeNull();
    expect(stockAdjustment({ quantity: 9, maxQuantity: 0, minQty: 1 })).toBeNull();          // sem estoque: continua o aviso "sem estoque"; nada é apagado em silêncio
  });
});

describe("R-232 — linha na página do carrinho por link", () => {
  it("1 pacote não repete o total; 2 ou mais mostram o total físico; unidade solta fica como está", () => {
    expect(offerText({ ...pack, quantity: 1, packQty: 100, offerLabel: "100 unidades" })).toBe("1 pacote de 100 unidades");
    expect(offerText({ ...pack, quantity: 2, packQty: 100, offerLabel: "100 unidades" })).toBe("2 pacotes de 100 unidades · 200 unidades");
    expect(offerText(unit)).toBe("3 unidades");
    expect(offerText({ ...unit, quantity: 1 })).toBe("1 unidade");
  });
});
