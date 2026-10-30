/**
 * R-89 — a página do pedido não convida a pagar de novo com uma cobrança EM ANDAMENTO (Pix pendente, cartão em análise,
 * cobrança aprovada retida pela conferência). Banco `_test`, serviços reais, Mercado Pago SIMULADO. Ver
 * docs/04-pagamentos/R-89_SEM_SEGUNDA_COBRANCA.md.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as CC from "@/modules/payments/checkout-charges.service";
import * as Acc from "@/modules/customers/customer-account.service";

const A = { id: "", email: "r89.cliente@exemplo.com" };
const ACCOUNT = "123456";
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: ACCOUNT };
let fake: FakeCheckoutPro;
const later = (min: number) => new Date(Date.now() + min * 60_000);

/** Pedido aguardando pagamento + sessão aberta (com link) no Mercado Pago simulado. */
async function opened() {
  const o = await orderFor(A.id, A.email, "awaiting_payment");
  const v = await CS.openCheckoutSession(o.orderId);
  expect(v).toMatchObject({ state: "open" }); expect(v.checkoutUrl).toBeTruthy();
  return { ...o, sessionId: v.sessionId, pref: fake.prefs.at(-1)! as Pref };
}
const discover = (sessionId: string, min = 1) => CC.discoverSessionCharges(sessionId, { trigger: "manual", now: later(min) });
/** O que a página do pedido recebe e o que "Pagar/Continuar" devolve — nenhum dos dois pode trazer o link. */
async function noLink(orderId: string, sessionId: string, kind: "live" | "held" = "live") {
  const st = await CS.getCheckoutProPublicState(orderId);
  expect(st.session?.checkoutUrl ?? null).toBeNull();
  expect(st.chargeInProgress).toBe(kind);
  const again = await CS.openCheckoutSession(orderId);
  expect(again).toMatchObject({ sessionId, checkoutUrl: null });
  expect(await db.checkoutSession.count({ where: { orderId } })).toBe(1);   // nenhuma sessão nova
}
async function hasLink(orderId: string) {
  const st = await CS.getCheckoutProPublicState(orderId);
  expect(st.session?.checkoutUrl).toBeTruthy();
  expect(st.chargeInProgress).toBeNull();
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(new RefundMP()); Pay.setCheckoutProObservableForTests(true);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  await truncateAll(); await db.$disconnect();
});

describe("R-89 — cobrança em andamento: o link do Mercado Pago não é entregue", () => {
  it("Pix gerado e PENDENTE: a página e a reabertura não trazem o link (era \"Continuar… não gera outro\")", async () => {
    const o = await opened();
    fake.pay(o.pref, { method: "pix", status: "pending", statusDetail: "pending_waiting_transfer" });
    await discover(o.sessionId);
    expect((await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).status).toBe("pending");
    await noLink(o.orderId, o.sessionId);
  });

  it("cartão EM ANÁLISE: idem", async () => {
    const o = await opened();
    fake.pay(o.pref, { method: "card", status: "in_process", statusDetail: "pending_contingency" });
    await discover(o.sessionId);
    expect((await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).status).toBe("in_analysis");
    await noLink(o.orderId, o.sessionId);
  });

  it("cobrança APROVADA mas RETIDA pela conferência (pré-pago, K8): idem — o pedido continua aguardando, sem link", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "prepaid" });
    await discover(o.sessionId);
    expect(await db.checkoutChargeObservation.findUniqueOrThrow({ where: { externalId: id } })).toMatchObject({ verdict: "held_method", paymentId: null });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
    await noLink(o.orderId, o.sessionId, "held");
  });

  it("conta do cliente (CP-07): pedido com cobrança RETIDA mostra 'Confirmando', sem ação de pagar (lista e detalhe); sem cobrança, o convite normal continua", async () => {
    const livre = await opened();
    const retido = await opened();
    fake.pay(retido.pref, { method: "prepaid" });
    await discover(retido.sessionId);
    const lista = (await Acc.listCustomerOrderSummaries(A.id, 1)).items;
    expect(lista.find((i) => i.number === retido.orderNumber)).toMatchObject({ action: null, chargeHeld: true, headline: { label: "Pagamento em conferência" } });
    expect(lista.find((i) => i.number === livre.orderNumber)?.action).toMatchObject({ label: "Pagamento pendente" });
    const det = await Acc.getCustomerOrderDetail(A.id, retido.orderNumber);
    expect(det).toMatchObject({ action: null, chargeHeld: true, nextInfo: expect.stringMatching(/nossa equipe precisa conferir. Não pague de novo./) });
    expect(det?.nextInfo).not.toMatch(/confirmando/i);
    expect((await Acc.getCustomerOrderDetail(A.id, livre.orderNumber))?.action).not.toBeNull();
    expect((await Acc.getCustomerOrderDetail(A.id, livre.orderNumber))?.chargeHeld).toBe(false);
  });

  it("M-1 do #160: pedido feito SEM conta com cobrança retida — o detalhe da conta sinaliza `chargeHeld` (a página esconde 'Pagar este pedido'); a página do pedido segue sem link", async () => {
    const o = await opened();
    await db.order.update({ where: { id: o.orderId }, data: { placedWithoutAccount: true } });
    fake.pay(o.pref, { method: "prepaid" });
    await discover(o.sessionId);
    const det = await Acc.getCustomerOrderDetail(A.id, o.orderNumber);
    expect(det).toMatchObject({ placedWithoutAccount: true, orderStatus: "awaiting_payment", chargeHeld: true, action: null });
    await noLink(o.orderId, o.sessionId, "held");
  });

  it("conferência do delta (N-1): Pix PENDENTE e cobrança RETIDA ao mesmo tempo → vale a RETIDA (texto da equipe, não \"pode pagar pelo Pix\")", async () => {
    const o = await opened();
    fake.pay(o.pref, { method: "pix", status: "pending", statusDetail: "pending_waiting_transfer" });
    fake.pay(o.pref, { method: "prepaid" });
    await discover(o.sessionId);
    await noLink(o.orderId, o.sessionId, "held");
  });

  it("sessão encerrada (com prova) e cobrança retida: abrir o pagamento de novo é RECUSADO — nenhuma sessão nova, nenhum link", async () => {
    const o = await opened();
    fake.pay(o.pref, { method: "prepaid" });
    await discover(o.sessionId);
    await db.checkoutSession.update({ where: { id: o.sessionId }, data: { state: "closed_proven", closedEvidence: "teste R-89 (simulado)" } });
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toThrow(/não pague de novo/);
    expect(await db.checkoutSession.count({ where: { orderId: o.orderId } })).toBe(1);
    expect((await CS.getCheckoutProPublicState(o.orderId)).chargeInProgress).toBe("held");
  });
});

