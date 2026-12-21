/**
 * Arq 49, PR 3 (docs/03-funcionalidades/LINK_PARCEIRO.md §17): MOSTRADO = COBRADO. Banco `_test`, serviços reais. A conta das telas (`partner-price`)
 * é comparada com o que o carrinho, a revisão e o pedido GRAVADO dão — nenhuma tela mostra um valor que contradiga outra.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import { upsertCoupon } from "./helpers/coupons";
import * as Cart from "@/modules/cart/cart.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { getCheckoutReview, getOrderConfirmation, placeOrder } from "@/modules/checkout/checkout.service";
import { encodePartnerCookie } from "@/modules/partners/partner-cookie";
import { partnerLines, partnerPrice } from "@/modules/partners/partner-price";
import { orderPartnerLines } from "@/modules/partners/partner-rules";
import { resolvePartnerClick, type PartnerContext } from "@/modules/partners/partners.service";
import { createPartner } from "@/modules/partners/partners-admin.service";
import { partnerForPrice } from "@/components/store/partner/partner-ui";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";

const ZIP = "04567-000", SHIP = "internal_table:table";
const click = async () => (await resolvePartnerClick(encodePartnerCookie("rgbtech", 7).value))!;
const sum = (v: (number | undefined)[]) => v.reduce<number>((s, x) => s + (x ?? 0), 0);
let couponId = "", offerB = "", n = 0;

async function order(t: string, p: PartnerContext | null) {
  const r = await getCheckoutReview(t, null, ZIP, SHIP, p);
  expect(r.issues).toEqual([]);
  const { orderId } = await placeOrder(t, null, { name: "Cliente Parceiro", email: `preco-${++n}@exemplo.com`, phone: "11999990000", shippingOptionId: SHIP, idempotencyKey: randomUUID(),
    address: { zip: ZIP, street: "Rua Parceiro", number: "1", district: "Centro", city: "São Paulo", state: "SP" },
    expected: { totalCents: r.totalCents!, shippingCents: r.shipping?.priceCents ?? 0, lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })),
      ...(r.partner ? { partnerDiscount: r.partner.applied } : {}) } }, p);
  return { r, o: (await getOrderConfirmation(orderId))! };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  const { id } = await createPartner(admin, { name: "RGBTech", slug: "rgbtech", percent: "10", cookieDays: "7", notifyEnabled: "on", notifyEmail: "", startsAt: "", endsAt: "",
    pos_topo: "on", pos_cartoes: "on", pos_produto: "on", pos_carrinho: "on", pos_checkout: "on", pos_email: "on", pos_pedido: "on", isActive: true });
  couponId = (await db.partner.findUniqueOrThrow({ where: { id } })).couponId;
  for (const c of [{ code: "PCT5", value: 5 }, { code: "PCT15", value: 15 }]) await upsertCoupon(admin, { ...c, type: "percent", isActive: true } as never);
  offerB = (await db.productOffer.findFirstOrThrow({ where: { productId: ctx.productId, id: { not: ctx.off100 }, isActive: true } })).id;
  await setChannelPrice(admin, { channelCode: "site", offerId: offerB, regularPriceCents: 1_333 });
}, 120_000);
beforeEach(async () => { await db.coupon.update({ where: { id: couponId }, data: { isActive: true, value: 10 } }); });
afterAll(async () => { setEmailSenderForTests(null); clearShippingCache(); await truncateAll(); await db.$disconnect(); });

describe("um produto: a página do produto promete EXATAMENTE o que o pedido grava", () => {
  for (const percent of [1, 7, 10, 13]) it(`${percent}%, de 1 a 4 pacotes (inclui o meio centavo)`, async () => {
    await db.coupon.update({ where: { id: couponId }, data: { value: percent } });
    const p = await click();
    for (const qty of [1, 2, 3, 4]) {
      const shown = partnerPrice(ctx.unitPriceCents * qty, p.percent)!;                                 // cartão (1 pacote) e produto (N pacotes)
      const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, qty);
      const cart = await Cart.getCart(t, null, p);
      expect(cart.discountCents, `${percent}% × ${qty}`).toBe(shown.discountCents);
      expect(partnerLines(cart.lines.map((l) => l.lineTotalCents), { partnerDiscount: !!cart.coupon?.partner, discountCents: cart.discountCents })).toEqual([shown]);
    }
  });
});

describe("vários produtos: as linhas somam sempre o total cobrado", () => {
  it("carrinho, revisão e pedido gravado: mesma soma, no máximo 1 centavo de diferença por linha para a página do produto", async () => {
    const p = await click(); const t = Cart.newCartToken();
    await Cart.addItem(t, null, ctx.off100, 1); await Cart.addItem(t, null, offerB, 3);
    const cart = await Cart.getCart(t, null, p);
    const inCart = partnerLines(cart.lines.map((l) => l.lineTotalCents), { partnerDiscount: true, discountCents: cart.discountCents });
    expect(sum(inCart.map((l) => l?.finalCents))).toBe(cart.subtotalCents - cart.discountCents);
    for (const [i, l] of cart.lines.entries()) expect(Math.abs(inCart[i]!.finalCents - partnerPrice(l.lineTotalCents, p.percent)!.finalCents)).toBeLessThanOrEqual(1);
    const { r, o } = await order(t, p);
    expect(r.discountCents).toBe(cart.discountCents);
    expect(o.partnerDiscount).toBe(true);
    const inOrder = orderPartnerLines(o, o.items.map((i) => i.totalCents));
    expect(sum(inOrder.map((l) => l?.finalCents))).toBe(o.subtotalCents - o.discountCents);
    expect(o.totalCents).toBe(o.subtotalCents - o.discountCents + o.shippingCents);
    // o % muda depois: o pedido antigo continua mostrando o que foi cobrado
    await db.coupon.update({ where: { id: couponId }, data: { value: 30 } });
    const again = (await getOrderConfirmation(o.id))!;
    expect(orderPartnerLines(again, again.items.map((i) => i.totalCents))).toEqual(inOrder);
  });
});

describe("quando o desconto do parceiro não vale, nenhuma tela o mostra", () => {
  const seen = async (t: string, p: PartnerContext | null) => {
    const c = await Cart.getCart(t, null, p);
    return { cards: partnerForPrice("cartoes", p, c.partner ?? null), product: partnerForPrice("produto", p, c.partner ?? null),
      lines: partnerLines(c.lines.map((l) => l.lineTotalCents), { partnerDiscount: !!c.coupon?.partner, discountCents: c.discountCents }) };
  };
  it("cupom digitado maior → preço cheio nos cartões, no produto e nas linhas; menor → continua o do parceiro; removido → volta", async () => {
    const p = await click(); const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 2);
    await Cart.applyCoupon(t, "PCT15", null);
    expect(await seen(t, p)).toEqual({ cards: null, product: null, lines: [null] });
    const { o } = await order(t, p);
    expect(orderPartnerLines(o, o.items.map((i) => i.totalCents))).toEqual([null]);
    const u = Cart.newCartToken(); await Cart.addItem(u, null, ctx.off100, 2); await Cart.applyCoupon(u, "PCT5", null);
    expect((await seen(u, p)).lines[0]?.discountCents).toBe(995);
    expect((await seen(u, p)).cards).not.toBeNull();
    await Cart.applyCoupon(u, "PCT15", null); expect((await seen(u, p)).cards).toBeNull();
    await Cart.removeCoupon(u); expect((await seen(u, p)).cards).not.toBeNull();
  });
  it("sem o cookie, cookie forjado ou parceiro pausado → null (o preço de sempre)", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 2);
    expect(await seen(t, null)).toEqual({ cards: null, product: null, lines: [null] });
    expect(await resolvePartnerClick(`rgbtech.${Math.floor(Date.now() / 1000) + 3600}.${"x".repeat(32)}`)).toBeNull();
    await db.coupon.update({ where: { id: couponId }, data: { isActive: false } });
    expect(await resolvePartnerClick(encodePartnerCookie("rgbtech", 7).value)).toBeNull();
  });
});
