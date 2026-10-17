/**
 * R-38 — 2ª REVISÃO INDEPENDENTE do PR #8 (sobre 2d47634). Banco `_test`, serviços reais, gateway simulado (nada sai da
 * máquina); corridas por BARREIRA determinística. Um bloco por achado:
 *   1. webhook × resposta de criação (referência decidida sob lock) · 2. cumprimento antes da recuperação · 3. obrigação
 *   reaberta e convergida · 4. id histórico não é identidade · 5. legado overcommitted bloqueia · 6. estado externo
 *   desconhecido conta no teto · 7. correlação do cancelamento · 8. cancelamento com parte externa + parte local ·
 *   9. projeções do cliente.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { nextGatewayId, type Charge } from "./helpers/fake-mp";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import { reconcilePendingRefunds, reconcileRefund, requestRefund } from "@/modules/payments/refunds.service";
import { changeOrderStatus, registerShipment, REFUND_FULFILLMENT_BLOCK } from "@/modules/orders/orders.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
import { getCustomerOrderDetail } from "@/modules/customers/customer-account.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
/** 2ª revisão do #69 (N-5): a reautenticação antes do estorno é obrigatória no serviço; nos testes de serviço ela não pede código. */
const SEM_REAUT = { beforeRefund: async () => {} };

let fake: RefundMP;
const k = () => randomUUID();
const ago = (min: number) => new Date(Date.now() - min * 60_000);
const later = (min: number) => new Date(Date.now() + min * 60_000);
const newOrder = async (tag: string) => { const email = `${tag}.${randomUUID().slice(0, 6)}@exemplo.com`; const id = await customer(email); return { ...(await orderFor(id, email, "awaiting_payment")), customerId: id }; };
const webhook = (externalId: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id: externalId } }), { "data.id": externalId });
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const payment = (id: string) => db.payment.findUniqueOrThrow({ where: { id } });
const row = (id: string) => db.paymentRefund.findUniqueOrThrow({ where: { id } });
const reservationIds = async (orderId: string) => (await db.stockReservation.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id);
const movements = async (orderId: string, type: "sale" | "cancellation") => db.inventoryMovement.count({ where: { type, referenceId: { in: await reservationIds(orderId) } } });
const exceptionsOf = (orderId: string) => db.paymentException.findMany({ where: { orderId }, orderBy: { openedAt: "asc" } });
const refundBy = (orderId: string, amountCents?: number, extra: Record<string, unknown> = {}) =>
  requestRefund(admin, { orderId, reason: "adjustment", ...(amountCents != null ? { amountCents } : {}), idempotencyKey: k(), ...extra });
async function paidOrder(tag: string) {
  const o = await newOrder(tag);
  fake.statusOnCreate = "approved";
  const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
  const p = await payment(r.paymentId);
  expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: p.id });
  fake.paidOf.set(p.externalId!, p.amountCents);
  return { ...o, paymentId: p.id, ext: p.externalId!, charge: fake.charges.find((c) => c.externalId === p.externalId)! };
}
async function additionalApproved(orderId: string, orderNumber: number | string, createdAt: Date, method: "pix" | "boleto" = "pix") {
  const ext = nextGatewayId();
  const p = await db.payment.create({ data: { orderId, gateway: "teste", method, status: "pending", amountCents: 10_000, creationStatus: "failed", failureCode: "not_sent_refused",
    externalId: ext, attemptKey: `pay-${randomUUID()}`, externalReference: `INF-${orderNumber}-${randomUUID().slice(0, 8)}`, createdAt } });
  await Pay.applyPaymentStatus(p.id, "approved", { source: "webhook" });
  fake.paidOf.set(ext, 10_000);
  return { ...(await payment(p.id)), ext };
}
/** Estado exato da QUEDA: `succeeded` comitado, efeitos não aplicados. */
async function crashedRefund(o: { orderId: string; paymentId: string }, cents: number, extra: Record<string, unknown> = {}) {
  const id = randomUUID();
  await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: cents, status: "succeeded", mode: "gateway", reason: "adjustment",
    idempotencyKey: `crash-${id}`, providerRefundId: nextGatewayId(), providerRefundIdSource: "post_response", completedAt: ago(5), ...extra } });
  return id;
}
const parkOthers = async (keep: string[]) => {
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: { in: ["processing", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365) } });
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: "succeeded", effectsAppliedAt: null }, data: { effectsAppliedAt: new Date() } });
};
const charge = (ref: string): Charge => ({ externalId: nextGatewayId(), key: `x-${k()}`, ref, amountCents: 10_000, method: "pix", status: "approved" });
function barrier() {
  let reached!: () => void; const hit = new Promise<void>((r) => { reached = r; });
  let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
  let used = false;
  Pay.setWebhookBarrierForTests(async (stage) => { if (used || stage !== "reference_resolved") return; used = true; reached(); await gate; });
  return { hit, release };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new RefundMP(); Pay.setGatewayForTests(fake); Pay.setWebhookBarrierForTests(null); });
