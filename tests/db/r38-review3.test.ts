/**
 * R-38 — 3ª REVISÃO do PR #8 (sobre b39a997). Banco `_test`, serviços reais, gateway simulado (nada sai da máquina);
 * corridas por BARREIRA determinística (espera o bloqueio real em `pg_locks`, sem sleeps arbitrários).
 *   1. estorno total = parte EXTERNA + parte LOCAL: teto, estado do pagamento e barreira de cumprimento pela mesma evidência;
 *   2. id de proveniência não comprovada (marcador antigo sobrescrito) não confirma, não libera e não elimina exposição;
 *   3. mesmo id com valor divergente: reserva pelo maior e bloqueio de novas operações; histórico preservado;
 *   A. hipótese de deadlock attachProviderPayment × applyPaymentStatus (ordem de lock).
 * (item 4 — componente; item 5 e hipótese B — banco descartável com roles/conexões próprias: arquivos separados)
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { nextGatewayId } from "./helpers/fake-mp";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import { reconcilePendingRefunds, reconcileRefund, reconcileRefundsForPayment, refundSummary, requestRefund } from "@/modules/payments/refunds.service";
import { changeOrderStatus, registerShipment, REFUND_FULFILLMENT_BLOCK } from "@/modules/orders/orders.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
/** 2ª revisão do #69 (N-5): a reautenticação antes do estorno é obrigatória no serviço; nos testes de serviço ela não pede código. */
const SEM_REAUT = { beforeRefund: async () => {} };

let fake: RefundMP;
const k = () => randomUUID();
const ago = (min: number) => new Date(Date.now() - min * 60_000);
const later = (min: number) => new Date(Date.now() + min * 60_000);
const newOrder = async (tag: string) => { const email = `${tag}.${randomUUID().slice(0, 6)}@exemplo.com`; const id = await customer(email); return { ...(await orderFor(id, email, "awaiting_payment")), customerId: id }; };
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const payment = (id: string) => db.payment.findUniqueOrThrow({ where: { id } });
const row = (id: string) => db.paymentRefund.findUniqueOrThrow({ where: { id } });
const reservationIds = async (orderId: string) => (await db.stockReservation.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id);
const movements = async (orderId: string, type: "sale" | "cancellation") => db.inventoryMovement.count({ where: { type, referenceId: { in: await reservationIds(orderId) } } });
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
const parkOthers = async (keep: string[]) => {
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: { in: ["processing", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365) } });
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: "succeeded", effectsAppliedAt: null }, data: { effectsAppliedAt: new Date() } });
  // pagamentos de OUTROS testes com evidência externa pendente de convergência não entram no lote do job
  await db.providerRefundObservation.deleteMany({ where: { paymentId: { notIn: keep } } });
};
/** Evidência já gravada (como a consulta do pedido de estorno/webhook grava) — por id, nunca por valor. */
const observed = (paymentId: string, providerRefundId: string, amountCents: number, status = "approved") =>
  db.providerRefundObservation.create({ data: { paymentId, providerRefundId, amountCents, status, source: "test_fixture" } });
async function expectFulfillmentBlocked(orderId: string) {
  await expect(changeOrderStatus(admin, orderId, "preparing")).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
  await expect(registerShipment(admin, orderId, { provider: "Transportadora", serviceName: "Envio" })).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
  await expect(registerShipment(admin, orderId, { provider: "Transportadora", serviceName: "Envio", trackingCode: `BR${orderId.slice(0, 6)}`, markShipped: true })).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
  await expect(db.order.update({ where: { id: orderId }, data: { status: "preparing" } })).rejects.toThrow(/expedição bloqueada/);
  await expect(db.shipment.create({ data: { orderId, provider: "x", serviceName: "y", status: "posted", trackingCode: `SQL${orderId.slice(0, 6)}`, postedAt: new Date() } })).rejects.toThrow(/expedição bloqueada/);
  expect(await db.shipment.count({ where: { orderId } })).toBe(0);
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new RefundMP(); Pay.setGatewayForTests(fake); Pay.setWebhookBarrierForTests(null); });
afterAll(async () => { Pay.setGatewayForTests(null); Pay.setWebhookBarrierForTests(null); await truncateAll(); await db.$disconnect(); });

