/**
 * R-38 — 6ª REVISÃO do PR #8 (sobre 75e1dc1): prova NOVA em pagamento JÁ terminal. Banco `_test`, serviços reais, gateway
 * simulado (nada sai da máquina); pausas por barreira determinística; quedas por trigger temporário.
 *   1. histórico `refunded` sem prova (pedido pago, obrigação retida) + CONSULTA real que confirma o mesmo `refunded`: a prova
 *      é persistida (sem mudança de status) e os efeitos convergem;
 *   2. exceção aberta: a verificação recebe a lista aprovada suficiente (nada persistido antes) ⇒ entra pelo caminho comum de
 *      evidência e resolve; cobrança ADICIONAL não muda pedido/estoque legítimos;
 *   3. controles negativos: status só local, resposta divergente, consulta que falha e prova insuficiente mantêm a quarentena;
 *   4. replay e concorrência: prova/auditoria/estoque não duplicam; trabalhador antigo não encerra versão nova (chargeback).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { nextGatewayId } from "./helpers/fake-mp";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import { reconcilePendingRefunds, refundAttentionCounts } from "@/modules/payments/refunds.service";
import { verifyExceptionAtGateway } from "@/modules/payments/payment-exceptions.service";
import { changeOrderStatus, REFUND_FULFILLMENT_BLOCK } from "@/modules/orders/orders.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";

let fake: RefundMP;
const later = (min: number) => new Date(Date.now() + min * 60_000);
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const payment = (id: string) => db.payment.findUniqueOrThrow({ where: { id } });
const reservationIds = async (orderId: string) => (await db.stockReservation.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id);
const movements = async (orderId: string, type: "sale" | "cancellation") => db.inventoryMovement.count({ where: { type, referenceId: { in: await reservationIds(orderId) } } });
const ob = async (paymentId: string) => (await db.$queryRaw<{ due: boolean; v: number; hold: string | null; proven: boolean }[]>`SELECT refund_effects_due_at IS NOT NULL AS due,
  refund_effects_version AS v, refund_effects_hold AS hold, payment_refund_effects_proven(id) AS proven FROM payments WHERE id = ${paymentId}::uuid`)[0];
const confirmations = (paymentId: string) => db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM payment_provider_confirmations WHERE payment_id = ${paymentId}::uuid`.then((r) => r[0].n);
const audits = (action: string, entityId: string) => db.auditLog.count({ where: { action, entityId } });
const webhook = (externalId: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id: externalId } }), { "data.id": externalId });
const charge = (ext: string) => fake.charges.find((c) => c.externalId === ext)!;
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
/** Estado HISTÓRICO: o agregado anterior gravou `refunded` (caminho de estorno) sem prova; o job reteve a obrigação. */
async function heldWithoutProof(paymentId: string) {
  await db.$executeRaw`UPDATE payments SET status = 'refunded' WHERE id = ${paymentId}::uuid`;
  await db.paymentTransaction.create({ data: { paymentId, kind: "refund", statusBefore: "approved", statusAfter: "refunded" } });
  await parkOthers([paymentId]);
  await reconcilePendingRefunds(later(2));
  expect(await ob(paymentId)).toMatchObject({ due: true, hold: "unproven_refund", proven: false });
}
const parkOthers = async (keep: string[]) => {
  await db.paymentRefund.updateMany({ where: { paymentId: { notIn: keep }, status: { in: ["processing", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365) } });
  await db.providerRefundObservation.deleteMany({ where: { paymentId: { notIn: keep } } });
  await db.$executeRaw`UPDATE payments SET refund_effects_due_at = NULL, refund_effects_hold = NULL WHERE NOT (id::text = ANY(${keep}))`;
};
async function expectQuarantine(o: { orderId: string; paymentId: string }) {
  expect(await ob(o.paymentId)).toMatchObject({ due: true, hold: "unproven_refund", proven: false });
  expect(await order(o.orderId)).toMatchObject({ status: "paid" });
  expect(await movements(o.orderId, "cancellation")).toBe(0);
  expect(await payment(o.paymentId)).toMatchObject({ status: "refunded" });                        // nunca regride
  expect((await db.$queryRaw<{ b: string | null }[]>`SELECT order_refund_fulfillment_block(${o.orderId}::uuid) AS b`)[0].b).toBe("payment_refunded");
  const open = await db.paymentException.count({ where: { orderId: o.orderId, status: "open", kind: "paid_without_stock" } });
  // com exceção de estoque aberta, a recusa vem primeiro por ela; sem, pela barreira de estorno — nunca passa
  await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(open ? /estoque/i : REFUND_FULFILLMENT_BLOCK);
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new RefundMP(); Pay.setGatewayForTests(fake); Pay.setRefundEffectsBarrierForTests(null); });
afterAll(async () => { Pay.setGatewayForTests(null); Pay.setRefundEffectsBarrierForTests(null); await truncateAll(); await db.$disconnect(); });

