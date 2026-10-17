/**
 * Checkout Pro — A-10 (decisão do dono, 02/10/2026): estorno de pagamento do Checkout Pro SÓ no painel do Mercado Pago; a
 * Infinity só lê e reflete. Banco `_test`, Mercado Pago SIMULADO (cobranças: FakeCheckoutPro; estornos: RefundMP). Prova:
 *  1. padrão = painel; o SERVIDOR recusa estorno novo (pedido, pagamento, pós-venda/cancelamento, devolução, manual) antes de
 *     qualquer POST; a reversão é deliberada (código) e o caminho antigo continua existindo atrás dela;
 *  2. cada estorno do painel vira uma linha "feito no Mercado Pago" pela leitura automática (notificação), sem ação humana;
 *  3. comentário (motivo) opcional, auditado, sem alterar valores nem o limite;
 *  4. estorno externo PARCIAL e TOTAL (simulados): pagamento, pedido, estoque e cancelamento aprovado.
 * Tudo aqui é SIMULADO: estorno total externo e notificação real de estorno NÃO estão provados no Mercado Pago (R-06).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, onHand, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as Refunds from "@/modules/payments/refunds.service";
import { refundOrder } from "@/modules/orders/orders.service";
import { changeAfterSalesStatus, createAfterSalesRequest } from "@/modules/after-sales/after-sales.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
import { checkoutProConfig } from "@config/checkout-pro";
import type { SessionUser } from "@/modules/auth/rbac";
/** 2ª revisão do #69 (N-5): a reautenticação antes do estorno é obrigatória no serviço; nos testes de serviço ela não pede código. */
const SEM_REAUT = { beforeRefund: async () => {} };

const A = { id: "", email: "gil.cpa10@exemplo.com" };
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
let fake: FakeCheckoutPro; let mp: RefundMP;
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const payOf = (id: string) => db.payment.findUniqueOrThrow({ where: { id } });
const webhook = (id: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });
/** Pedido pago por cobrança do Checkout Pro (cartão aprovado, consultado por id). */
async function paid() {
  const o = await orderFor(A.id, A.email, "awaiting_payment");
  const v = await CS.openCheckoutSession(o.orderId);
  const pref = fake.prefs.at(-1)! as Pref;
  const total = (await orderOf(o.orderId)).totalCents;
  const ext = fake.pay(pref);
  mp.paidOf.set(ext, total);
  await webhook(ext);
  const p = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId, externalId: ext } });
  expect(p).toMatchObject({ status: "approved", checkoutSessionId: v.sessionId });
  return { ...o, ext, paymentId: p.id, total };
}
/** Estorno feito no PAINEL do Mercado Pago + a notificação de pagamento que a Infinity já trata (leitura automática). */
async function panelRefund(o: { ext: string }, cents: number, total = false) {
  const r = mp.panel(o.ext, cents);
  if (total) fake.set(o.ext, { status: "refunded" });
  await webhook(o.ext);
  return r;
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro(); mp = new RefundMP();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(mp); Pay.setCheckoutProObservableForTests(true); Pay.setRefundEffectsBarrierForTests(null);
  Refunds.setCheckoutProRefundChannelForTests(null); Refunds.setRefundPrecheckBarrierForTests(null);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  Refunds.setCheckoutProRefundChannelForTests(null);
  await truncateAll(); await db.$disconnect();
});

