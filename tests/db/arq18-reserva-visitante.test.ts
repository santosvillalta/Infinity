/**
 * R-180 (RG-6) e R-181 (RG-4) — docs/03-funcionalidades/R-180_R-181_RESERVA_VISITANTE_TOTAL_ZERO.md. Banco `_test` próprio.
 * R-180: pedidos SEM CONTA não pagos seguram, juntos, no máximo metade do físico de um produto de prateleira (ou uma unidade de venda).
 * R-181: pedido de total ≤ 0 não nasce (o cupom não é gasto e nada é reservado); a revisão avisa antes.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, setupStore, testGateway } from "./helpers/stage25";
import * as Pay from "@/modules/payments/payments.service";
import * as Cart from "@/modules/cart/cart.service";
import * as Q from "@/modules/quotes/quotes.service";
import { getCheckoutReview, placeOrder, placeOrderFromQuote } from "@/modules/checkout/checkout.service";
import { expireReservations, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";

const addr = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const form = (email: string, shippingOptionId = "internal_table:table") => ({ name: "Cliente Teste", email, phone: "11999990000", address: addr, shippingOptionId });
const CP_ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const CP_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
const guestEmail = () => `visitante.${randomUUID().slice(0, 8)}@exemplo.com`;

/** Pedido SEM conta (o caminho do visitante) — devolve o erro em vez de lançar. */
async function guestOrder(offerId: string, qty: number) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, qty);
  return placeOrder(t, null, form(guestEmail())).then((o) => ({ ok: true as const, ...o }), (e: Error) => ({ ok: false as const, error: e }));
}
/** Pedido COM conta (e-mail confirmado). */
async function accountOrder(offerId: string, qty: number) {
  const email = `conta.${randomUUID().slice(0, 8)}@exemplo.com`; const id = await customer(email);
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, qty);
  return placeOrder(t, id, form(email));
}
/** Físico exato e nenhuma reserva ativa no produto (cada caso começa limpo). */
async function shelf(productId: string, onHand: number) {
  await db.stockReservation.updateMany({ where: { productId, status: "active" }, data: { status: "released" } });
  const s = await getStock(productId);
  if (s.onHand !== onHand) await recordMovement(admin, { productId, type: "adjustment", quantity: onHand - s.onHand, note: "arq18: saldo exato" });
}

/** 2º produto publicado (PIX-P39-IN), oferta de 1 unidade, R$ 30,00, de prateleira. */
const p2 = { productId: "", offer1: "" };
beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  const p = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-IN" } }); p2.productId = p.id;
  await db.product.update({ where: { id: p.id }, data: { status: "active", needsReview: false, allowBackorder: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
  const off = await db.productOffer.upsert({ where: { productId_packQty: { productId: p.id, packQty: 1 } }, update: { isActive: true, needsReview: false, minQty: 1, qtyStep: 1 }, create: { productId: p.id, packQty: 1, label: "Unidade", minQty: 1, qtyStep: 1 } });
  p2.offer1 = off.id;
  await setChannelPrice(admin, { channelCode: "site", offerId: off.id, regularPriceCents: 3_000 });
}, 180_000);
beforeEach(async () => {
  Pay.setGatewayForTests(testGateway); clearShippingCache();
  await db.product.update({ where: { id: p2.productId }, data: { allowBackorder: false } });
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-180 — visitante não segura toda a prateleira", () => {
  it("visitante pede TODAS as unidades → recusado; nada é reservado e o produto continua livre", async () => {
    await shelf(p2.productId, 4);
    const r = await guestOrder(p2.offer1, 4);
    console.log("R-180 tudo sem conta:", r.ok ? { pedido: r.orderNumber } : { erro: r.error.name, issues: (r.error as { issues?: string[] }).issues });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.name).toBe("CheckoutBlockedError");
    expect((await getStock(p2.productId)).available).toBe(4);
  });

  it("visitante segura metade; o 2º visitante é recusado; quem tem conta compra o resto", async () => {
    await shelf(p2.productId, 4);
    expect((await guestOrder(p2.offer1, 2)).ok).toBe(true);
    const second = await guestOrder(p2.offer1, 1);
    console.log("R-180 2º visitante:", second.ok ? "aceito" : second.error.name);
    expect(second.ok).toBe(false);
    await accountOrder(p2.offer1, 2);
    expect((await getStock(p2.productId)).available).toBe(0);
  });

  it("estoque pequeno: o visitante sempre consegue UMA unidade de venda (1 peça; 1 pacote de 100), o próximo visitante não", async () => {
    await shelf(p2.productId, 3);                              // metade = 1,5 → 1 peça
    expect((await guestOrder(p2.offer1, 1)).ok).toBe(true);
    expect((await guestOrder(p2.offer1, 1)).ok).toBe(false);   // havia 2 livres: antes passava
    await shelf(ctx.productId, 100);                           // um pacote só: metade (50) é menor que a unidade de venda (100)
    expect((await guestOrder(ctx.off100, 1)).ok).toBe(true);
  });

  it("produto SOB ENCOMENDA e pedido COM CONTA: sem teto", async () => {
    await shelf(p2.productId, 4);
    await accountOrder(p2.offer1, 4);
    expect((await getStock(p2.productId)).available).toBe(0);
    await db.product.update({ where: { id: p2.productId }, data: { allowBackorder: true } });
    await shelf(p2.productId, 4);
    expect((await guestOrder(p2.offer1, 4)).ok).toBe(true);
  });

  it("desvio: deixar a reserva vencer e reabrir o pagamento NÃO passa do teto (a realocação confere a mesma regra)", async () => {
    CS.setCheckoutProForTests({ gateway: new FakeCheckoutPro(), env: CP_ON, observed: CP_OBSERVED, contracts: null });
    try {
      await shelf(p2.productId, 4);
      const a = await guestOrder(p2.offer1, 2); if (!a.ok) throw a.error;
      await db.stockReservation.updateMany({ where: { orderId: a.orderId }, data: { expiresAt: new Date(Date.now() - 60_000) } });
      expect(await expireReservations(new Date())).toBeGreaterThanOrEqual(1);          // o job libera a reserva vencida de A
      expect((await guestOrder(p2.offer1, 2)).ok).toBe(true);                         // B segura a metade "sem conta"
      const err = await CS.openCheckoutSession(a.orderId).then(() => null, (e: Error) => e);   // A reabre o pagamento: realocaria 2 (há 2 livres)
      console.log("R-180 reabrir pagamento:", err?.name ?? "sessão aberta");
      expect(err?.name).toBe("StockUnavailableForPaymentError");
      expect((await getStock(p2.productId)).available).toBe(2);                       // nada foi realocado para A
      await shelf(p2.productId, 4);                                                   // controle: sem B, A reabre normalmente
      const s = await CS.openCheckoutSession(a.orderId);
      expect(s.state).toBe("open");
    } finally { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); }
  });

  it("dois visitantes AO MESMO TEMPO pedindo metade cada → só um segura (trava do produto + soma relida)", async () => {
    await shelf(p2.productId, 4);
    const both = await Promise.all([guestOrder(p2.offer1, 2), guestOrder(p2.offer1, 2)]);
    console.log("R-180 concorrência:", both.map((r) => (r.ok ? "aceito" : r.error.name)));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((await getStock(p2.productId)).available).toBe(2);
  });
});

