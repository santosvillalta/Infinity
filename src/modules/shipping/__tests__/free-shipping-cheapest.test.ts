/**
 * Frete grátis só na entrega mais barata (docs/03-funcionalidades/FRETE_GRATIS_MAIS_BARATA.md) — função pura, sem banco.
 * Escrito ANTES do código. Os testes antigos do R-190 (`free-shipping.test.ts`) seguem como estavam: sem escolha = "Em todas as entregas".
 */
import { describe, expect, it, vi } from "vitest";
import { applyFreeShipping, validMode, FREE_SHIPPING_MODE_DEFAULT, type FreeShippingPolicy } from "../free-shipping";
import type { ShippingOption } from "../ports/shipping-provider";

const opt = (serviceCode: string, priceCents: number, priceStatus: ShippingOption["priceStatus"] = "quoted", providerId = "melhorenvio"): ShippingOption =>
  ({ providerId, serviceCode, displayName: serviceCode, priceCents, priceStatus, etaDays: 3, estimated: false });
const cheapest: FreeShippingPolicy = { freeAboveCents: 15_000, capCents: 3_000, mode: "cheapest" };
const all: FreeShippingPolicy = { freeAboveCents: 15_000, capCents: 3_000, mode: "all" };
/** [preço que o cliente paga, quanto a loja paga] de cada opção, na ordem de `serviceCode` */
const result = (out: ShippingOption[]) => Object.fromEntries(out.map((o) => [o.serviceCode, [o.priceCents, o.storeSubsidyCents ?? 0]]));
const brl = (s: string | undefined) => (s ?? "").replace(/\u00a0/g, " ");

describe("a tabela de casos do desenho — pela entrega mais barata", () => {
  it("16,90 / 21,40 / 28,70 / 44,90: grátis / 4,50 / 11,80 / 28,00 — a loja paga 16,90 em todas", () => {
    const out = applyFreeShipping([opt("A", 1690), opt("B", 2140), opt("C", 2870), opt("D", 4490)], 20_000, cheapest);
    expect(result(out)).toEqual({ A: [0, 1690], B: [450, 1690], C: [1180, 1690], D: [2800, 1690] });
    expect(out[0]).toMatchObject({ serviceCode: "A", priceStatus: "free", note: "Frete grátis para este pedido" });
    expect(out.slice(1).every((o) => o.priceStatus === "quoted")).toBe(true);
    expect(brl(out[1].note)).toBe("A loja paga R$ 16,90 deste frete");
  });
  it("a mesma conta em 'Em todas as entregas' é a de hoje: grátis / grátis / grátis / 14,90", () => {
    const out = applyFreeShipping([opt("A", 1690), opt("B", 2140), opt("C", 2870), opt("D", 4490)], 20_000, all);
    expect(result(out)).toEqual({ A: [0, 1690], B: [0, 2140], C: [0, 2870], D: [1490, 3000] });
  });
  it("38,00 / 52,00 (a mais barata passa do teto): 8,00 / 22,00 — igual a hoje", () => {
    const options = [opt("A", 3800), opt("B", 5200)];
    expect(result(applyFreeShipping(options, 20_000, cheapest))).toEqual({ A: [800, 3000], B: [2200, 3000] });
    expect(result(applyFreeShipping(options, 20_000, cheapest))).toEqual(result(applyFreeShipping(options, 20_000, all)));
  });
  it("empate na mais barata: as duas ficam grátis", () => {
    const out = applyFreeShipping([opt("A", 2000), opt("B", 2000), opt("C", 3500)], 20_000, cheapest);
    expect(result(out)).toEqual({ A: [0, 2000], B: [0, 2000], C: [1500, 2000] });
    expect(out.filter((o) => o.priceStatus === "free").map((o) => o.serviceCode).sort()).toEqual(["A", "B"]);
  });
  it("uma opção só: igual a hoje", () => {
    for (const p of [1690, 3000, 3001, 5000]) expect(applyFreeShipping([opt("A", p)], 20_000, cheapest)).toEqual(applyFreeShipping([opt("A", p)], 20_000, all));
  });
  it("a mais barata é muito lenta: continua sendo a grátis; a rápida paga a diferença", () => {
    const slow = { ...opt("lenta", 1690), etaDays: 15 }; const fast = { ...opt("rapida", 4490), etaDays: 1 };
    const out = applyFreeShipping([fast, slow], 20_000, cheapest);
    expect(out.map((o) => [o.serviceCode, o.priceCents])).toEqual([["lenta", 0], ["rapida", 2800]]);
  });
  it("frete exatamente no teto fica grátis; um centavo acima, a mais barata custa 1 centavo e as outras a diferença", () => {
    expect(result(applyFreeShipping([opt("A", 3000), opt("B", 4000)], 20_000, cheapest))).toEqual({ A: [0, 3000], B: [1000, 3000] });
    expect(result(applyFreeShipping([opt("A", 3001), opt("B", 4000)], 20_000, cheapest))).toEqual({ A: [1, 3000], B: [1000, 3000] });
  });
});

