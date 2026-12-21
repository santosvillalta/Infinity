/**
 * Correções da revisão r250 do link de parceiro (Arq 51, R-221 — docs/03-funcionalidades/LINK_PARCEIRO.md §12). Banco `_test`, serviços reais.
 * M-1: a validade mostrada respeita a data de fim do parceiro. M-2: cupom de frete grátis que não muda o frete não tira o desconto do
 * parceiro, com o MESMO total na revisão e no pedido. B-11: concorrência REAL no Postgres com cupom de parceiro.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import { upsertCoupon } from "./helpers/coupons";
import * as Cart from "@/modules/cart/cart.service";
import * as Pay from "@/modules/payments/payments.service";
import { CheckoutBlockedError, CheckoutChangedError, getCheckoutReview, placeOrder, type CheckoutReview } from "@/modules/checkout/checkout.service";
import { resolveOrderDiscount } from "@/modules/coupons/coupons.service";
import { encodePartnerCookie } from "@/modules/partners/partner-cookie";
import { resolvePartnerClick, type PartnerContext } from "@/modules/partners/partners.service";
import { createPartner, setPartnerActive } from "@/modules/partners/partners-admin.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { OWNER_SETTINGS } from "@/modules/notifications/owner-notices";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";

const ZIP = "04567-000", SHIP = "internal_table:table";
const FAR = "69900-000", UNQUOTED = "provisional:to_be_arranged";            // fora da tabela: frete "a combinar"
const ALL_ON = { pos_topo: "on", pos_produto: "on", pos_carrinho: "on", pos_checkout: "on", pos_email: "on", pos_pedido: "on" };
const form = (name: string, slug: string) => ({ name, slug, percent: "10", cookieDays: "7", notifyEnabled: "on", notifyEmail: "", startsAt: "", endsAt: "", ...ALL_ON, isActive: true });
const click = async (slug = "rgbtech") => (await resolvePartnerClick(encodePartnerCookie(slug, 7).value))!;
const newCart = async (code?: string) => { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1); if (code) await Cart.applyCoupon(t, code); return t; };
const review = (t: string, p: PartnerContext | null, zip = ZIP, ship = SHIP) => getCheckoutReview(t, null, zip, ship, p);
let n = 0;
const finalize = (t: string, r: CheckoutReview, p: PartnerContext | null, zip = ZIP, ship = SHIP) => placeOrder(t, null, {
  name: "Cliente Parceiro", email: `r250-${++n}@exemplo.com`, phone: "11999990000", shippingOptionId: ship, idempotencyKey: randomUUID(),
  address: { zip, street: "Rua Parceiro", number: "1", district: "Centro", city: "São Paulo", state: "SP" },
  expected: { totalCents: r.totalCents!, shippingCents: r.shipping?.priceCents ?? 0, lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })),
    ...(r.partner ? { partnerDiscount: r.partner.applied } : {}) } }, p);   // como a tela (checkout-flow): com parceiro na revisão, diz qual desconto foi mostrado (C-3)
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const uses = (code: string) => db.couponRedemption.count({ where: { coupon: { code } } });
const setNumber = (key: string, value: number) => db.setting.upsert({ where: { key }, create: { key, value, type: "number", group: "checkout", label: "x" }, update: { value } });

const sent: EmailMessage[] = [];
let partnerId = "", couponId = "", partnerCode = "", methodId = "";
let baseConfig: object = {};
/** Frete da tabela grátis acima de R$ 10,00 (o carrinho do teste passa) ou pago (R$ 25,00). */
const freeTable = async (on: boolean) => { await db.shippingMethod.update({ where: { id: methodId }, data: { config: on ? { ...baseConfig, freeAboveCents: 1000 } : baseConfig } }); clearShippingCache(); };

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
  await db.setting.upsert({ where: { key: OWNER_SETTINGS.email }, create: { key: OWNER_SETTINGS.email, value: "dono.r250@exemplo.com", type: "string", group: "notifications", label: "x" }, update: { value: "dono.r250@exemplo.com" } });
  partnerId = (await createPartner(admin, form("RGBTech", "rgbtech"))).id;
  const p = await db.partner.findUniqueOrThrow({ where: { id: partnerId }, include: { coupon: true } }); couponId = p.couponId; partnerCode = p.coupon.code;
  await createPartner(admin, form("Zeta", "zeta"));
  await upsertCoupon(admin, { code: "FRETEZERO", type: "free_shipping", value: 0, isActive: true });
  const m = await db.shippingMethod.findFirstOrThrow({ where: { provider: "internal_table", isActive: true } }); methodId = m.id; baseConfig = m.config as object;
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
}, 120_000);
beforeEach(async () => {
  await freeTable(false); await setNumber("checkout.min_order_cents", 0);
  await db.coupon.update({ where: { id: couponId }, data: { isActive: true, endsAt: null } });
});
afterAll(async () => { setEmailSenderForTests(null); clearShippingCache(); await truncateAll(); await db.$disconnect(); });