describe("R-181 — pedido de R$ 0,00 não nasce", () => {
  it("cupom fixo ≥ subtotal + retirada: a revisão avisa; o pedido é recusado; o cupom continua com o uso livre; nada é reservado", async () => {
    await shelf(p2.productId, 4);
    await db.setting.upsert({ where: { key: "store.pickup_address" }, create: { key: "store.pickup_address", value: "Rua da Loja, 1", type: "string", group: "loja", label: "Retirada" }, update: { value: "Rua da Loja, 1" } });
    const coupon = await db.coupon.create({ data: { code: `VALE50${randomUUID().slice(0, 4).toUpperCase()}`, type: "fixed", value: 5_000, maxUses: 1 } });
    const email = `zero.${randomUUID().slice(0, 8)}@exemplo.com`; const id = await customer(email);
    const t = Cart.newCartToken(); await Cart.addItem(t, null, p2.offer1, 1); await Cart.applyCoupon(t, coupon.code, id);
    const review = await getCheckoutReview(t, id, "04567000", "pickup:pickup");
    console.log("R-181 revisão:", { pronto: review.ready, total: review.totalCents, avisos: review.issues });
    expect(review.ready).toBe(false);
    const err = await placeOrder(t, id, form(email, "pickup:pickup")).then(() => null, (e: Error) => e);
    console.log("R-181 pedido:", err?.name, (err as { issues?: string[] } | null)?.issues);
    expect(err?.name).toBe("CheckoutBlockedError");
    expect(await db.couponRedemption.count({ where: { couponId: coupon.id } })).toBe(0);
    expect(await db.order.count({ where: { customerId: id } })).toBe(0);
    expect((await getStock(p2.productId)).available).toBe(4);
    await db.setting.deleteMany({ where: { key: "store.pickup_address" } });
  });

  it("orçamento aceito com desconto = itens e frete 0 → a conversão é recusada e nada é gravado", async () => {
    await shelf(p2.productId, 4);
    const email = `orcamento.zero.${randomUUID().slice(0, 6)}@exemplo.com`;
    const r = await Q.requestQuote({ name: "Cliente Orçamento", email, phone: "(11) 98888-7777", items: [{ offerId: p2.offer1, quantity: 1 }], idempotencyKey: randomUUID() });
    const item = await db.quoteItem.findFirstOrThrow({ where: { quoteId: r.quoteId } });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress", undefined, { expectedFrom: "new_" });
    await Q.updateQuoteItem(admin, item.id, { unitPriceCents: 3_000 }, { expectedFrom: "in_progress" });
    await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 3_000, shippingCents: 0, validUntil: new Date(Date.now() + 5 * 86_400_000) }, { expectedFrom: "in_progress" });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent", undefined, { expectedFrom: "in_progress" });
    await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: (await Q.quoteValuesFingerprintOf(r.quoteId)) ?? undefined }, { customerEmail: email }, { ip: "arq18-zero" });
    const err = await placeOrderFromQuote(r.quoteId, { address: addr }).then(() => null, (e: Error) => e);
    console.log("R-181 orçamento:", err?.name, err?.message);
    expect((err as { code?: string } | null)?.code).toBe("validation");
    expect(err?.message).toContain("R$ 0,00");
    expect(await db.order.count({ where: { quoteId: r.quoteId } })).toBe(0);
    expect((await db.quote.findUniqueOrThrow({ where: { id: r.quoteId } })).status).toBe("accepted");
    expect((await getStock(p2.productId)).available).toBe(4);
  });
});
