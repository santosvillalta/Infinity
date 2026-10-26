/**
 * Checkout Pro — COBRANÇAS da sessão (banco `_test`, serviços reais, Mercado Pago SIMULADO para preferências/cobranças e
 * `RefundMP` para estornos). Invariantes: cobrança só pela consulta POR ID e validada (identidade, conta, ambiente, moeda,
 * valor, meio — nunca por valor/data); uma linha local por id externo mesmo com webhook × retorno × job concorrentes;
 * primeira aprovação liquida UMA vez, as seguintes viram exceção visível sem estorno automático; disputa/status desconhecido
 * não regridem nem produzem efeito; retorno do navegador nunca confirma; cancelamento acompanha sem declarar encerramento.
 * Valores de K6 aqui são SIMULADOS.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as CC from "@/modules/payments/checkout-charges.service";
import * as Refunds from "@/modules/payments/refunds.service";
import { changeOrderStatus, cancelOrder, CHECKOUT_CHARGE_FULFILLMENT_BLOCK } from "@/modules/orders/orders.service";
import { runReadiness } from "@/modules/ops/readiness";
import { CHECKOUT_CHARGE_VERDICT_LABEL, CHECKOUT_SESSION_STATES, CHECKOUT_SESSION_STATE_LABEL, VERIFY_SESSION_BUTTON, checkoutProConfig, checkoutSessionAction, sessionNeedsChargeAction } from "@config/checkout-pro";
import { PAYMENT_EXCEPTION_LABEL } from "@config/payments";
import { getStock } from "@/modules/inventory/inventory.service";

const A = { id: "", email: "bia.cpc@exemplo.com" };
const ACCOUNT = "123456";
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: ACCOUNT };
let fake: FakeCheckoutPro; let mp: RefundMP;
const later = (min: number, from = new Date()) => new Date(from.getTime() + min * 60_000);
const order = () => orderFor(A.id, A.email, "awaiting_payment");
const charges = (orderId: string) => db.payment.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
const obs = (externalId: string) => db.checkoutChargeObservation.findUniqueOrThrow({ where: { externalId } });
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const exceptions = (orderId: string) => db.paymentException.findMany({ where: { orderId }, orderBy: { openedAt: "asc" } });
const sales = (orderId: string) => db.inventoryMovement.count({ where: { type: "sale", note: `pedido ${orderId}` } });
const webhook = (id: string, type = "payment") => Pay.handleWebhook("teste", {}, JSON.stringify({ type, data: { id } }), { "data.id": id });
/** Pedido aguardando pagamento + sessão aberta no Mercado Pago simulado. */
async function opened() {
  const o = await order();
  const v = await CS.openCheckoutSession(o.orderId);
  expect(v.state).toBe("open");
  const pref = fake.prefs.at(-1)! as Pref;
  const total = (await orderOf(o.orderId)).totalCents;
  return { ...o, sessionId: v.sessionId, pref, total };
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro(); mp = new RefundMP();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(mp); Pay.setCheckoutProObservableForTests(true); Pay.setRefundEffectsBarrierForTests(null);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  await truncateAll(); await db.$disconnect();
});

describe("1 — cartão aprovado e Pix", () => {
  it("cartão parcelado aprovado → webhook consulta POR ID, valida e cria UMA cobrança ligada; pedido pago e estoque baixado uma vez", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "card", installments: 6 });
    expect(await webhook(id)).toMatchObject({ accepted: true, processed: true });
    const [p] = await charges(o.orderId);
    expect(p).toMatchObject({ externalId: id, checkoutSessionId: o.sessionId, status: "approved", method: "credit_card", installments: 6, amountCents: o.total, creationStatus: "created", attemptKey: null, externalReference: null, cardLast4: null });
    expect(await orderOf(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: p.id });
    expect(await obs(id)).toMatchObject({ verdict: "linked", paymentId: p.id, sessionId: o.sessionId, disputeOpen: false });
    expect(await sales(o.orderId)).toBe(1);
    // replay do webhook / job: nada novo
    await webhook(id); await CC.discoverSessionCharges(o.sessionId, { trigger: "manual", now: later(5) });
    expect(await charges(o.orderId)).toHaveLength(1);
    expect(await sales(o.orderId)).toBe(1);
  });
  it("Pix pendente → pendente; depois aprovado pela descoberta periódica (sem webhook) → pago", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix", status: "pending", statusDetail: "pending_waiting_transfer" });
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });
    expect((await charges(o.orderId))[0]).toMatchObject({ externalId: id, method: "pix", status: "pending" });
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
    fake.set(id, { status: "approved", statusDetail: "accredited" });
    await db.checkoutSession.update({ where: { id: o.sessionId }, data: { nextDiscoveryAt: new Date(0) } });
    const r = await CC.runCheckoutProMaintenance(later(10));
    expect(r.discovery.linked).toBeGreaterThanOrEqual(1);
    expect((await orderOf(o.orderId)).status).toBe("paid");
  });
});