afterAll(async () => { Pay.setGatewayForTests(null); Pay.setWebhookBarrierForTests(null); await truncateAll(); await db.$disconnect(); });

// ============================================================================================================== 1
describe("1 — webhook × resposta de criação: referência decidida SOB LOCK", () => {
  it("B pausada depois de resolver a referência; A liga pela resposta da criação; B retoma ⇒ exceção de B (nada encerrado sem registro); replay; C distinta", async () => {
    const o = await newOrder("race-b");
    fake.modes = ["hang"]; fake.statusOnCreate = "approved";
    const pending = Pay.payOrder({ orderId: o.orderId, method: "pix" });
    await vi.waitFor(() => expect(fake.hangs).toHaveLength(1));
    const A = fake.charges[0];
    const B = charge(A.ref); fake.charges.push(B);
    const b = barrier();
    const wB = webhook(B.externalId);
    await b.hit;                                                                                    // B já resolveu a referência (tentativa sem id)
    fake.hangs[0]({ externalId: A.externalId, status: "approved", pixQrCode: "QR" });              // a resposta da criação liga A
    const r = await pending;
    expect(await payment(r.paymentId)).toMatchObject({ externalId: A.externalId, status: "approved" });
    b.release();
    expect(await wB).toMatchObject({ accepted: true, reason: "cobrança adicional" });
    const ex = await exceptionsOf(o.orderId);
    expect(ex.map((e) => (e.detail as { externalId: string }).externalId)).toEqual([B.externalId]);
    expect(ex[0]).toMatchObject({ kind: "unmatched_provider_payment", status: "open", paymentId: r.paymentId });
    const inbox = await db.webhookInbox.findFirstOrThrow({ where: { body: { path: ["dataId"], equals: B.externalId } } });
    expect(inbox.processedAt).not.toBeNull();
    await webhook(B.externalId); await webhook(B.externalId);                                      // replay
    const C = charge(A.ref); fake.charges.push(C); await webhook(C.externalId);
    expect((await exceptionsOf(o.orderId)).map((e) => (e.detail as { externalId: string }).externalId).sort()).toEqual([B.externalId, C.externalId].sort());
    expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: r.paymentId });
    expect(await movements(o.orderId, "sale")).toBe(1);
  });

  it("sentido inverso: webhook de A pausado; webhook de B liga primeiro; A retoma ⇒ exceção de A; as duas cobranças representadas", async () => {
    const o = await newOrder("race-a");
    fake.modes = ["hang"]; fake.statusOnCreate = "approved";
    void Pay.payOrder({ orderId: o.orderId, method: "pix" }).catch(() => undefined);              // resposta da criação nunca chega
    await vi.waitFor(() => expect(fake.hangs).toHaveLength(1));
    const A = fake.charges[0]; const B = charge(A.ref); fake.charges.push(B);
    const b = barrier();
    const wA = webhook(A.externalId);
    await b.hit;
    expect(await webhook(B.externalId)).toMatchObject({ processed: true });                        // B liga primeiro (barreira já usada)
    b.release();
    expect(await wA).toMatchObject({ reason: "cobrança adicional" });
    const t = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    const ex = await exceptionsOf(o.orderId);
    expect([t.externalId, ...ex.map((e) => (e.detail as { externalId: string }).externalId)].sort()).toEqual([A.externalId, B.externalId].sort());
    expect(await movements(o.orderId, "sale")).toBe(1);
  });
});

