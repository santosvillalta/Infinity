/**
 * C-1 (dono, 20/12/2026 — Arq 51 PR 2, R-221; docs/03-funcionalidades/LINK_PARCEIRO.md §15): o desconto AUTOMÁTICO do parceiro não conta para o
 * pedido mínimo; o cupom digitado continua contando. Banco `_test`, serviços reais: carrinho, revisão e pedido dão a MESMA resposta.
 * Carrinho: 4 pacotes de R$ 49,75 = R$ 199,00 → parceiro (10%) = R$ 19,90.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import { upsertCoupon } from "./helpers/coupons";
import * as Cart from "@/modules/cart/cart.service";
import { CheckoutBlockedError, CheckoutChangedError, getCheckoutReview, getCheckoutSummary, placeOrder, type CheckoutReview } from "@/modules/checkout/checkout.service";
import { encodePartnerCookie } from "@/modules/partners/partner-cookie";
import { resolvePartnerClick, type PartnerContext } from "@/modules/partners/partners.service";
import { createPartner } from "@/modules/partners/partners-admin.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";

const ZIP = "04567-000", SHIP = "internal_table:table", SUB = 19_900, PARTNER = 1_990, PCT15 = 2_985, FREIGHT = 2_500;
const ALL_ON = { pos_topo: "on", pos_produto: "on", pos_carrinho: "on", pos_checkout: "on", pos_email: "on", pos_pedido: "on" };
const click = async () => (await resolvePartnerClick(encodePartnerCookie("rgbtech", 7).value))!;
const newCart = async (code?: string) => { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 4); if (code) await Cart.applyCoupon(t, code, null); return t; };
const review = (t: string, p: PartnerContext | null) => getCheckoutReview(t, null, ZIP, SHIP, p);
let n = 0;
const input = (r: CheckoutReview) => ({
  name: "Cliente Parceiro", email: `minimo-${++n}@exemplo.com`, phone: "11999990000", shippingOptionId: SHIP, idempotencyKey: randomUUID(),
  address: { zip: ZIP, street: "Rua Parceiro", number: "1", district: "Centro", city: "São Paulo", state: "SP" },
  expected: { totalCents: r.totalCents!, shippingCents: r.shipping?.priceCents ?? 0, lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })),
    ...(r.partner ? { partnerDiscount: r.partner.applied } : {}) } });
const finalize = (t: string, r: CheckoutReview, p: PartnerContext | null) => placeOrder(t, null, input(r), p);
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const snapshot = async () => ({ orders: await db.order.count(), usos: await db.couponRedemption.count(), reservas: await db.stockReservation.count() });
const setMin = (value: number) => db.setting.upsert({ where: { key: "checkout.min_order_cents" }, create: { key: "checkout.min_order_cents", value, type: "number", group: "checkout", label: "x" }, update: { value } });
let couponId = "", methodId = "";
const freight = async (priceCents: number) => { await db.shippingMethod.update({ where: { id: methodId }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents, etaDays: 3 }] } } }); clearShippingCache(); };

/** Carrinho, resumo do checkout, revisão e pedido dizem a MESMA coisa. `before`: revisão feita com o mínimo ainda desligado (aba aberta). */
async function allBlock(t: string, p: PartnerContext | null, before: CheckoutReview, phrase: RegExp) {
  expect(await Cart.getCart(t, null, p)).toMatchObject({ belowMinOrder: true, checkoutReady: false });
  expect(await getCheckoutSummary(t, null, null, p)).toMatchObject({ belowMinOrder: true, ready: false });
  const blocked = await review(t, p);
  expect(blocked).toMatchObject({ ready: false, totalCents: null });
  expect(blocked.issues.join(" ")).toMatch(phrase);
  const antes = await snapshot();
  const e = await finalize(t, before, p).then(() => null, (x) => x);
  expect(e).toBeInstanceOf(CheckoutBlockedError);
  expect((e as CheckoutBlockedError).issues.join(" ")).toMatch(phrase);
  expect(await snapshot()).toEqual(antes);
}
async function allPass(t: string, p: PartnerContext | null, want: { discountCents: number; shippingCents: number; partnerDiscount: boolean }) {
  expect(await Cart.getCart(t, null, p)).toMatchObject({ belowMinOrder: false, checkoutReady: true });
  expect(await getCheckoutSummary(t, null, null, p)).toMatchObject({ belowMinOrder: false, ready: true });
  const r = await review(t, p); const totalCents = SUB - want.discountCents + want.shippingCents;
  expect(r).toMatchObject({ ready: true, totalCents });
  expect(await orderOf((await finalize(t, r, p)).orderId)).toMatchObject({ ...want, subtotalCents: SUB, totalCents });
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  const { id } = await createPartner(admin, { name: "RGBTech", slug: "rgbtech", percent: "10", cookieDays: "7", notifyEnabled: "on", notifyEmail: "", startsAt: "", endsAt: "", ...ALL_ON, isActive: true });
  couponId = (await db.partner.findUniqueOrThrow({ where: { id } })).couponId;
  for (const c of [{ code: "PCT5", type: "percent", value: 5 }, { code: "PCT15", type: "percent", value: 15 }, { code: "FRETEZERO", type: "free_shipping", value: 0 }] as const) await upsertCoupon(admin, { ...c, isActive: true } as never);
  methodId = (await db.shippingMethod.findFirstOrThrow({ where: { provider: "internal_table", isActive: true } })).id;
}, 120_000);
beforeEach(async () => { await freight(FREIGHT); await setMin(0); await db.coupon.update({ where: { id: couponId }, data: { isActive: true, value: 10 } }); });
afterAll(async () => { setEmailSenderForTests(null); clearShippingCache(); });