describe("o que NÃO conta como 'a mais barata'", () => {
  const pickup = opt("pickup", 0, "free", "pickup"); const later = opt("to_be_arranged", 0, "not_quoted", "provisional"); const zero = opt("Z", 0);
  it("retirada (já grátis), 'a combinar' e cotação de R$ 0,00 não entram na conta e não mudam", () => {
    const out = applyFreeShipping([pickup, later, zero, opt("A", 2500), opt("B", 4000)], 20_000, cheapest);
    expect(result(out)).toEqual({ pickup: [0, 0], to_be_arranged: [0, 0], Z: [0, 0], A: [0, 2500], B: [1500, 2500] });
    expect(out.find((o) => o.serviceCode === "pickup")).toEqual(pickup);
    expect(out.find((o) => o.serviceCode === "to_be_arranged")).toEqual(later);
    expect(out.find((o) => o.serviceCode === "Z")).toEqual(zero);
  });
  it("só retirada e 'a combinar': nada muda", () => {
    expect(applyFreeShipping([pickup, later], 20_000, cheapest)).toEqual([pickup, later]);
  });
});

describe("quando a regra não vale: igual a hoje, nas duas escolhas", () => {
  const options = [opt("A", 1690), opt("B", 4490)];
  it("carrinho abaixo do valor, sem 'a partir de' ou com teto 0", () => {
    for (const mode of ["cheapest", "all"] as const) {
      expect(applyFreeShipping(options, 14_999, { ...cheapest, mode })).toEqual(options);
      expect(applyFreeShipping(options, 50_000, { freeAboveCents: null, capCents: 3_000, mode })).toEqual(options);
      expect(applyFreeShipping(options, 50_000, { freeAboveCents: 15_000, capCents: 0, mode })).toEqual(options);
    }
  });
  it("no valor exato do 'a partir de' a regra vale", () => {
    expect(result(applyFreeShipping(options, 15_000, cheapest))).toEqual({ A: [0, 1690], B: [2800, 1690] });
  });
});