// ============================================================================================================== 1
describe("1 — histórico `refunded` SEM prova + consulta REAL que confirma o MESMO `refunded`", () => {
  it("webhook → consulta ao gateway confirma `refunded` (mesma cobrança, mesmo valor): prova persistida sem mudança de status; pedido/estoque convergem 1×; replay não duplica", async () => {
    const o = await paidOrder("p1-hook");
    const sales = await movements(o.orderId, "sale");
    await heldWithoutProof(o.paymentId);
    const tx0 = await db.paymentTransaction.count({ where: { paymentId: o.paymentId } });
    charge(o.ext).status = "refunded";
    await webhook(o.ext);
    // efeito FINANCEIRO primeiro (pedido/estoque/obrigação), depois a prova gravada
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await ob(o.paymentId)).toMatchObject({ due: false, hold: null, proven: true });
    expect(await db.paymentTransaction.count({ where: { paymentId: o.paymentId } })).toBe(tx0);   // status NÃO mudou (sem transação nova)
    expect(await confirmations(o.paymentId)).toBe(1);
    for (let i = 0; i < 3; i++) await webhook(o.ext);                                               // replay
    await Promise.all([webhook(o.ext), webhook(o.ext), reconcilePendingRefunds(later(3))]);        // replay concorrente + job
    expect(await confirmations(o.paymentId)).toBe(1);
    expect(await audits("payment.provider_confirmation.recorded", o.paymentId)).toBe(1);
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await audits("order.status.refunded", o.orderId)).toBe(1);
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(0);              // nenhum estorno local criado
    expect(fake.posts).toBe(0);
  });
});

