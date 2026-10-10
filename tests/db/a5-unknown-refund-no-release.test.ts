/**
 * A-5 (revisão do PR #9) — estorno `unknown` EXECUTADO no gateway, com a resposta do POST perdida e AINDA OCULTO na listagem,
 * nunca libera saldo por tempo, ausência na lista ou declaração do operador. Banco `_test`, Mercado Pago SIMULADO (`RefundMP`).
 * Antes da correção (`b9a8cf9`), `closeUnknownRefund` transformava a linha em `failed` depois de 60 min + consulta sem estorno de
 * mesmo valor + justificativa — e a exposição caía, abrindo espaço para um 2º estorno do mesmo dinheiro. Agora a análise humana
 * só fica na auditoria (`refund.unknown_review_noted`): a linha continua `unknown`, reservada e conciliável.
 * Vale para a cobrança DIRETA com o Checkout Pro desligado e para a cobrança do Checkout Pro (linhas antigas, canal "infinity").
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as Refunds from "@/modules/payments/refunds.service";

const A = { id: "", email: "a5.unknown@exemplo.com" };
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };
const PROVA = { justification: "Conferido no painel do Mercado Pago: este estorno não aparece na lista do pagamento.", externalEvidence: "Painel MP 10/10 09:15, conferido por Ana" };
const later = (min: number) => new Date(Date.now() + min * 60_000);
let mp: RefundMP; let fake: FakeCheckoutPro;
let extSeq = 8_550_000_000;
const row = (id: string) => db.paymentRefund.findUniqueOrThrow({ where: { id } });
const exposure = (paymentId: string) => Refunds.paymentExposure(db, paymentId).then((x) => x.exposure);

/** POST executado no gateway, resposta perdida (→ `unknown` sem id) e o estorno OCULTO na listagem (indexação atrasada). */
async function executedAndHidden(ext: string, orderId: string, paymentId: string, cents: number) {
  mp.refundModes = ["exec_timeout"];
  const r = await Refunds.requestRefund(admin, { orderId, paymentId, reason: "adjustment", amountCents: cents, idempotencyKey: `a5x-${paymentId}` });
  expect(r.status).toBe("unknown");
  const stored = mp.ledger.get(ext)!.at(-1)!;
  stored.hidden = true;
  expect(mp.moneyOut(ext)).toBe(cents);                                                   // o dinheiro SAIU no gateway
  expect(await mp.listRefunds(ext)).toEqual([]);                                          // ...mas a listagem não o mostra
  return { refundId: r.refundId, stored };
}

/** A análise do operador: justificativa + prova válidas, bem depois dos 60 min. Nunca libera nada. */
async function operatorReview(refundId: string, paymentId: string, reserved: number) {
  const pick = (r: Awaited<ReturnType<typeof row>>) => ({ status: r.status, failureCode: r.failureCode, providerRefundId: r.providerRefundId, nextReconcileAt: r.nextReconcileAt, effectsAppliedAt: r.effectsAppliedAt });
  const before = pick(await row(refundId));
  expect(before).toMatchObject({ status: "unknown", providerRefundId: null });
  const out = await Refunds.recordUnknownRefundReview(admin, refundId, PROVA, later(61));
  expect(pick(await row(refundId))).toEqual(before);                                     // a linha não muda em nada
  expect(await exposure(paymentId)).toBe(reserved);                                       // continua reservado
  expect(await db.auditLog.count({ where: { action: "refund.unknown_closed" } })).toBe(0);
  return out;
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => { mp = new RefundMP(); fake = new FakeCheckoutPro(); Pay.setGatewayForTests(mp); });
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  Refunds.setCheckoutProRefundChannelForTests(null);
  await truncateAll(); await db.$disconnect();
});

