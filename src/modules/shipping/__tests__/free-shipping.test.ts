/** R-190 — frete grátis com teto, função pura (docs/03-funcionalidades/R-190_FRETE_GRATIS_ATE_TETO.md). Sem banco. */
import { describe, expect, it, vi } from "vitest";
import { applyFreeShipping, freeShippingHighlight, validCap, FREE_SHIPPING_CAP_DEFAULT_CENTS } from "../free-shipping";
import type { ShippingOption } from "../ports/shipping-provider";

const opt = (serviceCode: string, priceCents: number, priceStatus: ShippingOption["priceStatus"] = "quoted", providerId = "melhorenvio"): ShippingOption =>
  ({ providerId, serviceCode, displayName: serviceCode, priceCents, priceStatus, etaDays: 3, estimated: false });
const pac = opt("PAC", 2450); const sedex = opt("SEDEX", 3890);
const pol = { freeAboveCents: 15_000, capCents: 3_000 };

describe("freeShippingHighlight (linha da página do produto, Arq 23)", () => {
  it("com 'a partir de' e teto > 0: anuncia os mesmos valores da política", () => {
    expect(freeShippingHighlight(pol)).toEqual({ capCents: 3_000, freeAboveCents: 15_000 });
  });
  it("sem 'a partir de' ou com teto 0: não anuncia nada", () => {
    expect(freeShippingHighlight({ freeAboveCents: null, capCents: 3_000 })).toBeNull();
    expect(freeShippingHighlight({ freeAboveCents: 15_000, capCents: 0 })).toBeNull();
  });
});

describe("applyFreeShipping", () => {
  it("a partir do valor: frete ≤ teto → Grátis; acima → a diferença, com a nota", () => {
    const [a, b] = applyFreeShipping([pac, sedex], 15_000, pol);
    expect(a).toMatchObject({ priceCents: 0, priceStatus: "free", storeSubsidyCents: 2450, note: "Frete grátis para este pedido" });
    expect(b).toMatchObject({ priceCents: 890, priceStatus: "quoted", storeSubsidyCents: 3000 });
    expect(b.note!.replace(/ /g, " ")).toBe("A loja paga R$ 30,00 deste frete");
  });
  it("frete exatamente no teto fica grátis; um centavo acima, o cliente paga 1 centavo", () => {
    expect(applyFreeShipping([opt("X", 3000)], 20_000, pol)[0]).toMatchObject({ priceCents: 0, priceStatus: "free" });
    expect(applyFreeShipping([opt("X", 3001)], 20_000, pol)[0]).toMatchObject({ priceCents: 1, priceStatus: "quoted", storeSubsidyCents: 3000 });
  });
  it("abaixo do valor, sem 'a partir de' ou com teto 0: nada muda", () => {
    expect(applyFreeShipping([pac, sedex], 14_999, pol)).toEqual([pac, sedex]);
    expect(applyFreeShipping([pac, sedex], 50_000, { freeAboveCents: null, capCents: 3_000 })).toEqual([pac, sedex]);
    expect(applyFreeShipping([pac, sedex], 50_000, { freeAboveCents: 15_000, capCents: 0 })).toEqual([pac, sedex]);
  });
  it("retirada (já grátis), 'a combinar' (nunca grátis) e cotação de R$ 0,00 não mudam", () => {
    const pickup = opt("pickup", 0, "free", "pickup"); const later = opt("to_be_arranged", 0, "not_quoted", "provisional"); const zero = opt("Z", 0);
    expect(applyFreeShipping([pickup, later, zero], 50_000, pol)).toEqual([pickup, later, zero]);
  });
  it("mantém a nota do provedor depois da do abatimento e reordena pelo preço final", () => {
    const table = { ...opt("table", 5000, "quoted", "internal_table"), note: "Valor de tabela — confirmamos o envio depois" };
    const out = applyFreeShipping([opt("barato", 1000), table], 20_000, { freeAboveCents: 15_000, capCents: 1_000 });
    expect(out.map((o) => o.priceCents)).toEqual([0, 4000]);
    expect(out[1].note!.replace(/ /g, " ")).toBe("A loja paga R$ 10,00 deste frete · Valor de tabela — confirmamos o envio depois");
  });
  it("não altera as opções recebidas (o cache de cotação guarda o preço do provedor)", () => {
    const input = [sedex]; applyFreeShipping(input, 50_000, pol);
    expect(input[0]).toEqual(opt("SEDEX", 3890));
  });
});

describe("validCap", () => {
  it("inteiro de 0 a R$ 500,00 vale; sem a linha, o padrão (R$ 30,00); gravado fora do formato falha FECHADO (0, sem abatimento) — B-2 da r208", () => {
    expect([validCap(0), validCap(1000), validCap(50_000)]).toEqual([0, 1000, 50_000]);
    expect(validCap(undefined)).toBe(FREE_SHIPPING_CAP_DEFAULT_CENTS);
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      for (const bad of [-1, 50_001, 10.5, "3000", null, NaN]) expect(validCap(bad)).toBe(0);
      expect(err).toHaveBeenCalledTimes(6);
    } finally { err.mockRestore(); }
  });
});
