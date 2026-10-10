/**
 * R-38 — 5ª REVISÃO do PR #8 (sobre 4988802). Banco `_test`, serviços reais, gateway simulado (nada sai da máquina). Quedas
 * simuladas por TRIGGER temporário (o passo seguinte falha de verdade dentro da própria transação); pausas por BARREIRA
 * determinística no serviço (sem sleeps). O dado HISTÓRICO + upgrade real fica em `r38-review5-upgrade.test.ts`.
 *   1. quarentena em execução: estornado SEM prova não estorna pedido, não conclui cancelamento, não devolve estoque;
 *   3. obrigação sob concorrência (refunded → chargeback, reabertura) e classificação conclusão/descarte/retenção;
 *   4. correlação externa recusada também nos observadores (webhook/consulta e conciliação).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { nextGatewayId } from "./helpers/fake-mp";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import { completeApprovedCancellations, observeProviderRefunds, paymentExposure, reconcilePendingRefunds, reconcileRefund, refundAttentionCounts, refundSummary,
  requestRefund } from "@/modules/payments/refunds.service";
import { changeOrderStatus, REFUND_FULFILLMENT_BLOCK } from "@/modules/orders/orders.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";

let fake: RefundMP;
const later = (min: number) => new Date(Date.now() + min * 60_000);
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const payment = (id: string) => db.payment.findUniqueOrThrow({ where: { id } });
const reservationIds = async (orderId: string) => (await db.stockReservation.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id);
const movements = async (orderId: string, type: "sale" | "cancellation") => db.inventoryMovement.count({ where: { type, referenceId: { in: await reservationIds(orderId) } } });
const ob = async (paymentId: string) => (await db.$queryRaw<{ due: boolean; v: string; hold: string | null }[]>`SELECT refund_effects_due_at IS NOT NULL AS due,
  refund_effects_version::text AS v, refund_effects_hold AS hold FROM payments WHERE id = ${paymentId}::uuid`)[0];
async function paidOrder(tag: string) {
  const email = `${tag}.${randomUUID().slice(0, 6)}@exemplo.com`; const cid = await customer(email);
  const o = await orderFor(cid, email, "awaiting_payment");
  fake.statusOnCreate = "approved";
  const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
  const p = await payment(r.paymentId);
  expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: p.id });
  fake.paidOf.set(p.externalId!, p.amountCents);
  return { ...o, customerId: cid, paymentId: p.id, ext: p.externalId!, amount: p.amountCents };
}
const parkOthers = async (keep: string[]) => {
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: { in: ["processing", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365) } });
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: "succeeded", effectsAppliedAt: null }, data: { effectsAppliedAt: new Date() } });
  await db.providerRefundObservation.deleteMany({ where: { paymentId: { notIn: keep } } });
  await db.$executeRaw`UPDATE payments SET refund_effects_due_at = NULL, refund_effects_hold = NULL WHERE NOT (id::text = ANY(${keep}))`;
};
async function crashOn(name: string, when: string, run: () => Promise<unknown>) {
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'queda simulada (${name})'; END $$`);
  await db.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE UPDATE ON orders FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION ${name}()`);
  try { await expect(run()).rejects.toThrow(/queda simulada/); }
  finally { await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON orders`); await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}()`); }   // "reinício"
}
/** Status terminal CONFIRMADO por consulta ao gateway (6ª revisão: só isso — ou saída confirmada — é prova). */
const confirmed = (externalId: string, status: "refunded" | "chargeback", amountCents: number) =>
  ({ source: "webhook" as const, confirmation: { externalId, status, amountCents, via: "webhook_query" as const } });
const toRefunded = (orderId: string) => `NEW.status = 'refunded' AND OLD.status <> 'refunded' AND NEW.id = '${orderId}'`;
/** Pausa o PRÓXIMO trabalhador que ler a obrigação; os seguintes passam direto. */
function pauseNextEffectsWorker() {
  let reached!: () => void; const hit = new Promise<void>((r) => { reached = r; });
  let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
  let used = false;
  Pay.setRefundEffectsBarrierForTests(async () => { if (used) return; used = true; reached(); await gate; });
  return { hit, release };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new RefundMP(); Pay.setGatewayForTests(fake); Pay.setRefundEffectsBarrierForTests(null); });
afterAll(async () => { Pay.setGatewayForTests(null); Pay.setRefundEffectsBarrierForTests(null); await truncateAll(); await db.$disconnect(); });

