/**
 * R-183 (RG-8) — docs/03-funcionalidades/R-183_PRAZO_DESPACHO_CHECKOUT.md. Banco `_test` próprio.
 * O checkout soma o prazo de DESPACHO (o maior entre os itens: o do produto ou o padrão da loja — a regra da página do produto) ao prazo
 * do frete, na escolha da entrega, na revisão e no pedido gravado.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, setupStore, testGateway } from "./helpers/stage25";
import * as Pay from "@/modules/payments/payments.service";
import * as Cart from "@/modules/cart/cart.service";
import { getCheckoutReview, getCheckoutSummary, placeOrder, placeOrderFromQuote } from "@/modules/checkout/checkout.service";
import * as Q from "@/modules/quotes/quotes.service";
import { getPublicProductPage } from "@/modules/catalog/catalog.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";

const addr = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const p2 = { productId: "", offer1: "", slug: "" };
const setDefaultLeadTime = (v: number) => db.setting.updateMany({ where: { key: "shipping.default_lead_time_days" }, data: { value: v } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  const p = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-IN" } }); p2.productId = p.id; p2.slug = p.slug;
  await db.product.update({ where: { id: p.id }, data: { status: "active", needsReview: false, allowBackorder: true, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
  const off = await db.productOffer.upsert({ where: { productId_packQty: { productId: p.id, packQty: 1 } }, update: { isActive: true, needsReview: false, minQty: 1, qtyStep: 1 }, create: { productId: p.id, packQty: 1, label: "Unidade", minQty: 1, qtyStep: 1 } });
  p2.offer1 = off.id;
  await setChannelPrice(admin, { channelCode: "site", offerId: off.id, regularPriceCents: 3_000 });
}, 180_000);
beforeEach(async () => {
  Pay.setGatewayForTests(testGateway); clearShippingCache();
  await db.product.update({ where: { id: p2.productId }, data: { leadTimeDays: 15 } });
  await db.product.update({ where: { id: ctx.productId }, data: { leadTimeDays: null } });
  await setDefaultLeadTime(2);
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

async function cartWith(...lines: [string, number][]) { const t = Cart.newCartToken(); for (const [o, q] of lines) await Cart.addItem(t, null, o, q); return t; }

describe("R-183 — prazo de despacho no checkout", () => {
  it("sob encomenda com 'Envio em até 15 dias úteis' na página → a revisão e o pedido levam despacho 15 + frete 3", async () => {
    const page = await getPublicProductPage(p2.slug);
    expect(page?.leadTimeDays).toBe(15);
    const t = await cartWith([p2.offer1, 1]);
    const summary = await getCheckoutSummary(t, null, "04567000");
    const review = await getCheckoutReview(t, null, "04567000", "internal_table:table");
    console.log("R-183 passo entrega:", { despacho: (summary as { dispatchDays?: unknown }).dispatchDays }, "revisão:", review.shipping);
    expect((summary as { dispatchDays?: unknown }).dispatchDays).toBe(15);
    expect(review.shipping).toMatchObject({ etaDays: 3, dispatchDays: 15 });
    const email = `prazo.${randomUUID().slice(0, 6)}@exemplo.com`; const id = await customer(email);
    const o = await placeOrder(t, id, { name: "Cliente Teste", email, phone: "11999990000", address: addr, shippingOptionId: "internal_table:table" });
    const sel = (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).shippingSelected as Record<string, unknown>;
    console.log("R-183 pedido:", { etaDays: sel.etaDays, dispatchDays: sel.dispatchDays });
    expect(sel).toMatchObject({ etaDays: 3, dispatchDays: 15 });
  });

  it("carrinho com prateleira (padrão da loja, 2 dias) + encomenda (15) → o MAIOR", async () => {
    const t = await cartWith([ctx.off100, 1], [p2.offer1, 1]);
    expect((await getCheckoutReview(t, null, "04567000", "internal_table:table")).shipping).toMatchObject({ dispatchDays: 15 });
    const t2 = await cartWith([ctx.off100, 1]);
    expect((await getCheckoutReview(t2, null, "04567000", "internal_table:table")).shipping).toMatchObject({ dispatchDays: 2 });
  });

  it("retirada na loja: o pedido grava o despacho com o provedor 'pickup' (a tela e os e-mails dizem 'pronto para retirar')", async () => {
    await db.setting.upsert({ where: { key: "store.pickup_address" }, create: { key: "store.pickup_address", value: "Rua da Loja, 1", type: "string", group: "loja", label: "Retirada" }, update: { value: "Rua da Loja, 1" } });
    try {
      const t = await cartWith([p2.offer1, 1]);
      const email = `retira.${randomUUID().slice(0, 6)}@exemplo.com`; const id = await customer(email);
      const o = await placeOrder(t, id, { name: "Cliente Teste", email, phone: "11999990000", address: addr, shippingOptionId: "pickup:pickup" });
      expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).shippingSelected).toMatchObject({ provider: "pickup", dispatchDays: 15 });
    } finally { await db.setting.deleteMany({ where: { key: "store.pickup_address" } }); }
  });

  it("M3: pedido de ORÇAMENTO grava 'nenhum prazo prometido' (null) — o e-mail não recalcula uma promessa que o cliente não viu", async () => {
    const email = `orc.${randomUUID().slice(0, 6)}@exemplo.com`;
    const r = await Q.requestQuote({ name: "Cliente Orçamento", email, phone: "(11) 98888-7777", items: [{ offerId: p2.offer1, quantity: 1 }], idempotencyKey: randomUUID() });
    const item = await db.quoteItem.findFirstOrThrow({ where: { quoteId: r.quoteId } });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress", undefined, { expectedFrom: "new_" });
    await Q.updateQuoteItem(admin, item.id, { unitPriceCents: 3_000 }, { expectedFrom: "in_progress" });
    await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 0, shippingCents: 1_500, validUntil: new Date(Date.now() + 5 * 86_400_000) }, { expectedFrom: "in_progress" });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent", undefined, { expectedFrom: "in_progress" });
    await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: (await Q.quoteValuesFingerprintOf(r.quoteId)) ?? undefined }, { customerEmail: email }, { ip: "arq18-prazo" });
    const o = await placeOrderFromQuote(r.quoteId, { address: addr });
    const sel = (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).shippingSelected as Record<string, unknown>;
    expect(sel).toHaveProperty("dispatchDays", null);
  });

  it("B4: item que o carrinho já invalidou (produto despublicado) não empurra o prazo do passo 'Entrega'", async () => {
    const t = await cartWith([ctx.off100, 1], [p2.offer1, 1]);
    await db.product.update({ where: { id: p2.productId }, data: { status: "draft" } });
    try {
      expect((await getCheckoutSummary(t, null, "04567000") as { dispatchDays?: unknown }).dispatchDays).toBe(2);
    } finally { await db.product.update({ where: { id: p2.productId }, data: { status: "active" } }); }
  });

  it("sem prazo no produto e sem padrão da loja → nada inventado (null)", async () => {
    await setDefaultLeadTime(0);
    const t = await cartWith([ctx.off100, 1]);
    expect((await getCheckoutReview(t, null, "04567000", "internal_table:table")).shipping).toMatchObject({ dispatchDays: null, etaDays: 3 });
  });
});