describe("1b — CP-07: saldo do Mercado Pago e cartão de débito pagam o pedido (decisão do dono, 26/10/2026)", () => {
  it.each([
    ["saldo em conta", "account_money" as const, "account_money", null],
    ["cartão de débito", "debit" as const, "debit_card", "debvisa"],
  ])("%s aprovado → UMA cobrança ligada, pedido pago, estoque baixado uma vez; replay sem efeito", async (_n, m, method, brand) => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: m });
    expect(await webhook(id)).toMatchObject({ accepted: true, processed: true });
    const [p] = await charges(o.orderId);
    expect(p).toMatchObject({ externalId: id, checkoutSessionId: o.sessionId, status: "approved", method, amountCents: o.total, cardBrand: brand });
    expect(await orderOf(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: p.id });
    expect(await obs(id)).toMatchObject({ verdict: "linked", paymentId: p.id });
    expect(await sales(o.orderId)).toBe(1);
    await webhook(id); await CC.discoverSessionCharges(o.sessionId, { trigger: "manual", now: later(5) });
    expect(await charges(o.orderId)).toHaveLength(1);
    expect(await sales(o.orderId)).toBe(1);
  });
  it("saldo com valor diferente continua retido (K7 igual): o meio aceito não relaxa valor", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "account_money", amountCents: o.total - 1 });
    await webhook(id);
    expect(await obs(id)).toMatchObject({ verdict: "held_amount", paymentId: null });
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
  });
  it("cobrança JÁ retida por meio (regra antiga) não vira paga numa nova consulta: held_method é persistente (pedido nº 2 de 25/10)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "prepaid" });
    await webhook(id);
    expect(await obs(id)).toMatchObject({ verdict: "held_method", paymentId: null });
    // a mesma cobrança, agora lida como um meio aceito (a regra mudou entre a 1ª e a 2ª consulta): continua retida
    fake.set(id, { paymentTypeId: "account_money", paymentMethodId: "account_money" });
    await webhook(id);
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual", hintChargeIds: [id], now: later(5) });
    expect(await obs(id)).toMatchObject({ verdict: "held_method", paymentId: null });
    // revisão do #149 (M-1): a trava se distingue de "meio não aceito" e deixa trilha (uma por troca de leitura, não por consulta)
    expect((await obs(id)).verdictDetail).toBe("held_sticky_method:prepaid_card:visa");
    const trilha = await db.auditLog.findMany({ where: { action: "checkout_charge.held_sticky", entityId: o.sessionId } });
    expect(trilha.length).toBeGreaterThanOrEqual(1);
    expect(trilha[0].after).toMatchObject({ externalId: id, verdict: "held_method", wouldBe: "linked", method: "account_money" });
    expect(await charges(o.orderId)).toHaveLength(0);
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
    expect(await sales(o.orderId)).toBe(0);
  });
});

describe("2 — N cobranças, duas aprovações e concorrência", () => {
  it("cartão recusado + Pix pendente + Pix aprovado = 3 cobranças ligadas; liquida UMA vez", async () => {
    const o = await opened();
    const rejected = fake.pay(o.pref, { method: "card", status: "rejected", statusDetail: "cc_rejected_insufficient_amount" });
    const pending = fake.pay(o.pref, { method: "pix", status: "pending" });
    const paid = fake.pay(o.pref, { method: "pix", status: "approved" });
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });
    const ps = await charges(o.orderId);
    expect(ps.map((p) => [p.externalId, p.status])).toEqual(expect.arrayContaining([[rejected, "rejected"], [pending, "pending"], [paid, "approved"]]));
    expect(ps).toHaveLength(3);
    expect(await orderOf(o.orderId)).toMatchObject({ status: "paid", settledPaymentId: ps.find((p) => p.externalId === paid)!.id });
    expect(await sales(o.orderId)).toBe(1);
  });
  it("DUAS aprovações: a 2ª abre exceção visível (order_already_paid), sem estorno automático e sem baixa em dobro", async () => {
    const o = await opened();
    const first = fake.pay(o.pref, { method: "card" });
    await webhook(first);
    const second = fake.pay(o.pref, { method: "pix" });
    await webhook(second);
    const ps = await charges(o.orderId);
    expect(ps.map((p) => p.status)).toEqual(["approved", "approved"]);
    expect((await orderOf(o.orderId)).settledPaymentId).toBe(ps[0].id);
    const ex = await exceptions(o.orderId);
    expect(ex).toHaveLength(1);
    expect(ex[0]).toMatchObject({ paymentId: ps[1].id, kind: "unmatched_provider_payment", status: "open" });
    expect((ex[0].detail as { reason: string }).reason).toBe("order_already_paid");
    expect(mp.posts).toBe(0);                                                             // nenhum estorno automático
    expect(await sales(o.orderId)).toBe(1);
  });
  /**
   * Portão "todos consultam antes de qualquer gravação" SEM contar um número fixo de consultas: abre quando cada participante
   * já CHEGOU à consulta (e fica preso no portão) ou TERMINOU sem consultar — quem terminou antes da abertura é exatamente quem
   * não consultou. Antes o portão esperava 4 consultas e o teste travava quando a verificação manual perdia a disputa pelo
   * intervalo mínimo da descoberta (`last_discovered_at`) para o retorno: sem dica e sem cobrança pendente ela devolve
   * `skipped/not_due` SEM consultar (comportamento correto de produção) e só 3 consultas chegavam (diagnóstico e estresse em
   * docs/evidence/checkout-pro-homolog-fixes/concurrency-flake/).
   */
  async function raceFourWays(o: Awaited<ReturnType<typeof opened>>, id: string) {
    let queried = 0; let finished = 0; let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    const check = () => { if (queried + finished === 4) release(); };
    fake.beforeGetCharge = async () => { queried += 1; check(); await gate; };
    const settle = <T,>(p: Promise<T>) => p.finally(() => { finished += 1; check(); });
    const rs = await Promise.allSettled([
      settle(webhook(id)), settle(CC.handleCheckoutProReturn(o.orderId, { paymentId: id, preferenceId: o.pref.preferenceId })),
      settle(CC.discoverSessionCharges(o.sessionId, { trigger: "manual" })), settle(CC.observeChargeById(id, "job")),
    ]);
    fake.beforeGetCharge = null;
    return { rs, queried };
  }
  async function assertOneLineOneSettlement(o: Awaited<ReturnType<typeof opened>>, id: string, queried: number) {
    expect(await charges(o.orderId)).toHaveLength(1);
    // revisão do PR #9: todas as consultas começaram ANTES de qualquer gravação; a que começou por último pode gravar primeiro e as
    // anteriores viram ANTIGAS (descartadas). Toda consulta FEITA é gravada OU descartada — nenhuma some, nenhuma sobrescreve a mais nova
    const stale = await db.auditLog.count({ where: { action: "checkout_charge.stale_observation_ignored", entityId: o.sessionId } });
    expect((await obs(id)).observations + stale).toBe(queried);
    expect(await sales(o.orderId)).toBe(1);
    expect((await orderOf(o.orderId)).status).toBe("paid");
  }
  it("CONCORRÊNCIA: webhook × retorno × job × verificação do cliente para a MESMA cobrança → uma linha, uma liquidação", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "card" });
    const { rs, queried } = await raceFourWays(o, id);
    expect(rs.filter((r) => r.status === "rejected")).toEqual([]);
    // 4 consultas, ou 3 quando o retorno ganha o intervalo mínimo e a verificação manual (sem dica, nada pendente) não consulta
    expect([3, 4]).toContain(queried);
    const manual = (rs[2] as PromiseFulfilledResult<CC.DiscoveryResult>).value;
    if (queried === 3) expect(manual).toMatchObject({ status: "skipped", code: "not_due", candidates: 0 });
    await assertOneLineOneSettlement(o, id, queried);
  });
  it("CONCORRÊNCIA (determinística): intervalo mínimo já ocupado → a verificação manual NÃO consulta; 3 consultas, uma linha, uma liquidação", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "card" });
    await db.checkoutSession.update({ where: { id: o.sessionId }, data: { lastDiscoveredAt: new Date() } });   // outra descoberta acabou de rodar
    const { rs, queried } = await raceFourWays(o, id);
    expect(rs.filter((r) => r.status === "rejected")).toEqual([]);
    expect(queried).toBe(3);                                                          // webhook, retorno (dica) e job
    expect((rs[2] as PromiseFulfilledResult<CC.DiscoveryResult>).value).toMatchObject({ status: "skipped", code: "not_due", candidates: 0 });
    await assertOneLineOneSettlement(o, id, 3);
  });
});

