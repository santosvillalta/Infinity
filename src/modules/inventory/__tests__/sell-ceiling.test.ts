/** R-188 — a regra única de "vender sem estoque" (docs/03-funcionalidades/R-188_KIT_ENCOMENDA_PECAS.md §3), pura e sem banco (B-4 da r206). */
import { describe, expect, it } from "vitest";
import { mayExceedStock, sellCeiling, sellsBeyondStock, type StockSnapshot } from "../inventory.service";

const own = (available: number): StockSnapshot => ({ productId: "p", onHand: available, reserved: 0, available, source: "own" });
/** Kit pelas peças: cada peça com o livre e quantas vão por kit. */
const kit = (...parts: [id: string, available: number, perKit: number][]): StockSnapshot => {
  const components = parts.map(([productId, available, quantityPerKit]) => ({ productId, sku: productId, quantityPerKit, available }));
  const available = components.length ? Math.min(...components.map((c) => Math.floor(c.available / c.quantityPerKit))) : 0;
  return { productId: "k", onHand: available, reserved: 0, available, source: "from_components", components };
};
const marks = (m: Record<string, boolean>) => (id: string) => m[id] ?? false;

describe("mayExceedStock — o item E a peça aceitam encomenda", () => {
  it.each([[true, true, true], [true, false, false], [false, true, false], [false, false, false]])("item %s, peça %s → %s", (i, p, r) => expect(mayExceedStock(i, p)).toBe(r));
});

describe("sellCeiling — até quantas unidades base o checkout aceita (null = sem teto)", () => {
  it("produto próprio: o livre; com a marca, sem teto", () => {
    expect(sellCeiling(own(7), false, marks({}))).toBe(7);
    expect(sellCeiling(own(0), true, marks({}))).toBeNull();
  });
  it("kit SEM a marca: o livre do kit (o menor das peças), qualquer que seja a marca das peças", () => {
    expect(sellCeiling(kit(["a", 0, 1], ["b", 10, 2]), false, marks({ a: true, b: true }))).toBe(0);
    expect(sellCeiling(kit(["a", 9, 3], ["b", 10, 2]), false, marks({}))).toBe(3);
  });
  it("kit COM a marca e todas as peças com a marca: sem teto", () => {
    expect(sellCeiling(kit(["a", 0, 1], ["b", 0, 1]), true, marks({ a: true, b: true }))).toBeNull();
  });
  it("R-188: kit COM a marca, peça SEM a marca e zerada → 0 (o carrinho já recusa)", () => {
    expect(sellCeiling(kit(["a", 0, 1]), true, marks({ a: false }))).toBe(0);
  });
  it("kit misto: o teto vem só das peças sem a marca (peça A com a marca zerada, B sem a marca livre para 3 kits)", () => {
    expect(sellCeiling(kit(["a", 0, 1], ["b", 300, 100]), true, marks({ a: true }))).toBe(3);
  });
  it("kit pelas peças sem composição → 0 (o checkout recusa); peça que não aparece nas marcas conta como sem a marca", () => {
    expect(sellCeiling(kit(), true, marks({}))).toBe(0);
    expect(sellCeiling(kit(["sumiu", 0, 1]), true, () => false)).toBe(0);
  });
});

describe("sellsBeyondStock — o \"aceita encomenda\" da página e da vitrine", () => {
  it("sem teto, ou teto acima do físico que cabe a menor compra", () => {
    expect(sellsBeyondStock({ available: 0, ceiling: null }, 1000)).toBe(true);
    expect(sellsBeyondStock({ available: 0, ceiling: 3 })).toBe(true);
    expect(sellsBeyondStock({ available: 3, ceiling: 3 })).toBe(false);     // o teto é o próprio físico: sem encomenda
  });
  it("M-2 da r206: teto menor que a menor compra (pacote de 5 com teto 3) → não é encomenda (indisponível)", () => {
    expect(sellsBeyondStock({ available: 0, ceiling: 3 }, 5)).toBe(false);
    expect(sellsBeyondStock({ available: 0, ceiling: 5 }, 5)).toBe(true);
  });
});