// ============================================================================================================== 1
describe("1 — estorno TOTAL = R$ 60 no painel + R$ 40 pelo sistema (sem webhook de estorno total)", () => {
  it("o teto vira EVIDÊNCIA persistente; o ajuste de R$ 40 conclui e o pagamento fica ESTORNADO por inteiro; pedido estornado, estoque volta 1×, nada a expedir", async () => {
    const o = await paidOrder("tot-normal");
    const sales = await movements(o.orderId, "sale");
    fake.panel(o.ext, 6_000);
    await expect(refundBy(o.orderId, 4_001)).rejects.toThrow(/máximo permitido \(40,00\)/);
    expect((await refundBy(o.orderId, 4_000)).status).toBe("succeeded");
    const ev = await db.providerRefundObservation.findMany({ where: { paymentId: o.paymentId } });  // a consulta do pedido de estorno: o painel, por id
    expect(ev.map((x) => [x.providerRefundId, x.amountCents, x.status])).toEqual([[fake.ledger.get(o.ext)![0].providerRefundId, 6_000, "approved"]]);
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(1);                // nenhum estorno local inventado
    expect(fake.posts).toBe(1);
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow();
    await expect(registerShipment(admin, o.orderId, { provider: "Transportadora", serviceName: "Envio" })).rejects.toThrow();
  });

  it("estado deixado pelo b39a997 (pagamento PARCIAL, pedido PAGO, efeitos 'cumpridos') + evidência gravada: barreira bloqueia (serviço, SQL direto); o JOB converge pedido, cancelamento e estoque sem POST nem auditoria duplicada", async () => {
    const o = await paidOrder("tot-legado");
    const sales = await movements(o.orderId, "sale");
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: o.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    const id = randomUUID(); const pid = nextGatewayId();
    await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: 4_000, status: "succeeded", mode: "gateway", reason: "cancellation",
      afterSalesRequestId: req.id, idempotencyKey: `l-${id}`, providerRefundId: pid, providerRefundIdSource: "post_response", completedAt: ago(10), effectsAppliedAt: ago(9) } });
    await db.payment.update({ where: { id: o.paymentId }, data: { status: "partially_refunded" } });
    await db.auditLog.create({ data: { actorType: "system", action: "payment.refunded", entityType: "payment", entityId: o.paymentId, after: { refundId: id } } });
    await observed(o.paymentId, pid, 4_000);
    await observed(o.paymentId, nextGatewayId(), 6_000);                                          // o painel (evidência por id)
    await parkOthers([o.paymentId]);
    await db.afterSalesRequest.update({ where: { id: req.id }, data: { status: "approved" } });
    await expectFulfillmentBlocked(o.orderId);                                                       // reinício: nada em memória, só o banco
    const out = await reconcilePendingRefunds();
    expect(out).toBeTruthy();
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "completed" });
    await reconcilePendingRefunds();
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.auditLog.count({ where: { action: "payment.refunded", entityId: o.paymentId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "after_sales.status.completed", entityId: req.id } })).toBe(1);
    expect(fake.posts).toBe(0);
  });

  it("queda depois do `succeeded` local (efeitos pendentes) com a parte externa já em evidência: bloqueado até o reparo; o reparo estorna o pedido por inteiro", async () => {
    const o = await paidOrder("tot-queda");
    const id = randomUUID(); const pid = nextGatewayId();
    await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: 4_000, status: "succeeded", mode: "gateway", reason: "adjustment",
      idempotencyKey: `q-${id}`, providerRefundId: pid, providerRefundIdSource: "post_response", completedAt: ago(5) } });
    await observed(o.paymentId, nextGatewayId(), 6_000);
    await parkOthers([o.paymentId]);
    await expectFulfillmentBlocked(o.orderId);
    await reconcilePendingRefunds();
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(fake.posts).toBe(0);
  });

  it("confirmação posterior pelo WEBHOOK (pagamento ainda 'approved' no gateway): a consulta grava a evidência e converge; mercadoria JÁ expedida não volta ao estoque", async () => {
    const o = await paidOrder("tot-exp");
    await changeOrderStatus(admin, o.orderId, "preparing");
    await registerShipment(admin, o.orderId, { provider: "Transportadora", serviceName: "Envio", trackingCode: "BREXP1", markShipped: true });
    expect((await refundBy(o.orderId, 4_000)).status).toBe("succeeded");                           // sem nada no painel: parcial
    expect(await payment(o.paymentId)).toMatchObject({ status: "partially_refunded" });
    fake.panel(o.ext, 6_000);                                                                        // depois, R$ 60 no painel
    await reconcileRefundsForPayment(o.paymentId);                                                   // aviso do gateway (payment.updated)
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect(await db.auditLog.count({ where: { action: "order.refunded.stock_not_restored", entityId: o.orderId } })).toBe(1);
    expect(fake.posts).toBe(1);
  });

  it("parte externa ainda EM PROCESSAMENTO: não estorna o pedido (estado conservador), mas a exposição total já bloqueia a expedição", async () => {
    const o = await paidOrder("tot-proc");
    fake.panel(o.ext, 6_000, "in_process");
    expect((await refundBy(o.orderId, 4_000)).status).toBe("succeeded");
    expect(await payment(o.paymentId)).toMatchObject({ status: "partially_refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    await expectFulfillmentBlocked(o.orderId);
  });
});

