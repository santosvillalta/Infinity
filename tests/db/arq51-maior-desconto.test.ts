/**
 * Decisão do dono, 20/12/2026 (Arq 51, R-221 — docs/03-funcionalidades/LINK_PARCEIRO.md §13): entre o cupom digitado e o do parceiro vale o
 * MAIOR desconto. Banco `_test`, serviços reais: revisão e pedido com o mesmo vencedor e o mesmo total; o cupom que perde não gasta uso; a
 * marca de origem fica nos dois casos; troca do vencedor entre a revisão e o "Finalizar" é recusada; sem parceiro nada muda.
 * Carrinho: 4 pacotes de R$ 49,75 = R$ 199,00 → parceiro (10%) = R$ 19,90.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, setupStore } from "./helpers/stage25";
import { upsertCoupon } from "./helpers/coupons";
import * as Cart from "@/modules/cart/cart.service";
import * as Pay from "@/modules/payments/payments.service";
import { CheckoutChangedError, getCheckoutReview, placeOrder, type CheckoutReview } from "@/modules/checkout/checkout.service";
import { encodePartnerCookie } from "@/modules/partners/partner-cookie";
import { resolvePartnerClick, type PartnerContext } from "@/modules/partners/partners.service";
import { createPartner } from "@/modules/partners/partners-admin.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { OWNER_SETTINGS } from "@/modules/notifications/owner-notices";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";

const ZIP = "04567-000", SHIP = "internal_table:table", SUB = 19_900, PARTNER = 1_990;
const ALL_ON = { pos_topo: "on", pos_produto: "on", pos_carrinho: "on", pos_checkout: "on", pos_email: "on", pos_pedido: "on" };
const click = async () => (await resolvePartnerClick(encodePartnerCookie("rgbtech", 7).value))!;
const newCart = async (code?: string, customerId: string | null = null) => { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 4); if (code) await Cart.applyCoupon(t, code, customerId); return t; };
const review = (t: string, p: PartnerContext | null, customerId: string | null = null) => getCheckoutReview(t, customerId, ZIP, SHIP, p);
let n = 0;
/** O que a tela devolve (`checkout-flow.tsx`): os valores revisados e, com parceiro, se o desconto mostrado era o dele. */
const finalize = (t: string, r: CheckoutReview, p: PartnerContext | null, customerId: string | null = null) => placeOrder(t, customerId, {
  name: "Cliente Parceiro", email: `maior-${++n}@exemplo.com`, phone: "11999990000", shippingOptionId: SHIP, idempotencyKey: randomUUID(),
  address: { zip: ZIP, street: "Rua Parceiro", number: "1", district: "Centro", city: "São Paulo", state: "SP" },
  expected: { totalCents: r.totalCents!, shippingCents: r.shipping?.priceCents ?? 0, lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })),
    ...(r.partner ? { partnerDiscount: r.partner.applied } : {}) } }, p);
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const uses = (code: string) => db.couponRedemption.count({ where: { coupon: { code } } });
const snapshot = async () => ({ orders: await db.order.count(), usos: await db.couponRedemption.count(), reservas: await db.stockReservation.count() });
const setMin = (value: number) => db.setting.upsert({ where: { key: "checkout.min_order_cents" }, create: { key: "checkout.min_order_cents", value, type: "number", group: "checkout", label: "x" }, update: { value } });
const pay = async (orderId: string, cents: number) => { const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: cents, externalId: `ext-${orderId}` } }); await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" }); };

