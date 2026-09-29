import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement, getStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import { MercadoPagoGateway, mapStatus } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";
import type { PaymentGateway, PaymentResult, PaymentStatusResult } from "@/modules/payments/ports/payment-gateway";
import type { PaymentStatus } from "@/generated/prisma/enums";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000008", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const estoque: SessionUser = { ...admin, roles: ["estoque"], permissions: [...roles.estoque] };
const T = () => Cart.newCartToken();
const DADOS = { name: "Cliente Pgto", email: "pgto@exemplo.com", phone: "11999996666",
  address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };
let pix = ""; let off100 = "";

/** Gateway falso controlável: substitui a rede, mantendo o contrato da porta. */
class FakeGateway implements PaymentGateway {
  id = "mercadopago";
  status: PaymentStatus = "pending";
  configured = true;
  createCalls: { amountCents: number; idempotencyKey: string; cardToken?: string }[] = [];
  remoteAmountCents: number | null = null;
  failCreate = false;
  cancelled: string[] = [];
  isConfigured() { return this.configured; }
  async createPayment(i: Parameters<PaymentGateway["createPayment"]>[0]): Promise<PaymentResult> {
    // R-37: "fora do ar" = a requisição NEM SAIU (conexão recusada) — recusa TIPADA. Um Error genérico agora significaria
    // resultado DESCONHECIDO (pode ter cobrado) e nunca apaga/libera a tentativa (coberto em r37-payment-creation.test.ts).
    if (this.failCreate) throw new GatewayCallError("not_executed", "not_sent_refused");
    this.createCalls.push({ amountCents: i.amountCents, idempotencyKey: i.idempotencyKey, cardToken: i.cardToken });
    return { externalId: `mp-${this.createCalls.length}`, status: this.status, pixQrCode: i.method === "pix" ? "000201QR" : null, boletoUrl: i.method === "boleto" ? "https://boleto" : null, cardLast4: i.cardToken ? "4417" : null, cardBrand: i.cardToken ? "visa" : null, feeCents: 199, netCents: i.amountCents - 199 };
  }
  async getPayment(externalId: string): Promise<PaymentStatusResult> {
    return { externalId, status: this.status, feeCents: 199, amountCents: this.remoteAmountCents ?? undefined };
  }
  async refund(externalId: string, amountCents?: number) { return { externalId, refundedCents: amountCents ?? 0, status: (amountCents != null ? "partially_refunded" : "refunded") as PaymentStatus }; }
  async listRefunds() { return []; }
  async findPaymentsByReference() { return []; }
  async cancel(externalId: string) { this.cancelled.push(externalId); }
  verifyWebhook(_h: Record<string, string | null | undefined>, _b: string, q: Record<string, string | undefined>) {
    const id = q["data.id"] ?? null;
    return { valid: q.sig !== "bad" && !!id, externalEventId: id ? `${id}:${q.ts ?? "1"}` : null, resourceId: id, reason: q.sig === "bad" ? "assinatura inválida" : undefined };
  }
}
const fake = new FakeGateway();