// ============================================================================================================== 2
describe("2 — id sem proveniência comprovada (marcador antigo sobrescrito) depois do upgrade", () => {
  it.each(["query_http_503", "not_listed_by_id", "amount_mismatch"])("processing com id antigo 808 e código atual `%s`: não confirma, não libera e não elimina a exposição externa", async (code) => {
    const o = await paidOrder(`prov-${code}`);
    const id = randomUUID();
    // estado POSTERIOR à 20261012 para uma linha cujo id veio da conciliação antiga: rebaixado a evidência (ver r38-legacy-rollback)
    await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: 4_000, status: "processing", mode: "gateway", reason: "adjustment",
      idempotencyKey: `p-${id}`, legacyProviderRefundId: "808", reviewReason: "legacy_value_association", lastReconcileCode: code } });
    fake.panel(o.ext, 4_000, "approved", "808");
    expect(await reconcileRefund(id, { trigger: "manual", actor: admin })).toMatchObject({ status: "processing", code: "identity_unproven" });
    expect(await row(id)).toMatchObject({ status: "processing", providerRefundId: null, legacyProviderRefundId: "808" });
    expect((await refundSummary(o.orderId))!.availableCents).toBe(2_000);                           // 100 − 40 local − 40 externo
    await expect(refundBy(o.orderId, 2_001)).rejects.toThrow(/máximo permitido \(20,00\)/);
    expect(await payment(o.paymentId)).toMatchObject({ status: "approved" });                       // 808 não conta como saída confirmada
  });
  it("o banco recusa id de estorno no ledger sem proveniência comprovada (invariante durável)", async () => {
    const o = await paidOrder("prov-check");
    await expect(db.paymentRefund.create({ data: { paymentId: o.paymentId, orderId: o.orderId, amountCents: 1_000, status: "processing", mode: "gateway", reason: "adjustment",
      idempotencyKey: `c-${k()}`, providerRefundId: "909" } })).rejects.toThrow(/payment_refunds_provider_id_proven/);
  });
});

