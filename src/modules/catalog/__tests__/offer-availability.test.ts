import { describe, expect, it } from "vitest";
import { offerAvailability, offerPurchasable } from "../offer-availability";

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