describe("M-1 — a validade mostrada é a que acabar primeiro", () => {
  it("parceiro termina antes do clique → a validade é a data de fim; no carrinho também", async () => {
    const endsAt = new Date(Date.now() + 2 * 86_400_000);
    await db.coupon.update({ where: { id: couponId }, data: { endsAt } });
    const p = await click();
    expect(p.expiresAt.toISOString()).toBe(endsAt.toISOString());
    expect((await Cart.getCart(await newCart(), null, p)).partner?.expiresAt).toBe(endsAt.toISOString());
  });
});

describe("M-2 — cupom de frete grátis que não muda o frete não tira o desconto do parceiro", () => {
  it.each([["already_free", ZIP, SHIP], ["not_quoted", FAR, UNQUOTED]] as const)("%s → desconto do parceiro na revisão e no pedido (mesmo total), uso do frete grátis não gasto, e-mail ao dono certo", async (reason, zip, ship) => {
    await freeTable(reason === "already_free");
    const p = await click(); const t = await newCart("FRETEZERO");
    const semCupom = await review(await newCart(), p, zip, ship);
    const r = await review(t, p, zip, ship);
    expect(r.discountCents).toBe(Math.round(r.subtotalCents * 0.1));
    expect(r.totalCents).toBe(semCupom.totalCents);                                        // digitar o cupom nunca piora
    expect(r.coupon).toMatchObject({ code: null, partner: { name: "RGBTech" } });
    expect(r.partner).toMatchObject({ applied: true, overriddenBy: null, dependsOnShipping: false });
    expect(r.couponProblem).toContain("FRETEZERO"); expect(r.couponProblem).toContain("RGBTech (10%)");
    expect(r.couponNotice).toBeNull();                                                  // um aviso só, não dois
    const usosAntes = await uses(partnerCode);
    const o = await orderOf((await finalize(t, r, p, zip, ship)).orderId);
    expect(o).toMatchObject({ totalCents: r.totalCents, discountCents: r.discountCents, partnerId, partnerDiscount: true, couponCode: partnerCode });
    expect(o.shippingSelected).toMatchObject({ couponNotApplied: { code: "FRETEZERO", reason } });   // a equipe vê o que foi digitado
    expect(await uses("FRETEZERO")).toBe(0);
    expect(await uses(partnerCode)).toBe(usosAntes + 1);
    const pay = await db.payment.create({ data: { orderId: o.id, gateway: "teste", method: "pix", status: "pending", amountCents: o.totalCents, externalId: `ext-${o.id}` } });
    await Pay.applyPaymentStatus(pay.id, "approved", { source: "manual" });
    const mail = sent.filter((m) => /^Venda pelo link /.test(m.subject)).at(-1)!;
    expect(mail.subject).toContain(String(o.number));
    expect(mail.text).toContain("Desconto parceiro RGBTech"); expect(mail.text).not.toContain("valeu no lugar");
  });

  it("frete cotado → o frete grátis tem efeito e vence (regra do dono), revisão e pedido iguais", async () => {
    const p = await click(); const t = await newCart("FRETEZERO");
    const r = await review(t, p);
    expect(r).toMatchObject({ discountCents: 0, couponProblem: null, shipping: { priceCents: 0, priceStatus: "free" } });
    expect(r.partner).toMatchObject({ applied: false, overriddenBy: "FRETEZERO", dependsOnShipping: false });
    expect(await orderOf((await finalize(t, r, p)).orderId)).toMatchObject({ totalCents: r.totalCents, shippingCents: 0, partnerId, partnerDiscount: false, couponCode: "FRETEZERO" });
  });

  it("carrinho: o frete ainda não existe → sem desconto somado e marcado como 'depende do frete'", async () => {
    const c = await Cart.getCart(await newCart("FRETEZERO"), null, await click());
    expect(c.discountCents).toBe(0);
    expect(c.partner).toMatchObject({ applied: false, overriddenBy: "FRETEZERO", dependsOnShipping: true });
  });

  it("o frete muda de pago para grátis entre a revisão e o 'Finalizar' → recusado, nada gravado; a revisão nova traz o parceiro", async () => {
    const p = await click(); const t = await newCart("FRETEZERO");
    const r = await review(t, p); const antes = await db.order.count();
    await freeTable(true);
    await expect(finalize(t, r, p)).rejects.toBeInstanceOf(CheckoutChangedError);
    expect(await db.order.count()).toBe(antes);
    expect((await review(t, p)).partner).toMatchObject({ applied: true });
  });

  it("pedido mínimo: o desconto do parceiro que volta não conta (C-1, §15); com os produtos abaixo, a revisão e o pedido bloqueiam IGUAL", async () => {
    await freeTable(true);
    const p = await click(); const t = await newCart("FRETEZERO");
    const r = await review(t, p);
    await setNumber("checkout.min_order_cents", r.subtotalCents);
    expect(await review(t, p)).toMatchObject({ ready: true, totalCents: r.totalCents });
    await setNumber("checkout.min_order_cents", r.subtotalCents + 1);
    const r2 = await review(t, p);
    expect(r2).toMatchObject({ ready: false, totalCents: null });
    expect(r2.issues.join(" ")).toMatch(/pedido mínimo/i);
    await expect(finalize(t, r, p)).rejects.toBeInstanceOf(CheckoutBlockedError);
  });

  it("sem parceiro nada muda: frete já grátis → o cupom não é gasto e não há aviso novo (R-148)", async () => {
    await freeTable(true);
    const t = await newCart("FRETEZERO"); const r = await review(t, null);
    expect(r).toMatchObject({ discountCents: 0, couponProblem: null, couponNotice: null, coupon: { code: "FRETEZERO" } });
    expect(await orderOf((await finalize(t, r, null)).orderId)).toMatchObject({ couponCode: null, partnerId: null, partnerDiscount: false });
  });
});