const sent: EmailMessage[] = [];
let partnerId = "", couponId = "", partnerCode = "", methodId = "";
const freight = async (priceCents: number) => { await db.shippingMethod.update({ where: { id: methodId }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents, etaDays: 3 }] } } }); clearShippingCache(); };
const partnerCoupon = (data: object) => db.coupon.update({ where: { id: couponId }, data });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
  await db.setting.upsert({ where: { key: OWNER_SETTINGS.email }, create: { key: OWNER_SETTINGS.email, value: "dono.maior@exemplo.com", type: "string", group: "notifications", label: "x" }, update: { value: "dono.maior@exemplo.com" } });
  partnerId = (await createPartner(admin, { name: "RGBTech", slug: "rgbtech", percent: "10", cookieDays: "7", notifyEnabled: "on", notifyEmail: "", startsAt: "", endsAt: "", ...ALL_ON, isActive: true })).id;
  const p = await db.partner.findUniqueOrThrow({ where: { id: partnerId }, include: { coupon: true } }); couponId = p.couponId; partnerCode = p.coupon.code;
  for (const c of [
    { code: "PCT5", type: "percent", value: 5 }, { code: "PCT10", type: "percent", value: 10 }, { code: "PCT15", type: "percent", value: 15 },
    { code: "FIXOMENOR", type: "fixed", value: PARTNER - 1 }, { code: "FIXOIGUAL", type: "fixed", value: PARTNER }, { code: "FIXOMAIOR", type: "fixed", value: PARTNER + 1 },
    { code: "FRETEZERO", type: "free_shipping", value: 0 },
    { code: "UMUSO5", type: "percent", value: 5, maxUses: 1 }, { code: "UMUSO15", type: "percent", value: 15, maxUses: 1 }, { code: "PORCLIENTE", type: "percent", value: 5, maxUsesPerCustomer: 1 },
  ] as const) await upsertCoupon(admin, { ...c, isActive: true } as never);
  methodId = (await db.shippingMethod.findFirstOrThrow({ where: { provider: "internal_table", isActive: true } })).id;
}, 120_000);
beforeEach(async () => { await freight(2_500); await setMin(0); await partnerCoupon({ isActive: true, value: 10 }); });
afterAll(async () => { setEmailSenderForTests(null); clearShippingCache(); await truncateAll(); await db.$disconnect(); });

/** Revisa, finaliza e confere TUDO que precisa bater entre a revisão e o pedido. */
async function buy(code: string, winner: "parceiro" | "cupom") {
  const p = await click(); const t = await newCart(code);
  const [loser, win] = winner === "parceiro" ? [code, partnerCode] : [partnerCode, code];
  const before = { loser: await uses(loser), win: await uses(win) };
  const r = await review(t, p);
  expect(r.partner).toMatchObject(winner === "parceiro" ? { applied: true, overriddenBy: null } : { applied: false, overriddenBy: code });
  const o = await orderOf((await finalize(t, r, p)).orderId);
  expect(o).toMatchObject({ totalCents: r.totalCents, discountCents: r.discountCents, shippingCents: r.shipping!.priceCents, couponCode: win, partnerId, partnerName: "RGBTech", partnerDiscount: winner === "parceiro" });
  expect(o.totalCents).toBe(o.subtotalCents - o.discountCents + o.shippingCents);
  expect({ loser: await uses(loser), win: await uses(win) }).toEqual({ loser: before.loser, win: before.win + 1 });   // quem perde não gasta uso
  return { r, o };
}

describe("cupom em dinheiro ou percentual × parceiro de 10%", () => {
  it.each([["PCT5", 995], ["FIXOMENOR", PARTNER - 1]])("%s (menor) → vale o parceiro, e a tela explica", async (code, savingsCents) => {
    const { r, o } = await buy(code, "parceiro");
    expect(r).toMatchObject({ subtotalCents: SUB, discountCents: PARTNER, couponProblem: `O desconto RGBTech (10%) é maior que o do cupom ${code}, então vale ele. Seu cupom não é gasto neste pedido.` });
    expect(o.shippingSelected).toMatchObject({ couponOutweighed: { code, savingsCents } });
    expect(JSON.stringify(r)).not.toContain("PARCEIRO-");
  });
  it.each(["PCT10", "FIXOIGUAL"])("%s (igual) → vale o parceiro e o cupom do cliente não é gasto", async (code) => {
    const { r } = await buy(code, "parceiro");
    expect(r.couponProblem).toBe(`O desconto RGBTech (10%) é igual ao do cupom ${code}, então vale ele. Seu cupom não é gasto neste pedido.`);
  });
  it.each([["PCT15", 2_985], ["FIXOMAIOR", PARTNER + 1]])("%s (maior) → vale o cupom; a venda continua marcada como do parceiro", async (code, discountCents) => {
    const { r, o } = await buy(code, "cupom");
    expect(r).toMatchObject({ discountCents, couponProblem: null });
    expect(o.shippingSelected).not.toHaveProperty("couponOutweighed");
    await pay(o.id, o.totalCents);
    const mail = sent.filter((m) => /^Venda pelo link /.test(m.subject)).at(-1)!;
    expect(mail.subject).toContain(String(o.number)); expect(mail.text).toContain("maior que o do parceiro");
  });
  it("carrinho, revisão e pedido escolhem o mesmo desconto", async () => {
    const p = await click();
    for (const [code, cents] of [["PCT5", PARTNER], ["PCT10", PARTNER], ["PCT15", 2_985]] as const) {
      const t = await newCart(code); const c = await Cart.getCart(t, null, p); const r = await review(t, p);
      expect(c.discountCents, code).toBe(cents);
      expect({ d: r.discountCents, c: r.coupon, m: r.couponProblem }, code).toEqual({ d: c.discountCents, c: c.coupon, m: c.couponProblem });
    }
  });
});