// ============================================================================================================== 3
describe("3 — mesmo id com valor DIVERGENTE (pedido R$ 40, gateway informa R$ 80)", () => {
  it.each([["approved_double", "unknown"], ["in_process_double", "processing"], ["unrecognized_double", "unknown"]] as const)("resposta `%s`: solicitado e informado guardados separados; exposição = R$ 80; R$ 21 e R$ 60 recusados", async (mode, status) => {
    const o = await paidOrder(`div-${mode}`);
    fake.refundModes = [mode];
    const r = await refundBy(o.orderId, 4_000);
    expect(r.status).toBe(status);
    expect(await row(r.refundId)).toMatchObject({ amountCents: 4_000, providerAmountCents: 8_000, reviewReason: "provider_amount_divergence", providerRefundIdSource: "post_response" });
    expect((await refundSummary(o.orderId))!.availableCents).toBeLessThanOrEqual(2_000);
    for (const cents of [2_100, 6_000]) await expect(refundBy(o.orderId, cents)).rejects.toThrow(/Nenhum estorno novo/);
    expect(fake.posts).toBe(1);
  });
  it("divergência descoberta SÓ pela consulta (aceito R$ 40 com id; depois o mesmo id aparece com R$ 80): registrada, reservada pelo maior, novas operações bloqueadas", async () => {
    const o = await paidOrder("div-consulta");
    fake.refundModes = ["in_process"];
    const r = await refundBy(o.orderId, 4_000);
    expect(r.status).toBe("processing");
    fake.ledger.get(o.ext)![0].amountCents = 8_000;
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin })).toMatchObject({ status: "processing", code: "amount_mismatch" });
    expect(await row(r.refundId)).toMatchObject({ amountCents: 4_000, providerAmountCents: 8_000, reviewReason: "provider_amount_divergence" });
    expect(await db.auditLog.count({ where: { action: "refund.provider_amount_divergence", after: { path: ["refundId"], equals: r.refundId } } })).toBe(1);
    expect((await refundSummary(o.orderId))!.availableCents).toBe(2_000);
    await expect(refundBy(o.orderId, 2_100)).rejects.toThrow(/Nenhum estorno novo/);
    await expect(refundBy(o.orderId, 1_000)).rejects.toThrow(/Nenhum estorno novo/);
    expect(fake.posts).toBe(1);
  });
});

// ============================================================================================================== A
describe("A — hipótese: deadlock attachProviderPayment × applyPaymentStatus (mesmo pagamento)", () => {
  it("anexo de cobrança ADICIONAL pausado com os locks; aprovação concorrente trava o pedido e espera o pagamento; ao retomar, nenhum deadlock — os dois concluem", async () => {
    const o = await paidOrder("dl");
    const B = nextGatewayId();
    let reached!: () => void; const hit = new Promise<void>((r) => { reached = r; });
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let used = false;
    Pay.setWebhookBarrierForTests(async (stage) => { if (used || stage !== "attach_locked") return; used = true; reached(); await gate; });
    const t1 = Pay.attachProviderPayment(o.paymentId, { externalId: B, status: "approved", amountCents: 10_000, externalReference: o.charge.ref }, "webhook");
    await hit;
    const t2 = Pay.applyPaymentStatus(o.paymentId, "approved", { source: "webhook" });
    for (let i = 0; i < 200; i++) {                                                                 // espera o bloqueio REAL de t2
      const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`;
      if (n > 0) break;
      await new Promise((r) => setTimeout(r, 15));
    }
    release();
    const [r1, r2] = await Promise.allSettled([t1, t2]);
    const errs = [r1, r2].filter((x) => x.status === "rejected").map((x) => String((x as PromiseRejectedResult).reason));
    expect(errs, errs.join("\n")).toEqual([]);
    expect((await db.paymentException.findMany({ where: { orderId: o.orderId } })).map((e) => (e.detail as { externalId: string }).externalId)).toEqual([B]);
    expect(await payment(o.paymentId)).toMatchObject({ externalId: o.ext, status: "approved" });
  });
});

// ============================================================================================================== não regressão
describe("não regressão — cancelamento por composição continua convergindo pela evidência", () => {
  it("painel R$ 40 + cancelamento local R$ 60: o próprio estorno local conclui a solicitação (saída confirmada = 100), sem webhook", async () => {
    const o = await paidOrder("comp3");
    fake.panel(o.ext, 4_000);
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: o.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    expect(await executeCancellation(admin, { requestId: req.id, idempotencyKey: k() }, SEM_REAUT)).toMatchObject({ refund: { status: "succeeded", amountCents: 6_000 } });
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "completed" });
    expect(fake.posts).toBe(1);
  });
});
