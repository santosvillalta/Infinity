/**
 * Checkout Pro — revisão do PR #9 sobre `b800162`: encerramento AUTOMÁTICO de disputa exige evidência atual E cobrança VALIDADA.
 * Reproduções DETERMINÍSTICAS (banco `_test`, Mercado Pago simulado). Cada D1/D2/D4/D5 falha no SHA revisado (evidência em
 * docs/evidence/checkout-pro-review1/rev2-b800162/) e passa com a correção (serviço `nextDispute` + trigger da 20261019):
 *  D1. aprovado → mediação → aprovação MAIS RECENTE com valor divergente: retenção e disputa permanecem; zero estorno novo/POST;
 *  D2. idem para conta, ambiente e identidade divergentes;
 *  D3. controle — resolução válida e atual continua liberando expedição e estorno;
 *  D4. retenção ANTERIOR não é desfeita (nem a disputa encerrada) por resposta posterior "boa";
 *  D5. SQL direto não encerra disputa com veredito retido (nem retendo e encerrando na mesma escrita).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type FakeCharge, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as Refunds from "@/modules/payments/refunds.service";
import { changeOrderStatus, refundOrder } from "@/modules/orders/orders.service";

const A = { id: "", email: "dora.cpr2@exemplo.com" };
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };
let fake: FakeCheckoutPro; let mp: RefundMP;
const charges = (orderId: string) => db.payment.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
const obs = (externalId: string) => db.checkoutChargeObservation.findUniqueOrThrow({ where: { externalId } });
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const webhook = (id: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });
const blocked = (orderId: string) => db.$queryRaw<{ v: string | null }[]>`SELECT checkout_charge_fulfillment_block(${orderId}::uuid) AS v`.then((r) => r[0].v);
const refundsOf = (paymentId: string) => db.paymentRefund.count({ where: { paymentId } });
/** Mensagem do erro do banco, ou "ACEITO" quando a escrita passou (a asserção mostra o que o banco fez). */
const sqlErr = async (p: Promise<unknown>) => { try { await p; return "ACEITO"; } catch (e) { return (e as Error).message; } };

async function paid() {
  const o = await orderFor(A.id, A.email, "awaiting_payment");
  const v = await CS.openCheckoutSession(o.orderId);
  expect(v.state).toBe("open");
  const pref = fake.prefs.at(-1)! as Pref;
  const total = (await orderOf(o.orderId)).totalCents;
  const ext = fake.pay(pref);
  mp.paidOf.set(ext, total);
  await webhook(ext);
  const [p] = await charges(o.orderId);
  expect(p.status).toBe("approved");
  return { ...o, sessionId: v.sessionId, total, ext, paymentId: p.id };
}
async function disputed() {
  const o = await paid();
  fake.set(o.ext, { status: "in_mediation" }); await webhook(o.ext);
  expect(await obs(o.ext)).toMatchObject({ verdict: "linked", disputeOpen: true, disputeKind: "in_mediation" });
  return o;
}
/** Nenhum estorno novo: painel (pagamento), pedido e solicitação direta — sem reserva (linha) e sem POST. */
async function expectNoNewRefund(o: { orderId: string; paymentId: string }) {
  const posts = mp.posts;
  await expect(Pay.refundPayment(admin, o.paymentId, 1_000)).rejects.toThrow(/disputa/i);
  await expect(refundOrder(admin, o.orderId)).rejects.toThrow(/disputa/i);
  await expect(Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 500, idempotencyKey: `d-${o.paymentId}-${posts}` })).rejects.toThrow(/disputa/i);
  expect(await refundsOf(o.paymentId)).toBe(0);
  expect(mp.posts).toBe(posts);
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  // A-10: o padrão recusa estorno de cobrança do Checkout Pro pela Infinity (provado em checkout-pro-a10.test.ts). Este bloco
  // prova as proteções do caminho de estorno que CONTINUA existindo atrás da reversão deliberada (`refundChannel = "infinity"`).
  Refunds.setCheckoutProRefundChannelForTests("infinity");
  fake = new FakeCheckoutPro(); mp = new RefundMP();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(mp); Pay.setCheckoutProObservableForTests(true); Pay.setRefundEffectsBarrierForTests(null);
});
afterAll(async () => {
  Refunds.setCheckoutProRefundChannelForTests(null);
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  await truncateAll(); await db.$disconnect();
});

