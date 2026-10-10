/**
 * R-38 — 4ª REVISÃO do PR #8 (sobre 1cea344). Banco `_test`, serviços reais, gateway simulado (nada sai da máquina). Quedas
 * simuladas por TRIGGER temporário no próprio banco (a transação do passo seguinte falha de verdade; o "reinício" é remover o
 * trigger — nada fica em memória, só o banco). Sem sleeps arbitrários.
 *   1. evidência da consulta do pedido de estorno sobrevive à RECUSA da solicitação (teto, divergência, pagamento que mudou);
 *   2. saída CONFIRMADA não soma estorno sem id comprovado + estorno observado que pode ser a mesma operação; valor maior
 *      informado (inconclusivo) eleva a reserva, não o dinheiro confirmado;
 *   3. obrigação DURÁVEL dos efeitos do pagamento estornado só pelo gateway (queda antes do pedido / antes do estoque);
 *   4. o job de convergência avança além do primeiro lote; falha recuperável visível e sem monopolizar;
 *   5. instrumento de pagamento encerrado (estornado antes da aprovação local) nunca sai do servidor para o cliente.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { nextGatewayId } from "./helpers/fake-mp";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import { convergePaymentsFromEvidence, observeProviderRefunds, paymentExposure, reconcilePendingRefunds, reconcileRefundsForPayment, refundAttentionCounts, refundSummary,
  requestRefund } from "@/modules/payments/refunds.service";
import { changeOrderStatus, registerShipment, REFUND_FULFILLMENT_BLOCK } from "@/modules/orders/orders.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";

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
const webhook = (externalId: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id: externalId } }), { "data.id": externalId });
async function paidOrder(tag: string) {
  const o = await newOrder(tag);
  fake.statusOnCreate = "approved";
  const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
  const p = await payment(r.paymentId);
  expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: p.id });
  fake.paidOf.set(p.externalId!, p.amountCents);
  return { ...o, paymentId: p.id, ext: p.externalId! };
}
/** Isola o lote dos jobs: evidência/obrigação de OUTROS testes não entra (cada teste prova o próprio pagamento). */
const parkOthers = async (keep: string[]) => {
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: { in: ["processing", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365) } });
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: "succeeded", effectsAppliedAt: null }, data: { effectsAppliedAt: new Date() } });
  await db.providerRefundObservation.deleteMany({ where: { paymentId: { notIn: keep } } });
  await db.$executeRaw`UPDATE payments SET refund_effects_due_at = NULL WHERE NOT (id::text = ANY(${keep}))`;
};
async function expectFulfillmentBlocked(orderId: string) {
  await expect(changeOrderStatus(admin, orderId, "preparing")).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
  await expect(registerShipment(admin, orderId, { provider: "Transportadora", serviceName: "Envio" })).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
  await expect(db.order.update({ where: { id: orderId }, data: { status: "preparing" } })).rejects.toThrow(/expedição bloqueada/);
  await expect(db.shipment.create({ data: { orderId, provider: "x", serviceName: "y", status: "posted", trackingCode: `SQL${orderId.slice(0, 6)}`, postedAt: new Date() } })).rejects.toThrow(/expedição bloqueada/);
  expect(await db.shipment.count({ where: { orderId } })).toBe(0);
}
/** Queda simulada: o passo seguinte falha DENTRO da transação dele (o anterior já foi confirmado). */
async function crashOn(name: string, table: "orders" | "inventory_movements", when: string, run: () => Promise<unknown>) {
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'queda simulada (${name})'; END $$`);
  await db.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE ${table === "orders" ? "UPDATE" : "INSERT"} ON ${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION ${name}()`);
  try { await expect(run()).rejects.toThrow(/queda simulada/); }
  finally { await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON ${table}`); await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${name}()`); }   // "reinício"
}
const due = async (paymentId: string) => (await db.$queryRaw<{ d: Date | null }[]>`SELECT refund_effects_due_at AS d FROM payments WHERE id = ${paymentId}::uuid`)[0].d;

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new RefundMP(); Pay.setGatewayForTests(fake); Pay.setWebhookBarrierForTests(null); });
afterAll(async () => { Pay.setGatewayForTests(null); Pay.setWebhookBarrierForTests(null); await truncateAll(); await db.$disconnect(); });