describe("3 — validação: divergência retém SEM efeito (nunca por valor/data)", () => {
  const cases: [string, Record<string, unknown>, string, string][] = [
    ["conta recebedora", { collectorId: "999" }, "held_account", "collector_mismatch"],
    ["moeda", { currencyId: "USD" }, "held_currency", "USD"],
    ["valor (K7)", { amountCents: 1 }, "held_amount", "expected_"],
    ["meio: pré-pago (K8)", { method: "prepaid" }, "held_method", "prepaid_card"],
    ["meio: Linha de Crédito / Mercado Crédito (K8)", { method: "credit_line" }, "held_method", "digital_currency"],
    ["ambiente: live_mode divergente do homologado", { liveMode: true }, "held_environment", "live_mode_mismatch"],
  ];
  it.each(cases)("%s → retida, nenhum pagamento, pedido aguardando, pendência no readiness", async (_n, patch, verdict, detail) => {
    const o = await opened();
    const id = fake.pay(o.pref, patch as never);
    expect(await webhook(id)).toMatchObject({ accepted: true, processed: true });
    expect(await charges(o.orderId)).toHaveLength(0);
    expect(await obs(id)).toMatchObject({ verdict, paymentId: null, sessionId: o.sessionId });
    expect((await obs(id)).verdictDetail).toContain(detail);
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
    const r = await runReadiness({ ...process.env });
    expect(r.checks.find((c) => c.id === "CHECKOUT_PRO_PENDING")).toMatchObject({ status: "WARNING" });
  });
  it("conta/ambiente divergente numa cobrança → a sessão deixa de entregar link (env_mismatch) e continua bloqueando", async () => {
    const o = await opened();
    await webhook(fake.pay(o.pref, { collectorId: "999" }));
    expect(await db.checkoutSession.findUniqueOrThrow({ where: { id: o.sessionId } })).toMatchObject({ state: "env_mismatch", checkoutUrl: null });
    expect((await CS.openCheckoutSession(o.orderId)).reused).toBe(true);
  });
  it("identidade: referência de OUTRA sessão via merchant order desta preferência → held_identity; ref inexistente (INFS) → órfã visível", async () => {
    const a = await opened();
    const b = await opened();
    const id = fake.pay(a.pref);
    fake.set(id, { externalReference: b.pref.externalReference });                  // MO diz preferência A, referência diz B
    await CC.discoverSessionCharges(a.sessionId, { trigger: "manual", hintChargeIds: [id] });
    expect(await charges(a.orderId)).toHaveLength(0);
    expect(await obs(id)).toMatchObject({ verdict: "held_identity", verdictDetail: "reference_mismatch", sessionId: a.sessionId, paymentId: null });
    // vista pela sessão B (referência exata), a MO aponta a preferência de A: B não liga uma cobrança já observada para A
    await CC.discoverSessionCharges(b.sessionId, { trigger: "manual", hintChargeIds: [id] });
    expect(await charges(b.orderId)).toHaveLength(0);
    // e se B observar PRIMEIRO: a merchant order é consultada por id e a preferência discorda → retida, nunca ligada a B
    const c2 = await opened(); const d2 = await opened();
    const id2 = fake.pay(c2.pref);
    fake.set(id2, { externalReference: d2.pref.externalReference });
    await CC.discoverSessionCharges(d2.sessionId, { trigger: "manual", hintChargeIds: [id2] });
    expect(await charges(d2.orderId)).toHaveLength(0);
    expect(await obs(id2)).toMatchObject({ verdict: "held_identity", verdictDetail: "merchant_order_other_preference", paymentId: null });
    const orphan = fake.pay("INFS-999999-00000000-0000-4000-8000-000000000000");
    expect(await webhook(orphan)).toMatchObject({ processed: true });
    expect(await obs(orphan)).toMatchObject({ verdict: "held_identity", verdictDetail: "session_not_found", sessionId: null, paymentId: null });
  });
  it("homologação SEM valor homologado de K6: cobrança aceita (registrado como ok_homologation_…); produção exige o valor", async () => {
    CS.setCheckoutProForTests({ observed: { homologation: { liveMode: null, isTest: null }, production: { liveMode: null, isTest: null } } });
    const o = await opened();
    const id = fake.pay(o.pref);
    await webhook(id);
    expect(await obs(id)).toMatchObject({ verdict: "linked" });
    expect((await obs(id)).verdictDetail).toMatch(/^ok_homologation_/);
    expect(CC.validateCharge({ id: "s", orderId: "o", externalReference: "R", preferenceId: null, amountCents: 100, expectedAccountId: ACCOUNT, expectedEnvironment: "production", state: "open" },
      { externalId: "1", status: "approved", statusDetail: null, amountCents: 100, currencyId: "BRL", collectorId: ACCOUNT, liveMode: true, externalReference: "R", merchantOrderId: null,
        paymentTypeId: "credit_card", paymentMethodId: "visa", installments: 1, feeCents: null, netCents: null, providerUpdatedAt: null, raw: {} }, [], CS.observedValues()))
      .toMatchObject({ verdict: "held_environment" });
  });
});

