/**
 * Checkout Pro — 1ª revisão independente do PR #9 (sobre `60fe798`). Reproduções DETERMINÍSTICAS (banco `_test`, Mercado Pago
 * simulado). Cada uma falha no SHA revisado (evidência em docs/evidence/checkout-pro-review1/) e passa com a correção:
 *  A. disputa sobrevive a status desconhecido; consulta ANTIGA não limpa disputa nem sobrescreve observação nova; retenção mais
 *     nova vence o trabalhador que registrou antes e aplica depois; só resolução VÁLIDA E ATUAL libera o bloqueio;
 *  B. nenhum estorno NOVO (reserva ou POST, gateway ou manual) com disputa registrada no pagamento-alvo, decidido sob o lock do
 *     pedido; replay e conciliação de operações existentes seguem; cobrança adicional em disputa não bloqueia o pagamento legítimo.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, raceOnOrderLock, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as CC from "@/modules/payments/checkout-charges.service";
import * as Refunds from "@/modules/payments/refunds.service";
import { changeOrderStatus, refundOrder } from "@/modules/orders/orders.service";

const A = { id: "", email: "caio.cpr1@exemplo.com" };
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };
let fake: FakeCheckoutPro; let mp: RefundMP;
const charges = (orderId: string) => db.payment.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
const obs = (externalId: string) => db.checkoutChargeObservation.findUniqueOrThrow({ where: { externalId } });
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const webhook = (id: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });
const blocked = (orderId: string) => db.$queryRaw<{ v: string | null }[]>`SELECT checkout_charge_fulfillment_block(${orderId}::uuid) AS v`.then((r) => r[0].v);
const refundsOf = (paymentId: string) => db.paymentRefund.count({ where: { paymentId } });
function gate() { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); let hit!: () => void; const reached = new Promise<void>((r) => { hit = r; }); return { p, open, reached, hit }; }
async function opened() {
  const o = await orderFor(A.id, A.email, "awaiting_payment");
  const v = await CS.openCheckoutSession(o.orderId);
  expect(v.state).toBe("open");
  return { ...o, sessionId: v.sessionId, pref: fake.prefs.at(-1)! as Pref, total: (await orderOf(o.orderId)).totalCents };
}
/** Pedido pago por cobrança do Checkout Pro (cartão aprovado, consultado por id). */
async function paid() {
  const o = await opened();
  const id = fake.pay(o.pref);
  mp.paidOf.set(id, o.total);
  await webhook(id);
  const [p] = await charges(o.orderId);
  expect(p.status).toBe("approved");
  return { ...o, ext: id, paymentId: p.id };
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  // A-10: o padrão recusa estorno de cobrança do Checkout Pro pela Infinity (provado em checkout-pro-a10.test.ts). Este bloco
  // prova as proteções do caminho de estorno que CONTINUA existindo atrás da reversão deliberada (`refundChannel = "infinity"`).
  Refunds.setCheckoutProRefundChannelForTests("infinity");
  fake = new FakeCheckoutPro(); mp = new RefundMP();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(mp); Pay.setCheckoutProObservableForTests(true); Pay.setRefundEffectsBarrierForTests(null);
  (CC as unknown as { setChargeBarrierForTests?: (f: unknown) => void }).setChargeBarrierForTests?.(null);
});
afterAll(async () => {
  Refunds.setCheckoutProRefundChannelForTests(null);
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  await truncateAll(); await db.$disconnect();
});