describe("B-11 — concorrência REAL no Postgres com cupom de parceiro", () => {
  it("dois parceiros com os códigos trocados, ao mesmo tempo, 25 vezes → nenhum deadlock, cada um com o desconto do próprio parceiro", async () => {
    const [a, b] = [await click("rgbtech"), await click("zeta")];
    const one = (mine: PartnerContext, other: PartnerContext) => db.$transaction((tx) =>
      resolveOrderDiscount({ typedCode: other.couponCode, partner: { id: mine.id, couponCode: mine.couponCode }, subtotalCents: 10_000, customerId: null, client: tx, lock: true }));
    for (let i = 0; i < 25; i++) {
      const [x, y] = await Promise.all([one(a, b), one(b, a)]);
      expect(x.applied).toMatchObject({ code: a.couponCode, partner: true }); expect(y.applied).toMatchObject({ code: b.couponCode, partner: true });
    }
  });

  it("6 pedidos do mesmo parceiro ao mesmo tempo → os 6 entram, marcados, com o total revisado e 6 usos", async () => {
    const p = await click(); const antes = await uses(partnerCode);
    const carts = await Promise.all(Array.from({ length: 6 }, () => newCart()));
    const reviews = await Promise.all(carts.map((t) => review(t, p)));
    const placed = await Promise.all(carts.map((t, i) => finalize(t, reviews[i], p)));
    for (const [i, o] of placed.entries()) expect(await orderOf(o.orderId)).toMatchObject({ totalCents: reviews[i].totalCents, partnerId, partnerDiscount: true });
    expect(await uses(partnerCode)).toBe(antes + 6);
  });

  it("pausar o parceiro NO MEIO de 6 pedidos → cada um sai com o total revisado ou é recusado; nunca com outro valor", async () => {
    const p = await click();
    const carts = await Promise.all(Array.from({ length: 6 }, () => newCart()));
    const reviews = await Promise.all(carts.map((t) => review(t, p)));
    const antes = await db.order.count();
    const [results] = await Promise.all([Promise.allSettled(carts.map((t, i) => finalize(t, reviews[i], p))), setPartnerActive(admin, partnerId, false, "x")]);
    let ok = 0;
    for (const [i, r] of results.entries()) {
      if (r.status === "fulfilled") { ok++; expect(await orderOf(r.value.orderId)).toMatchObject({ totalCents: reviews[i].totalCents, partnerDiscount: true }); }
      else expect(r.reason).toBeInstanceOf(CheckoutChangedError);
    }
    expect(await db.order.count()).toBe(antes + ok);
  });
});