describe("4 — retorno do navegador nunca confirma", () => {
  it("retorno com payment_id de cobrança de OUTRO pedido → nada; preference_id de outro pedido → não correlacionado", async () => {
    const a = await opened();
    const b = await opened();
    const idB = fake.pay(b.pref);
    expect(await CC.handleCheckoutProReturn(a.orderId, { paymentId: idB, preferenceId: a.pref.preferenceId })).toMatchObject({ status: "checked" });
    expect(await charges(a.orderId)).toHaveLength(0);
    expect((await orderOf(a.orderId)).status).toBe("awaiting_payment");
    expect(await CC.handleCheckoutProReturn(a.orderId, { paymentId: idB, preferenceId: b.pref.preferenceId })).toMatchObject({ status: "not_correlated" });
    expect(await db.auditLog.count({ where: { action: "checkout_charge.hint_not_correlated", entityId: a.sessionId } })).toBe(1);
  });
  it("retorno de 'aprovado' com cobrança ainda PENDENTE no gateway → continua pendente (só a consulta decide)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix", status: "pending" });
    await CC.handleCheckoutProReturn(o.orderId, { paymentId: id, preferenceId: o.pref.preferenceId });
    expect((await charges(o.orderId))[0].status).toBe("pending");
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
  });
  it("retorno com id malformado e sem sessão → nenhuma consulta externa", async () => {
    const o = await order();
    expect(await CC.handleCheckoutProReturn(o.orderId, { paymentId: "1 OR 1=1", preferenceId: null })).toEqual({ status: "no_session" });
    expect(fake.getChargeCalls).toBe(0);
  });
  it("limite de frequência por pedido nas ações do cliente", async () => {
    const o = await opened();
    const access = { customerId: A.id };
    let limited = false;
    for (let i = 0; i < 10 && !limited; i++) limited = await CC.verifyCheckoutProAsCustomer(access, o.orderId).then(() => false, (e) => e instanceof CC.CheckoutProRateLimitedError);
    expect(limited).toBe(true);
    await expect(CC.verifyCheckoutProAsCustomer({ customerId: null, ownedOrderIds: [] }, o.orderId)).rejects.toThrow(/não encontrad/);
  });
});

describe("5 — timeout e queda em cada fronteira (recuperação sem POST duplicado)", () => {
  it("busca de pagamentos fora do ar / incompleta → inconclusiva (nada concluído); a próxima rodada encontra", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    fake.chargeSearchDown = true; fake.moSearchDown = true;
    const r1 = await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });
    expect(r1).toMatchObject({ complete: false, linked: 0 });
    expect(r1.code).toMatch(/payments_timeout/);
    fake.chargeSearchDown = false; fake.moSearchDown = false; fake.chargeSearchIncomplete = true;
    const r2 = await CC.discoverSessionCharges(o.sessionId, { trigger: "manual", now: later(1) });
    expect(r2.complete).toBe(false);                                                 // lista incompleta nunca prova ausência
    expect(r2.linked).toBe(1);                                                      // o que foi encontrado é registrado
    expect((await charges(o.orderId)).map((p) => p.externalId)).toEqual([id]);
    expect(fake.calls).toBe(1);
  });
  it("consulta POR ID falha para uma cobrança → as outras seguem; a falhada entra na próxima rodada", async () => {
    const o = await opened();
    const a = fake.pay(o.pref, { method: "pix", status: "pending" });
    const b = fake.pay(o.pref, { method: "card" });
    fake.chargeGetDown.add(b);
    const r = await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });
    expect(r).toMatchObject({ errors: 1, linked: 1, complete: false });
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
    fake.chargeGetDown.clear();
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual", now: later(1) });
    expect((await charges(o.orderId)).map((p) => p.externalId).sort()).toEqual([a, b].sort());
    expect((await orderOf(o.orderId)).status).toBe("paid");
  });
  it("webhook: consulta falha → 500 e evento NÃO processado; o reenvio do gateway processa (efeito único)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    fake.chargeGetDown.add(id);
    const body = JSON.stringify({ type: "payment", data: { id } });
    await expect(Pay.handleWebhook("teste", {}, body, { "data.id": id })).rejects.toThrow();
    fake.chargeGetDown.clear();
    expect(await webhook(id)).toMatchObject({ processed: true });
    expect(await charges(o.orderId)).toHaveLength(1);
  });
  it("queda entre gravar a cobrança e aplicar a situação → a descoberta seguinte liquida (uma vez)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    // estado deixado pela queda: linha ligada ainda `pending` + observação
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste-cp", method: "credit_card", status: "pending", amountCents: o.total, externalId: id, checkoutSessionId: o.sessionId } });
    await db.checkoutChargeObservation.create({ data: { externalId: id, sessionId: o.sessionId, orderId: o.orderId, paymentId: p.id, verdict: "linked", firstSource: "webhook", lastSource: "webhook" } });
    await Pay.pollPendingPayments(0);                                                // o polling direto NÃO toca cobrança de sessão
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("pending");
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("approved");
    expect(await charges(o.orderId)).toHaveLength(1);
    expect(await sales(o.orderId)).toBe(1);
  });
  it("sessão unknown (resposta perdida): a cobrança paga é encontrada pela REFERÊNCIA mesmo antes de achar a preferência; nenhum 2º POST", async () => {
    const o = await order();
    fake.modes = ["exec_timeout"];
    const v = await CS.openCheckoutSession(o.orderId);
    expect(v.state).toBe("unknown");
    fake.searchLag = true;                                                           // a busca de preferências ainda não achou
    const id = fake.pay(fake.prefs[0], { method: "pix" });
    await CC.verifyCheckoutProAsCustomer({ customerId: A.id }, o.orderId);
    expect((await charges(o.orderId)).map((p) => p.externalId)).toEqual([id]);
    expect((await orderOf(o.orderId)).status).toBe("paid");
    expect(fake.calls).toBe(1);
  });
});