// ============================================================================================================== 1
describe("1 — a evidência consultada NÃO desaparece quando a solicitação é recusada", () => {
  it("pago 100 + externo APROVADO 100, nova solicitação de 40 recusada: evidência gravada; pagamento/pedido estornados, estoque 1×, expedição recusada — inclusive depois do job; zero POST", async () => {
    const o = await paidOrder("ev-100");
    const sales = await movements(o.orderId, "sale");
    fake.panel(o.ext, 10_000);
    await expect(refundBy(o.orderId, 4_000)).rejects.toThrow(/Não há (valor disponível|pagamento aprovado)/);
    expect((await db.providerRefundObservation.findMany({ where: { paymentId: o.paymentId } })).map((x) => [x.amountCents, x.status])).toEqual([[10_000, "approved"]]);
    expect(await paymentExposure(db, o.paymentId)).toEqual({ exposure: 10_000, out: 10_000 });
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));                                                        // reinício + job
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow();
    await expect(db.order.update({ where: { id: o.orderId }, data: { status: "preparing" } })).rejects.toThrow();
    expect(await db.shipment.count({ where: { orderId: o.orderId } })).toBe(0);
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(0);              // nenhum estorno local inventado
    expect(fake.posts).toBe(0);
  });

  it("pago 100 + externo EM PROCESSAMENTO 100, solicitação recusada: a exposição persiste e a barreira bloqueia antes e depois do job (estado conservador, sem estornar o pedido)", async () => {
    const o = await paidOrder("ev-proc");
    fake.panel(o.ext, 10_000, "in_process");
    await expect(refundBy(o.orderId, 4_000)).rejects.toThrow(/Não há valor disponível/);
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId, status: "in_process" } })).toBe(1);
    await expectFulfillmentBlocked(o.orderId);
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));
    await expectFulfillmentBlocked(o.orderId);
    expect(await payment(o.paymentId)).toMatchObject({ status: "approved" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    expect((await refundSummary(o.orderId))!.availableCents).toBe(0);
    expect(fake.posts).toBe(0);
  });

  it("local 40 concluído + externo 60, nova solicitação de 10 recusada: evidência gravada; pagamento estornado por inteiro e pedido estornado sem POST novo", async () => {
    const o = await paidOrder("ev-40-60");
    const sales = await movements(o.orderId, "sale");
    expect((await refundBy(o.orderId, 4_000)).status).toBe("succeeded");
    fake.panel(o.ext, 6_000);
    await expect(refundBy(o.orderId, 1_000)).rejects.toThrow(/Não há (valor disponível|pagamento aprovado)/);
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId, amountCents: 6_000, status: "approved" } })).toBe(1);
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(fake.posts).toBe(1);
  });

  it("divergência de valor descoberta DURANTE a solicitação recusada: revisão, valor informado e auditoria persistem; a próxima é recusada pelo bloqueio; reserva pelo maior", async () => {
    const o = await paidOrder("ev-div");
    fake.refundModes = ["in_process"];
    const r = await refundBy(o.orderId, 4_000);
    expect(r.status).toBe("processing");
    fake.ledger.get(o.ext)![0].amountCents = 8_000;                                                  // o gateway passa a informar 80 para o MESMO id
    await expect(refundBy(o.orderId, 1_000)).rejects.toThrow(/valor diferente do solicitado/);
    expect(await row(r.refundId)).toMatchObject({ amountCents: 4_000, providerAmountCents: 8_000, reviewReason: "provider_amount_divergence" });
    expect(await db.auditLog.count({ where: { action: "refund.provider_amount_divergence", after: { path: ["refundId"], equals: r.refundId } } })).toBe(1);
    await expect(refundBy(o.orderId, 1_000)).rejects.toThrow(/Nenhum estorno novo/);
    expect(await db.auditLog.count({ where: { action: "refund.provider_amount_divergence", after: { path: ["refundId"], equals: r.refundId } } })).toBe(1);
    expect((await paymentExposure(db, o.paymentId)).exposure).toBe(8_000);
    expect(fake.posts).toBe(1);
  });

  it("correlação consulta ↔ pagamento: o pagamento-alvo muda DURANTE a consulta — a evidência fica no pagamento CONSULTADO, nunca no outro; a solicitação é recusada", async () => {
    const o = await paidOrder("ev-corr");
    fake.panel(o.ext, 3_000);
    const other = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "approved", amountCents: 10_000, externalId: nextGatewayId(), creationStatus: "failed" } });   // (uma tentativa viva por pedido)
    const list = fake.listRefunds.bind(fake);
    fake.listRefunds = async (ext) => { const r = await list(ext); await db.order.update({ where: { id: o.orderId }, data: { settledPaymentId: other.id } }); return r; };
    await expect(refundBy(o.orderId, 1_000)).rejects.toThrow(/pagamento deste pedido mudou/);
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId, amountCents: 3_000 } })).toBe(1);
    expect(await db.providerRefundObservation.count({ where: { paymentId: other.id } })).toBe(0);
    expect(fake.posts).toBe(0);
  });

  // (5ª revisão) troca do id externo de um pagamento aprovado só acontece por ESCRITOR DIRETO/reparo — não é corrida HTTP normal
  it("correlação: o id externo do pagamento consultado muda antes da gravação (escritor direto/reparo) — operação RECUSADA: nada gravado, nada reservado, zero POST", async () => {
    const o = await paidOrder("ev-ext");
    fake.panel(o.ext, 3_000);
    const list = fake.listRefunds.bind(fake);
    fake.listRefunds = async (ext) => { const r = await list(ext); await db.payment.update({ where: { id: o.paymentId }, data: { externalId: nextGatewayId() } }); return r; };
    await expect(refundBy(o.orderId, 1_000)).rejects.toThrow(/identificação deste pagamento no Mercado Pago mudou/);
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId } })).toBe(0);
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(0);
    expect(fake.posts).toBe(0);
  });
});