describe("D — encerramento de disputa exige cobrança VALIDADA", () => {
  it("D1: aprovado → mediação → aprovação MAIS RECENTE com VALOR divergente: retenção e disputa permanecem; zero estorno novo e zero POST", async () => {
    const o = await disputed();
    const disputeAt = (await obs(o.ext)).disputeProviderUpdatedAt!;
    fake.set(o.ext, { status: "approved", amountCents: o.total + 100 }); await webhook(o.ext);
    expect(fake.charges.get(o.ext)!.providerUpdatedAt!.getTime()).toBeGreaterThan(disputeAt.getTime());   // evidência ATUAL…
    expect(await obs(o.ext)).toMatchObject({ verdict: "held_amount", disputeOpen: true, disputeKind: "in_mediation" });   // …mas não validada
    expect(await blocked(o.orderId)).toBe("provider_dispute");
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow();
    await expectNoNewRefund(o);
    expect(await db.auditLog.count({ where: { action: "checkout_charge.dispute_closed" } })).toBe(0);
  });

  const divergences: [string, Partial<FakeCharge>, string][] = [
    ["CONTA", { collectorId: "999999" }, "held_account"],
    ["AMBIENTE", { liveMode: true }, "held_environment"],
    ["IDENTIDADE", { externalReference: "INFS-outra-referencia" }, "held_identity"],
  ];
  for (const [label, patch, verdict] of divergences) {
    it(`D2: idem com ${label} divergente na aprovação mais recente → ${verdict}; disputa e bloqueio permanecem; zero estorno novo`, async () => {
      const o = await disputed();
      fake.set(o.ext, { status: "approved", ...patch }); await webhook(o.ext);
      expect(await obs(o.ext)).toMatchObject({ verdict, disputeOpen: true });
      expect(await blocked(o.orderId)).toBe("provider_dispute");
      await expectNoNewRefund(o);
    });
  }

  it("D3: controle — resolução VÁLIDA e ATUAL (cobrança conferida) encerra a disputa e libera expedição e estorno", async () => {
    const o = await disputed();
    fake.set(o.ext, { status: "approved" }); await webhook(o.ext);
    expect(await obs(o.ext)).toMatchObject({ verdict: "linked", disputeOpen: false, providerStatus: "approved" });
    expect(await blocked(o.orderId)).toBeNull();
    expect(await db.auditLog.count({ where: { action: "checkout_charge.dispute_closed", entityId: o.sessionId } })).toBe(1);
    await Pay.refundPayment(admin, o.paymentId, 1_000);
    expect(await refundsOf(o.paymentId)).toBe(1);
    expect(mp.posts).toBe(1);
  });

  it("D4: retenção ANTERIOR (valor divergente) + mediação → resposta posterior 'boa' e atual NÃO desfaz a retenção nem encerra a disputa", async () => {
    const o = await paid();
    fake.set(o.ext, { amountCents: o.total + 1 }); await webhook(o.ext);
    expect(await obs(o.ext)).toMatchObject({ verdict: "held_amount", disputeOpen: false });
    fake.set(o.ext, { status: "in_mediation" }); await webhook(o.ext);
    expect(await obs(o.ext)).toMatchObject({ verdict: "held_amount", disputeOpen: true });
    fake.set(o.ext, { status: "approved", amountCents: o.total }); await webhook(o.ext);   // tudo confere e é mais recente
    expect(await obs(o.ext)).toMatchObject({ verdict: "held_amount", disputeOpen: true });
    expect(await blocked(o.orderId)).not.toBeNull();
    await expectNoNewRefund(o);
  });

  it("D5: SQL direto não encerra disputa com veredito retido (nem retendo e encerrando na mesma escrita); controle ligado encerra", async () => {
    const upd = (ext: string, set: string) => sqlErr(db.$executeRawUnsafe(`UPDATE checkout_charge_observations SET ${set} WHERE external_id = '${ext}'`));
    const newer = `provider_status = 'approved', provider_updated_at = provider_updated_at + interval '1 minute', queried_at = queried_at + interval '1 minute'`;
    // disputa sobre observação JÁ retida
    const h = await disputed();
    fake.set(h.ext, { status: "in_mediation", amountCents: h.total + 1 }); await webhook(h.ext);
    expect(await obs(h.ext)).toMatchObject({ verdict: "held_amount", disputeOpen: true });
    expect(await upd(h.ext, `dispute_open = false, ${newer}`)).toMatch(/checkout_charge_dispute_close_unproven/);
    expect(await upd(h.ext, `dispute_open = false, verdict = 'linked', ${newer}`)).toMatch(/checkout_charge_dispute_close_unproven|checkout_charge_hold_sticky/);
    expect((await obs(h.ext)).disputeOpen).toBe(true);
    // ligada → retida e encerrada na MESMA escrita
    const l = await disputed();
    expect(await upd(l.ext, `dispute_open = false, verdict = 'held_amount', ${newer}`)).toMatch(/checkout_charge_dispute_close_unproven/);
    expect(await obs(l.ext)).toMatchObject({ verdict: "linked", disputeOpen: true });
    // controle: ligada, evidência atual → o banco aceita o encerramento
    expect(await upd(l.ext, `dispute_open = false, ${newer}`)).toBe("ACEITO");
    expect((await obs(l.ext)).disputeOpen).toBe(false);
  });
});