async function newOrder(email: string, qty = 2) {
  const t = T(); await Cart.addItem(t, null, off100, qty);
  return placeOrder(t, null, { ...DADOS, email });
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true); // frete fora do escopo desta etapa
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1_000_000 });
  await setProductStatus(admin, pix, "active");
  Pay.setGatewayForTests(fake);
});
afterAll(async () => { Pay.setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("Etapa 14 — pagamento", () => {
  it("o valor cobrado vem do pedido: amountCents/total enviados pelo navegador são ignorados", async () => {
    fake.status = "pending";
    const o = await newOrder("valor@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix", amountCents: 1, totalCents: 1, installments: 1 } as never);
    expect(fake.createCalls.at(-1)!.amountCents).toBe(9950); // total real do pedido
    const p = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
    expect(p.amountCents).toBe(9950);
    expect(p.status).toBe("pending");
    expect(r.pixQrCode).toBe("000201QR");
    expect(await db.auditLog.count({ where: { action: "payment.created", entityId: r.paymentId } })).toBe(1);
  });

  it("pedido só é pago quando o gateway aprova: estoque consumido e status paid, uma única vez", async () => {
    fake.status = "approved";
    const o = await newOrder("aprovado@exemplo.com");
    const onHandAntes = (await getStock(pix)).onHand;
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    expect(r.status).toBe("approved");
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.status).toBe("paid"); expect(order.paidAt).not.toBeNull();
    expect((await getStock(pix)).onHand).toBe(onHandAntes - 200);
    // reaplicar o mesmo status não duplica baixa nem transição
    await Pay.applyPaymentStatus(r.paymentId, "approved", { source: "webhook" });
    expect((await getStock(pix)).onHand).toBe(onHandAntes - 200);
    expect(await db.inventoryMovement.count({ where: { type: "sale", referenceId: { in: (await db.stockReservation.findMany({ where: { orderId: o.orderId }, select: { id: true } })).map((x) => x.id) } } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "order.status.paid", entityId: o.orderId } })).toBe(1);
  });

  // R-37 (decisão do dono, 29/09/2026): recusa do cartão encerra a TENTATIVA, não o pedido. Antes: pedido cancelado e
  // reserva liberada — o cliente ficava impedido de tentar de novo. Agora: pedido aguardando, reserva mantida (expira pelo
  // prazo normal), nova tentativa legítima com NOVA chave.
  it("pagamento recusado encerra só a tentativa: pedido segue aguardando, reserva mantida, nova tentativa com nova chave", async () => {
    fake.status = "rejected";
    const o = await newOrder("recusado@exemplo.com");
    const disponivelAntes = (await getStock(pix)).available;
    const r1 = await Pay.payOrder({ orderId: o.orderId, method: "credit_card", cardToken: "tok_123" });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.status).toBe("awaiting_payment");
    expect((await getStock(pix)).available).toBe(disponivelAntes);
    expect(await db.stockReservation.count({ where: { orderId: o.orderId, status: "active" } })).toBe(1);
    fake.status = "approved";
    const r2 = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    expect(r2.paymentId).not.toBe(r1.paymentId);
    expect(fake.createCalls.at(-1)!.idempotencyKey).toBe(`pay-${r2.paymentId}`);
    expect(fake.createCalls.at(-2)!.idempotencyKey).toBe(`pay-${r1.paymentId}`);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect((await getStock(pix)).available).toBe(disponivelAntes);                   // a mesma reserva foi baixada (sem duplicar)
  });

  it("cartão: só token, bandeira e últimos 4 dígitos são guardados — nunca número ou CVV", async () => {
    fake.status = "approved";
    const o = await newOrder("cartao@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "credit_card", cardToken: "tok_abc", installments: 3, cardNumber: "4111111111111111", cvv: "123" } as never);
    const p = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
    expect(p.cardLast4).toBe("4417"); expect(p.cardBrand).toBe("visa"); expect(p.installments).toBe(3);
    const json = JSON.stringify(p);
    expect(json).not.toContain("4111111111111111"); expect(json).not.toContain("cvv"); expect(json).not.toContain("tok_abc");
    await expect(Pay.payOrder({ orderId: (await newOrder("semtoken@exemplo.com")).orderId, method: "credit_card" })).rejects.toThrow(/cartão/i);
  });

  it("idempotência: segunda tentativa reaproveita a cobrança e não cria outra no gateway", async () => {
    fake.status = "pending";
    const o = await newOrder("idem@exemplo.com");
    const chamadasAntes = fake.createCalls.length;
    const a = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    const b = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    expect(b.reused).toBe(true); expect(b.paymentId).toBe(a.paymentId);
    expect(fake.createCalls.length).toBe(chamadasAntes + 1);
    expect(fake.createCalls.at(-1)!.idempotencyKey).toBe(`pay-${a.paymentId}`);                 // R-37: chave da TENTATIVA, gravada antes da chamada
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(1);
  });

  it("pedido fora de awaiting_payment e gateway indisponível são recusados sem deixar cobrança fantasma", async () => {
    fake.status = "approved";
    const pago = await newOrder("japago@exemplo.com");
    await Pay.payOrder({ orderId: pago.orderId, method: "pix" });
    await expect(Pay.payOrder({ orderId: pago.orderId, method: "pix" })).rejects.toThrow(/aguardando pagamento/i);

    fake.status = "pending"; fake.failCreate = true;
    const o = await newOrder("falha@exemplo.com");
    await expect(Pay.payOrder({ orderId: o.orderId, method: "pix" })).rejects.toThrow(Pay.PaymentUnavailableError);
    // R-37: nada é apagado — a tentativa fica no histórico como `failed` (evidência de não criação) e NÃO é viva
    expect(await db.payment.count({ where: { orderId: o.orderId, ...Pay.LIVE_ATTEMPT } })).toBe(0);
    expect(await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).toMatchObject({ creationStatus: "failed", failureCode: "not_sent_refused", externalId: null });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
    fake.failCreate = false;
    fake.configured = false;
    await expect(Pay.payOrder({ orderId: o.orderId, method: "pix" })).rejects.toThrow(Pay.PaymentUnavailableError);
    fake.configured = true;
  });

  it("webhook: assinatura inválida é registrada e rejeitada; repetido é ignorado; status vem da consulta ao gateway", async () => {
    fake.status = "pending";
    const o = await newOrder("webhook@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    const externalId = (await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).externalId!;

    const bad = await Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": externalId, sig: "bad" });
    expect(bad.accepted).toBe(false); expect(bad.httpStatus).toBe(401);
    // 26A.7: assinatura inválida NÃO é gravada (antes virava linha na inbox com corpo e cabeçalhos — abuso de armazenamento)
    expect(await db.webhookInbox.count({ where: { OR: [{ signatureValid: false }, { externalId: { startsWith: externalId } }] } })).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");

    // corpo mente dizendo "approved", mas o gateway ainda diz pending → nada muda
    const mentira = await Pay.handleWebhook("mercadopago", {}, JSON.stringify({ data: { status: "approved" } }), { "data.id": externalId, ts: "10" });
    expect(mentira.processed).toBe(true); expect(mentira.changed).toBe(false);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");

    fake.status = "approved";
    const ok = await Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": externalId, ts: "20" });
    expect(ok.processed).toBe(true); expect(ok.changed).toBe(true);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");

    const dup = await Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": externalId, ts: "20" });
    expect(dup.duplicated).toBe(true); expect(dup.processed).toBe(false);
    expect(await db.webhookInbox.count({ where: { externalId: `${externalId}:20` } })).toBe(1);
    expect(await db.paymentTransaction.count({ where: { paymentId: r.paymentId, kind: "webhook" } })).toBe(1);
  });

  it("webhook com valor divergente do pedido não altera nada", async () => {
    fake.status = "pending";
    const o = await newOrder("divergente@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    const externalId = (await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).externalId!;
    fake.status = "approved"; fake.remoteAmountCents = 100;
    const res = await Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": externalId, ts: "30" });
    expect(res.processed).toBe(false); expect(res.reason).toBe("valor divergente");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
    expect(await db.auditLog.count({ where: { action: "payment.webhook.amount_mismatch" } })).toBe(1);
    fake.remoteAmountCents = null;
  });

  it("webhook de pagamento desconhecido é registrado sem efeito", async () => {
    const res = await Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": "mp-inexistente", ts: "1" });
    expect(res.processed).toBe(false); expect(res.reason).toBe("pagamento desconhecido");
  });

  it("conciliação (polling) fecha pagamento cuja notificação não chegou", async () => {
    fake.status = "pending";
    const o = await newOrder("poll@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "boleto" });
    await db.payment.update({ where: { id: r.paymentId }, data: { updatedAt: new Date(Date.now() - 60 * 60_000) } });
    fake.status = "approved";
    const res = await Pay.pollPendingPayments(1);
    expect(res.changed).toBeGreaterThanOrEqual(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect(await db.paymentTransaction.count({ where: { paymentId: r.paymentId, kind: "poll" } })).toBe(1);
  });

  it("estorno exige permissão, devolve estoque e marca o pedido como reembolsado", async () => {
    fake.status = "approved";
    const o = await newOrder("estorno@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    const onHand = (await getStock(pix)).onHand;
    await expect(Pay.refundPayment(estoque, r.paymentId)).rejects.toThrow(ForbiddenError);
    await expect(Pay.refundPayment(atend, r.paymentId)).rejects.toThrow(ForbiddenError); // 26A.0: atendimento não movimenta dinheiro
    await Pay.refundPayment(admin, r.paymentId);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.status).toBe("refunded");
    expect((await getStock(pix)).onHand).toBe(onHand + 200); // devolvido ao estoque
    expect(await db.auditLog.count({ where: { action: "payment.refunded", entityId: r.paymentId } })).toBe(1);
    // pagamento não aprovado não pode ser estornado
    fake.status = "pending";
    const o2 = await newOrder("naoaprovado@exemplo.com");
    const r2 = await Pay.payOrder({ orderId: o2.orderId, method: "pix" });
    await expect(Pay.refundPayment(admin, r2.paymentId)).rejects.toThrow(/aprovados/i);
  });

  it("cancelamento administrativo cancela no gateway, libera reserva e move o pedido", async () => {
    fake.status = "pending";
    const o = await newOrder("cancelar@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    const externalId = (await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).externalId!;
    const disponivel = (await getStock(pix)).available;
    await expect(Pay.cancelOrderPayment(estoque, o.orderId, "teste")).rejects.toThrow(ForbiddenError);
    await Pay.cancelOrderPayment(atend, o.orderId, "cliente desistiu");
    expect(fake.cancelled).toContain(externalId);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("cancelled");
    expect((await getStock(pix)).available).toBe(disponivel + 200);
    // pedido já pago não pode ser cancelado por este caminho
    fake.status = "approved";
    const pago = await newOrder("pagocancel@exemplo.com");
    await Pay.payOrder({ orderId: pago.orderId, method: "pix" });
    await expect(Pay.cancelOrderPayment(admin, pago.orderId, "x")).rejects.toThrow(/estorno/i); // dinheiro recebido não se cancela: estorna
  });

  it("estado público do pagamento não expõe dados internos", async () => {
    fake.status = "pending";
    const o = await newOrder("publico@exemplo.com");
    await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    const s = await Pay.getPublicPaymentState(o.orderId);
    expect(s).toMatchObject({ method: "pix", status: "pending", pixQrCode: "000201QR" });
    const json = JSON.stringify(s);
    for (const k of ["gatewayFeeCents", "netCents", "externalId", "amountCents", "orderId"]) expect(json).not.toContain(k);
  });

  it("regressão: queda entre gravar o pagamento e aplicar o efeito é reconciliada, sem duplicar estoque", async () => {
    fake.status = "pending";
    const o = await newOrder("orfao@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    // simula a falha: pagamento aprovado no banco, pedido intacto (efeito não aplicado)
    await db.payment.update({ where: { id: r.paymentId }, data: { status: "approved" } });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
    const onHand = (await getStock(pix)).onHand;

    // um webhook repetido com o MESMO status conserta o pedido
    fake.status = "approved";
    const externalId = (await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).externalId!;
    await Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": externalId, ts: "99" });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.status).toBe("paid");
    expect((await getStock(pix)).onHand).toBe(onHand - 200);

    // repetir de novo (webhook, polling e chamada direta) não consome estoque outra vez
    await Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": externalId, ts: "100" });
    await Pay.reconcileOrderForPayment(o.orderId, "approved", "manual");
    await Pay.applyPaymentStatus(r.paymentId, "approved", { source: "poll" });
    const reservationIds = (await db.stockReservation.findMany({ where: { orderId: o.orderId }, select: { id: true } })).map((x) => x.id);
    expect(await db.inventoryMovement.count({ where: { type: "sale", referenceId: { in: reservationIds } } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "order.status.paid", entityId: o.orderId } })).toBe(1);
    expect(await db.paymentTransaction.count({ where: { paymentId: r.paymentId, statusAfter: "approved" } })).toBeLessThanOrEqual(1);
  });

  it("regressão: conciliação por polling conserta pedido dessincronizado sem webhook", async () => {
    fake.status = "pending";
    const o = await newOrder("orfao2@exemplo.com");
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    await db.payment.update({ where: { id: r.paymentId }, data: { status: "approved" } });
    const onHand = (await getStock(pix)).onHand;
    const res = await Pay.pollPendingPayments(0);
    expect(res.reconciled).toBeGreaterThanOrEqual(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect((await getStock(pix)).onHand).toBe(onHand - 200);
    expect((await Pay.pollPendingPayments(0)).reconciled).toBe(0); // nada a fazer na segunda passada
  });

  it("adapter Mercado Pago: mapeamento de status e assinatura do webhook (HMAC real)", async () => {
    expect(mapStatus("approved")).toBe("approved");
    expect(mapStatus("in_process")).toBe("in_analysis");
    expect(mapStatus("charged_back")).toBe("chargeback");
    expect(mapStatus(undefined)).toBe("pending");

    const secret = "segredo-teste";
    const gw = new MercadoPagoGateway("token", secret);
    expect(gw.isConfigured()).toBe(true);
    expect(new MercadoPagoGateway(undefined, secret).isConfigured()).toBe(false);
    const ts = "1700000000"; const id = "12345"; const requestId = "req-1";
    const v1 = createHmac("sha256", secret).update(`id:${id};request-id:${requestId};ts:${ts};`).digest("hex");
    const ok = gw.verifyWebhook({ "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId }, "{}", { "data.id": id });
    expect(ok).toMatchObject({ valid: true, resourceId: id, externalEventId: `${id}:${ts}` });
    expect(gw.verifyWebhook({ "x-signature": `ts=${ts},v1=deadbeef`, "x-request-id": requestId }, "{}", { "data.id": id }).valid).toBe(false);
    expect(gw.verifyWebhook({ "x-request-id": requestId }, "{}", { "data.id": id }).valid).toBe(false);
    // sem secret configurado nenhum webhook é aceito
    expect(new MercadoPagoGateway("token", undefined).verifyWebhook({ "x-signature": `ts=${ts},v1=${v1}` }, "{}", { "data.id": id })).toMatchObject({ valid: false });
  });
});