// ============================================================================================================== 2
describe("2 — verificação de exceção com lista aprovada SUFICIENTE (nada persistido antes)", () => {
  it("pagamento liquidante `refunded` sem prova com exceção aberta: a lista entra pelo caminho comum (por id), a exceção resolve e os efeitos convergem; nenhum estorno local, nenhum POST", async () => {
    const o = await paidOrder("p2-own");
    const sales = await movements(o.orderId, "sale");
    await heldWithoutProof(o.paymentId);
    const ex = await db.paymentException.create({ data: { orderId: o.orderId, paymentId: o.paymentId, kind: "paid_without_stock", detail: { items: [] } } });
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId } })).toBe(0);
    charge(o.ext).status = "refunded";
    const panel = fake.panel(o.ext, o.amount);
    expect(await verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: true, code: "refund_confirmed" });
    expect((await db.providerRefundObservation.findMany({ where: { paymentId: o.paymentId } })).map((x) => [x.providerRefundId, x.amountCents, x.status])).toEqual([[panel.providerRefundId, o.amount, "approved"]]);
    expect(await ob(o.paymentId)).toMatchObject({ due: false, hold: null, proven: true });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(0);
    expect(fake.posts).toBe(0);
    expect(await verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: false, already: true });   // repetir: nada novo
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
  });

  it("cobrança ADICIONAL (`order_already_paid`) `refunded` sem prova: a verificação resolve a exceção dela e descarta a obrigação; pedido e estoque do pagamento liquidante intactos", async () => {
    const o = await paidOrder("p2-adic");
    const sales = await movements(o.orderId, "sale");
    const ext = nextGatewayId();
    const extra = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "approved", amountCents: o.amount, externalId: ext, creationStatus: "failed" } });
    await db.paymentTransaction.create({ data: { paymentId: extra.id, kind: "webhook", statusBefore: "pending", statusAfter: "approved" } });
    const ex = await db.paymentException.create({ data: { orderId: o.orderId, paymentId: extra.id, kind: "unmatched_provider_payment", detail: { reason: "order_already_paid", externalId: ext } } });
    await heldWithoutProof(extra.id);
    fake.charges.push({ externalId: ext, key: `k-${ext}`, ref: `ref-${ext}`, amountCents: o.amount, method: "pix", status: "refunded" });
    fake.panel(ext, o.amount);
    expect(await verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: true, code: "refund_confirmed" });
    expect(await ob(extra.id)).toMatchObject({ due: false, hold: null, proven: true });
    expect(await audits("payment.refund_effects_discarded", extra.id)).toBe(1);
    expect(await order(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: o.paymentId });
    expect(await movements(o.orderId, "sale")).toBe(sales);
    expect(await movements(o.orderId, "cancellation")).toBe(0);
    expect(fake.posts).toBe(0);
  });
});

// ============================================================================================================== 3
describe("3 — controles negativos: a quarentena continua", () => {
  it("status só LOCAL / origem nominal: `applyPaymentStatus(refunded, source webhook)` sem consulta não é prova", async () => {
    const o = await paidOrder("n-local");
    await heldWithoutProof(o.paymentId);
    await Pay.applyPaymentStatus(o.paymentId, "refunded", { source: "webhook", raw: { fixture: "corpo de webhook" } });
    await Pay.applyPaymentStatus(o.paymentId, "refunded", { source: "poll" });
    expect(await confirmations(o.paymentId)).toBe(0);
    await expectQuarantine(o);
  });

  it("resposta DIVERGENTE: valor diferente, outra cobrança ou status não terminal ⇒ nada gravado", async () => {
    const o = await paidOrder("n-div");
    await heldWithoutProof(o.paymentId);
    charge(o.ext).status = "refunded"; charge(o.ext).amountCents = o.amount + 1;                    // o gateway informa outro valor
    await webhook(o.ext);
    expect(await Pay.applyPaymentStatus(o.paymentId, "refunded", { source: "poll", confirmation: { externalId: nextGatewayId(), status: "refunded", amountCents: o.amount, via: "poll_query" } }))
      .toMatchObject({ confirmation: "other_charge" });
    charge(o.ext).status = "approved"; charge(o.ext).amountCents = o.amount;                       // estorno parcial no MP mantém "approved"
    await webhook(o.ext);
    expect(await confirmations(o.paymentId)).toBe(0);
    await expectQuarantine(o);
  });

  it("consulta que FALHA (cobrança desconhecida no gateway) e prova INSUFICIENTE (lista aprovada parcial): exceção aberta, quarentena mantida", async () => {
    const o = await paidOrder("n-fail");
    await heldWithoutProof(o.paymentId);
    const ex = await db.paymentException.create({ data: { orderId: o.orderId, paymentId: o.paymentId, kind: "paid_without_stock", detail: { items: [] } } });
    const real = fake.charges.splice(fake.charges.indexOf(charge(o.ext)), 1)[0];
    await expect(verifyExceptionAtGateway(admin, ex.id)).rejects.toThrow();                        // falha: propaga, nada muda
    expect(await confirmations(o.paymentId)).toBe(0);
    fake.charges.push({ ...real, status: "refunded" });
    fake.panel(o.ext, Math.floor(o.amount / 2));                                                     // só metade aprovada
    expect(await verifyExceptionAtGateway(admin, ex.id)).toMatchObject({ resolved: false, code: "refund_amount_unconfirmed" });
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId } })).toBe(1); // evidência por id gravada (parcial)
    expect(await confirmations(o.paymentId)).toBe(0);
    expect(await db.paymentException.findUniqueOrThrow({ where: { id: ex.id } })).toMatchObject({ status: "open" });
    await expectQuarantine(o);
    expect((await refundAttentionCounts()).paymentEffectsHeld.unproven_refund).toBeGreaterThanOrEqual(1);
  });
});