describe("A — disputa e atualidade das observações", () => {
  it("A1: approved → in_mediation → status DESCONHECIDO: disputa e bloqueio de expedição permanecem", async () => {
    const o = await paid();
    fake.set(o.ext, { status: "in_mediation" }); await webhook(o.ext);
    expect(await blocked(o.orderId)).toBe("provider_dispute");
    fake.set(o.ext, { status: "status_novo_do_provedor" }); await webhook(o.ext);   // consulta mais NOVA, mas sem semântica
    expect(await obs(o.ext)).toMatchObject({ disputeOpen: true });
    expect(await blocked(o.orderId)).toBe("provider_dispute");
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow();
  });

  it("A2: trabalhador A consulta 'approved' e pausa; B registra a disputa; A retoma — NÃO limpa a disputa nem sobrescreve B", async () => {
    const o = await paid();
    const g = gate(); let first = true;
    fake.afterReadBarrier = async () => { if (!first) return; first = false; g.hit(); await g.p; };
    const workerA = CC.observeChargeById(o.ext, "job");                              // lê "approved" (antigo) e pausa
    await g.reached;
    fake.set(o.ext, { status: "in_mediation" });
    await webhook(o.ext);                                                             // B: consulta NOVA registra a disputa
    expect(await obs(o.ext)).toMatchObject({ disputeOpen: true, providerStatus: "in_mediation" });
    g.open(); await workerA.catch(() => undefined);
    expect(await obs(o.ext)).toMatchObject({ disputeOpen: true, providerStatus: "in_mediation" });
    expect(await blocked(o.orderId)).toBe("provider_dispute");
  });

  it("A3: A registra observação válida e pausa ANTES de aplicar; B registra retenção (valor divergente); A não aplica ignorando B", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix" });
    const g = gate(); let first = true;
    const setBarrier = (CC as unknown as { setChargeBarrierForTests: (f: ((stage: string) => Promise<void>) | null) => void }).setChargeBarrierForTests;
    setBarrier(async (stage) => { if (stage !== "registered" || !first) return; first = false; g.hit(); await g.p; });
    const workerA = CC.observeChargeById(id, "job");                                  // registra "approved" válido e pausa
    await g.reached;
    fake.set(id, { amountCents: o.total + 100 });                                     // B: consulta nova → valor divergente
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual", hintChargeIds: [id] });
    expect(await obs(id)).toMatchObject({ verdict: "held_amount" });
    g.open(); await workerA.catch(() => undefined);
    setBarrier(null);
    expect((await charges(o.orderId)).map((p) => p.status)).not.toContain("approved");
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
    expect(await obs(id)).toMatchObject({ verdict: "held_amount" });
  });

  it("A4: só resolução VÁLIDA E ATUAL libera — 'approved' antigo/sem data não libera; charged_back (K4) não libera; mediação resolvida libera", async () => {
    const o = await paid();
    fake.set(o.ext, { status: "in_mediation" }); await webhook(o.ext);
    const disputeAt = fake.charges.get(o.ext)!.providerUpdatedAt!;
    fake.set(o.ext, { status: "approved", providerUpdatedAt: new Date(disputeAt.getTime() - 60_000) }); await webhook(o.ext);   // anterior à disputa
    expect(await blocked(o.orderId)).toBe("provider_dispute");
    fake.set(o.ext, { status: "approved", providerUpdatedAt: null }); await webhook(o.ext);                                         // sem data: não prova atualidade
    expect(await blocked(o.orderId)).toBe("provider_dispute");
    fake.set(o.ext, { status: "approved" }); await webhook(o.ext);                                                                  // resolução real e mais nova
    expect(await obs(o.ext)).toMatchObject({ disputeOpen: false, providerStatus: "approved" });
    expect(await blocked(o.orderId)).toBeNull();
    await changeOrderStatus(admin, o.orderId, "preparing");
    expect((await orderOf(o.orderId)).status).toBe("preparing");
    // contestação (charged_back): semântica de encerramento não comprovada (K4) → nem um "approved" novo libera
    const c = await paid();
    fake.set(c.ext, { status: "charged_back", statusDetail: "in_process" }); await webhook(c.ext);
    fake.set(c.ext, { status: "approved", statusDetail: "accredited" }); await webhook(c.ext);
    expect(await blocked(c.orderId)).toBe("provider_dispute");
  });
});