// ============================================================================================================== 2
describe("2 — exposição conservadora NÃO é saída confirmada", () => {
  for (const mode of ["gateway", "manual"] as const) {
    it(`pago 100, estorno ${mode} histórico concluído de 50 SEM id + a mesma operação aparece como id X aprovado 50: pagamento PARCIAL; pedido, cancelamento e estoque intactos; exposição 100 bloqueia`, async () => {
      const o = await paidOrder(`out-${mode}`);
      const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: o.customerId, type: "cancel", status: "approved", reason: "changed_mind" } });
      const id = randomUUID();
      await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: 5_000, status: "succeeded", mode, reason: "cancellation",
        afterSalesRequestId: req.id, idempotencyKey: `h-${id}`, completedAt: ago(60), effectsAppliedAt: ago(59) } });
      await db.payment.update({ where: { id: o.paymentId }, data: { status: "partially_refunded" } });
      fake.panel(o.ext, 5_000, "approved", `X${id.slice(0, 8)}`);
      await reconcileRefundsForPayment(o.paymentId);                                                  // aviso do gateway: grava X e tenta convergir
      expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId, status: "approved" } })).toBe(1);
      expect(await paymentExposure(db, o.paymentId)).toEqual({ exposure: 10_000, out: 5_000 });
      await parkOthers([o.paymentId]);
      await reconcilePendingRefunds(later(2));
      expect(await payment(o.paymentId)).toMatchObject({ status: "partially_refunded" });
      expect(await order(o.orderId)).toMatchObject({ status: "paid" });
      expect(await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).toMatchObject({ status: "approved" });
      expect(await movements(o.orderId, "cancellation")).toBe(0);
      expect((await refundSummary(o.orderId))!.availableCents).toBe(0);
      await expectFulfillmentBlocked(o.orderId);
      expect(fake.posts).toBe(0);
    });
  }

  it("valor MAIOR informado para o mesmo id (inconclusivo): eleva a reserva (100), não o dinheiro confirmado (40) — pagamento parcial, pedido pago, expedição bloqueada", async () => {
    const o = await paidOrder("out-maior");
    expect((await refundBy(o.orderId, 4_000)).status).toBe("succeeded");
    fake.ledger.get(o.ext)![0].amountCents = 10_000;
    await reconcileRefundsForPayment(o.paymentId);
    const r = await db.paymentRefund.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(r).toMatchObject({ amountCents: 4_000, providerAmountCents: 10_000, reviewReason: "provider_amount_divergence" });
    expect(await paymentExposure(db, o.paymentId)).toEqual({ exposure: 10_000, out: 4_000 });
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));
    expect(await payment(o.paymentId)).toMatchObject({ status: "partially_refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    await expectFulfillmentBlocked(o.orderId);
  });

  it("não regressão: estorno local com id COMPROVADO 40 + painel 60 = estornado por inteiro (operações distintas por identidade)", async () => {
    const o = await paidOrder("out-prov");
    expect((await refundBy(o.orderId, 4_000)).status).toBe("succeeded");
    fake.panel(o.ext, 6_000);
    await reconcileRefundsForPayment(o.paymentId);
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
  });
});