describe("cupom de frete grátis × parceiro: compara com o frete cotado", () => {
  it("frete maior que o desconto → vale o frete grátis", async () => {
    await freight(PARTNER + 1);
    expect((await buy("FRETEZERO", "cupom")).o).toMatchObject({ totalCents: SUB, shippingCents: 0, discountCents: 0 });
  });
  it.each([["menor", PARTNER - 1], ["igual", PARTNER]] as const)("frete %s → vale o parceiro, o frete é cobrado e o cupom não é gasto", async (how, cents) => {
    await freight(cents);
    const { r, o } = await buy("FRETEZERO", "parceiro");
    expect(o).toMatchObject({ totalCents: SUB - PARTNER + cents, shippingCents: cents });
    expect(o.shippingSelected).toMatchObject({ couponOutweighed: { code: "FRETEZERO", savingsCents: cents }, priceStatus: "quoted" });
    expect(r.couponProblem).toBe(`O desconto RGBTech (10%) ${how === "menor" ? "economiza mais que" : "economiza o mesmo que"} o frete grátis do cupom FRETEZERO nesta entrega, então vale ele. Seu cupom não é gasto neste pedido.`);
  });
  it("N-1: frete cotado a R$ 0,00 → o cupom não muda nada e não tira os 10%", async () => {
    await freight(0);
    const { r, o } = await buy("FRETEZERO", "parceiro");
    expect(o).toMatchObject({ totalCents: SUB - PARTNER, shippingCents: 0 });
    expect(o.shippingSelected).toMatchObject({ couponNotApplied: { code: "FRETEZERO", reason: "already_free" } });
    expect(r.couponProblem).toContain("não muda o frete desta entrega");
  });
});