// ============================================================================================================== 3
describe("3 — confirmação da obrigação sob concorrência", () => {
  it("trabalhador lê refunded/v1 e pausa; outro fluxo confirma CHARGEBACK e cai antes dos efeitos; o trabalhador antigo retoma: NÃO apaga a obrigação atual; após reinício o job converge (1×)", async () => {
    const o = await paidOrder("cc-chg");
    const sales = await movements(o.orderId, "sale");
    await crashOn("r38t5_a", toRefunded(o.orderId), () => Pay.applyPaymentStatus(o.paymentId, "refunded", confirmed(o.ext, "refunded", o.amount)));
    const v1 = (await ob(o.paymentId)).v;
    expect(await ob(o.paymentId)).toMatchObject({ due: true, hold: null });
    const w = pauseNextEffectsWorker();
    const worker = Pay.completePaymentRefundEffects(o.paymentId, "job");
    await w.hit;                                                                                     // leu refunded/v1
    await crashOn("r38t5_b", toRefunded(o.orderId), () => Pay.applyPaymentStatus(o.paymentId, "chargeback", confirmed(o.ext, "chargeback", o.amount)));
    expect(await payment(o.paymentId)).toMatchObject({ status: "chargeback" });
    w.release();
    const stale = await worker;
    // FINANCEIRO primeiro: a obrigação atual (chargeback) segue pendente; pedido/estoque intactos até o job
    expect((await ob(o.paymentId)).due).toBe(true);
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    // classificação/versão
    expect(stale).toMatchObject({ outcome: "held", reason: "status_changed", done: false });
    expect(await ob(o.paymentId)).toMatchObject({ due: true, hold: null });
    expect(Number((await ob(o.paymentId)).v)).toBeGreaterThan(Number(v1));                         // obrigação NOVA (versão)
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));                                                         // reinício + job
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await ob(o.paymentId)).toMatchObject({ due: false, hold: null });
    await reconcilePendingRefunds(later(3));
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.auditLog.count({ where: { action: "order.status.refunded", entityId: o.orderId } })).toBe(1);
    expect(fake.posts).toBe(0);
  });

  it("obrigação REABERTA enquanto um trabalhador antigo cumpria os efeitos: ele não a confirma (versão); o job a encerra depois, sem repetir estoque nem auditoria", async () => {
    const o = await paidOrder("cc-reopen");
    const sales = await movements(o.orderId, "sale");
    await crashOn("r38t5_c", toRefunded(o.orderId), () => Pay.applyPaymentStatus(o.paymentId, "refunded", confirmed(o.ext, "refunded", o.amount)));
    const w = pauseNextEffectsWorker();
    const worker = Pay.completePaymentRefundEffects(o.paymentId, "job");
    await w.hit;
    await db.$executeRaw`UPDATE payments SET refund_effects_version = refund_effects_version + 1, refund_effects_due_at = now() WHERE id = ${o.paymentId}::uuid`;   // reabertura (reparo)
    w.release();
    expect(await worker).toMatchObject({ outcome: "done", done: false });                           // efeitos feitos, obrigação NÃO confirmada por ele
    expect(await ob(o.paymentId)).toMatchObject({ due: true });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));
    expect(await ob(o.paymentId)).toMatchObject({ due: false });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.auditLog.count({ where: { action: "order.status.refunded", entityId: o.orderId } })).toBe(1);
  });

  it("DESCARTE legítimo: cobrança ADICIONAL (`order_already_paid`) estornada — encerra a obrigação e a exceção; o pedido do pagamento que liquidou não muda", async () => {
    const o = await paidOrder("cc-adic");
    const extra = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "approved", amountCents: o.amount, externalId: nextGatewayId(), creationStatus: "failed" } });
    await db.paymentTransaction.create({ data: { paymentId: extra.id, kind: "webhook", statusBefore: "pending", statusAfter: "approved" } });
    await db.paymentException.create({ data: { orderId: o.orderId, paymentId: extra.id, kind: "unmatched_provider_payment", detail: { reason: "order_already_paid", externalId: extra.externalId } } });
    await Pay.applyPaymentStatus(extra.id, "refunded", confirmed(extra.externalId!, "refunded", o.amount));
    expect(await ob(extra.id)).toMatchObject({ due: false, hold: null });
    expect(await db.auditLog.count({ where: { action: "payment.refund_effects_discarded", entityId: extra.id, after: { path: ["reason"], equals: "additional_charge" } } })).toBe(1);
    expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: o.paymentId });
    expect(await db.paymentException.count({ where: { paymentId: extra.id, status: "open" } })).toBe(0);
  });

  it("PENDÊNCIA por identidade ambígua (legado: dois aprovados, nenhum gravado como o que liquidou): obrigação RETIDA e visível, pedido intacto", async () => {
    const o = await paidOrder("cc-amb");
    await db.order.update({ where: { id: o.orderId }, data: { settledPaymentId: null } });
    const b = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "approved", amountCents: o.amount, externalId: nextGatewayId(), creationStatus: "failed" } });
    await db.paymentTransaction.create({ data: { paymentId: b.id, kind: "webhook", statusBefore: "pending", statusAfter: "approved" } });
    await Pay.applyPaymentStatus(b.id, "refunded", confirmed(b.externalId!, "refunded", o.amount));
    expect((await ob(b.id)).due).toBe(true);                                                          // pendência NÃO descartada
    expect(await ob(b.id)).toMatchObject({ due: true, hold: "ambiguous_identity" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect((await refundAttentionCounts()).paymentEffectsHeld.ambiguous_identity).toBeGreaterThanOrEqual(1);
    await Pay.completePaymentRefundEffects(b.id, "job");
    expect(await db.auditLog.count({ where: { action: "payment.refund_effects_held", entityId: b.id } })).toBe(1);   // sem auditoria repetida
  });
});