describe("desconto do parceiro não conta para o mínimo", () => {
  it("produtos = mínimo exato → carrinho, revisão e pedido aceitam, com o desconto do parceiro inteiro", async () => {
    await setMin(SUB);
    await allPass(await newCart(), await click(), { discountCents: PARTNER, shippingCents: FREIGHT, partnerDiscount: true });
  });
  it("cupom digitado MENOR perde para o parceiro → quem vale é o parceiro, e ele não conta", async () => {
    await setMin(SUB);
    await allPass(await newCart("PCT5"), await click(), { discountCents: PARTNER, shippingCents: FREIGHT, partnerDiscount: true });
  });
  it("produtos 1 centavo abaixo do mínimo → os três recusam, e a frase diz que o desconto do parceiro não conta", async () => {
    const p = await click(); const t = await newCart(); const r = await review(t, p);
    await setMin(SUB + 1);
    await allBlock(t, p, r, /pedido mínimo.*sem tirar o desconto do parceiro/i);
  });
});

describe("cupom digitado continua contando", () => {
  it("com o link: o cupom de 15% vence e conta — passa no limite exato, recusa 1 centavo acima; sem o cupom, vale o parceiro e passa", async () => {
    const p = await click();
    await setMin(SUB - PCT15);
    await allPass(await newCart("PCT15"), p, { discountCents: PCT15, shippingCents: FREIGHT, partnerDiscount: false });
    await setMin(0); const t = await newCart("PCT15"); const r = await review(t, p);
    await setMin(SUB - PCT15 + 1);
    await allBlock(t, p, r, /já com o desconto/);
    await Cart.removeCoupon(t);
    await allPass(t, p, { discountCents: PARTNER, shippingCents: FREIGHT, partnerDiscount: true });
  });
  it("sem o link: nada muda (o cupom conta, a mesma frase de sempre)", async () => {
    const t = await newCart("PCT5"); const r = await review(t, null);
    await setMin(SUB - 994);
    await allBlock(t, null, r, /já com o desconto/);
    await setMin(SUB - 995);
    await allPass(t, null, { discountCents: 995, shippingCents: FREIGHT, partnerDiscount: false });
  });
});

describe("frete grátis + mínimo: o que vale na entrega escolhida não muda a resposta do mínimo", () => {
  for (const [name, price, want] of [
    ["o frete grátis vence (frete R$ 25,00 > R$ 19,90)", 2_500, { discountCents: 0, shippingCents: 0, partnerDiscount: false }],
    ["o parceiro vence (frete R$ 10,00 < R$ 19,90)", 1_000, { discountCents: PARTNER, shippingCents: 1_000, partnerDiscount: true }],
    ["frete cotado a R$ 0,00: vale o parceiro", 0, { discountCents: PARTNER, shippingCents: 0, partnerDiscount: true }],
  ] as const) it(`${name} → aceita com os produtos no mínimo exato`, async () => {
    await freight(price); await setMin(SUB);
    await allPass(await newCart("FRETEZERO"), await click(), want);
  });
  it("produtos abaixo do mínimo → recusa em todos, com o frete grátis ou com o parceiro valendo", async () => {
    const p = await click();
    for (const price of [2_500, 1_000]) {
      await freight(price); await setMin(0);
      const t = await newCart("FRETEZERO"); const r = await review(t, p);
      await setMin(SUB + 1);
      await allBlock(t, p, r, /pedido mínimo/i);
    }
  });
});

describe("mudança entre a revisão e o 'Finalizar'", () => {
  it("parceiro pausado → recusado porque o total mudou (nunca cobra diferente), nada gravado", async () => {
    await setMin(SUB); const p = await click(); const t = await newCart(); const r = await review(t, p); const antes = await snapshot();
    await db.coupon.update({ where: { id: couponId }, data: { isActive: false } });
    await expect(finalize(t, r, p)).rejects.toBeInstanceOf(CheckoutChangedError);
    expect(await snapshot()).toEqual(antes);
  });
  it("clique duplo com o mínimo exato → um pedido só", async () => {
    await setMin(SUB); const p = await click(); const t = await newCart(); const i = input(await review(t, p)); const antes = await db.order.count();
    const out = await Promise.allSettled([placeOrder(t, null, i, p), placeOrder(t, null, i, p)]);
    expect(out.some((o) => o.status === "fulfilled")).toBe(true);
    expect(await db.order.count()).toBe(antes + 1);
  });
});