// ============================================================================================================== 2
describe("2 — cumprimento ANTES da recuperação do estorno", () => {
  it("estorno TOTAL concluído com efeitos pendentes (queda): preparar, expedir com/sem rastreio e enviar são recusados (serviço e SQL direto); o reparo converge sem POST nem movimento duplicado", async () => {
    const o = await paidOrder("ful-total");
    const sales = await movements(o.orderId, "sale");
    await crashedRefund(o, 10_000);
    await parkOthers([o.paymentId]);
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
    await expect(registerShipment(admin, o.orderId, { provider: "Transportadora", serviceName: "Envio" })).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
    await expect(registerShipment(admin, o.orderId, { provider: "Transportadora", serviceName: "Envio", trackingCode: "BR123", markShipped: true })).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
    await expect(changeOrderStatus(admin, o.orderId, "shipped")).rejects.toThrow();
    await expect(db.order.update({ where: { id: o.orderId }, data: { status: "preparing" } })).rejects.toThrow(/expedição bloqueada/);
    await expect(db.shipment.create({ data: { orderId: o.orderId, provider: "x", serviceName: "y", status: "posted", trackingCode: "SQL1", postedAt: new Date() } })).rejects.toThrow(/expedição bloqueada/);
    expect(await db.shipment.count({ where: { orderId: o.orderId } })).toBe(0);
    await reconcilePendingRefunds();
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    await reconcilePendingRefunds();
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(fake.posts).toBe(0);
  });

  it("PARCIAL com efeitos pendentes bloqueia até convergir; depois libera; exposição total ainda incerta (unknown) também bloqueia", async () => {
    const o = await paidOrder("ful-parcial");
    await crashedRefund(o, 3_000);
    await parkOthers([o.paymentId]);
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
    await reconcilePendingRefunds();
    expect(await payment(o.paymentId)).toMatchObject({ status: "partially_refunded" });
    expect((await changeOrderStatus(admin, o.orderId, "preparing")).changed).toBe(true);
    const o2 = await paidOrder("ful-unknown");
    fake.refundModes = ["exec_timeout"];
    expect((await refundBy(o2.orderId)).status).toBe("unknown");                                    // R$ 100 possivelmente devolvidos
    await expect(changeOrderStatus(admin, o2.orderId, "preparing")).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
  });

  it("cobrança ADICIONAL estornada (efeitos pendentes) não bloqueia nem afeta o pedido legítimo", async () => {
    const o = await paidOrder("ful-adic");
    const add = await additionalApproved(o.orderId, o.orderNumber, later(1));
    await crashedRefund({ orderId: o.orderId, paymentId: add.id }, 10_000);
    await parkOthers([add.id]);
    expect((await changeOrderStatus(admin, o.orderId, "preparing")).changed).toBe(true);
    await reconcilePendingRefunds();
    expect(await payment(add.id)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "preparing" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
  });
});

// ============================================================================================================== 3
describe("3 — obrigação marcada como cumprida só pelo pagamento: reaberta e convergida", () => {
  async function history(tag: string, opts: { orderRefunded?: boolean; shipped?: boolean } = {}) {
    const o = await paidOrder(tag);
    if (opts.shipped) {
      await changeOrderStatus(admin, o.orderId, "preparing");
      await registerShipment(admin, o.orderId, { provider: "Transportadora", serviceName: "Envio", trackingCode: `BR${tag}`, markShipped: true });
    }
    const req = opts.shipped ? null : await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: o.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    const id = await crashedRefund(o, 10_000, { reason: req ? "cancellation" : "adjustment", afterSalesRequestId: req?.id ?? null });
    // como a 20261010 deixava: pagamento `refunded` + obrigação marcada cumprida; pedido/estoque/cancelamento NÃO convergidos
    await db.payment.update({ where: { id: o.paymentId }, data: { status: "refunded" } });
    await db.paymentRefund.update({ where: { id }, data: { effectsAppliedAt: ago(4) } });
    if (opts.orderRefunded) await db.order.update({ where: { id: o.orderId }, data: { status: "refunded" } });
    await db.auditLog.create({ data: { actorType: "system", action: "payment.refunded", entityType: "payment", entityId: o.paymentId, after: { refundId: id } } });
    await parkOthers([o.paymentId]);
    return { ...o, refundId: id, req };
  }
  const reopen = async () => (await db.$queryRaw<{ n: number }[]>`SELECT r38_reopen_incomplete_refund_effects() AS n`)[0].n;

  it("ledger total + Payment refunded + Order paid + estoque consumido + cancelamento aprovado: reaberta; o reparo converge TUDO sem POST, aviso ou auditoria duplicados", async () => {
    const o = await history("bf-paid");
    const sales = await movements(o.orderId, "sale");
    expect(await reopen()).toBeGreaterThanOrEqual(1);
    expect((await row(o.refundId)).effectsAppliedAt).toBeNull();
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "refund.effects_reopened", after: { path: ["refundId"], equals: o.refundId } } })).after).toMatchObject({ reason: "order_status" });
    const outbox = await db.auditLog.count({ where: { action: { startsWith: "email." }, entityId: { in: [o.refundId, o.orderId] } } });
    await reconcilePendingRefunds();
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: o.req!.id } })).toMatchObject({ status: "completed" });
    expect((await row(o.refundId)).effectsAppliedAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "payment.refunded", entityId: o.paymentId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: { startsWith: "email." }, entityId: { in: [o.refundId, o.orderId] } } })).toBe(outbox);   // nenhum aviso reenviado
    expect(fake.posts).toBe(0);
    expect(await reopen()).toBe(0);                                                                // convergido: nada a reabrir
  });

  it("variante: Order já refunded mas cancelamento ainda pendente ⇒ reaberta pelo cancelamento e concluída", async () => {
    const o = await history("bf-refunded", { orderRefunded: true });
    expect(await reopen()).toBeGreaterThanOrEqual(1);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "refund.effects_reopened", after: { path: ["refundId"], equals: o.refundId } } })).after).toMatchObject({ reason: expect.stringMatching(/stock|cancellation/) });
    await reconcilePendingRefunds();
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: o.req!.id } })).toMatchObject({ status: "completed" });
    expect(await movements(o.orderId, "cancellation")).toBe(await movements(o.orderId, "sale"));
  });

  it("mercadoria JÁ expedida: o pedido converge para estornado, mas nada volta ao vendável", async () => {
    const o = await history("bf-shipped", { shipped: true });
    expect(await reopen()).toBeGreaterThanOrEqual(1);
    await reconcilePendingRefunds();
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect(await db.auditLog.count({ where: { action: "order.refunded.stock_not_restored", entityId: o.orderId } })).toBe(1);
  });
});

