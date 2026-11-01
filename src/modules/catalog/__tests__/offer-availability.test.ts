import { describe, expect, it } from "vitest";
import { maxOrderableQuantity, offerAvailability, offerPurchasable, publicStockView } from "../offer-availability";

const base = { saleMode: "both", allowBackorder: false, hasPrice: true };
const pack = (packQty: number, minQty = 1) => ({ packQty, minQty, isActive: true });

describe("disponibilidade por pack — derivada do estoque do produto (unidade base)", () => {
  it("estoque para 500 mas não para 1.000: packs até 500 disponíveis, 1.000 e 10.000 não", () => {
    const at = (p: number) => offerAvailability({ ...base, availableBaseUnits: 700, offer: pack(p) });
    expect([100, 200, 500, 1000, 10000].map(at)).toEqual(["in_stock", "in_stock", "in_stock", "out_of_stock", "out_of_stock"]);
  });
  it("considera a MENOR compra válida (mínimo × pack), igual ao carrinho", () => {
    expect(offerAvailability({ ...base, availableBaseUnits: 700, offer: pack(500, 2) })).toBe("out_of_stock");
    expect(offerAvailability({ ...base, availableBaseUnits: 1000, offer: pack(500, 2) })).toBe("in_stock");
  });
  it("pack unitário: 1 unidade basta", () => {
    expect(offerAvailability({ ...base, availableBaseUnits: 1, offer: pack(1) })).toBe("in_stock");
    expect(offerAvailability({ ...base, availableBaseUnits: 0, offer: pack(1) })).toBe("out_of_stock");
  });
  it("encomenda permitida, só orçamento, sem preço e oferta inativa", () => {
    expect(offerAvailability({ ...base, allowBackorder: true, availableBaseUnits: 0, offer: pack(1000) })).toBe("backorder");
    expect(offerAvailability({ ...base, saleMode: "quote", availableBaseUnits: 10 ** 6, offer: pack(100) })).toBe("quote_only");
    expect(offerAvailability({ ...base, hasPrice: false, availableBaseUnits: 10 ** 6, offer: pack(100) })).toBe("quote_only");
    expect(offerAvailability({ ...base, availableBaseUnits: 10 ** 6, offer: { ...pack(100), isActive: false } })).toBe("quote_only");
  });
  it("comprável só com estoque ou encomenda", () => {
    expect(["in_stock", "backorder", "out_of_stock", "quote_only"].map((a) => offerPurchasable(a as never))).toEqual([true, true, false, false]);
  });
  it("o resultado é só o estado — nunca número", () => {
    expect(typeof offerAvailability({ ...base, availableBaseUnits: 700, offer: pack(100) })).toBe("string");
  });
});

describe("maxOrderableQuantity — o teto do seletor é o MESMO número que o servidor aceita", () => {
  const max = (availableBaseUnits: number, packQty: number, minQty = 1, qtyStep = 1, allowBackorder = false) => maxOrderableQuantity({ availableBaseUnits, packQty, minQty, qtyStep, allowBackorder });
  it("oferta unitária: o disponível; sem estoque: 0 (nunca negativo)", () => {
    expect([max(3, 1), max(1, 1), max(0, 1), max(-4, 1)]).toEqual([3, 1, 0, 0]);
  });
  it("pack: pacotes inteiros que cabem (700 un.: 7 de 100, 1 de 500, 0 de 1.000)", () => {
    expect([max(700, 100), max(700, 500), max(700, 1000)]).toEqual([7, 1, 0]);
  });
  it("mínimo e passo: último valor VÁLIDO que cabe; abaixo do mínimo = 0", () => {
    expect(max(700, 100, 2, 2)).toBe(6);            // 7 pacotes cabem, mas só 2, 4, 6 são válidos
    expect(max(700, 100, 5, 5)).toBe(5);
    expect(max(300, 100, 5, 5)).toBe(0);            // cabem 3, o mínimo é 5
  });
  it("encomenda permitida: sem teto (null)", () => { expect(max(0, 1, 1, 1, true)).toBeNull(); });
  it("nunca passa do que o servidor aceita (floor(disponível ÷ pack)) e é sempre válido no mínimo/passo", () => {
    for (const avail of [0, 1, 7, 99, 100, 101, 1234]) for (const packQty of [1, 10, 100]) for (const [minQty, qtyStep] of [[1, 1], [2, 2], [3, 5]]) {
      const m = max(avail, packQty, minQty, qtyStep)!;
      expect(m).toBeLessThanOrEqual(Math.floor(avail / packQty));
      if (m > 0) { expect(m).toBeGreaterThanOrEqual(minQty); expect((m - minQty) % qtyStep).toBe(0); }
    }
  });
});

describe("publicStockView — o número só sai quando o estoque é pequeno (pedido do dono, 31/10)", () => {
  it("até o teto (inclusive): o número real e plenty false; acima: SEM número e plenty true (o número cadastrado não vaza)", () => {
    expect(publicStockView(3, 20)).toEqual({ maxQuantity: 3, plenty: false });
    expect(publicStockView(20, 20)).toEqual({ maxQuantity: 20, plenty: false });
    expect(publicStockView(21, 20)).toEqual({ maxQuantity: null, plenty: true });
    expect(publicStockView(9_999, 20)).toEqual({ maxQuantity: null, plenty: true });
    expect(JSON.stringify(publicStockView(9_999, 20))).not.toContain("9999");
  });
  it("esgotado (0), sem teto (encomenda/sob consulta) e teto inválido", () => {
    expect(publicStockView(0, 20)).toEqual({ maxQuantity: 0, plenty: false });
    expect(publicStockView(null, 20)).toEqual({ maxQuantity: null, plenty: false });          // encomenda: nem número nem "em estoque"
    expect(publicStockView(5, 0)).toEqual({ maxQuantity: null, plenty: true });                // teto 0: nunca mostra número
    expect(publicStockView(5, Number.NaN)).toEqual({ maxQuantity: 5, plenty: false });         // teto inválido cai no padrão (20)
  });
});
