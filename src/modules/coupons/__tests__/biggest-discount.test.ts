/**
 * Decisão do dono, 20/12/2026 (R-221, docs/03-funcionalidades/LINK_PARCEIRO.md §13): entre o cupom digitado e o do parceiro vale o MAIOR
 * desconto, em centavos que o cliente de fato economiza. Empate = parceiro (não gasta o cupom do cliente). Sem parceiro nada muda.
 * Carrinho de R$ 200,00 e parceiro de 10% (R$ 20,00).
 */
import { describe, expect, it } from "vitest";
import { resolveOrderDiscount } from "../coupons.service";

const coupon = (code: string, type: string, value: number, o: Record<string, unknown> = {}) => ({ id: code, code, type, value, isActive: true, startsAt: null, endsAt: null, minSubtotalCents: 0, maxUses: null, maxUsesPerCustomer: null, partner: null, ...o });
const rows = Object.fromEntries([
  coupon("PCT5", "percent", 5), coupon("PCT10", "percent", 10), coupon("PCT15", "percent", 15),
  coupon("FIXO19", "fixed", 1_999), coupon("FIXO20", "fixed", 2_000), coupon("FIXO21", "fixed", 2_001), coupon("FIXOGIGANTE", "fixed", 99_999_999),
  coupon("FRETE", "free_shipping", 0), coupon("VENCIDO", "percent", 50, { endsAt: new Date(0) }),
  coupon("PARCEIRO-X", "percent", 10, { partner: { id: "p1" } }),
].map((c) => [c.code, c]));
const client = { coupon: { findUnique: async ({ where }: { where: { code: string } }) => rows[where.code] ?? null } } as never;
const partner = { id: "p1", couponCode: "PARCEIRO-X" };
type Ship = { priceStatus: "quoted" | "free" | "not_quoted"; priceCents: number };
const quoted = (priceCents: number): Ship => ({ priceStatus: "quoted", priceCents });
const go = (typedCode: string | null, shipping: Ship | null = null, p: typeof partner | null = partner, subtotalCents = 20_000) => resolveOrderDiscount({ typedCode, partner: p, subtotalCents, customerId: null, client, shipping });
const PARTNER = { code: "PARCEIRO-X", partner: true, discountCents: 2_000, freeShipping: false };

describe("vale o maior desconto: percentual e fixo", () => {
  it.each([["PCT5", 1_000], ["FIXO19", 1_999]])("%s é menor → vale o parceiro, e o cupom que perdeu volta com o quanto daria", async (code, savingsCents) => {
    for (const s of [null, quoted(2_500), { priceStatus: "not_quoted", priceCents: 0 }] as (Ship | null)[]) {
      const d = await go(code, s);
      expect(d.applied).toMatchObject(PARTNER);
      expect(d).toMatchObject({ typedOutweighed: { code, savingsCents, tie: false, freeShipping: false }, typedNoEffect: null, typedProblem: null, dependsOnShipping: false, partnerActive: true });
    }
  });
  it.each(["PCT10", "FIXO20"])("%s é igual → empate fica com o parceiro (o cupom do cliente não é gasto)", async (code) => {
    const d = await go(code);
    expect(d.applied).toMatchObject(PARTNER);
    expect(d.typedOutweighed).toMatchObject({ code, savingsCents: 2_000, tie: true });
  });
  it.each([["PCT15", 3_000], ["FIXO21", 2_001], ["FIXOGIGANTE", 20_000]])("%s é maior → vale o digitado; o parceiro segue ativo (marca de origem)", async (code, discountCents) => {
    const d = await go(code);
    expect(d.applied).toMatchObject({ code, partner: false, discountCents });       // o fixo conta só até o valor dos produtos
    expect(d).toMatchObject({ partnerActive: true, typedOutweighed: null });
  });
});

describe("vale o maior desconto: frete grátis contra o frete cotado", () => {
  it.each([[2_001, "FRETE"], [2_000, "PARCEIRO-X"], [1_999, "PARCEIRO-X"], [1, "PARCEIRO-X"]])("frete de %i centavos → vale %s", async (cents, code) => {
    const d = await go("FRETE", quoted(cents));
    expect(d.applied!.code).toBe(code);
    expect(d.dependsOnShipping).toBe(false);
    expect(d.typedOutweighed).toEqual(code === "FRETE" ? null : { code: "FRETE", savingsCents: cents, tie: cents === 2_000, freeShipping: true });
  });
  it("N-1: frete cotado a R$ 0,00 → não há o que zerar, valem os 10%", async () => {
    const d = await go("FRETE", quoted(0));
    expect(d.applied).toMatchObject(PARTNER);
    expect(d).toMatchObject({ typedNoEffect: { code: "FRETE", reason: "already_free" }, typedOutweighed: null });
  });
  it("carrinho (entrega desconhecida) → ninguém é prometido: o checkout decide", async () => {
    expect(await go("FRETE")).toMatchObject({ applied: { code: "FRETE" }, dependsOnShipping: true, typedOutweighed: null });
  });
});

describe("o que não muda", () => {
  it("cupom inválido → o do parceiro, com o motivo de sempre", async () => {
    const d = await go("VENCIDO");
    expect(d.applied).toMatchObject(PARTNER); expect(d.typedProblem).toBeTruthy(); expect(d.typedOutweighed).toBeNull();
  });
  it("sem parceiro: o digitado vale sempre, em qualquer entrega", async () => {
    for (const code of ["PCT5", "FIXO19", "PCT15", "FRETE"]) for (const s of [null, quoted(0), quoted(2_500), { priceStatus: "free", priceCents: 0 }, { priceStatus: "not_quoted", priceCents: 0 }] as (Ship | null)[])
      expect(await go(code, s, null), code).toMatchObject({ applied: { code, partner: false }, typedOutweighed: null, typedNoEffect: null, dependsOnShipping: false, partnerActive: false });
  });
  it("propriedade: com parceiro, o cliente nunca economiza menos do que com qualquer um dos dois sozinho", async () => {
    for (const code of ["PCT5", "PCT10", "PCT15", "FIXO19", "FIXO20", "FIXO21", "FRETE"]) for (const ship of [0, 1, 1_999, 2_000, 2_001, 9_000]) for (const sub of [1, 999, 19_995, 20_000, 33_333]) {
      const saved = async (typed: string | null, p: typeof partner | null) => { const d = (await go(typed, quoted(ship), p, sub)).applied; return !d ? 0 : d.freeShipping ? ship : d.discountCents; };
      expect(await saved(code, partner), `${code} frete ${ship} produtos ${sub}`).toBe(Math.max(await saved(code, null), await saved(null, partner)));
    }
  });
});