// ============================================================================================================== 4
describe("4 — id histórico preservado ≠ identidade comprovada", () => {
  it("failed/found_rejected com id ALHEIO 702 → upgrade (unknown, id só como evidência) → consulta mostra 702 rejected: a reserva NÃO é liberada", async () => {
    const o = await paidOrder("hist-702");
    const id = randomUUID();
    await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: 3_000, status: "unknown", mode: "gateway", reason: "adjustment",
      idempotencyKey: `h-${id}`, legacyStatus: "failed", reviewReason: "legacy_ambiguous_failed", legacyProviderRefundId: "702", failureCode: "provider_rejected", lastReconcileCode: "legacy_reclassified" } });
    fake.panel(o.ext, 3_000, "rejected", "702");
    const x = await reconcileRefund(id, { trigger: "manual", actor: admin });
    expect(x.status).toBe("unknown");
    expect(await row(id)).toMatchObject({ status: "unknown", providerRefundId: null, legacyProviderRefundId: "702" });
    await expect(refundBy(o.orderId, 7_001)).rejects.toThrow(/máximo permitido \(70,00\)/);
    // mesmo que o id tivesse ficado como identidade, linha EM REVISÃO nunca é liberada automaticamente
    await db.paymentRefund.update({ where: { id }, data: { providerRefundId: "702", providerRefundIdSource: "post_response", lastReconciledAt: null } });
    expect(await reconcileRefund(id, { trigger: "manual", actor: admin })).toMatchObject({ status: "unknown", code: "review_required_rejected" });
  });

  it("processing associado POR VALOR a operação externa independente (706): não confirma pela associação antiga; a exposição não é deduplicada", async () => {
    const o = await paidOrder("hist-706");
    const id = randomUUID();
    await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: 4_000, status: "processing", mode: "gateway", reason: "adjustment",
      idempotencyKey: `h-${id}`, reviewReason: "legacy_value_association", legacyProviderRefundId: "706", lastReconcileCode: "found_in_process" } });
    fake.panel(o.ext, 4_000, "approved", "706");
    expect(await reconcileRefund(id, { trigger: "manual", actor: admin })).toMatchObject({ status: "processing", code: "identity_unproven" });
    expect((await row(id)).status).toBe("processing");
    await expect(refundBy(o.orderId, 2_001)).rejects.toThrow(/máximo permitido \(20,00\)/);         // 100 − 40 local − 40 externo
  });
});