describe("A-10.1 — padrão: estorno do Checkout Pro só no painel; o servidor recusa", () => {
  it("o padrão da configuração é o painel do Mercado Pago (reverter exige mudança de código)", () => {
    expect(checkoutProConfig.refundChannel).toBe("provider_panel");
    expect(Refunds.checkoutProRefundChannel()).toBe("provider_panel");
    expect(Refunds.refundChannelFor({ checkoutSessionId: "x" })).toBe("provider_panel");
    expect(Refunds.refundChannelFor({ checkoutSessionId: null })).toBe("infinity");          // outros meios não mudam
  });
  it("pedido, pagamento, devolução e modo manual: recusados ANTES de qualquer consulta/POST, nada gravado", async () => {
    const o = await paid();
    let lists = 0; const list = mp.listRefunds.bind(mp);
    mp.listRefunds = async (ext: string) => { lists += 1; return list(ext); };
    const before = { posts: mp.posts, refunds: await db.paymentRefund.count({ where: { paymentId: o.paymentId } }) };
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 500, idempotencyKey: `a10-p-${o.paymentId}` })).rejects.toThrow(Refunds.CHECKOUT_PRO_REFUND_MESSAGE);
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, reason: "adjustment", idempotencyKey: `a10-o-${o.paymentId}` })).rejects.toThrow(Refunds.CHECKOUT_PRO_REFUND_MESSAGE);
    await expect(refundOrder(admin, o.orderId, 500, `a10-r-${o.paymentId}`)).rejects.toThrow(Refunds.CHECKOUT_PRO_REFUND_MESSAGE);
    mp.configured = false;                                                                   // sem gateway: seria manual_pending
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, reason: "adjustment", idempotencyKey: `a10-m-${o.paymentId}` })).rejects.toThrow(Refunds.CHECKOUT_PRO_REFUND_MESSAGE);
    mp.configured = true;
    expect(mp.posts).toBe(before.posts);
    expect(lists).toBe(0);                                                                   // revisão de a89c0e1: recusa ANTES de consultar o gateway
    expect(await db.paymentRefund.count({ where: { paymentId: o.paymentId } })).toBe(before.refunds);
    expect((await payOf(o.paymentId)).status).toBe("approved");
  });
  it("cancelamento aprovado de pedido pago (pós-venda): 'executar' recusa o estorno; nada enviado", async () => {
    const o = await paid();
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: 1 });
    await expect(executeCancellation(admin, { requestId: r.id, idempotencyKey: `a10-c-${r.id}` }, SEM_REAUT)).rejects.toThrow(Refunds.CHECKOUT_PRO_REFUND_MESSAGE);
    expect(mp.posts).toBe(0);
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("approved");
  });
  it("revisão de a89c0e1 — corrida no modo MANUAL: a cobrança do Checkout Pro é aprovada ENTRE a pré-checagem e a transação → a barreira sob trava recusa; nada gravado", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    await CS.openCheckoutSession(o.orderId);
    const pref = fake.prefs.at(-1)! as Pref;
    mp.configured = false;                                                                   // sem gateway: o estorno seria manual_pending
    let ext = "";
    Refunds.setRefundPrecheckBarrierForTests(async () => { ext = fake.pay(pref); await webhook(ext); });   // pré-checagem já passou sem alvo
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, reason: "adjustment", idempotencyKey: `a10-race-${o.orderId}` })).rejects.toThrow(Refunds.CHECKOUT_PRO_REFUND_MESSAGE);
    mp.configured = true;
    const p = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId, externalId: ext } });
    expect(p).toMatchObject({ status: "approved", checkoutSessionId: expect.any(String) });   // a corrida aconteceu de fato
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(0);
    expect(mp.posts).toBe(0);
  });
  it("revisão de a89c0e1 — a simulação do canal é só para testes: em NODE_ENV=production lança erro", () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(() => Refunds.setCheckoutProRefundChannelForTests("infinity")).toThrow(/só para testes/);
      expect(() => Refunds.setCheckoutProRefundChannelForTests(null)).toThrow(/só para testes/);
    } finally { vi.unstubAllEnvs(); }
    expect(Refunds.checkoutProRefundChannel()).toBe("provider_panel");
  });
  it("reversão DELIBERADA (canal 'infinity'): o caminho de estorno pela Infinity continua existindo", async () => {
    const o = await paid();
    Refunds.setCheckoutProRefundChannelForTests("infinity");
    const r = await Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 500, idempotencyKey: `a10-rev-${o.paymentId}` });
    expect(r.status).toBe("succeeded");
    expect(mp.posts).toBe(1);
  });
});