// ============================================================================================================== 4
describe("4 — concorrência: trabalhador antigo × confirmação real × chargeback novo", () => {
  it("trabalhador lê a obrigação retida (v1, sem prova) e pausa; a consulta real prova e conclui; um CHARGEBACK confirmado abre v2 e cai antes dos efeitos; o antigo retoma sem encerrar nem reter v2; o job converge 1×", async () => {
    const o = await paidOrder("c-old");
    const sales = await movements(o.orderId, "sale");
    await heldWithoutProof(o.paymentId);
    const v1 = (await ob(o.paymentId)).v;
    let reached!: () => void; const hit = new Promise<void>((r) => { reached = r; });
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let used = false;
    Pay.setRefundEffectsBarrierForTests(async () => { if (used) return; used = true; reached(); await gate; });
    const worker = Pay.completePaymentRefundEffects(o.paymentId, "job");
    await hit;                                                                                       // leu: refunded / v1 / sem prova
    charge(o.ext).status = "refunded";
    await webhook(o.ext);                                                                           // prova real ⇒ efeitos ⇒ v1 encerrada
    expect(await ob(o.paymentId)).toMatchObject({ due: false, proven: true });
    expect(await order(o.orderId)).toMatchObject({ status: "refunded" });
    // contestação confirmada pela consulta: obrigação NOVA (v2); o processo cai ANTES de encerrá-la (queda simulada no próprio
    // encerramento — o pedido já estava estornado, os efeitos de pedido/estoque não mudam)
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r38t6_crash() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'queda simulada (r38t6)'; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER r38t6_crash BEFORE UPDATE ON payments FOR EACH ROW WHEN (NEW.id = '${o.paymentId}' AND OLD.refund_effects_due_at IS NOT NULL AND NEW.refund_effects_due_at IS NULL) EXECUTE FUNCTION r38t6_crash()`);
    try {
      charge(o.ext).status = "chargeback";
      await expect(webhook(o.ext)).rejects.toThrow(/queda simulada/);
    } finally { await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS r38t6_crash ON payments`); await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS r38t6_crash()`); }
    expect(await payment(o.paymentId)).toMatchObject({ status: "chargeback" });
    expect(await ob(o.paymentId)).toMatchObject({ due: true, proven: true });
    const now = await ob(o.paymentId);
    expect(now.v).toBeGreaterThan(v1);
    release();
    expect(await worker).toMatchObject({ outcome: "held", done: false });                          // leu v1 "sem prova" — não toca v2
    expect(await ob(o.paymentId)).toMatchObject({ v: now.v, hold: now.hold });
    expect(await audits("payment.refund_effects_held", o.paymentId)).toBe(1);                       // só a retenção original (v1)
    await parkOthers([o.paymentId]);
    await reconcilePendingRefunds(later(3));
    await reconcilePendingRefunds(later(4));
    expect(await ob(o.paymentId)).toMatchObject({ due: false, hold: null, proven: true });
    expect(await movements(o.orderId, "cancellation")).toBe(sales);
    expect(await audits("order.status.refunded", o.orderId)).toBe(1);
    expect(await confirmations(o.paymentId)).toBe(2);                                               // refunded + chargeback, uma vez cada
  });
});