// ============================================================================================================== 3
describe("3 — recuperação DURÁVEL dos efeitos de um estorno total só no gateway (sem ledger)", () => {
  it("queda DEPOIS do commit de Payment.refunded e ANTES do pedido: só o job completa pedido e estoque (1×), sem POST e sem auditoria duplicada", async () => {
    const o = await paidOrder("dur-pedido");
    const sales = await movements(o.orderId, "sale");
    fake.panel(o.ext, 10_000);
    await crashOn("r38t_crash_order", "orders", `NEW.status = 'refunded' AND OLD.status <> 'refunded' AND NEW.id = '${o.orderId}'`, () => observeProviderRefunds(o.paymentId, "webhook"));
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    expect(await due(o.paymentId)).not.toBeNull();                                                  // obrigação gravada pelo banco
    await expectFulfillmentBlocked(o.orderId);
    await parkOthers([o.paymentId]);
    expect((await refundAttentionCounts(later(2))).paymentEffectsPending).toBe(1);
    await reconcilePendingRefunds(later(2));
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await due(o.paymentId)).toBeNull();
    await reconcilePendingRefunds(later(3));
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.auditLog.count({ where: { action: "order.status.refunded", entityId: o.orderId } })).toBe(1);
    expect(fake.posts).toBe(0);
  });

  it("queda DEPOIS da transição do pedido e ANTES do estoque: só o job devolve o estoque (1×)", async () => {
    const o = await paidOrder("dur-estoque");
    const sales = await movements(o.orderId, "sale");
    fake.panel(o.ext, 10_000);
    await crashOn("r38t_crash_stock", "inventory_movements", `NEW.type = 'cancellation'`, () => observeProviderRefunds(o.paymentId, "webhook"));
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect(await due(o.paymentId)).not.toBeNull();
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await due(o.paymentId)).toBeNull();
    await reconcilePendingRefunds(later(3));
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.auditLog.count({ where: { action: "order.status.refunded", entityId: o.orderId } })).toBe(1);
    expect(fake.posts).toBe(0);
  });

  it("mercadoria JÁ expedida + queda antes do pedido: o job estorna o pedido e NÃO devolve nada ao estoque", async () => {
    const o = await paidOrder("dur-exp");
    await changeOrderStatus(admin, o.orderId, "preparing");
    await registerShipment(admin, o.orderId, { provider: "Transportadora", serviceName: "Envio", trackingCode: "BRDUR1", markShipped: true });
    fake.panel(o.ext, 10_000);
    await crashOn("r38t_crash_ship", "orders", `NEW.status = 'refunded' AND OLD.status <> 'refunded' AND NEW.id = '${o.orderId}'`, () => observeProviderRefunds(o.paymentId, "webhook"));
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect(await db.auditLog.count({ where: { action: "order.refunded.stock_not_restored", entityId: o.orderId } })).toBe(1);
    await reconcilePendingRefunds(later(3));
    expect(await db.auditLog.count({ where: { action: "order.refunded.stock_not_restored", entityId: o.orderId } })).toBe(1);
  });

  // (5ª revisão) status escrito direto SEM prova (nem saída confirmada, nem aviso do gateway) fica RETIDO; com a prova, converge
  it("escritor DIRETO (SQL) que estorna o pagamento deixa a obrigação; sem prova ela fica RETIDA (pedido/estoque intactos, bloqueio mantido); quando a prova chega, o job converge", async () => {
    const o = await paidOrder("dur-sql");
    const sales = await movements(o.orderId, "sale");
    await db.$executeRaw`UPDATE payments SET status = 'refunded' WHERE id = ${o.paymentId}::uuid`;
    expect(await due(o.paymentId)).not.toBeNull();
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(2));
    expect(await order(o.orderId)).toMatchObject({ status: "paid" });
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect(await due(o.paymentId)).not.toBeNull();
    expect(await payment(o.paymentId)).toMatchObject({ status: "refunded", refundEffectsHold: "unproven_refund" });
    await expectFulfillmentBlocked(o.orderId);
    await db.providerRefundObservation.create({ data: { paymentId: o.paymentId, providerRefundId: `sql-${o.paymentId.slice(0, 8)}`, amountCents: 10_000, status: "approved", source: "test_fixture" } });
    await reconcilePendingRefunds(later(3));
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await due(o.paymentId)).toBeNull();
  });
});