describe("R-89 — sem cobrança em andamento, o link continua (ou volta)", () => {
  it("cartão RECUSADO: o link continua", async () => {
    const o = await opened();
    fake.pay(o.pref, { method: "card", status: "rejected", statusDetail: "cc_rejected_insufficient_amount" });
    await discover(o.sessionId);
    await hasLink(o.orderId);
  });

  it("cobrança retida mas RECUSADA no Mercado Pago: o link continua", async () => {
    const o = await opened();
    fake.pay(o.pref, { method: "prepaid", status: "rejected", statusDetail: "cc_rejected_other_reason" });
    await discover(o.sessionId);
    await hasLink(o.orderId);
  });

  it("Pix pendente que depois é CANCELADO no Mercado Pago (ex.: a cobrança foi cancelada) dentro do prazo da sessão: o link volta", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix", status: "pending", statusDetail: "pending_waiting_transfer" });
    await discover(o.sessionId);
    await noLink(o.orderId, o.sessionId);
    fake.set(id, { status: "cancelled", statusDetail: "by_collector" });   // cancelado (baixos parte 3, N-5 do #49: antes simulava "expired")
    await discover(o.sessionId, 2);
    expect((await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).status).toBe("cancelled");
    await hasLink(o.orderId);
  });
});

/**
 * Baixos, parte 3 — B-4 da revisão do PR #49: casos que a revisão achou sem teste, no MESMO caminho de `chargeInProgress`.
 * Testes de guarda (o código não muda): se algum falhar, é defeito de dinheiro — parar e corrigir com o rito completo.
 */
describe("baixos parte 3 — B-4 do #49: mais casos de cobrança em andamento", () => {
  for (const status of ["in_mediation", "charged_back", "authorized", "refunded"]) {
    it(`cobrança RETIDA com situação "${status}" no Mercado Pago → continua retida (lado seguro), sem link`, async () => {
      const o = await opened();
      const id = fake.pay(o.pref, { method: "prepaid", status, statusDetail: status });
      await discover(o.sessionId);
      expect(await db.checkoutChargeObservation.findUniqueOrThrow({ where: { externalId: id } })).toMatchObject({ verdict: "held_method", providerStatus: status });
      await noLink(o.orderId, o.sessionId, "held");
    });
  }

  it("cobrança RETIDA com situação NULA (o provedor não informou) → retida, sem link", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "prepaid" });
    await discover(o.sessionId);
    await db.checkoutChargeObservation.update({ where: { externalId: id }, data: { providerStatus: null } });
    await noLink(o.orderId, o.sessionId, "held");
  });

  it("cobrança DIRETA (R-37, legado) viva com o Checkout Pro ligado → em andamento: nenhuma sessão nova, nenhum link", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    const total = (await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } })).totalCents;
    await db.payment.create({ data: { orderId: o.orderId, gateway: "mercadopago", method: "pix", status: "pending", amountCents: total, creationStatus: "created", externalId: `direta-b4-${o.orderId}` } });
    expect((await CS.getCheckoutProPublicState(o.orderId)).chargeInProgress).toBe("live");
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toThrow(/não pague de novo/i);
    expect(await db.checkoutSession.count({ where: { orderId: o.orderId } })).toBe(0);
  });

  it("sessão FALHA que foi cobrada (failed_but_charged) → em andamento, com a auditoria; nenhuma sessão nova, nenhum link", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    fake.modes = ["not_sent"];                                                     // a criação da preferência "não saiu" → failed
    const v = await CS.openCheckoutSession(o.orderId);
    expect(v).toMatchObject({ state: "failed", checkoutUrl: null });
    const { externalReference, amountCents } = await db.checkoutSession.findUniqueOrThrow({ where: { id: v.sessionId }, select: { externalReference: true, amountCents: true } });
    const id = fake.pay(externalReference!, { method: "pix", status: "pending", statusDetail: "pending_waiting_transfer", amountCents });   // ...mas houve cobrança
    // a descoberta periódica pula sessão `failed`; a cobrança chega pelo aviso do Mercado Pago (id da cobrança)
    expect(await CC.discoverSessionCharges(v.sessionId, { trigger: "webhook", now: later(1), hintChargeIds: [id] })).toMatchObject({ linked: 1 });
    expect(await db.auditLog.count({ where: { action: "checkout_session.failed_but_charged", entityId: v.sessionId } })).toBe(1);
    const st = await CS.getCheckoutProPublicState(o.orderId);
    expect(st.chargeInProgress).toBe("live");
    expect(st.session?.checkoutUrl ?? null).toBeNull();
    await expect(CS.openCheckoutSession(o.orderId)).rejects.toThrow(/não pague de novo/i);
    expect(await db.checkoutSession.count({ where: { orderId: o.orderId } })).toBe(1);
  });
});