// ============================================================================================================== 5
describe("5 — legado overcommitted com saldo restante", () => {
  it("pago 100, ativo 70, failed ambíguo 60 (não reservado): novo 20 bloqueado no gateway E no manual, mesmo sem a operação antiga na listagem", async () => {
    const o = await paidOrder("over");
    await crashedRefund(o, 7_000, { effectsAppliedAt: new Date() });
    await db.payment.update({ where: { id: o.paymentId }, data: { status: "partially_refunded" } });
    await db.paymentRefund.create({ data: { paymentId: o.paymentId, orderId: o.orderId, amountCents: 6_000, status: "failed", mode: "gateway", reason: "adjustment",
      idempotencyKey: `ov-${k()}`, legacyStatus: "failed", reviewReason: "legacy_ambiguous_failed_overcommitted", failureCode: "http_400" } });
    await expect(refundBy(o.orderId, 2_000)).rejects.toThrow(/estorno antigo sem prova/);
    expect(fake.posts).toBe(0);
    fake.configured = false;                                                                        // caminho MANUAL
    await expect(refundBy(o.orderId, 2_000)).rejects.toThrow(/estorno antigo sem prova/);
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(2);
  });
});

// ============================================================================================================== 6
describe("6 — estado externo desconhecido entra no teto", () => {
  it.each([["status AUSENTE", {}], ["status DESCONHECIDO", { status: "algo_novo" }]])("adapter REAL: estorno externo de R$ 40 com %s ⇒ R$ 100 recusado; máximo R$ 60", async (_l, st) => {
    const o = await paidOrder(`ext-${Object.keys(st).length}`);
    const f = (async (url: string, init: RequestInit) => {
      if (init.method === "POST") return new Response(JSON.stringify({ id: 9_901, amount: JSON.parse(String(init.body)).amount, status: "approved" }), { status: 201 });
      if (url.endsWith("/refunds")) return new Response(JSON.stringify([{ id: 9_900, amount: 40, ...st }]), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;
    Pay.setGatewayForTests(Object.assign(new MercadoPagoGateway("APP_USR-teste", "segredo", f, 80), { id: "teste" }));
    await expect(refundBy(o.orderId, 10_000)).rejects.toThrow(/máximo permitido \(60,00\)/);
  });
});

// ============================================================================================================== 7
describe("7 — correlação do cancelamento", () => {
  it("orderId A + afterSalesRequestId de cancelamento APROVADO de B: recusado antes de qualquer POST; B intacto (pagamento, pedido, estoque, solicitação, hold)", async () => {
    const A = await paidOrder("corr-a"); const B = await paidOrder("corr-b");
    const reqB = await db.afterSalesRequest.create({ data: { orderId: B.orderId, customerId: B.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    const salesB = await movements(B.orderId, "sale");
    for (const reason of ["cancellation", "adjustment"]) await expect(requestRefund(admin, { orderId: A.orderId, reason, afterSalesRequestId: reqB.id, idempotencyKey: k() })).rejects.toThrow(/Solicitação/);
    const reqA = await db.afterSalesRequest.create({ data: { orderId: A.orderId, customerId: A.customerId, type: "cancel", status: "open", reason: "changed_mind" } });
    await expect(requestRefund(admin, { orderId: A.orderId, reason: "cancellation", afterSalesRequestId: reqA.id, idempotencyKey: k() })).rejects.toThrow(/APROVADA/);
    expect(fake.posts).toBe(0);
    expect(await db.paymentRefund.count({ where: { orderId: { in: [A.orderId, B.orderId] } } })).toBe(0);
    expect(await payment(B.paymentId)).toMatchObject({ status: "approved" });
    expect(await order(B.orderId)).toMatchObject({ status: "paid" });
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: reqB.id } })).toMatchObject({ status: "approved" });
    expect(await movements(B.orderId, "sale")).toBe(salesB);
    await expect(registerShipment(admin, B.orderId, { provider: "Transportadora", serviceName: "Envio" })).rejects.toThrow();   // hold de B continua
  });

  it("registro EXISTENTE inválido (estorno total de A apontando para a solicitação de B): a conclusão revalida e não toca B", async () => {
    const A = await paidOrder("corr-old-a"); const B = await paidOrder("corr-old-b");
    const reqB = await db.afterSalesRequest.create({ data: { orderId: B.orderId, customerId: B.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    await crashedRefund(A, 10_000, { reason: "cancellation", afterSalesRequestId: reqB.id });
    await parkOthers([A.paymentId]);
    await reconcilePendingRefunds();
    expect(await order(A.orderId)).toMatchObject({ status: "refunded" });
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: reqB.id } })).toMatchObject({ status: "approved" });
    expect(await payment(B.paymentId)).toMatchObject({ status: "approved" });
    expect(await order(B.orderId)).toMatchObject({ status: "paid" });
    expect(await movements(B.orderId, "cancellation")).toBe(0);
  });
});

// ============================================================================================================== 8
describe("8 — cancelamento com parte EXTERNA + parte LOCAL", () => {
  it("pago 100; painel 40; cancelamento cria local 60; webhook prova `refunded` ⇒ solicitação completed, efeitos únicos, nenhum POST extra; retry converge", async () => {
    const o = await paidOrder("comp");
    const sales = await movements(o.orderId, "sale");
    fake.panel(o.ext, 4_000);
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: o.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    const key = k();
    const out = await executeCancellation(admin, { requestId: req.id, idempotencyKey: key }, SEM_REAUT);
    expect(out).toMatchObject({ kind: "refund", refund: { status: "succeeded", amountCents: 6_000 } });
    expect(fake.posts).toBe(1);
    // R-38 (3ª revisão): os R$ 40 do painel foram gravados como evidência (por id) na consulta do próprio cancelamento ⇒ saída
    // confirmada = 100 ⇒ a solicitação conclui JÁ, sem esperar o webhook (que continua idempotente)
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "completed" });
    o.charge.status = "refunded";
    await webhook(o.ext); await webhook(o.ext);
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "completed" });
    expect(await executeCancellation(admin, { requestId: req.id, idempotencyKey: key }, SEM_REAUT)).toMatchObject({ kind: "already_done" });
    expect(fake.posts).toBe(1);
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.auditLog.count({ where: { action: "after_sales.status.completed", entityId: req.id } })).toBe(1);
  });

  it("não encerra cedo: estorno local ainda DESCONHECIDO + webhook `refunded` ⇒ solicitação continua aprovada; o retry também não a encerra", async () => {
    const o = await paidOrder("comp-early");
    fake.panel(o.ext, 4_000);
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: o.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    fake.refundModes = ["exec_timeout"];
    const key = k();
    expect(await executeCancellation(admin, { requestId: req.id, idempotencyKey: key }, SEM_REAUT)).toMatchObject({ refund: { status: "unknown" } });
    o.charge.status = "refunded"; await webhook(o.ext);
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "approved" });
    await executeCancellation(admin, { requestId: req.id, idempotencyKey: key }, SEM_REAUT);
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "approved" });
    expect(fake.posts).toBe(1);
  });
});

