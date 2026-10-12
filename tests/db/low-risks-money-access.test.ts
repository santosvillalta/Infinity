/**
 * Riscos baixos de dinheiro e acesso (PR dos baixos, parte 1): R-91 (cancelar × abrir Checkout Pro), R-92 (notificação
 * consumida sem efeito), R-96 ("Sair" apaga as permissões de pedido). Banco `_test`, serviços reais, Mercado Pago SIMULADO.
 * Ver docs/06-riscos-e-bugs/BAIXOS_DINHEIRO_ACESSO.md. (R-98 é configuração: `config/__tests__/compose-prod.test.ts`.)
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";

// cookies simulados (só para as ações do R-96); nada mais usa `next/headers` aqui
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string | { name: string; value: string }, v?: string) => { if (typeof k === "string") jar.set(k, v ?? ""); else jar.set(k.name, k.value); },
    delete: (k: string | { name: string }) => { jar.delete(typeof k === "string" ? k : k.name); },
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` }); } }));

const { db, truncateAll } = await import("./setup");
const { admin, customer, orderFor, setupStore } = await import("./helpers/stage25");
const { FakeCheckoutPro } = await import("./helpers/fake-checkout-pro");
const { RefundMP } = await import("./helpers/fake-mp-refunds");
const Pay = await import("@/modules/payments/payments.service");
const CS = await import("@/modules/payments/checkout-sessions.service");
const { ORDERS_COOKIE, addOwnedOrder } = await import("@/modules/orders/order-access");
const { QUOTE_VIEWER_COOKIE } = await import("@/modules/quotes/quote-access");
const { customerAccount } = await import("@config/customer-account");
const { logoutAction } = await import("@/app/(storefront)/entrar/actions");
type Pref = import("./helpers/fake-checkout-pro").Pref;

const A = { id: "", email: "baixos.cliente@exemplo.com" };
const ACCOUNT = "123456";
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: ACCOUNT };
let fake: InstanceType<typeof FakeCheckoutPro>;
const webhook = (id: string, type = "payment") => Pay.handleWebhook("teste", {}, JSON.stringify({ type, data: { id } }), { "data.id": id });
const inbox = (dataId: string) => db.webhookInbox.findMany({ where: { body: { path: ["dataId"], equals: dataId } }, orderBy: { receivedAt: "asc" }, select: { processedAt: true, error: true } });
async function opened() {
  const o = await orderFor(A.id, A.email, "awaiting_payment");
  const v = await CS.openCheckoutSession(o.orderId);
  return { ...o, sessionId: v.sessionId, pref: fake.prefs.at(-1)! as Pref };
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(new RefundMP()); Pay.setCheckoutProObservableForTests(true); Pay.setCancelOrderBarrierForTests(null);
  jar.clear();
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  Pay.setCancelOrderBarrierForTests(null);
  await truncateAll(); await db.$disconnect();
});

describe("R-91 — cancelar o pedido × abrir o Checkout Pro no meio", () => {
  it("sessão aberta ENTRE a leitura e a transação do cancelamento → o cancelamento é recusado; pedido e sessão ficam como estavam", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    let opened: string | null = null;
    Pay.setCancelOrderBarrierForTests(async () => { opened = (await CS.openCheckoutSession(o.orderId)).sessionId; });   // o cliente abre o pagamento na janela
    await expect(Pay.cancelOrderPayment(admin, o.orderId, "teste R-91")).rejects.toThrow(/mudou enquanto você cancelava/);
    expect(opened).toBeTruthy();
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
    expect(await db.checkoutSession.findUniqueOrThrow({ where: { id: opened! } })).toMatchObject({ state: "open" });
  });

  it("sem corrida: cancelar com a sessão já aberta continua como antes (pede o fim da vigência e cancela o pedido)", async () => {
    const o = await opened();
    await Pay.cancelOrderPayment(admin, o.orderId, "teste R-91 sem corrida");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("cancelled");
  });
});

describe("R-92 — notificação do Mercado Pago não é consumida sem efeito", () => {
  it("(a) cobrança LIGADA e gateway do Checkout Pro indisponível → erro (o Mercado Pago reenvia) e a inbox fica SEM processedAt; com o gateway de volta, o reenvio processa", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "pix", status: "pending", statusDetail: "pending_waiting_transfer" });
    expect(await webhook(id)).toMatchObject({ accepted: true, processed: true });
    // credencial trocada/ausente: sem gateway utilizável (contrato K1 não provado neste teste, sem token)
    CS.setCheckoutProForTests({ gateway: null, env: ON, observed: SIM_OBSERVED, contracts: null });
    await expect(webhook(id)).rejects.toThrow(/checkout_pro_gateway_unavailable/);
    expect((await inbox(id)).at(-1)).toMatchObject({ processedAt: null });
    CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
    fake.set(id, { status: "approved", statusDetail: "accredited" });
    expect(await webhook(id)).toMatchObject({ accepted: true, processed: true });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
  });

  it("(b) merchant order com UMA cobrança fora do ar na consulta → erro e SEM processedAt (antes: \"processada\"); depois, processa", async () => {
    const o = await opened();
    const id = fake.pay(o.pref, { method: "card" });
    const moId = fake.charges.get(id)!.merchantOrderId!;
    fake.chargeGetDown.add(id);
    await expect(webhook(moId, "merchant_order")).rejects.toThrow(/merchant_order_incomplete/);
    expect((await inbox(moId)).at(-1)).toMatchObject({ processedAt: null });
    fake.chargeGetDown.delete(id);
    expect(await webhook(moId, "merchant_order")).toMatchObject({ accepted: true, processed: true });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
  });
});

describe("R-96 — \"Sair\" apaga as permissões deste navegador", () => {
  it("sair apaga a permissão de pedidos e o cookie da consulta de orçamentos; com o cookie presente (\"Sair\" a partir de /orcamento), revoga a sessão no banco", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    const viewer = randomBytes(32).toString("base64url");
    await db.quoteViewerSession.create({ data: { email: A.email, tokenHash: createHash("sha256").update(`quote_viewer|${viewer}`).digest("hex"), expiresAt: new Date(Date.now() + 3_600_000) } });
    jar.set(ORDERS_COOKIE, addOwnedOrder(undefined, o.orderId)); jar.set(QUOTE_VIEWER_COOKIE, viewer); jar.set(customerAccount.session.cookie, "sessao-qualquer");
    await expect(logoutAction()).rejects.toThrow(/NEXT_REDIRECT/);
    expect(jar.has(ORDERS_COOKIE)).toBe(false);
    expect(jar.has(QUOTE_VIEWER_COOKIE)).toBe(false);
    expect(jar.has(customerAccount.session.cookie)).toBe(false);
    expect((await db.quoteViewerSession.findFirstOrThrow({ where: { email: A.email } })).revokedAt).not.toBeNull();
  });
});
