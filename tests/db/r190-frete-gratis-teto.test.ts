/**
 * R-190 (docs/03-funcionalidades/R-190_FRETE_GRATIS_ATE_TETO.md) — frete grátis com teto: a partir de "frete grátis a partir de", a loja paga
 * até o teto (padrão R$ 30,00) do frete cotado de cada opção; acima, o cliente paga a diferença. Escrito ANTES do código. Banco `_test`.
 * O Melhor Envio é falso (módulo trocado por `vi.mock`): PAC R$ 24,50 e SEDEX R$ 38,90.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore, testGateway } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import * as Ship from "@/modules/shipping/shipping.service";
import * as ShipAdmin from "@/modules/shipping/shipping-admin.service";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { getCheckoutReview, placeOrder, CheckoutChangedError } from "@/modules/checkout/checkout.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";

const me = vi.hoisted(() => ({ on: true, options: [] as unknown[] }));
vi.mock("@/integrations/shipping/melhorenvio/melhorenvio-provider", () => ({
  MelhorEnvioProvider: class { id = "melhorenvio"; isConfigured() { return me.on; } async quote() { return structuredClone(me.options); } },
}));
const PAC = { providerId: "melhorenvio", serviceCode: "1", displayName: "Correios PAC", priceCents: 2450, priceStatus: "quoted", etaDays: 5, estimated: false };
const SEDEX = { providerId: "melhorenvio", serviceCode: "2", displayName: "Correios SEDEX", priceCents: 3890, priceStatus: "quoted", etaDays: 2, estimated: false };
const ZIP = "04567-000";
const addr = { zip: ZIP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const form = (shippingOptionId: string, expected?: unknown) => ({ name: "Cliente R190", email: `r190.${randomUUID().slice(0, 8)}@exemplo.com`, phone: "11999990000", address: addr, shippingOptionId, ...(expected ? { expected } : {}) });
const CP_ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const CP_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };

/** Carrinho com `packs` pacotes de 100 (R$ 49,75 cada): 4 = R$ 199,00 (≥ R$ 150); 2 = R$ 99,50. */
async function cart(packs: number) { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, packs); return t; }
/** O que a revisão mostrou, no formato que a tela devolve em `expected`. */
async function reviewed(t: string, optionId: string) {
  const r = await getCheckoutReview(t, null, ZIP, optionId);
  return { r, expected: { totalCents: r.totalCents!, shippingCents: r.shipping!.priceCents, lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents! })) } };
}
const setFreeAbove = (freeAboveCents: number | null) => db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 5000, etaDays: 3 }], freeAboveCents } } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
}, 180_000);
beforeEach(async () => {
  Pay.setGatewayForTests(testGateway); Ship.clearShippingCache();
  me.on = true; me.options = [PAC, SEDEX];
  await setFreeAbove(15_000);                                              // "frete grátis a partir de R$ 150,00" (o valor de hoje em /admin/frete)
  await db.setting.deleteMany({ where: { key: "shipping.free_shipping_cap_cents" } });   // sem a linha (como na produção): vale o padrão R$ 30,00
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-190 — a loja paga até R$ 30,00 do frete a partir de R$ 150,00", () => {
  it("pedido de R$ 199,00 com Melhor Envio: PAC (R$ 24,50) Grátis; SEDEX (R$ 38,90) → o cliente paga R$ 8,90", async () => {
    const t = await cart(4);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    const q = await Ship.quoteShipping(ZIP, packages, subtotalCents);
    console.log("cotação com R$ 199,00:", q.options.map((o) => [o.displayName, o.priceCents, o.priceStatus, o.note ?? ""]));
    expect(q.options.find((o) => o.serviceCode === "1")).toMatchObject({ priceCents: 0, priceStatus: "free", storeSubsidyCents: 2450 });
    expect(q.options.find((o) => o.serviceCode === "2")).toMatchObject({ priceCents: 890, priceStatus: "quoted", storeSubsidyCents: 3000 });
    expect(q.options.find((o) => o.serviceCode === "2")!.note!.replace(/ /g, " ")).toContain("A loja paga R$ 30,00 deste frete");
  });

  it("revisão, pedido e Checkout Pro batem: frete R$ 8,90, total R$ 207,90; o pedido guarda o abatimento", async () => {
    const t = await cart(4);
    const { r, expected } = await reviewed(t, "melhorenvio:2");
    expect([r.shipping!.priceCents, r.totalCents]).toEqual([890, 19_900 + 890]);
    const o = await placeOrder(t, null, form("melhorenvio:2", expected));
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect([order.shippingCents, order.totalCents]).toEqual([890, 20_790]);
    expect(order.shippingSelected).toMatchObject({ priceStatus: "quoted", costCents: 890, storeSubsidyCents: 3000, fullPriceCents: 3890 });
    const fake = new FakeCheckoutPro();
    CS.setCheckoutProForTests({ gateway: fake, env: CP_ON, observed: CP_OBSERVED, contracts: null });
    try {
      await CS.openCheckoutSession(o.orderId);
      expect(fake.prefs.at(-1)!.input.amountCents).toBe(20_790);           // o Mercado Pago cobra o mesmo total do pedido
    } finally { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); }
  });

  it("PAC grátis pelo teto: pedido com frete R$ 0,00 marcado 'free' (frete grátis de verdade)", async () => {
    const t = await cart(4);
    const { expected } = await reviewed(t, "melhorenvio:1");
    const o = await placeOrder(t, null, form("melhorenvio:1", expected));
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect([order.shippingCents, order.totalCents]).toEqual([0, 19_900]);
    expect(order.shippingSelected).toMatchObject({ priceStatus: "free", storeSubsidyCents: 2450, fullPriceCents: 2450 });
  });

  it("abaixo de R$ 150,00 (R$ 99,50): nenhum abatimento", async () => {
    const t = await cart(2);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    const q = await Ship.quoteShipping(ZIP, packages, subtotalCents);
    expect(q.options.map((o) => [o.priceCents, o.priceStatus, o.storeSubsidyCents ?? null])).toEqual([[2450, "quoted", null], [3890, "quoted", null]]);
  });

  it("teto editável no painel (com auditoria): R$ 10,00 → PAC R$ 14,50 e SEDEX R$ 28,90; teto 0 → sem abatimento; vazio no 'a partir de' → sem frete grátis", async () => {
    await ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 1_000 });
    expect((await ShipAdmin.getShippingSettings(admin)).freeShipping).toEqual({ freeAboveCents: 15_000, capCents: 1_000 });
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: "shipping.free_shipping_cap_cents" } })).toBeGreaterThanOrEqual(1);
    const t = await cart(4);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    expect((await Ship.quoteShipping(ZIP, packages, subtotalCents)).options.map((o) => o.priceCents)).toEqual([1450, 2890]);
    await ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 0 });
    expect((await Ship.quoteShipping(ZIP, packages, subtotalCents)).options.map((o) => o.priceCents)).toEqual([2450, 3890]);
    await ShipAdmin.setFreeShipping(admin, { freeAboveCents: null, capCents: 3_000 });
    expect((await Ship.quoteShipping(ZIP, packages, subtotalCents)).options.map((o) => o.priceCents)).toEqual([2450, 3890]);
    // B-2 da r208: teto gravado fora do formato falha FECHADO — nenhum abatimento (nunca o padrão de R$ 30,00)
    await ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 3_000 });
    await db.setting.update({ where: { key: "shipping.free_shipping_cap_cents" }, data: { value: "trinta reais" } });
    expect((await Ship.quoteShipping(ZIP, packages, subtotalCents)).options.map((o) => o.priceCents)).toEqual([2450, 3890]);
    await expect(ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: -1 })).rejects.toThrow();
    await expect(ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 50_001 })).rejects.toThrow();
  });

  it("o dono muda o teto entre a revisão e o 'Finalizar' → recusa 'frete mudou', nada gravado", async () => {
    const t = await cart(4);
    const { expected } = await reviewed(t, "melhorenvio:2");
    await ShipAdmin.setFreeShipping(admin, { freeAboveCents: 15_000, capCents: 1_000 });
    const before = await db.order.count();
    const e = await placeOrder(t, null, form("melhorenvio:2", expected)).then(() => null, (x: Error) => x);
    expect(e).toBeInstanceOf(CheckoutChangedError);
    expect((e as CheckoutChangedError).reason).toBe("shipping");
    expect(await db.order.count()).toBe(before);
  });

  it("cupom de frete grátis: com o PAC já grátis o cupom não é gasto; no SEDEX ele zera a diferença (R$ 8,90)", async () => {
    const code = `FRETE${randomUUID().slice(0, 4).toUpperCase()}`;
    await db.coupon.create({ data: { code, type: "free_shipping", value: 0 } });
    const t1 = await cart(4); await Cart.applyCoupon(t1, code);
    const a = await placeOrder(t1, null, form("melhorenvio:1"));
    const oa = await db.order.findUniqueOrThrow({ where: { id: a.orderId } });
    expect([oa.shippingCents, oa.couponCode]).toEqual([0, null]);
    const t2 = await cart(4); await Cart.applyCoupon(t2, code);
    const b = await placeOrder(t2, null, form("melhorenvio:2"));
    const ob = await db.order.findUniqueOrThrow({ where: { id: b.orderId } });
    expect([ob.shippingCents, ob.couponCode]).toEqual([0, code]);
    expect(ob.shippingSelected).toMatchObject({ freeByCoupon: true, quotedCents: 890, storeSubsidyCents: 3000, fullPriceCents: 3890 });
  });

  it("Melhor Envio fora → tabela: faixa de R$ 50,00 com pedido de R$ 199,00 → o cliente paga R$ 20,00 (antes saía inteira grátis)", async () => {
    me.on = false;
    const t = await cart(4);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    const q = await Ship.quoteShipping(ZIP, packages, subtotalCents);
    expect(q.options.find((o) => o.providerId === "internal_table")).toMatchObject({ priceCents: 2000, priceStatus: "quoted", storeSubsidyCents: 3000 });
    expect(q.options.find((o) => o.providerId === "pickup") ?? { priceStatus: "free" }).toMatchObject({ priceStatus: "free" });
  });

  it("sem cotação nenhuma: continua 'a combinar'/bloqueado — nunca vira grátis pelo teto", async () => {
    me.on = false; await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [], freeAboveCents: 15_000 } } });
    const t = await cart(4);
    const { packages, subtotalCents } = await Ship.packagesForCart(t);
    const q = await Ship.quoteShipping(ZIP, packages, subtotalCents);
    expect(q.options.filter((o) => o.providerId !== "pickup")).toEqual([]);
  });
});