describe("6 — pagamento tardio, cancelamento e prazo", () => {
  it("aprovação DEPOIS da reserva vencida e sem estoque → pago com paid_without_stock; expedição bloqueada", async () => {
    const o = await opened();
    await db.stockReservation.updateMany({ where: { orderId: o.orderId }, data: { status: "released" } });
    const avail = (await getStock(ctx.productId)).available;
    await db.inventoryMovement.create({ data: { productId: ctx.productId, type: "out", quantity: -avail } });
    try {
      await CS.markElapsedCheckoutSessions(later(31));
      await webhook(fake.pay(o.pref, { method: "pix" }));
      expect((await orderOf(o.orderId)).status).toBe("paid");
      expect((await exceptions(o.orderId)).map((e) => e.kind)).toEqual(["paid_without_stock"]);
      await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow();
    } finally { await db.inventoryMovement.create({ data: { productId: ctx.productId, type: "in_", quantity: avail } }); }
  });
  it("cancelamento: pede fim da vigência e cancela a cobrança pendente no gateway, status só pela consulta; aprovação posterior = exceção", async () => {
    const o = await opened();
    const pend = fake.pay(o.pref, { method: "pix", status: "pending" });
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });
    await cancelOrder(admin, o.orderId, "cliente desistiu");
    expect(fake.expireCalls.map((x) => x.preferenceId)).toEqual([o.pref.preferenceId]);
    expect(fake.cancelCalls).toEqual([pend]);
    expect((await charges(o.orderId))[0].status).toBe("cancelled");                 // lido de volta na consulta
    expect((await orderOf(o.orderId)).status).toBe("cancelled");
    const s = await db.checkoutSession.findUniqueOrThrow({ where: { id: o.sessionId } });
    expect(s).toMatchObject({ state: "open", expireRequestCode: "requested" });     // pedido de expiração NÃO encerra (K2)
    await webhook(fake.pay(o.pref, { method: "card" }));                             // o link ainda foi usado
    expect((await orderOf(o.orderId)).status).toBe("cancelled");
    expect((await exceptions(o.orderId)).map((e) => e.kind)).toEqual(["paid_on_cancelled_order"]);
  });
  it("cancelamento: cobrança pendente que o gateway NÃO cancelou fica pendente (nada é declarado sem prova)", async () => {
    const o = await opened();
    fake.cancelEffective = false;
    fake.pay(o.pref, { method: "pix", status: "pending" });
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });
    await cancelOrder(admin, o.orderId, "teste");
    expect((await charges(o.orderId))[0].status).toBe("pending");
  });
  it("cancelamento recusado com sessão de criação não confirmada (pode existir link pagável)", async () => {
    const o = await order();
    fake.modes = ["lost_before"];
    await CS.openCheckoutSession(o.orderId);
    await expect(cancelOrder(admin, o.orderId, "x")).rejects.toThrow(/ainda não foi confirmado/);
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
  });
  // R-90 (decisão do dono, 10/10: "por ora, cancelar e refazer"): o rótulo do painel manda o que o sistema permite
  it("R-90: rótulos do painel — sem \"pagamento manual\" (não existe); conferir no MP antes de cancelar; devolução só no MP; criação não confirmada não cancela", () => {
    const elapsed = CHECKOUT_SESSION_STATE_LABEL.term_elapsed.action!; const unknown = CHECKOUT_SESSION_STATE_LABEL.unknown.action!;
    for (const t of [elapsed, unknown]) {
      expect(t).not.toMatch(/combine o pagamento manualmente|registr\w* (o )?pagamento/i);
      expect(t).toContain(`“${VERIFY_SESSION_BUTTON}”`);                     // o nome REAL do botão do painel
      expect(t).toMatch(/pedido novo/);
    }
    expect(elapsed).toMatch(/inconclusiva, confira no painel do Mercado Pago pela referência .* antes de cancelar/);
    expect(elapsed).toMatch(/^Prazo vencido não prova que não haverá pagamento: /);          // sem código interno (aprovação do dono)
    expect(elapsed).not.toMatch(/\bK\d\b/);
    expect(elapsed).toMatch(/cancele este pedido \(o cliente recebe o e-mail de cancelamento\)/);
    // revisão do PR #53 (BAIXA-3): o pagamento tardio aparece como exceção OU como cobrança retida
    expect(elapsed).toMatch(/Depois de cancelado, pagamento que chegar aparece neste pedido \(como exceção ou como cobrança retida\), com o dinheiro preservado; a devolução é feita só no painel do Mercado Pago\./);
    expect(unknown).toMatch(/não pode ser cancelado enquanto a criação não for confirmada \(a verificação pode nunca confirmar\)/);
    expect(unknown).toMatch(new RegExp(`vence no prazo normal \\(${checkoutProConfig.termMinutes} min\\) e eles voltam ao estoque`));   // não "seguem separados"
    expect(unknown).not.toMatch(/cancele este pedido/);
  });
  it("R-90 (MÉDIA-1) + R-101 (c): orientação de cancelar/refazer SÓ com o pedido aguardando; fora disso, uma linha NEUTRA por situação", () => {
    const pago = ["paid", "preparing", "shipped", "delivered"];
    const viva = ["creating", "open", "term_elapsed", "unknown", "env_mismatch"];   // sessões que ainda podem receber pagamento
    for (const st of CHECKOUT_SESSION_STATES) {
      expect(checkoutSessionAction(st, "awaiting_payment"), st).toBe(CHECKOUT_SESSION_STATE_LABEL[st].action);   // R-90, sem mudança
      for (const os of pago) {
        const a = checkoutSessionAction(st, os);
        // revisão do PR #53 (MÉDIA-1): sem "antiga"; conta/ambiente divergente manda revisar a configuração
        if (st === "env_mismatch") { expect(a, `${st}/${os}`).toMatch(/[Rr]evise a configuração e o painel do Mercado Pago/); }
        else if (viva.includes(st)) { expect(a, `${st}/${os}`).toMatch(/^Pedido já pago: esta sessão não exige ação\.$/); }
        else expect(a, `${st}/${os}`).toBeUndefined();
      }
      const c = checkoutSessionAction(st, "cancelled");
      if (viva.includes(st)) {
        expect(c, st).toMatch(/pagamento que chegar por esta sessão aparece neste pedido \(como exceção ou como cobrança retida\), com o dinheiro preservado/);
        expect(c, st).toMatch(/só no painel do Mercado Pago/);
        expect(c, st).not.toMatch(/cancele este pedido/i);
      } else expect(c, st).toBeUndefined();
      expect(checkoutSessionAction(st, "refunded"), st).toBeUndefined();                  // nada decidido: o painel não inventa
    }
    expect(checkoutSessionAction("estado-desconhecido", "awaiting_payment")).toBeUndefined();
  });
  // conferência do delta do PR #53 (MÉDIA-A); separado em dois na conferência de 8e9ca2c (BAIXA-2), cada um com a asserção
  // positiva — a mesma conta que o painel faz: sessão + cobranças observadas + exceções abertas do pedido
  const panelLine = async (orderId: string, sessionId: string) => {
    const s = await db.checkoutSession.findUniqueOrThrow({ where: { id: sessionId }, select: { state: true, chargeObservations: { select: { verdict: true, disputeOpen: true } } } });
    const open = (await exceptions(orderId)).filter((e) => e.status === "open").length;
    return checkoutSessionAction(s.state, (await orderOf(orderId)).status, sessionNeedsChargeAction(s.chargeObservations, open))!;
  };
  it("MÉDIA-A (a): pedido pago + 2ª aprovação pelo mesmo link (exceção aberta) — a linha da sessão aponta a pendência, nunca \"não exige ação\"", async () => {
    const dupla = await opened();
    await webhook(fake.pay(dupla.pref, { method: "card" })); await webhook(fake.pay(dupla.pref, { method: "pix" }));
    expect((await exceptions(dupla.orderId)).map((e) => e.kind)).toEqual(["unmatched_provider_payment"]);
    const l = await panelLine(dupla.orderId, dupla.sessionId);
    expect(l).not.toMatch(/não exige ação/);
    expect(l).toMatch(/há pendência de pagamento \(cobrança retida, em disputa ou aviso de exceção\)/);
  });
  it("MÉDIA-A (b): Pix pago depois do prazo e sem estoque (pago com exceção aberta) — a linha da sessão aponta a pendência", async () => {
    const tardio = await opened();
    await db.stockReservation.updateMany({ where: { orderId: tardio.orderId }, data: { status: "released" } });
    const avail = (await getStock(ctx.productId)).available;
    await db.inventoryMovement.create({ data: { productId: ctx.productId, type: "out", quantity: -avail } });
    try {
      await CS.markElapsedCheckoutSessions(later(31));
      await webhook(fake.pay(tardio.pref, { method: "pix" }));
      expect((await exceptions(tardio.orderId)).map((e) => e.kind)).toEqual(["paid_without_stock"]);
      expect((await orderOf(tardio.orderId)).status).toBe("paid");
      const l = await panelLine(tardio.orderId, tardio.sessionId);
      expect(l).not.toMatch(/não exige ação/);
      expect(l).toMatch(/há pendência de pagamento \(cobrança retida, em disputa ou aviso de exceção\)/);
    } finally { await db.inventoryMovement.create({ data: { productId: ctx.productId, type: "in_", quantity: avail } }); }
  });
  it("R-101 (a): cobrança retida por VALOR ou por MEIO não promete registro manual; manda conferir e devolver no painel do Mercado Pago", () => {
    for (const v of ["held_amount", "held_method"] as const) {
      const a = CHECKOUT_CHARGE_VERDICT_LABEL[v]!.action!;
      expect(a, v).not.toMatch(/registre manualmente|Decida manualmente/i);
      expect(a, v).toMatch(/painel do Mercado Pago/);
      expect(a, v).toMatch(/não existe registro manual de pagamento/);
    }
  });
  it("R-101 (b): a exceção de pagamento em pedido cancelado diz ONDE devolver (painel do Mercado Pago) e como encerrar", () => {
    const a = PAYMENT_EXCEPTION_LABEL.paid_on_cancelled_order.action;
    expect(a).toMatch(/pelo painel do Mercado Pago \(a Infinity não estorna pagamento de pedido cancelado\)/);
    expect(a).toMatch(/Verificar devolução no Mercado Pago/);
    expect(a).toMatch(/só encerra com o valor devolvido/);
  });
  it("R-90: o procedimento do rótulo funciona — prazo vencido → cancelar conclui (estoque devolvido); pagamento tardio do link antigo = exceção, pagamento preservado, nenhum estorno, sessão segue vencida", async () => {
    const o = await opened();
    expect(await CS.markElapsedCheckoutSessions(later(31))).toBeGreaterThanOrEqual(1);
    expect((await db.checkoutSession.findUniqueOrThrow({ where: { id: o.sessionId } })).state).toBe("term_elapsed");
    await cancelOrder(admin, o.orderId, "prazo do link vencido: cliente refaz o pedido");
    expect((await orderOf(o.orderId)).status).toBe("cancelled");
    expect(await db.stockReservation.count({ where: { orderId: o.orderId, status: "active" } })).toBe(0);   // estoque devolvido
    expect(fake.expireCalls.map((x) => x.preferenceId)).toEqual([o.pref.preferenceId]);   // fim da vigência pedido (melhor esforço)
    await webhook(fake.pay(o.pref, { method: "card" }));                                   // o cliente ainda usou o link antigo
    expect((await orderOf(o.orderId)).status).toBe("cancelled");
    expect((await exceptions(o.orderId)).map((e) => e.kind)).toEqual(["paid_on_cancelled_order"]);
    expect((await charges(o.orderId)).map((p) => p.status)).toContain("approved");          // dinheiro preservado (registrado, visível)
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(0);        // nenhum estorno automático
    const s = await db.checkoutSession.findUniqueOrThrow({ where: { id: o.sessionId } });
    expect(s.state).toBe("term_elapsed");                                                    // a sessão não "fecha" sozinha (K2)…
    expect(checkoutSessionAction(s.state, "cancelled")).not.toMatch(/cancele este pedido/i);   // …e o painel não manda cancelar de novo (R-101 c: linha neutra)
  });
  it("R-90 (revisão do PR #36): Mercado Pago FORA ao cancelar — o cancelamento segue (por isso o rótulo manda conferir antes); o pedido de fim de vigência fica registrado como falha", async () => {
    const o = await opened();
    expect(await CS.markElapsedCheckoutSessions(later(31))).toBeGreaterThanOrEqual(1);
    fake.expireFails = true; fake.chargeSearchDown = true; fake.moSearchDown = true;        // fim de vigência E consultas falham
    await cancelOrder(admin, o.orderId, "prazo do link vencido");
    expect((await orderOf(o.orderId)).status).toBe("cancelled");
    const s = await db.checkoutSession.findUniqueOrThrow({ where: { id: o.sessionId } });
    expect(s.expireRequestCode).toBe("unknown_timeout");                                    // nada declarado: a falha fica registrada
    fake.chargeSearchDown = false; fake.moSearchDown = false;
    await webhook(fake.pay(o.pref, { method: "pix" }));
    expect((await exceptions(o.orderId)).map((e) => e.kind)).toEqual(["paid_on_cancelled_order"]);
  });
});

