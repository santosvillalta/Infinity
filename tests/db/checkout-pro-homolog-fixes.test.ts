/**
 * Checkout Pro — correções dos achados da HOMOLOGAÇÃO LOCAL (docs/HOMOLOGACAO_LOCAL_RESULTADOS.md §6), sobre o SHA revisado
 * `0aa479d`. Banco `_test`, Mercado Pago SIMULADO. Cada bloco falha no SHA revisado (evidência em
 * docs/evidence/checkout-pro-homolog-fixes/) e passa com a correção:
 *  A-8. webhook de id que o gateway não conhece (404) → 200 sem efeito (antes: 500 e retentativas sem fim); credencial/queda
 *       continuam 500 e o evento continua reprocessável.
 *  A-7. readiness: credencial `APP_USR-` de conta de TESTE (homologação declarada) nunca aparece como READY.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";
import { runReadiness } from "@/modules/ops/readiness";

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
  it("credencial recusada (401) e queda continuam 500 (exceção): o gateway reenvia", async () => {
    fake.beforeGetCharge = async () => { throw new GatewayCallError("unknown", "http_401", 401); };
    await expect(webhook("98765432103")).rejects.toThrow();
    fake.beforeGetCharge = null; fake.chargeGetDown.add("98765432104");
    await expect(webhook("98765432104")).rejects.toThrow();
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