describe("A-10.2/3 — estornos feitos no Mercado Pago: linha automática e motivo opcional", () => {
  it("estorno PARCIAL no painel → linha 'feito no Mercado Pago' pela notificação; pagamento parcialmente estornado; pedido segue pago; estoque intacto", async () => {
    const o = await paid();
    const stock = await onHand();
    const r = await panelRefund(o, 500);
    const list = await Refunds.listObservedProviderRefunds(o.orderId);
    expect(list).toEqual([expect.objectContaining({ providerRefundId: r.providerRefundId, amountCents: 500, status: "approved", note: null, paymentId: o.paymentId })]);
    expect((await payOf(o.paymentId)).status).toBe("partially_refunded");
    expect((await orderOf(o.orderId)).status).toBe("paid");
    expect(await onHand()).toBe(stock);
    expect(await db.paymentRefund.count({ where: { paymentId: o.paymentId } })).toBe(0);   // nenhuma linha inventada no ledger
    const s = await Refunds.refundSummary(o.orderId);
    expect(s).toMatchObject({ refundChannel: "provider_panel", externalCents: 500, availableCents: o.total - 500 });
  });
  it("motivo opcional: auditado, editável, apagável; exige permissão; NÃO muda valor, status nem o limite", async () => {
    const o = await paid();
    await panelRefund(o, 700);
    const [ob] = await Refunds.listObservedProviderRefunds(o.orderId);
    const exposure = await Refunds.paymentExposure(db, o.paymentId);
    expect(await Refunds.setObservedRefundNote(admin, ob.id, { note: "Cliente desistiu de um item; devolvido pelo painel." })).toEqual({ changed: true });
    expect((await Refunds.listObservedProviderRefunds(o.orderId))[0].note).toBe("Cliente desistiu de um item; devolvido pelo painel.");
    expect(await Refunds.setObservedRefundNote(admin, ob.id, { note: "Cliente desistiu de um item; devolvido pelo painel." })).toEqual({ changed: false });
    await Refunds.setObservedRefundNote(admin, ob.id, { note: "Motivo corrigido." });
    expect((await Refunds.listObservedProviderRefunds(o.orderId))[0].note).toBe("Motivo corrigido.");
    const semPermissao: SessionUser = { ...admin, permissions: admin.permissions.filter((x) => x !== "refunds.execute") };
    await expect(Refunds.setObservedRefundNote(semPermissao, ob.id, { note: "x" })).rejects.toThrow();
    await expect(Refunds.setObservedRefundNote(admin, ob.id, { note: "x".repeat(501) })).rejects.toThrow();
    await Refunds.setObservedRefundNote(admin, ob.id, { note: "" });
    expect((await Refunds.listObservedProviderRefunds(o.orderId))[0].note).toBeNull();
    const audits = await db.auditLog.findMany({ where: { entityType: "provider_refund_observation", entityId: ob.id, action: "provider_refund.note" }, orderBy: { createdAt: "asc" } });
    expect(audits.map((a) => (a.after as { note: string | null }).note)).toEqual(["Cliente desistiu de um item; devolvido pelo painel.", "Motivo corrigido.", null]);
    expect(audits.every((a) => a.actorId === admin.id)).toBe(true);
    expect(await Refunds.paymentExposure(db, o.paymentId)).toEqual(exposure);
    expect(await db.providerRefundObservation.findUniqueOrThrow({ where: { id: ob.id } })).toMatchObject({ amountCents: 700, status: "approved" });
  });
});

describe("A-10.4 — estorno TOTAL no painel (SIMULADO — não provado no Mercado Pago real)", () => {
  it("pagamento estornado, pedido estornado, estoque devolvido (não expedido); linha automática; nenhum POST", async () => {
    const o = await paid();
    const stock = await onHand();
    await panelRefund(o, o.total, true);
    expect((await payOf(o.paymentId)).status).toBe("refunded");
    expect((await orderOf(o.orderId)).status).toBe("refunded");
    const units = (await db.orderItem.findMany({ where: { orderId: o.orderId }, select: { quantity: true, packQtySnapshot: true } })).reduce((a, i) => a + i.quantity * i.packQtySnapshot, 0);
    expect(await onHand()).toBe(stock + units);                                              // a venda volta ao estoque (pedido não saiu)
    expect(await Refunds.listObservedProviderRefunds(o.orderId)).toEqual([expect.objectContaining({ amountCents: o.total, status: "approved" })]);
    expect(mp.posts).toBe(0);
  });
  it("cancelamento aprovado + estorno total no painel: pedido estornado; a solicitação NÃO se conclui sozinha (R-38) e a equipe a conclui", async () => {
    const o = await paid();
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: 1 });
    await panelRefund(o, o.total, true);
    expect((await orderOf(o.orderId)).status).toBe("refunded");
    const q = await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(q.status).toBe("approved");                                                       // sem estorno do ledger: nenhuma associação inventada
    // "Executar cancelamento" com o pedido já estornado: converge sem POST (já feito) — continua sem concluir por associação
    expect(await executeCancellation(admin, { requestId: r.id, idempotencyKey: `a10-cc-${r.id}` }, SEM_REAUT)).toEqual({ kind: "already_done" });
    expect(mp.posts).toBe(0);
    await changeAfterSalesStatus(admin, { id: r.id, to: "completed", version: q.version });  // conclusão humana, auditada
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("completed");
  });
  it("estorno `unknown` antigo (antes do A-10) + estorno total no painel: continua reservado e encerrável só pela ação do A-5", async () => {
    const o = await paid();
    Refunds.setCheckoutProRefundChannelForTests("infinity");                                 // linha antiga, criada antes da decisão
    mp.refundModes = ["http_401"];
    const u = await Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 1_000, idempotencyKey: `a10-u-${o.paymentId}` });
    Refunds.setCheckoutProRefundChannelForTests(null);
    expect(u.status).toBe("unknown");
    await panelRefund(o, o.total, true);
    expect((await db.paymentRefund.findUniqueOrThrow({ where: { id: u.refundId } })).status).toBe("unknown");
    expect((await payOf(o.paymentId)).status).toBe("refunded");
  });
});
