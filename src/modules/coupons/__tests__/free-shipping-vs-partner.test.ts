/**
 * r250 M-2 (R-221): cupom de frete grátis digitado que NÃO muda nada (frete já grátis ou "a combinar") não pode tirar o desconto do
 * parceiro. A regra é uma só (`resolveOrderDiscount`): quem sabe o frete (revisão e pedido) informa; quem não sabe (carrinho) não promete.
 */
import { describe, expect, it } from "vitest";
import { resolveOrderDiscount } from "../coupons.service";

const coupon = (o: Record<string, unknown>) => ({ id: "c", isActive: true, startsAt: null, endsAt: null, minSubtotalCents: null, maxUses: null, maxUsesPerCustomer: null, partner: null, ...o });
const rows: Record<string, unknown> = {
  FRETEZERO: coupon({ id: "f", code: "FRETEZERO", type: "free_shipping", value: 0 }),
  CINCO: coupon({ id: "v", code: "CINCO", type: "percent", value: 5 }),
  "PARCEIRO-X": coupon({ id: "p", code: "PARCEIRO-X", type: "percent", value: 10, partner: { id: "p1" } }),
};
const client = { coupon: { findUnique: async ({ where }: { where: { code: string } }) => rows[where.code] ?? null } } as never;
const partner = { id: "p1", couponCode: "PARCEIRO-X" };
type Ship = { priceStatus: "quoted" | "free" | "not_quoted"; priceCents?: number } | null;
const go = (typedCode: string | null, shipping?: Ship, p: typeof partner | null = partner) => resolveOrderDiscount({ typedCode, partner: p, subtotalCents: 20_000, customerId: null, client, ...(shipping === undefined ? {} : { shipping }) } as never);

describe("frete grátis digitado × desconto do parceiro", () => {
  it.each([["free", "already_free"], ["not_quoted", "not_quoted"]] as const)("frete %s → vale o parceiro (R$ 20,00), e o motivo volta (%s)", async (priceStatus, reason) => {
    const d = await go("FRETEZERO", { priceStatus });
    expect(d.applied).toMatchObject({ code: "PARCEIRO-X", partner: true, discountCents: 2_000, freeShipping: false });
    expect(d).toMatchObject({ typedNoEffect: { code: "FRETEZERO", reason }, typedProblem: null });
  });
  it("frete cotado → o cupom zera o frete e vale no lugar (frete de R$ 25,00 é mais que os R$ 20,00 do parceiro)", async () => {
    const d = await go("FRETEZERO", { priceStatus: "quoted", priceCents: 2_500 });
    expect(d.applied).toMatchObject({ code: "FRETEZERO", partner: false, freeShipping: true });
    expect(d).toMatchObject({ typedNoEffect: null, dependsOnShipping: false });
  });
  it("frete ainda desconhecido (carrinho) → o digitado segue aplicado, marcado como 'depende do frete'", async () => {
    const d = await go("FRETEZERO");
    expect(d.applied).toMatchObject({ code: "FRETEZERO" });
    expect(d).toMatchObject({ dependsOnShipping: true });
  });
  it("cupom com desconto em dinheiro não depende do frete; menor que o do parceiro, perde (dono, 20/12)", async () => {
    for (const s of [undefined, { priceStatus: "free" }, { priceStatus: "not_quoted" }] as (Ship | undefined)[])
      expect(await go("CINCO", s)).toMatchObject({ applied: { code: "PARCEIRO-X", discountCents: 2_000, partner: true }, dependsOnShipping: false, typedNoEffect: null });
  });
  it("sem parceiro nada muda: o frete grátis continua 'aplicado' e quem decide o frete é a regra de sempre (R-148)", async () => {
    for (const s of [undefined, { priceStatus: "free" }, { priceStatus: "not_quoted" }] as (Ship | undefined)[])
      expect(await go("FRETEZERO", s, null)).toMatchObject({ applied: { code: "FRETEZERO", partner: false }, dependsOnShipping: false, typedNoEffect: null });
  });
});