// ============================================================================================================== 9
describe("9 — projeções do cliente pelo pagamento que liquidou", () => {
  it("pedido liquidado por A (Pix) + cobrança adicional B (boleto) MAIS RECENTE e devolvida: cliente vê A na página do pedido e na Minha Conta", async () => {
    const o = await paidOrder("proj");
    const add = await additionalApproved(o.orderId, o.orderNumber, later(5), "boleto");
    await Pay.applyPaymentStatus(add.id, "refunded", { source: "webhook" });
    expect(await Pay.getPublicPaymentState(o.orderId)).toMatchObject({ method: "pix", status: "approved" });
    const d = await getCustomerOrderDetail(o.customerId, String(o.orderNumber));
    expect(d!.payment).toMatchObject({ label: "Pago", method: "PIX" });
    expect(d!.paymentAmountCents).toBe(10_000);
  });
  it("aguardando pagamento: a tentativa MAIS RECENTE é a que serve ao cliente", async () => {
    const o = await newOrder("proj-wait");
    await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "cancelled", amountCents: 10_000, creationStatus: "created", createdAt: ago(10) } });
    await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "boleto", status: "pending", amountCents: 10_000, creationStatus: "created" } });
    expect(await Pay.getPublicPaymentState(o.orderId)).toMatchObject({ method: "boleto", status: "pending" });
  });
  it("legado sem identidade e dois aprovados: nenhum pagamento é escolhido por data (projeção neutra)", async () => {
    const o = await paidOrder("proj-legado");
    await db.order.update({ where: { id: o.orderId }, data: { settledPaymentId: null } });
    await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "boleto", status: "approved", amountCents: 10_000, creationStatus: "failed", createdAt: later(5) } });
    expect(await Pay.getPublicPaymentState(o.orderId)).toBeNull();
    const d = await getCustomerOrderDetail(o.customerId, String(o.orderNumber));
    expect(d!.payment.method).toBeNull();
    expect(d!.paymentAmountCents).toBeNull();
  });
});