describe("limites de uso: só o vencedor conta", () => {
  it("maxUses = 1: perdendo, a vaga continua livre para outro cliente; depois de usada, vale só o parceiro", async () => {
    await buy("UMUSO5", "parceiro");
    const t = await newCart("UMUSO5"); await finalize(t, await review(t, null), null);
    expect(await uses("UMUSO5")).toBe(1);
    await expect(newCart("UMUSO5")).rejects.toThrow();
  });
  it("maxUsesPerCustomer = 1: perdeu para o parceiro → o cliente ainda pode usar o cupom depois", async () => {
    const id = await customer("porcliente@exemplo.com"); const p = await click();
    const t = await newCart("PORCLIENTE", id); const r = await review(t, p, id);
    expect(r.partner).toMatchObject({ applied: true });
    await finalize(t, r, p, id);
    const t2 = await newCart("PORCLIENTE", id); const r2 = await review(t2, null, id);
    expect(r2.discountCents).toBe(995);
    expect((await orderOf((await finalize(t2, r2, null, id)).orderId)).couponCode).toBe("PORCLIENTE");
  });
  it("4 pedidos ao mesmo tempo no último uso do cupom maior → um leva o cupom; os outros são recusados, nunca com outro total", async () => {
    const p = await click();
    const carts = await Promise.all(Array.from({ length: 4 }, () => newCart("UMUSO15")));
    const reviews = await Promise.all(carts.map((t) => review(t, p)));
    for (const r of reviews) expect(r.partner?.overriddenBy).toBe("UMUSO15");
    const res = await Promise.allSettled(carts.map((t, i) => finalize(t, reviews[i], p)));
    expect(res.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    for (const x of res) if (x.status === "rejected") expect(x.reason).toBeInstanceOf(CheckoutChangedError);
    expect(await uses("UMUSO15")).toBe(1);
    expect((await review(carts[res.findIndex((x) => x.status === "rejected")], p)).partner).toMatchObject({ applied: true });   // revisando de novo, vale o parceiro
  });
});

describe("o vencedor muda entre a revisão e o 'Finalizar' → recusado, nada gravado", () => {
  const changes: [string, string, () => Promise<unknown>, () => Promise<unknown>][] = [
    ["o frete cai e o parceiro passa a ganhar", "FRETEZERO", () => freight(PARTNER + 1), () => freight(PARTNER - 1)],
    ["o frete sobe e o cupom passa a ganhar", "FRETEZERO", () => freight(PARTNER - 1), () => freight(PARTNER + 1)],
    ["o % do parceiro sobe e ele passa a ganhar", "PCT15", async () => undefined, () => partnerCoupon({ value: 20 })],
    ["o % do parceiro cai e o cupom passa a ganhar", "PCT5", async () => undefined, () => partnerCoupon({ value: 3 })],
    ["o parceiro é pausado e sobra o cupom menor", "PCT5", async () => undefined, () => partnerCoupon({ isActive: false })],
    ["EMPATE e o parceiro é pausado: mesmo total, mas gastaria o cupom que a tela disse que não seria gasto", "PCT10", async () => undefined, () => partnerCoupon({ isActive: false })],
  ];
  it.each(changes)("%s", async (_name, code, before, change) => {
    await before();
    const p = await click(); const t = await newCart(code); const r = await review(t, p);
    await change();
    const was = await snapshot();
    await expect(finalize(t, r, p)).rejects.toBeInstanceOf(CheckoutChangedError);
    expect(await snapshot()).toEqual(was);
  });
});

describe("pedido mínimo e parceiro ausente", () => {
  it("o desconto maior (do parceiro) levaria abaixo do mínimo, o menor não → não conta para o mínimo: carrinho, revisão e pedido aceitam IGUAL (C-1, §15)", async () => {
    const p = await click(); const t = await newCart("PCT5"); const r = await review(t, p);
    await setMin(SUB - 1_500);                                                    // 5% passa (R$ 189,05), 10% não (R$ 179,10)
    expect(await Cart.getCart(t, null, p)).toMatchObject({ belowMinOrder: false, checkoutReady: true });
    expect((await review(t, p)).totalCents).toBe(SUB - PARTNER + 2_500);
    expect((await review(t, null)).totalCents).toBe(SUB - 995 + 2_500);
    expect(await orderOf((await finalize(t, r, p)).orderId)).toMatchObject({ totalCents: SUB - PARTNER + 2_500, partnerDiscount: true });
  });
  it("sem parceiro nada muda: cada cupom vale como sempre, sem aviso novo nem registro novo", async () => {
    for (const [code, discountCents, shippingCents] of [["PCT5", 995, 2_500], ["FIXOMENOR", PARTNER - 1, 2_500], ["FRETEZERO", 0, 0]] as const) {
      const t = await newCart(code); const r = await review(t, null);
      expect(r, code).toMatchObject({ discountCents, couponProblem: null, partner: null, coupon: { code } });
      const o = await orderOf((await finalize(t, r, null)).orderId);
      expect(o, code).toMatchObject({ discountCents, shippingCents, totalCents: r.totalCents, couponCode: code, partnerId: null, partnerDiscount: false });
      expect(o.shippingSelected).not.toHaveProperty("couponOutweighed");
    }
  });
});