describe("7 — disputa, estorno, prova e trabalhador antigo", () => {
  // A-10: o padrão recusa estorno de cobrança do Checkout Pro pela Infinity (provado em checkout-pro-a10.test.ts). Este bloco
  // prova as proteções do caminho de estorno que CONTINUA existindo atrás da reversão deliberada (`refundChannel = "infinity"`).
  beforeEach(() => { Refunds.setCheckoutProRefundChannelForTests("infinity"); });
  afterAll(() => { Refunds.setCheckoutProRefundChannelForTests(null); });
  it("aprovado → in_mediation → charged_back: status NÃO regride nem vira chargeback (K4); expedição bloqueada e CONTINUA bloqueada após 'approved' (contestação não encerra sozinha)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    await webhook(id);
    const [p] = await charges(o.orderId);
    fake.set(id, { status: "in_mediation" }); await webhook(id);
    expect(await db.payment.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: "approved" });
    expect(await obs(id)).toMatchObject({ disputeOpen: true, providerStatus: "in_mediation" });
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(CHECKOUT_CHARGE_FULFILLMENT_BLOCK);   // 1ª barreira (serviço)
    await expect(db.order.update({ where: { id: o.orderId }, data: { status: "preparing" } })).rejects.toThrow(/provider_dispute/);   // 2ª barreira
    fake.set(id, { status: "charged_back", statusDetail: "in_process" }); await webhook(id);
    expect(await db.payment.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: "approved" });
    expect((await orderOf(o.orderId)).status).toBe("paid");
    // revisão do PR #9: depois de `charged_back` a semântica de encerramento não está comprovada (K4) — o "approved" seguinte
    // não libera; a mediação resolvida (sem contestação) libera: checkout-pro-review1.test.ts A4
    fake.set(id, { status: "approved", statusDetail: "accredited" }); await webhook(id);
    expect(await obs(id)).toMatchObject({ disputeOpen: true, disputeKind: "charged_back" });
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(CHECKOUT_CHARGE_FULFILLMENT_BLOCK);
  });
  it("status DESCONHECIDO ou regressivo do gateway não muda nada (aprovado não volta a pendente/recusado)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    await webhook(id);
    for (const st of ["status_novo", "pending", "rejected", "cancelled"]) { fake.set(id, { status: st }); await webhook(id); }
    expect((await charges(o.orderId))[0].status).toBe("approved");
    expect((await orderOf(o.orderId)).status).toBe("paid");
    expect(await db.auditLog.count({ where: { action: "payment.status.regression_ignored" } })).toBeGreaterThanOrEqual(3);
  });
  it("estorno PARCIAL pelo ledger + gateway ainda 'approved' → parcial preservado; estorno TOTAL confirmado → efeitos uma vez", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    mp.paidOf.set(id, o.total);
    await webhook(id);
    const [p] = await charges(o.orderId);
    await Pay.refundPayment(admin, p.id, 1_000);
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("partially_refunded");
    await webhook(id);                                                               // gateway segue "approved" no parcial
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("partially_refunded");
    await Pay.refundPayment(admin, p.id, o.total - 1_000);
    fake.set(id, { status: "refunded" }); await webhook(id); await webhook(id);
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("refunded");
    expect((await orderOf(o.orderId)).status).toBe("refunded");
    expect(mp.moneyOut(id)).toBe(o.total);                                            // nunca mais que o pago
  });
  it("PROVA insuficiente: gateway diz 'refunded' com valor divergente → retida (sem efeito de estorno)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    await webhook(id);
    fake.set(id, { status: "refunded", amountCents: o.total + 1 }); await webhook(id);
    expect((await charges(o.orderId))[0].status).toBe("approved");
    expect(await obs(id)).toMatchObject({ verdict: "held_amount" });
    expect((await orderOf(o.orderId)).status).toBe("paid");
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow();   // revalidação falhou = expedição bloqueada
  });
  it("TRABALHADOR ANTIGO × observação nova: efeitos do estorno pausados após ler a obrigação; disputa chega no meio → sem chargeback, efeitos uma vez", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    mp.paidOf.set(id, o.total);
    await webhook(id);
    const [p] = await charges(o.orderId);
    mp.panel(id, o.total);                                                           // estorno total feito no painel do gateway
    let reached!: () => void; const hit = new Promise<void>((r) => { reached = r; });
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let used = false;
    Pay.setRefundEffectsBarrierForTests(async () => { if (used) return; used = true; reached(); await gate; });
    fake.set(id, { status: "refunded" });
    const worker = webhook(id);                                                      // lê a obrigação e pausa
    await hit;
    fake.set(id, { status: "charged_back", statusDetail: "in_process" });
    await webhook(id);                                                               // observação nova durante o trabalho antigo
    release(); await worker;
    Pay.setRefundEffectsBarrierForTests(null);
    const after = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.status).toBe("refunded");                                          // nunca "chargeback" sem K4
    expect(await obs(id)).toMatchObject({ disputeOpen: true });
    expect((await orderOf(o.orderId)).status).toBe("refunded");
    expect(await db.auditLog.count({ where: { action: "order.status.refunded", entityId: o.orderId } })).toBeLessThanOrEqual(1);
  });
});