describe("A-5 — cobrança DIRETA, Checkout Pro DESLIGADO", () => {
  async function paidDirect(cents = 10_000) {
    const o = await orderFor(A.id, A.email, "paid");
    const ext = String(++extSeq);
    await db.payment.updateMany({ where: { orderId: o.orderId }, data: { amountCents: cents, externalId: ext } });
    mp.paidOf.set(ext, cents);
    return { ...o, ext, cents, paymentId: (await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).id };
  }

  it("executado + oculto + 61 min + análise do operador ⇒ continua `unknown`, reservado; nenhum estorno novo (gateway ou manual) usa o valor", async () => {
    expect(CS.checkoutProSetup().enabled).toBe(false);                                   // flag desligada (padrão)
    expect(CS.checkoutProOffered()).toBe(false);
    const o = await paidDirect();
    const { refundId } = await executedAndHidden(o.ext, o.orderId, o.paymentId, 4_000);
    const out = await operatorReview(refundId, o.paymentId, 4_000);
    expect(out).toMatchObject({ changed: false, releasedCents: 0, consulted: true });
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "refund.unknown_review_noted", entityId: o.orderId } });
    expect(a).toMatchObject({ actorId: admin.id, after: expect.objectContaining({ refundId, status: "unknown", releasedCents: 0, justification: PROVA.justification, externalEvidence: PROVA.externalEvidence, providerRefunds: [] }) });
    expect(mp.posts).toBe(1);                                                             // nada foi enviado ao gateway pela análise

    // gateway: acima do disponível (R$ 60) é recusado ANTES do POST
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 6_001, idempotencyKey: `a5g-${o.paymentId}` })).rejects.toThrow(/máximo permitido \(60,00\)/);
    expect(mp.posts).toBe(1);
    // manual (gateway sem configuração): o mesmo teto
    mp.configured = false;
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 6_001, idempotencyKey: `a5m-${o.paymentId}` })).rejects.toThrow(/máximo permitido \(60,00\)/);
    const m = await Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 6_000, idempotencyKey: `a5m2-${o.paymentId}` });
    expect(m.status).toBe("manual_pending");
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 1, idempotencyKey: `a5m3-${o.paymentId}` })).rejects.toThrow(/Não há valor disponível/);
    expect(mp.moneyOut(o.ext) + 6_000).toBeLessThanOrEqual(o.cents);                     // nunca mais que o pago
  });

  it("conciliação posterior: o estorno aparece na lista ⇒ continua `unknown` (sem atribuição por valor), exposição ≥ dinheiro que saiu, sem efeitos", async () => {
    const o = await paidDirect();
    const before = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { status: true } });
    const { refundId, stored } = await executedAndHidden(o.ext, o.orderId, o.paymentId, 4_000);
    await operatorReview(refundId, o.paymentId, 4_000);
    stored.hidden = false;                                                                // a listagem passa a mostrar
    const v = await Refunds.reconcileRefund(refundId, { trigger: "manual", actor: admin, now: later(62) });
    expect(v).toMatchObject({ status: "unknown", code: "identity_unproven" });             // R-38: sem id, nunca casa por valor
    expect(await row(refundId)).toMatchObject({ status: "unknown", providerRefundId: null, effectsAppliedAt: null });
    expect(await exposure(o.paymentId)).toBeGreaterThanOrEqual(mp.moneyOut(o.ext));
    expect(await db.providerRefundObservation.findFirstOrThrow({ where: { paymentId: o.paymentId, providerRefundId: stored.providerRefundId } })).toMatchObject({ amountCents: 4_000 });
    expect(await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { status: true } })).toEqual(before);
    await Refunds.requestRefund(admin, { orderId: o.orderId, reason: "adjustment", idempotencyKey: `a5d-${o.paymentId}` }).catch(() => undefined);   // drena o que o sistema aceitar
    expect(mp.moneyOut(o.ext)).toBeLessThanOrEqual(o.cents);
  });

  it("análise registrada mesmo com a consulta indisponível — nada muda no estorno; recusas de entrada e permissão continuam", async () => {
    const o = await paidDirect();
    const { refundId } = await executedAndHidden(o.ext, o.orderId, o.paymentId, 4_000);
    mp.listFails = new (await import("@/modules/payments/ports/payment-gateway")).GatewayCallError("unknown", "timeout");
    expect(await operatorReview(refundId, o.paymentId, 4_000)).toMatchObject({ changed: false, releasedCents: 0, consulted: false });
    mp.listFails = null;
    await expect(Refunds.recordUnknownRefundReview(admin, refundId, { justification: "curta", externalEvidence: "x" })).rejects.toThrow();
    await expect(Refunds.recordUnknownRefundReview({ ...admin, permissions: admin.permissions.filter((x) => x !== "refunds.execute") }, refundId, PROVA)).rejects.toThrow();
    expect((await row(refundId)).status).toBe("unknown");
  });
});

describe("A-5 — cobrança do Checkout Pro (linha antiga, canal \"infinity\")", () => {
  beforeEach(() => {
    CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
    Pay.setCheckoutProObservableForTests(true); Pay.setRefundEffectsBarrierForTests(null);
    Refunds.setCheckoutProRefundChannelForTests("infinity");
  });
  afterAll(() => { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setCheckoutProObservableForTests(false); Refunds.setCheckoutProRefundChannelForTests(null); });

  it("executado + oculto + análise ⇒ reservado; estorno de PAINEL visto na consulta fica gravado como observação e conta no teto", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    await CS.openCheckoutSession(o.orderId);
    const pref = fake.prefs.at(-1)! as Pref;
    const total = (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).totalCents;
    const ext = fake.pay(pref); mp.paidOf.set(ext, total);
    await Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id: ext } }), { "data.id": ext });
    const [p] = await db.payment.findMany({ where: { orderId: o.orderId }, orderBy: { createdAt: "asc" } });
    expect(p.checkoutSessionId).not.toBeNull();
    const { refundId } = await executedAndHidden(ext, o.orderId, p.id, 1_000);
    const panel = mp.panel(ext, 500);                                                     // visível; a Infinity ainda não o viu
    expect(await db.providerRefundObservation.count({ where: { paymentId: p.id, providerRefundId: panel.providerRefundId } })).toBe(0);
    await operatorReview(refundId, p.id, 1_500);                                          // 10 reservados + 5 do painel
    expect(await db.providerRefundObservation.findFirstOrThrow({ where: { paymentId: p.id, providerRefundId: panel.providerRefundId } })).toMatchObject({ amountCents: 500, source: "unknown_review" });
    expect(mp.posts).toBe(1);
  });
});
