/**
 * Integração orçamento × Checkout Pro (hipótese da revisão do trilho do orçamento, 10/10/2026): um pedido nascido de
 * orçamento (`source: "quote"`, preço negociado, frete do orçamento) é pagável pela ÚNICA forma de pagamento — a página do
 * Mercado Pago — com o valor do orçamento, reaproveitando a reserva da conversão; a aprovação liquida UMA vez (pedido pago,
 * estoque baixado uma vez) e o orçamento continua convertido. Mercado Pago SIMULADO (valores de K6 simulados).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import * as Q from "@/modules/quotes/quotes.service";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";

/** R-102 (revisão do PR #43): o "Aprovar" leva a impressão digital dos valores que a página mostra — aqui, os valores atuais. */
const seen = async (id: string) => (await Q.quoteValuesFingerprintOf(id)) ?? undefined;

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000007f2", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const ACCOUNT = "123456";
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: ACCOUNT };
let fake: FakeCheckoutPro;
let pixId = ""; let off100 = "";
const webhook = (id: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });
const endereco = (email: string) => ({ name: "Cliente Orçamento", email, phone: "11988887777",
  address: { zip: "01310-100", street: "Rua Exemplo", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  pixId = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pixId, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pixId }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pixId, { url: "/uploads/x.jpg", alt: "x" });
  await updateProduct(admin, pixId, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pixId, type: "in_", quantity: 5000 });
  await setProductStatus(admin, pixId, "active");
}, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(new RefundMP()); Pay.setCheckoutProObservableForTests(true);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  setEmailSenderForTests(null); await truncateAll(); await db.$disconnect();
});

describe("orçamento aceito → pedido → Checkout Pro → pago", () => {
  it("valor negociado + frete do orçamento vão para a página do Mercado Pago; aprovação liquida uma vez e reaproveita a reserva", async () => {
    const email = "orcamento.pago@exemplo.com";
    const r = await Q.requestQuote({ name: "Cliente Orçamento", email, phone: "(11) 98888-7777", items: [{ offerId: off100, quantity: 2 }], idempotencyKey: crypto.randomUUID() });
    const item = await db.quoteItem.findFirstOrThrow({ where: { quoteId: r.quoteId } });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress", undefined, { expectedFrom: "new_" });
    await Q.updateQuoteItem(admin, item.id, { unitPriceCents: 4500 }, { expectedFrom: "in_progress" });                // preço NEGOCIADO
    await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 500, shippingCents: 1990, validUntil: new Date(Date.now() + 5 * 86_400_000) }, { expectedFrom: "in_progress" });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent", undefined, { expectedFrom: "in_progress" });
    await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: await seen(r.quoteId) }, { customerEmail: email }, { ip: "cp-aceite-1" });   // R-102: o aceite grava a foto que a conversão confere
    const quote = await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } });
    expect(quote.totalCents).toBe(2 * 4500 - 500 + 1990);

    const conv = await Q.convertQuoteToOrder(admin, r.quoteId, endereco(email));
    const before = await db.order.findUniqueOrThrow({ where: { id: conv.orderId }, include: { reservations: true } });
    expect(before).toMatchObject({ source: "quote", status: "awaiting_payment", totalCents: quote.totalCents });
    expect(before.reservations.map((x) => x.status)).toEqual(["active"]);

    const v = await CS.openCheckoutSession(conv.orderId);
    expect(v.state).toBe("open");
    const pref = fake.prefs.at(-1)! as Pref;
    expect(pref.input).toMatchObject({ amountCents: quote.totalCents, title: `Pedido ${conv.orderNumber}` });
    const held = await db.stockReservation.findMany({ where: { orderId: conv.orderId } });
    expect(held.map((x) => [x.id, x.status])).toEqual(before.reservations.map((x) => [x.id, "active"]));    // nenhuma reserva nova

    const id = fake.pay(pref, { method: "pix" });
    expect(await webhook(id)).toMatchObject({ accepted: true, processed: true });
    expect(await webhook(id)).toMatchObject({ accepted: true });                                             // repetida: sem efeito novo
    const after = await db.order.findUniqueOrThrow({ where: { id: conv.orderId } });
    expect(after.status).toBe("paid");
    const pays = await db.payment.findMany({ where: { orderId: conv.orderId } });
    expect(pays.map((p) => [p.status, p.amountCents])).toEqual([["approved", quote.totalCents]]);
    expect(await db.inventoryMovement.count({ where: { productId: pixId, type: "sale", note: `pedido ${conv.orderId}` } })).toBe(1);
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("converted");
  });

  it("R-73 — frete a combinar: o orçamento só vira pedido com o frete definido; pedido antigo sem frete não abre o pagamento", async () => {
    const email = "orcamento.frete@exemplo.com";
    const r = await Q.requestQuote({ name: "Cliente Frete", email, phone: "(11) 98888-7777", items: [{ offerId: off100, quantity: 1 }], idempotencyKey: crypto.randomUUID() });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress", undefined, { expectedFrom: "new_" });
    await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 0, shippingCents: 1000, validUntil: new Date(Date.now() + 5 * 86_400_000) }, { expectedFrom: "in_progress" });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent", undefined, { expectedFrom: "in_progress" });
    // orçamento ANTIGO, enviado antes do R-73(e) com o frete "a combinar" (hoje o envio exige o frete): só existe por dado legado
    await db.quote.update({ where: { id: r.quoteId }, data: { status: "accepted", shippingCents: null } });
    // sem frete definido NÃO vira pedido (antes: pedido pagável só com a mercadoria — com o Checkout Pro como única forma
    // de pagamento, o frete nunca seria cobrado)
    await expect(Q.convertQuoteToOrder(admin, r.quoteId, endereco(email))).rejects.toThrow(/frete/i);
    expect(await db.order.count({ where: { quoteId: r.quoteId } })).toBe(0);
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("accepted");
    // a equipe combina o frete com o cliente: com os valores travados depois do aceite (R-102), reabre, define, reenvia e o
    // cliente aprova de novo → o pedido sai com o frete no total
    await expect(Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 3200 }, { expectedFrom: "accepted" })).rejects.toThrow(/já aprovou este orçamento/);
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress", undefined, { expectedFrom: "accepted" });
    await Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 3200 }, { expectedFrom: "in_progress" });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent", undefined, { expectedFrom: "in_progress" });
    await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: await seen(r.quoteId) }, { customerEmail: email }, { ip: "cp-aceite-2" });
    const quote = await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } });
    const conv = await Q.convertQuoteToOrder(admin, r.quoteId, endereco(email));
    const order = await db.order.findUniqueOrThrow({ where: { id: conv.orderId } });
    expect(order).toMatchObject({ shippingCents: 3200, totalCents: quote.totalCents });
    expect(order.shippingSelected).toMatchObject({ priceStatus: "quoted", provisional: false, costCents: 3200 });
    // defesa em profundidade: pedido ANTIGO com frete a combinar não abre a página do Mercado Pago (nada é enviado)
    await db.order.update({ where: { id: conv.orderId }, data: { shippingSelected: { ...(order.shippingSelected as object), priceStatus: "not_quoted", provisional: true } } });
    const prefsAntes = fake.prefs.length;
    await expect(CS.openCheckoutSession(conv.orderId)).rejects.toThrow(/frete/i);
    expect(fake.prefs.length).toBe(prefsAntes);
    expect(await db.checkoutSession.count({ where: { orderId: conv.orderId } })).toBe(0);
  });
});