// ============================================================================================================== 1 (execução)
describe("1 — quarentena em execução: estornado SEM prova não aplica efeitos (revisão, reserva e bloqueio mantidos)", () => {
  it("legado 50 sem id + mesma operação observada como aprovada 50 + status 'refunded' do agregado antigo: retido; cancelamento NÃO concluído; com prova do total, converge", async () => {
    const o = await paidOrder("q-run");
    const sales = await movements(o.orderId, "sale");
    const half = Math.floor(o.amount / 2);
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: o.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
    const id = randomUUID();
    await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: half, status: "succeeded", mode: "gateway", reason: "cancellation",
      afterSalesRequestId: req.id, idempotencyKey: `q-${id}`, completedAt: new Date(), effectsAppliedAt: new Date() } });
    await db.providerRefundObservation.create({ data: { paymentId: o.paymentId, providerRefundId: `QX-${id.slice(0, 6)}`, amountCents: half, status: "approved", source: "test_fixture" } });
    // o que o agregado ANTERIOR gravava (dupla contagem): estornado por inteiro pelo caminho de estorno
    await db.$executeRaw`UPDATE payments SET status = 'refunded' WHERE id = ${o.paymentId}::uuid`;
    await db.paymentTransaction.create({ data: { paymentId: o.paymentId, kind: "refund", statusBefore: "partially_refunded", statusAfter: "refunded" } });
    expect(await completeApprovedCancellations(o.orderId)).toBe(0);                                  // retry do cancelamento: não conclui sem prova
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });                        // não regride
    expect(await ob(o.paymentId)).toMatchObject({ due: true, hold: "unproven_refund" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "approved" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect((await paymentExposure(db, o.paymentId)).exposure).toBe(2 * half);                       // reserva mantida
    expect((await refundSummary(o.orderId))!.availableCents).toBe(0);
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
    expect((await refundAttentionCounts()).paymentEffectsHeld.unproven_refund).toBe(1);
    // controle positivo: o gateway passa a listar OUTRO estorno aprovado cobrindo o total ⇒ prova suficiente ⇒ converge
    await db.providerRefundObservation.create({ data: { paymentId: o.paymentId, providerRefundId: `QY-${id.slice(0, 6)}`, amountCents: o.amount - half, status: "approved", source: "test_fixture" } });
    await reconcilePendingRefunds(later(3));
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "completed" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await ob(o.paymentId)).toMatchObject({ due: false, hold: null });
    expect(fake.posts).toBe(0);
  });
});

// ============================================================================================================== 4 (observadores)
describe("4 — correlação externa recusada nos observadores (troca do id externo = escritor direto/reparo)", () => {
  it("webhook/consulta (`observeProviderRefunds`): id externo trocado durante a consulta — nada atribuído, estado intacto", async () => {
    const o = await paidOrder("corr-obs");
    fake.panel(o.ext, o.amount);
    const list = fake.listRefunds.bind(fake);
    fake.listRefunds = async (ext) => { const r = await list(ext); await db.payment.update({ where: { id: o.paymentId }, data: { externalId: nextGatewayId() } }); return r; };
    const r = await observeProviderRefunds(o.paymentId, "webhook");
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId } })).toBe(0);   // nada atribuído (financeiro)
    expect(r).toMatchObject({ observed: 0, correlation: "rejected" });
    expect(await payment(o.paymentId)).toMatchObject({ status: "approved" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
  });
  it("conciliação (`reconcileRefund`): id externo trocado durante a consulta — continua reservado, nada atribuído nem decidido", async () => {
    const o = await paidOrder("corr-rec");
    fake.refundModes = ["exec_timeout"];
    const out = await requestRefund(admin, { orderId: o.orderId, reason: "adjustment", amountCents: 4_000, idempotencyKey: randomUUID() });
    expect(out.status).toBe("unknown");
    fake.panel(o.ext, 1_000);                                                                        // estorno NOVO na lista (id inédito)
    const list = fake.listRefunds.bind(fake);
    fake.listRefunds = async (ext) => { const x = await list(ext); await db.payment.update({ where: { id: o.paymentId }, data: { externalId: nextGatewayId() } }); return x; };
    const obsBefore = await db.providerRefundObservation.count({ where: { paymentId: o.paymentId } });
    const rec = await reconcileRefund(out.refundId, { trigger: "manual", actor: admin });
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId } })).toBe(obsBefore);   // nada atribuído (financeiro)
    expect(rec).toMatchObject({ status: "unknown", code: "query_correlation_changed", changed: false });
    expect(await db.paymentRefund.findUniqueOrThrow({ where: { id: out.refundId } })).toMatchObject({ status: "unknown" });
    expect(fake.posts).toBe(1);
  });
});