describe("B — estorno NOVO bloqueado com disputa registrada no pagamento-alvo", () => {
  const disputed = async () => { const o = await paid(); fake.set(o.ext, { status: "in_mediation" }); await webhook(o.ext); expect((await obs(o.ext)).disputeOpen).toBe(true); return o; };

  it("B1: disputa aberta → estorno recusado ANTES de reservar ou enviar (painel e pedido)", async () => {
    const o = await disputed();
    await expect(Pay.refundPayment(admin, o.paymentId, 1_000)).rejects.toThrow(/disputa/i);
    await expect(refundOrder(admin, o.orderId)).rejects.toThrow(/disputa/i);
    expect(await refundsOf(o.paymentId)).toBe(0);
    expect(mp.posts).toBe(0);
  });
  it("B2: modalidade MANUAL (gateway sem credencial) também recusada", async () => {
    const o = await disputed();
    mp.configured = false;
    await expect(Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 500, idempotencyKey: `man-${o.paymentId}` })).rejects.toThrow(/disputa/i);
    expect(await refundsOf(o.paymentId)).toBe(0);
  });
  it("B3: controle — sem disputa o estorno segue normalmente", async () => {
    const o = await paid();
    await Pay.refundPayment(admin, o.paymentId, 1_000);
    expect(await refundsOf(o.paymentId)).toBe(1);
    expect(mp.posts).toBe(1);
  });
  it("B4: CONCORRÊNCIA — disputa gravada enquanto a decisão do estorno espera o lock do pedido → recusado", async () => {
    const o = await paid();
    const hasKind = (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'checkout_charge_observations' AND column_name = 'dispute_kind'`)[0].n === 1;
    const { result, blockedBeforeRelease } = await raceOnOrderLock(o.orderId,
      (tx) => hasKind
        ? tx.$executeRaw`UPDATE checkout_charge_observations SET dispute_open = true, dispute_kind = 'in_mediation', provider_status = 'in_mediation', queried_at = now() + interval '1 second' WHERE external_id = ${o.ext}`
        : tx.$executeRaw`UPDATE checkout_charge_observations SET dispute_open = true, provider_status = 'in_mediation' WHERE external_id = ${o.ext}`,
      () => Pay.refundPayment(admin, o.paymentId, 1_000));
    expect(blockedBeforeRelease).toBe(true);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.e.message).toMatch(/disputa/i);
    expect(await refundsOf(o.paymentId)).toBe(0);
    expect(mp.posts).toBe(0);
  });
  it("B5: estorno EXISTENTE antes da disputa: replay idempotente e conciliação por consulta seguem", async () => {
    const o = await paid();
    mp.refundModes = ["in_process"];
    const first = await Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 1_000, idempotencyKey: `pre-${o.paymentId}` });
    expect(first.status).toBe("processing");
    mp.ledger.get(o.ext)![0].status = "approved";                                     // o gateway concluiu depois
    fake.set(o.ext, { status: "in_mediation" }); await webhook(o.ext);
    const again = await Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: o.paymentId, reason: "adjustment", amountCents: 1_000, idempotencyKey: `pre-${o.paymentId}` });
    expect(again).toMatchObject({ refundId: first.refundId, reused: true });
    await Refunds.reconcileRefund(first.refundId, { trigger: "manual", actor: admin, now: new Date(Date.now() + 120_000) });
    // só consulta: a operação existente converge (pelo webhook ou pela verificação), mesmo com a disputa aberta
    expect((await db.paymentRefund.findUniqueOrThrow({ where: { id: first.refundId } })).status).toBe("succeeded");
    expect(mp.posts).toBe(1);
  });
  it("B6: disputa na cobrança ADICIONAL não bloqueia o estorno do pagamento LEGÍTIMO (identidade, não pedido)", async () => {
    const o = await paid();
    const extra = fake.pay(o.pref, { method: "pix" });
    mp.paidOf.set(extra, o.total);
    await webhook(extra);
    const ps = await charges(o.orderId);
    const extraPay = ps.find((p) => p.externalId === extra)!;
    fake.set(extra, { status: "in_mediation" }); await webhook(extra);
    await expect(Pay.refundPayment(admin, extraPay.id, 500)).rejects.toThrow(/disputa/i);
    await refundOrder(admin, o.orderId, 1_000);                                        // alvo = pagamento que liquidou
    expect(await refundsOf(o.paymentId)).toBe(1);
  });
});

describe("C — 2ª barreira no banco e recuperação após queda", () => {
  const sqlErr = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };
  it("C1: o banco recusa consulta antiga, encerramento de disputa sem prova, rebaixar contestação, religar retida e estorno novo em disputa", async () => {
    const o = await paid();
    fake.set(o.ext, { status: "in_mediation" }); await webhook(o.ext);
    const upd = (set: string) => sqlErr(db.$executeRawUnsafe(`UPDATE checkout_charge_observations SET ${set} WHERE external_id = '${o.ext}'`));
    expect(await upd(`queried_at = queried_at - interval '1 minute'`)).toMatch(/checkout_charge_observation_stale/);
    expect(await upd(`provider_updated_at = provider_updated_at - interval '1 minute'`)).toMatch(/checkout_charge_observation_stale/);
    expect(await upd(`dispute_open = false, provider_status = 'status_novo'`)).toMatch(/checkout_charge_dispute_close_unproven/);
    expect(await upd(`dispute_open = false, provider_status = 'approved'`)).toMatch(/checkout_charge_dispute_close_unproven/);   // sem data posterior
    expect(await sqlErr(db.$executeRawUnsafe(`INSERT INTO payment_refunds (payment_id, order_id, amount_cents, status, mode, reason, idempotency_key, updated_at)
      VALUES ('${o.paymentId}', '${o.orderId}', 100, 'manual_pending', 'manual', 'adjustment', 'direto-${o.paymentId}', now())`))).toMatch(/refund_blocked_provider_dispute/);
    const c = await paid();
    fake.set(c.ext, { status: "charged_back" }); await webhook(c.ext);
    expect(await sqlErr(db.$executeRawUnsafe(`UPDATE checkout_charge_observations SET dispute_kind = 'in_mediation' WHERE external_id = '${c.ext}'`))).toMatch(/checkout_charge_dispute_downgrade/);
    const h = await paid();
    fake.set(h.ext, { amountCents: h.total + 1 }); await webhook(h.ext);
    expect(await obs(h.ext)).toMatchObject({ verdict: "held_amount" });
    expect(await sqlErr(db.$executeRawUnsafe(`UPDATE checkout_charge_observations SET verdict = 'linked' WHERE external_id = '${h.ext}'`))).toMatch(/checkout_charge_hold_sticky/);
    // e o serviço: evidência nova "boa" não religa a retida (revisão humana)
    fake.set(h.ext, { amountCents: h.total }); await webhook(h.ext);
    expect(await obs(h.ext)).toMatchObject({ verdict: "held_amount" });
  });
  it("C2: queda ENTRE gravar a observação e aplicar → a próxima consulta grava versão nova e aplica (uma vez)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix" });
    let first = true;
    CC.setChargeBarrierForTests(async () => { if (first) { first = false; throw new Error("queda simulada"); } });
    await expect(CC.observeChargeById(id, "job")).rejects.toThrow(/queda simulada/);
    CC.setChargeBarrierForTests(null);
    expect((await charges(o.orderId))[0].status).toBe("pending");                    // gravou, não aplicou
    const v1 = (await obs(id)).version;
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });
    expect((await obs(id)).version).toBeGreaterThan(v1);
    expect((await charges(o.orderId)).map((p) => p.status)).toEqual(["approved"]);
    expect((await orderOf(o.orderId)).status).toBe("paid");
    expect(await db.inventoryMovement.count({ where: { type: "sale", note: `pedido ${o.orderId}` } })).toBe(1);
  });
  it("C3: reparo do polling (pagamento aprovado com pedido aguardando) NÃO liquida cobrança cuja observação mais nova está retida", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    // estado deixado por uma queda: cobrança da sessão já 'approved' localmente, pedido ainda aguardando, e uma observação mais
    // nova RETEVE a cobrança (valor divergente)
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste-cp", method: "credit_card", status: "approved", amountCents: o.total, externalId: id, checkoutSessionId: o.sessionId } });
    await db.checkoutChargeObservation.create({ data: { externalId: id, sessionId: o.sessionId, orderId: o.orderId, paymentId: p.id, verdict: "held_amount", verdictDetail: "teste",
      firstSource: "job", lastSource: "job", queriedAt: new Date() } });
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
    await Pay.pollPendingPayments(0);
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");             // nada liquidado contra a retenção
    expect(await db.auditLog.count({ where: { action: "payment.status.superseded_observation", entityId: p.id } })).toBeGreaterThan(0);
  });
});
