/**
 * Checkout Pro — correções dos achados da HOMOLOGAÇÃO LOCAL (docs/04-pagamentos/HOMOLOGACAO_LOCAL_RESULTADOS.md §6), sobre o SHA revisado
 * `0aa479d`. Banco `_test`, Mercado Pago SIMULADO. Cada bloco falha no SHA revisado (evidência em
 * docs/evidence/checkout-pro-homolog-fixes/) e passa com a correção:
 *  A-8. webhook de id que o gateway não conhece (404) → 200 sem efeito (antes: 500 e retentativas sem fim); credencial/queda
 *       continuam 500 e o evento continua reprocessável; consultas a id inexistente têm limite (2 por evento, 5 por id/janela).
 *  A-5. estorno `unknown` sem id do gateway (POST recusado com 401): a análise humana é REGISTRADA (auditoria, consulta nova
 *       vira observação), mas NUNCA encerra a linha nem libera o valor — ausência na lista/painel e tempo não provam não
 *       execução (revisão do PR #9; reprodução em tests/db/a5-unknown-refund-no-release.test.ts).
 *  A-7. readiness: credencial `APP_USR-` de conta de TESTE (homologação declarada) nunca aparece como READY.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as CC from "@/modules/payments/checkout-charges.service";
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";
import { runReadiness } from "@/modules/ops/readiness";
import * as Refunds from "@/modules/payments/refunds.service";
import type { SessionUser } from "@/modules/auth/rbac";

const A = { id: "", email: "dora.cphf@exemplo.com" };
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
let fake: FakeCheckoutPro; let mp: RefundMP;
const charges = (orderId: string) => db.payment.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const webhook = (id: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });
/** O gateway simulado gera um id de evento novo a cada notificação (`<id>:<uuid>`). */
const inbox = (id: string) => db.webhookInbox.findFirstOrThrow({ where: { provider: "teste", externalId: { startsWith: `${id}:` } } });
async function opened() {
  const o = await orderFor(A.id, A.email, "awaiting_payment");
  const v = await CS.openCheckoutSession(o.orderId);
  expect(v.state).toBe("open");
  return { ...o, sessionId: v.sessionId, pref: fake.prefs.at(-1)! as Pref, total: (await orderOf(o.orderId)).totalCents };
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

describe("A-8 — webhook de pagamento que o gateway não conhece", () => {
  it("Checkout Pro configurado: id inexistente no gateway (404) → 200 sem efeito, evento reprocessável", async () => {
    const before = await db.payment.count();
    const r = await webhook("98765432101");
    expect(r).toMatchObject({ accepted: true, processed: false, httpStatus: 200, reason: "pagamento inexistente no gateway" });
    expect(await db.payment.count()).toBe(before);
    expect(await db.checkoutChargeObservation.count({ where: { externalId: "98765432101" } })).toBe(0);
    const row = await inbox("98765432101");
    expect(row.processedAt).toBeNull();                                      // nada decidido pela ausência: reenvio reprocessa
    expect(row.error).toMatch(/404/);
  });
  it("cobrança direta (sem Checkout Pro observável): 404 do gateway → 200 sem efeito", async () => {
    Pay.setCheckoutProObservableForTests(false);
    const r = await webhook("98765432102");
    expect(r).toMatchObject({ accepted: true, processed: false, httpStatus: 200, reason: "pagamento inexistente no gateway" });
  });
  it("o mesmo id, quando passa a existir, é processado pela notificação seguinte (efeito único)", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    const real = fake.charges.get(id)!; fake.charges.delete(id);           // o gateway ainda não lista a cobrança
    expect(await webhook(id)).toMatchObject({ processed: false, httpStatus: 200 });
    fake.charges.set(id, real);
    expect(await webhook(id)).toMatchObject({ processed: true });
    expect(await charges(o.orderId)).toHaveLength(1);
    expect((await orderOf(o.orderId)).status).toBe("paid");
  });
  it("limite de tentativas: o MESMO evento reentregue consulta no máximo 2 vezes; o MESMO id, no máximo 5 na janela (sem reconsulta infinita)", async () => {
    // eventos com id FIXO (reentrega do mesmo evento): o gateway simulado padrão gera um id novo a cada notificação
    mp.verifyWebhook = (_h, _b, q) => ({ valid: true, externalEventId: `${q["data.id"]}:${q.ts}`, resourceId: q["data.id"] ?? null });
    const send = (id: string, ts: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id, ts });
    const ev = (id: string, ts: string) => db.webhookInbox.findUniqueOrThrow({ where: { provider_externalId: { provider: "teste", externalId: `${id}:${ts}` } } });
    // mesmo evento: 1ª consulta (reprocessável), 2ª consulta encerra, 3ª reentrega = duplicado já tratado, SEM consulta
    const a = "98765432110"; const c0 = fake.getChargeCalls;
    expect(await send(a, "1")).toMatchObject({ httpStatus: 200, processed: false });
    expect((await ev(a, "1")).processedAt).toBeNull();
    expect(await send(a, "1")).toMatchObject({ httpStatus: 200, processed: false, duplicated: true });
    expect((await ev(a, "1")).processedAt).not.toBeNull();
    expect(await send(a, "1")).toMatchObject({ httpStatus: 200, duplicated: true });
    expect(fake.getChargeCalls - c0).toBe(2);
    // mesmo id em eventos DIFERENTES: no máximo 5 consultas na janela; depois, 200 sem consulta e evento encerrado
    const b = "98765432111"; const c1 = fake.getChargeCalls;
    for (let i = 0; i < 9; i++) expect(await send(b, `e${i}`)).toMatchObject({ httpStatus: 200, processed: false, reason: "pagamento inexistente no gateway" });
    expect(fake.getChargeCalls - c1).toBe(5);
    expect((await ev(b, "e8")).processedAt).not.toBeNull();
    expect((await ev(b, "e8")).error).toMatch(/consulta suspensa/);
  });
  it("limite conta SÓ 404: pagamento real com 8 notificações no dia (pendente, aprovado, estorno, disputa) é processado em TODAS", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix", status: "pending" });
    const c0 = fake.getChargeCalls;
    const steps: Record<string, unknown>[] = [{}, { status: "approved" }, {}, { status: "approved", statusDetail: "partially_refunded" }, {}, { status: "in_mediation" }, {}, {}];
    for (const patch of steps) {
      if (Object.keys(patch).length) fake.set(id, patch);
      expect(await webhook(id)).toMatchObject({ accepted: true, processed: true, httpStatus: 200 });
    }
    expect(fake.getChargeCalls - c0).toBe(steps.length);                     // nenhuma notificação ficou sem consulta
    expect(await db.webhookInbox.count({ where: { provider: "teste", body: { path: ["dataId"], equals: id } } })).toBe(steps.length);
    expect((await orderOf(o.orderId)).status).toBe("paid");
  });
  it("pagamento que deu 404 cinco vezes e depois ficou CONHECIDO pela loja (descoberta) nunca é limitado", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    const real = fake.charges.get(id)!; fake.charges.delete(id);             // o gateway ainda não mostra a cobrança
    for (let i = 0; i < 5; i++) expect(await webhook(id)).toMatchObject({ httpStatus: 200, processed: false });
    fake.charges.set(id, real);
    await CC.discoverSessionCharges(o.sessionId, { trigger: "manual" });   // a descoberta periódica a torna conhecida
    expect(await db.payment.count({ where: { externalId: id } })).toBe(1);
    const c0 = fake.getChargeCalls;
    for (let i = 0; i < 3; i++) expect(await webhook(id)).toMatchObject({ processed: true, httpStatus: 200 });
    expect(fake.getChargeCalls - c0).toBe(3);
  });
  it("consultas BEM-SUCEDIDAS nunca contam: id que o gateway conhece e a loja não (8 notificações) é consultado em todas", async () => {
    Pay.setCheckoutProObservableForTests(false);                              // fluxo da cobrança direta
    const id = "98765432113";
    mp.charges.push({ externalId: id, key: `k-${id}`, ref: "INF-0-alheia", amountCents: 1_234, method: "pix", status: "approved" });
    const spy = mp.getPayment.bind(mp); let lookups = 0;
    mp.getPayment = async (x: string) => { lookups += 1; return spy(x); };
    for (let i = 0; i < 8; i++) expect(await webhook(id)).toMatchObject({ httpStatus: 200, processed: false, reason: "pagamento desconhecido" });
    expect(lookups).toBe(8);
  });
  it("só consultas que DERAM 404 contam: eventos suspensos pelo limite não somam à contagem", async () => {
    const id = "98765432112";
    for (let i = 0; i < 8; i++) await webhook(id);
    const rows = await db.webhookInbox.findMany({ where: { provider: "teste", body: { path: ["dataId"], equals: id } }, select: { error: true } });
    expect(rows.filter((r) => r.error?.startsWith("recurso inexistente no gateway (404)"))).toHaveLength(5);   // = consultas feitas
    expect(rows.filter((r) => r.error?.startsWith("consulta suspensa"))).toHaveLength(3);
  });
  it("credencial recusada (401) e queda continuam 500 (exceção): o gateway reenvia", async () => {
    fake.beforeGetCharge = async () => { throw new GatewayCallError("unknown", "http_401", 401); };
    await expect(webhook("98765432103")).rejects.toThrow();
    fake.beforeGetCharge = null; fake.chargeGetDown.add("98765432104");
    await expect(webhook("98765432104")).rejects.toThrow();
  });
  it("revisão de a89c0e1: 404 de pagamento CONHECIDO continua 500 e o evento NÃO é encerrado — o reenvio aplica o estorno", async () => {
    // eventos com id FIXO (reentrega do mesmo evento)
    mp.verifyWebhook = (_h, _b, q) => ({ valid: true, externalEventId: `${q["data.id"]}:${q.ts}`, resourceId: q["data.id"] ?? null });
    const send = (id: string, ts: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id, ts });
    const ev = (id: string, ts: string) => db.webhookInbox.findUniqueOrThrow({ where: { provider_externalId: { provider: "teste", externalId: `${id}:${ts}` } } });
    const o = await opened();
    const id = fake.pay(o.pref);
    mp.paidOf.set(id, o.total);
    expect(await send(id, "a")).toMatchObject({ processed: true });
    const [p] = await charges(o.orderId);
    expect(p.status).toBe("approved");
    // o gateway muda o pagamento (estorno total no painel) e a consulta dá 404 TRANSITÓRIO duas vezes no MESMO evento
    const real = fake.charges.get(id)!; fake.charges.delete(id);
    await expect(send(id, "b")).rejects.toThrow();                            // 500: o gateway reenvia
    await expect(send(id, "b")).rejects.toThrow();
    expect((await ev(id, "b")).processedAt).toBeNull();                      // nada encerrado pela ausência
    expect((await ev(id, "b")).error).not.toMatch(/404/);                     // não entra na contagem do limite (só id desconhecido)
    fake.charges.set(id, real); mp.panel(id, o.total); fake.set(id, { status: "refunded" });
    expect(await send(id, "b")).toMatchObject({ processed: true, httpStatus: 200 });   // reenvio do mesmo evento: aplicado
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("refunded");
    expect((await ev(id, "b")).processedAt).not.toBeNull();
  });
});