describe("a regra de ouro do dinheiro", () => {
  // gerador determinístico (sem Math.random): 400 listas de 1 a 6 opções, com retirada, "a combinar" e zero no meio
  let seed = 20_261_231;
  const rnd = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed % n; };
  const cases = Array.from({ length: 400 }, () => {
    const n = 1 + rnd(6);
    const list: ShippingOption[] = Array.from({ length: n }, (_, i) => opt(`S${i}`, 1 + rnd(9000)));
    if (rnd(3) === 0) list.push(opt("pickup", 0, "free", "pickup"));
    if (rnd(4) === 0) list.push(opt("later", 0, "not_quoted", "provisional"));
    const cap = [0, 500, 3000, 3000, 12_000][rnd(5)];
    return { list, policy: { freeAboveCents: 15_000, capCents: cap } };
  });
  it("ajuda + o que o cliente paga = o preço cotado, em toda opção cotada", () => {
    for (const { list, policy } of cases) for (const mode of ["cheapest", "all"] as const) {
      const out = applyFreeShipping(list, 20_000, { ...policy, mode });
      for (const o of out) {
        const original = list.find((x) => x.serviceCode === o.serviceCode)!;
        expect(o.priceCents + (o.storeSubsidyCents ?? 0)).toBe(original.priceCents);
        expect(o.priceCents).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it("a loja nunca paga mais do que paga hoje, em nenhuma opção, e nunca mais que o teto", () => {
    for (const { list, policy } of cases) {
      const hoje = applyFreeShipping(list, 20_000, { ...policy, mode: "all" });
      const novo = applyFreeShipping(list, 20_000, { ...policy, mode: "cheapest" });
      for (const o of novo) {
        const h = hoje.find((x) => x.serviceCode === o.serviceCode)!;
        expect(o.storeSubsidyCents ?? 0).toBeLessThanOrEqual(h.storeSubsidyCents ?? 0);
        expect(o.storeSubsidyCents ?? 0).toBeLessThanOrEqual(policy.capCents);
        expect(o.priceCents).toBeGreaterThanOrEqual(h.priceCents);       // e o cliente nunca paga menos que hoje
      }
    }
  });
  it("a mesma ajuda sai de todas as opções cotadas", () => {
    for (const { list, policy } of cases) {
      const subs = new Set(applyFreeShipping(list, 20_000, { ...policy, mode: "cheapest" }).filter((o) => o.storeSubsidyCents != null).map((o) => o.storeSubsidyCents));
      expect(subs.size).toBeLessThanOrEqual(1);
    }
  });
  it("a opção mais barata cotada é a que fica mais barata para o cliente", () => {
    for (const { list, policy } of cases) {
      const quoted = list.filter((o) => o.priceStatus === "quoted" && o.priceCents > 0);
      if (!quoted.length || policy.capCents === 0) continue;
      const out = applyFreeShipping(list, 20_000, { ...policy, mode: "cheapest" });
      const min = Math.min(...quoted.map((o) => o.priceCents));
      const help = Math.min(min, policy.capCents);
      expect(out.find((o) => o.priceCents + (o.storeSubsidyCents ?? 0) === min && o.storeSubsidyCents != null)!.priceCents).toBe(min - help);
    }
  });
  it("não altera as opções recebidas (o cache de cotação guarda o preço do provedor)", () => {
    const input = [opt("A", 1690), opt("B", 4490)]; const copy = structuredClone(input);
    applyFreeShipping(input, 20_000, cheapest);
    expect(input).toEqual(copy);
  });
  it("reordena pelo preço final", () => {
    const out = applyFreeShipping([opt("D", 4490), opt("A", 1690), opt("C", 2870)], 20_000, cheapest);
    expect(out.map((o) => o.priceCents)).toEqual([0, 1180, 2800]);
  });
});

describe("validMode — a escolha gravada", () => {
  it("linha ausente = 'Em todas as entregas' (instalar não muda nada)", () => {
    expect(FREE_SHIPPING_MODE_DEFAULT).toBe("all");
    expect(validMode(undefined)).toBe("all");
  });
  it("os dois valores do painel valem", () => {
    expect([validMode("cheapest"), validMode("all")]).toEqual(["cheapest", "all"]);
  });
  it("valor estranho gravado → a regra em que a loja paga menos ('cheapest'), com registro no log", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      for (const bad of ["", "ALL", "Cheapest", "todas", 1, 0, null, true, {}, [], NaN]) expect(validMode(bad)).toBe("cheapest");
      expect(err).toHaveBeenCalledTimes(11);
      expect(String(err.mock.calls[0][0])).toContain("shipping.free_shipping_mode.invalid");
    } finally { err.mockRestore(); }
  });
  it("sem escolha na política, a conta é a de 'Em todas' (os testes antigos do R-190 não passam a escolha)", () => {
    const options = [opt("A", 1690), opt("B", 4490)];
    expect(applyFreeShipping(options, 20_000, { freeAboveCents: 15_000, capCents: 3_000 })).toEqual(applyFreeShipping(options, 20_000, all));
  });
});