// ============================================================================================================== 4
describe("4 — o job de convergência avança além do primeiro lote", () => {
  // ids ESCOLHIDOS: os já aplicados vêm antes na ordem por id (o critério antigo os reelegia sempre)
  const pid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  async function payWithEvidence(n: number, status: "approved" | "partially_refunded") {
    const o = await newOrder(`cv${n}`);
    await db.payment.create({ data: { id: pid(n), orderId: o.orderId, gateway: "teste", method: "pix", status, amountCents: 10_000, externalId: nextGatewayId() } });
    await db.order.update({ where: { id: o.orderId }, data: { status: "paid", settledPaymentId: pid(n) } });
    await db.providerRefundObservation.create({ data: { paymentId: pid(n), providerRefundId: `cv-${n}`, amountCents: 3_000, status: "approved", source: "test_fixture" } });
    return pid(n);
  }
  it("2 já aplicados (parciais) antes de 2 pendentes, lote = 1: cada rodada converge um pendente; o trabalho feito não monopoliza", async () => {
    await parkOthers([]);
    const done = [await payWithEvidence(1, "partially_refunded"), await payWithEvidence(2, "partially_refunded")];
    const pending = [await payWithEvidence(3, "approved"), await payWithEvidence(4, "approved")];
    expect((await convergePaymentsFromEvidence(1)).converged).toBe(1);
    expect((await convergePaymentsFromEvidence(1)).converged).toBe(1);
    for (const id of [...done, ...pending]) expect(await payment(id)).toMatchObject({ status: "partially_refunded" });
    expect((await refundAttentionCounts()).convergePending).toBe(0);
    expect((await convergePaymentsFromEvidence(1)).converged).toBe(0);
  });
  it("falha recuperável no primeiro: fica visível (erros + contagem) e vai para o fim da fila; o seguinte converge; resolvida a falha, converge também", async () => {
    await parkOthers([]);
    const bad = await payWithEvidence(5, "approved"); const ok = await payWithEvidence(6, "approved");
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r38t_fail_pay() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha recuperável simulada'; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER r38t_fail_pay BEFORE UPDATE OF status ON payments FOR EACH ROW WHEN (NEW.id = '${bad}' AND NEW.status IS DISTINCT FROM OLD.status) EXECUTE FUNCTION r38t_fail_pay()`);
    try {
      expect(await convergePaymentsFromEvidence(1)).toMatchObject({ converged: 0, errors: 1 });
      expect(await convergePaymentsFromEvidence(1)).toMatchObject({ converged: 1, errors: 0 });
      expect(await payment(ok)).toMatchObject({ status: "partially_refunded" });
      expect(await payment(bad)).toMatchObject({ status: "approved" });
      expect((await refundAttentionCounts()).convergePending).toBe(1);
    } finally { await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS r38t_fail_pay ON payments`); await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS r38t_fail_pay()`); }
    expect(await convergePaymentsFromEvidence(1)).toMatchObject({ converged: 1, errors: 0 });
    expect(await payment(bad)).toMatchObject({ status: "partially_refunded" });
    expect((await refundAttentionCounts()).convergePending).toBe(0);
  });
});

// ============================================================================================================== 5
describe("5 — instrumento ENCERRADO não sai do servidor para o cliente", () => {
  for (const method of ["pix", "boleto"] as const) {
    it(`${method}: estorno chega ANTES da aprovação local (pedido aguardando): sem QR/boleto na projeção; nova tentativa legítima mostra o NOVO instrumento`, async () => {
      const o = await newOrder(`instr-${method}`);
      fake.statusOnCreate = "pending";
      const r = await Pay.payOrder({ orderId: o.orderId, method });
      if (method === "boleto") await db.payment.update({ where: { id: r.paymentId }, data: { pixQrCode: null, boletoUrl: "https://exemplo.invalid/boleto-antigo", boletoBarcode: "23790000000000000" } });
      const before = await Pay.getPublicPaymentState(o.orderId);
      expect(method === "pix" ? before!.pixQrCode : before!.boletoUrl).toBeTruthy();                 // pagável: instrumento mostrado
      const p = await payment(r.paymentId);
      fake.charges.find((c) => c.externalId === p.externalId)!.status = "refunded";
      await webhook(p.externalId!);
      expect(await payment(r.paymentId)).toMatchObject({ status: "refunded" });
      expect(await order(o.orderId)).toMatchObject({ status: "awaiting_payment" });
      const after = await Pay.getPublicPaymentState(o.orderId);
      expect(after).toMatchObject({ status: "refunded", pixQrCode: null, pixQrBase64: null, boletoUrl: null, boletoBarcode: null });
      expect(await due(r.paymentId)).toBeNull();                                                     // evento fora de ordem: nada a convergir no pedido
      const again = await Pay.payOrder({ orderId: o.orderId, method: "pix" });                      // a tentativa estornada não é viva
      expect(again.paymentId).not.toBe(r.paymentId);
      expect((await Pay.getPublicPaymentState(o.orderId))!.pixQrCode).toMatch(/^QR-/);
    });
  }
});