describe("A-7 — readiness e credencial de conta de teste", () => {
  const base = { MP_ACCESS_TOKEN: "APP_USR-0000-SIMULADO", MP_PUBLIC_KEY: "APP_USR-PUB-SIMULADO" };
  const mpCheck = async (env: Record<string, string>) => (await runReadiness(env)).checks.find((c) => c.id === "MP_CREDENTIALS")!;
  it("homologação declarada com token APP_USR- (conta de teste): aviso fora de produção, bloqueio em runtime de produção", async () => {
    expect(await mpCheck({ ...base, MP_EXPECTED_ENVIRONMENT: "homologation" })).toMatchObject({ status: "WARNING", detail: expect.stringMatching(/TESTE/) });
    expect(await mpCheck({ ...base, MP_EXPECTED_ENVIRONMENT: "homologation", NODE_ENV: "production" })).toMatchObject({ status: "BLOCKED" });
  });
  it("APP_USR- sem homologação declarada: READY, mas o detalhe diz que o prefixo não prova conta de produção; TEST- segue BLOCKED", async () => {
    expect(await mpCheck(base)).toMatchObject({ status: "READY", detail: expect.stringMatching(/não distingue/) });
    expect(await mpCheck({ ...base, MP_ACCESS_TOKEN: "TEST-123" })).toMatchObject({ status: "BLOCKED", detail: expect.stringMatching(/TESTE/) });
  });
});