describe("8 — notificação de merchant order, prontidão e job", () => {
  it("merchant_order ASSINADO → consulta a MO por id e descobre as cobranças da preferência (sem usar o corpo)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix" });
    const moId = fake.charges.get(id)!.merchantOrderId!;
    expect(await webhook(moId, "merchant_order")).toMatchObject({ accepted: true, processed: true });
    expect((await charges(o.orderId)).map((p) => p.externalId)).toEqual([id]);
    expect((await orderOf(o.orderId)).status).toBe("paid");
    // tipo desconhecido segue ignorado, sem consulta
    expect(await webhook("123", "topic_chargebacks_wh")).toMatchObject({ processed: false, reason: "tipo de evento ignorado" });
  });
  it("revisão do PR #9: sessão `creating` antiga (processo caiu no POST, mas a preferência saiu e foi paga) → o job a põe na descoberta e a cobrança é ligada", async () => {
    const o = await order();
    const total = (await orderOf(o.orderId)).totalCents;
    const id = randomUUID(); const ref = `INFS-${o.orderNumber}-${id}`;
    await db.checkoutSession.create({ data: { id, orderId: o.orderId, gateway: fake.id, state: "creating", amountCents: total, methods: ["credit_card", "pix"],
      idempotencyKey: `cps-${id}`, externalReference: ref, expectedEnvironment: "homologation", expectedAccountId: ACCOUNT, termEndsAt: later(20), createdAt: later(-10) } });
    const chargeId = fake.pay(ref, { method: "pix", amountCents: total });
    expect(await CS.reconcileCheckoutSession(id, { trigger: "job" })).toMatchObject({ status: "unknown" });   // preferência não achada (K1)
    await CC.discoverSessionCharges(id, { trigger: "job", now: later(6) });                                    // antes: nunca entrava na descoberta
    expect((await charges(o.orderId)).map((p) => p.externalId)).toEqual([chargeId]);
    expect((await orderOf(o.orderId)).status).toBe("paid");
  });
  it("revisão do PR #9: formato LEGADO assinado (`{resource, topic}`) — `topic` decide o tipo: merchant order é consultada como MO", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix" });
    const moId = fake.charges.get(id)!.merchantOrderId!;
    const legacy = (topic: string, rid: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ resource: `https://api.mercadolibre.com/merchant_orders/${rid}`, topic }), { "data.id": rid, topic });
    expect(await legacy("merchant_order", moId)).toMatchObject({ accepted: true, processed: true });   // antes: tratado como PAGAMENTO
    expect((await charges(o.orderId)).map((p) => p.externalId)).toEqual([id]);
    expect((await orderOf(o.orderId)).status).toBe("paid");
    expect(await legacy("chargebacks", "123")).toMatchObject({ processed: false, reason: "tipo de evento ignorado" });
  });
  it("prontidão: desligado = READY; ligado sem conta = BLOCKED; homologação em runtime de produção = BLOCKED; produção sem K1/K6 = BLOCKED", async () => {
    const { checkoutProConfigCheck } = await import("@/modules/ops/readiness");
    CS.setCheckoutProForTests({ observed: null });
    expect(checkoutProConfigCheck({})).toMatchObject({ status: "READY" });
    expect(checkoutProConfigCheck({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation" })).toMatchObject({ status: "BLOCKED" });
    expect(checkoutProConfigCheck({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", MP_EXPECTED_ACCOUNT_ID: "1", NODE_ENV: "production", APP_ENV: "production" })).toMatchObject({ status: "BLOCKED" });
    expect(checkoutProConfigCheck({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", MP_EXPECTED_ACCOUNT_ID: "1", NODE_ENV: "test" })).toMatchObject({ status: "WARNING" });
    // sem a prova de K1/K6 (contratos como antes de 25/10/2026): bloqueado; com a configuração atual (K1/K6 comprovados): não
    CS.setCheckoutProForTests({ contracts: Object.fromEntries(["K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8"].map((k) => [k, { proven: false }])) as never });
    try {
      const prod = checkoutProConfigCheck({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", MP_EXPECTED_ACCOUNT_ID: "1" });
      expect(prod).toMatchObject({ status: "BLOCKED" });
      expect(prod.detail).toMatch(/K1, K6/);
    } finally { CS.setCheckoutProForTests({ contracts: null }); }
    const agora = checkoutProConfigCheck({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", MP_EXPECTED_ACCOUNT_ID: "1" });
    expect(agora).toMatchObject({ status: "READY" });
    expect(agora.detail).not.toMatch(/K1|K6/);
  });
  it("job registrado no worker (trava própria) e sem sessões devidas não consulta o gateway", async () => {
    const { JOBS } = await import("@/jobs/runner");
    expect(JOBS.find((j) => j.name === "checkout-pro")).toMatchObject({ lockKey: 22_009 });
    await db.checkoutSession.updateMany({ data: { nextDiscoveryAt: null } });
    await db.$executeRaw`UPDATE checkout_sessions SET next_reconcile_at = now() + interval '1 year' WHERE state = 'unknown'`;
    const before = fake.chargeSearches + fake.getChargeCalls;
    await CC.runCheckoutProMaintenance(new Date());
    expect(fake.chargeSearches + fake.getChargeCalls).toBe(before);
  });
});

describe("9 — fluxo da cobrança direta preservado com o Checkout Pro configurado", () => {
  it("produção sem K1 (sem gateway de Checkout Pro): webhook de cobrança direta ainda não ligada segue o fluxo R-37 (sem 500)", async () => {
    CS.setCheckoutProForTests({ gateway: null, env: { ...ON, CHECKOUT_PRO_ENABLED: false, MP_EXPECTED_ENVIRONMENT: "production" } });
    const o = await order();
    const direct = await Pay.payOrder({ orderId: o.orderId, method: "pix" });     // R-37 (Checkout Pro desligado)
    const ext = mp.charges[0].externalId;
    await db.payment.update({ where: { id: direct.paymentId }, data: { externalId: null, creationStatus: "unknown" } });   // resposta perdida
    mp.charges[0].status = "approved";
    expect(await webhook(ext)).toMatchObject({ accepted: true, processed: true, paymentId: direct.paymentId });
    expect((await orderOf(o.orderId)).status).toBe("paid");
  });
});