describe("A-5 — estorno `unknown`: análise humana registrada, nunca liberação", () => {
  // A-10: `unknown` só nasce de estorno pela Infinity — com o padrão (painel) isso não acontece mais; estes casos são as linhas
  // ANTIGAS (como a da homologação, criada antes da decisão). Criadas aqui pela reversão deliberada (`refundChannel = "infinity"`).
  beforeEach(() => { Refunds.setCheckoutProRefundChannelForTests("infinity"); });
  afterAll(() => { Refunds.setCheckoutProRefundChannelForTests(null); });
  const later = (min: number) => new Date(Date.now() + min * 60_000);
  const PROVA = { justification: "POST de estorno recusado com 401 (credencial de teste); o painel não mostra este estorno.", externalEvidence: "Painel MP 02/10 21:40, conferido por Ana" };
  /** Pedido pago pelo Checkout Pro + estorno de R$ 10,00 recusado com 401 → `unknown` (como na homologação). */
  async function stuck() {
    const o = await opened();
    const ext = fake.pay(o.pref);
    mp.paidOf.set(ext, o.total);
    await webhook(ext);
    const [p] = await charges(o.orderId);
    mp.refundModes = ["http_401"];
    const r = await Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: p.id, reason: "adjustment", amountCents: 1_000, idempotencyKey: `a5-${p.id}` });
    expect(r.status).toBe("unknown");
    return { ...o, ext, paymentId: p.id, refundId: r.refundId };
  }
  const exposure = (paymentId: string) => Refunds.paymentExposure(db, paymentId).then((x) => x.exposure);
  const row = (id: string) => db.paymentRefund.findUniqueOrThrow({ where: { id } });
  const UNCHANGED = { status: "unknown", failureCode: "http_401" };

  it("cenário da homologação: 401 → unknown (R$ 10) + estorno externo no painel (R$ 5) → análise registrada; os R$ 10 e os R$ 5 continuam no teto", async () => {
    const o = await stuck();
    mp.panel(o.ext, 500);
    await Refunds.reconcileRefund(o.refundId, { trigger: "manual", actor: admin, now: later(1) });
    expect((await row(o.refundId)).status).toBe("unknown");                              // a conciliação nunca resolve sem id
    expect(await exposure(o.paymentId)).toBe(1_500);
    const r = await Refunds.recordUnknownRefundReview(admin, o.refundId, PROVA, later(61));
    expect(r).toMatchObject({ changed: false, releasedCents: 0, consulted: true });
    expect(await row(o.refundId)).toMatchObject(UNCHANGED);
    expect(await exposure(o.paymentId)).toBe(1_500);                                     // nada liberado
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "refund.unknown_review_noted", entityId: o.orderId } });
    expect(a).toMatchObject({ actorId: admin.id, after: expect.objectContaining({ refundId: o.refundId, status: "unknown", releasedCents: 0, justification: PROVA.justification, externalEvidence: PROVA.externalEvidence,
      providerRefunds: [expect.objectContaining({ amountCents: 500 })] }) });
    expect(mp.posts).toBe(1);                                                            // nada foi enviado ao gateway
  });
  it("entrada inválida e sem permissão são recusadas; consulta indisponível não impede o registro — e nada muda no estorno", async () => {
    const o = await stuck();
    await expect(Refunds.recordUnknownRefundReview(admin, o.refundId, { justification: "curta", externalEvidence: "x" }, later(61))).rejects.toThrow();
    const semPermissao: SessionUser = { ...admin, permissions: admin.permissions.filter((x) => x !== "refunds.execute") };
    await expect(Refunds.recordUnknownRefundReview(semPermissao, o.refundId, PROVA, later(61))).rejects.toThrow();
    mp.listFails = new GatewayCallError("unknown", "timeout");
    expect(await Refunds.recordUnknownRefundReview(admin, o.refundId, PROVA, later(5))).toMatchObject({ changed: false, releasedCents: 0, consulted: false });
    mp.listFails = null;
    expect(await row(o.refundId)).toMatchObject(UNCHANGED);
    expect(await exposure(o.paymentId)).toBe(1_000);
  });
  it("estorno sem vínculo de MESMO valor no gateway (pode ser este) → registrado como observação; a linha continua reservada", async () => {
    const o = await stuck();
    mp.panel(o.ext, 1_000);
    await Refunds.recordUnknownRefundReview(admin, o.refundId, PROVA, later(61));
    expect(await row(o.refundId)).toMatchObject(UNCHANGED);
    expect(await exposure(o.paymentId)).toBe(2_000);                                     // os dois contam: sem id, nada prova que é o mesmo
  });
  it("estorno em revisão, ou executado com a resposta perdida (o gateway o lista), continua `unknown` e reservado", async () => {
    const o = await stuck();
    await db.paymentRefund.update({ where: { id: o.refundId }, data: { reviewReason: "provider_id_conflict" } });
    await Refunds.recordUnknownRefundReview(admin, o.refundId, PROVA, later(61));
    expect(await row(o.refundId)).toMatchObject({ ...UNCHANGED, reviewReason: "provider_id_conflict" });
    const ok = await opened();
    const ext = fake.pay(ok.pref); mp.paidOf.set(ext, ok.total); await webhook(ext);
    const [p] = await charges(ok.orderId);
    mp.refundModes = ["exec_timeout"];                                                   // executou, resposta perdida → unknown
    const r = await Refunds.requestRefund(admin, { orderId: ok.orderId, paymentId: p.id, reason: "adjustment", amountCents: 700, idempotencyKey: `a5b-${p.id}` });
    expect(r.status).toBe("unknown");
    await Refunds.recordUnknownRefundReview(admin, r.refundId, PROVA, later(61));
    expect((await row(r.refundId)).status).toBe("unknown");
    expect(await exposure(p.id)).toBeGreaterThanOrEqual(mp.moneyOut(ext));
  });
  it("revisão de a89c0e1 (a): estorno `unknown` COM id do gateway (executado no MP) continua `unknown` — a exposição não muda", async () => {
    for (const col of ["providerRefundId", "legacyProviderRefundId"] as const) {
      const ok = await opened();
      const ext = fake.pay(ok.pref); mp.paidOf.set(ext, ok.total); await webhook(ext);
      const [p] = await charges(ok.orderId);
      mp.refundModes = ["exec_timeout"];                                                 // executou no gateway; resposta perdida
      const r = await Refunds.requestRefund(admin, { orderId: ok.orderId, paymentId: p.id, reason: "adjustment", amountCents: 700, idempotencyKey: `a5id-${col}-${p.id}` });
      expect(r.status).toBe("unknown");
      const [prov] = await mp.listRefunds(ext);
      await db.paymentRefund.update({ where: { id: r.refundId }, data: col === "providerRefundId" ? { providerRefundId: prov.providerRefundId, providerRefundIdSource: "post_response" } : { legacyProviderRefundId: prov.providerRefundId } });
      const before = await exposure(p.id);
      expect(before).toBe(700);
      await Refunds.recordUnknownRefundReview(admin, r.refundId, PROVA, later(61));
      expect((await row(r.refundId)).status).toBe("unknown");
      // id do gateway = identidade: a observação é a MESMA operação (R$ 7,00). Id ANTIGO (`legacy`) é só evidência — a regra
      // conservadora da 20261012 soma a observação à parte (R$ 14,00): reserva a mais, nunca a menos
      expect(await exposure(p.id)).toBe(col === "providerRefundId" ? before : before * 2);
    }
  });
  it("revisão de a89c0e1 (b): o id externo do pagamento muda entre a consulta e o registro → a lista NÃO vira evidência; nada muda", async () => {
    const o = await stuck();
    const panel = mp.panel(o.ext, 300);
    const list = mp.listRefunds.bind(mp);
    mp.listRefunds = async (ext: string) => {                                            // escritor direto/reparo troca o id externo
      const out = await list(ext);
      await db.$executeRaw`UPDATE payments SET external_id = ${`${ext}9`} WHERE id = ${o.paymentId}::uuid`;
      return out;
    };
    expect(await Refunds.recordUnknownRefundReview(admin, o.refundId, PROVA, later(61))).toMatchObject({ consulted: false, releasedCents: 0 });
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId, providerRefundId: panel.providerRefundId } })).toBe(0);
    expect(await row(o.refundId)).toMatchObject(UNCHANGED);
    expect(await exposure(o.paymentId)).toBe(1_000);
  });
  it("revisão de a89c0e1 (c): a consulta NOVA vira evidência — estorno do painel visto só nela passa a contar no teto, sem liberar a linha", async () => {
    const o = await stuck();
    const panel = mp.panel(o.ext, 400);                                                  // feito no painel; a Infinity ainda não o viu
    expect(await db.providerRefundObservation.count({ where: { paymentId: o.paymentId, providerRefundId: panel.providerRefundId } })).toBe(0);
    expect(await Refunds.recordUnknownRefundReview(admin, o.refundId, PROVA, later(61))).toMatchObject({ changed: false, releasedCents: 0, consulted: true });
    expect(await db.providerRefundObservation.findFirstOrThrow({ where: { paymentId: o.paymentId, providerRefundId: panel.providerRefundId } })).toMatchObject({ amountCents: 400, source: "unknown_review" });
    expect(await exposure(o.paymentId)).toBe(1_400);                                     // R$ 10 reservados + R$ 4 observados
  });
});
