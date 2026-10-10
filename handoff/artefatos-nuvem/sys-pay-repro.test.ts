/**
 * TEMPORÁRIO — revisão independente do sistema (pagamento ponta a ponta). Não commitar.
 * Reproduções de composição entre PRs; Mercado Pago SIMULADO (FakeCheckoutPro).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as CC from "@/modules/payments/checkout-charges.service";
import { cancelOrder } from "@/modules/orders/orders.service";

const A = { id: "", email: "rev.syspay@exemplo.com" };
const ACCOUNT = "123456";
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: ACCOUNT };
let fake: FakeCheckoutPro; let mp: RefundMP;
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const exceptions = (orderId: string) => db.paymentException.findMany({ where: { orderId }, orderBy: { openedAt: "asc" } });
const webhook = (id: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro(); mp = new RefundMP();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(mp); Pay.setCheckoutProObservableForTests(true);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  await truncateAll(); await db.$disconnect();
});

describe("S1 — cancelamento × abertura do Checkout Pro (checagem sob lock ignora sessões)", () => {
  it("sessão aberta ENTRE a pré-checagem e a transação do cancelamento: pedido cancelado com link VIVO, sem pedido de expiração; pagamento → paid_on_cancelled_order", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    const delegate = db.checkoutSession as unknown as { findMany: (a: unknown) => Promise<unknown[]> };
    const original = delegate.findMany;
    let fired = false;
    delegate.findMany = async (args: unknown) => {
      const r = await original.call(delegate, args);
      // o cancelamento acabou de ler "nenhuma sessão": o cliente clica "Pagar com Mercado Pago" agora
      if (!fired && (args as { where?: { orderId?: string } } | undefined)?.where?.orderId === o.orderId) { fired = true; await CS.openCheckoutSession(o.orderId); }
      return r;
    };
    try { await cancelOrder(admin, o.orderId, "cliente desistiu (teste de corrida)"); } finally { delegate.findMany = original; }
    expect(fired).toBe(true);
    const order = await orderOf(o.orderId);
    const s = await db.checkoutSession.findFirstOrThrow({ where: { orderId: o.orderId } });
    // SEGURO seria: cancelamento recusado OU vigência pedida. Observado:
    expect(order.status).toBe("cancelled");
    expect(s.state).toBe("open");
    expect(s.expireRequestedAt).toBeNull();
    expect(CS.deliverableUrl(s)).not.toBeNull();                       // o link continua pagável
    expect(fake.expireCalls).toHaveLength(0);
    // o cliente paga no link que recebeu
    const pid = fake.pay(fake.prefs.at(-1)! as Pref, { method: "pix" });
    await webhook(pid);
    const ex = await exceptions(o.orderId);
    expect(ex.map((e) => e.kind)).toEqual(["paid_on_cancelled_order"]);
    expect((await orderOf(o.orderId)).status).toBe("cancelled");
  });
});

describe("S2 — link oferecido com cobrança JÁ conhecida (pendente / em análise / retida)", () => {
  it("Pix pendente ligado: a página continua entregando o link ('mesmo pagamento, não gera outro'); 2º pagamento + aprovação do 1º = cobrança em dobro", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    await CS.openCheckoutSession(o.orderId);
    const pref = fake.prefs.at(-1)! as Pref;
    const pix = fake.pay(pref, { method: "pix", status: "pending", statusDetail: "pending_waiting_transfer" });
    await webhook(pix);
    expect((await db.payment.findFirstOrThrow({ where: { externalId: pix } })).status).toBe("pending");
    const st = await CS.getCheckoutProPublicState(o.orderId);
    expect(st.session?.checkoutUrl).not.toBeNull();                    // "Continuar no Mercado Pago"
    // o cliente "continua" e paga com cartão; depois o Pix gerado antes também é pago
    const card = fake.pay(pref, { method: "card" });
    await webhook(card);
    fake.set(pix, { status: "approved", statusDetail: "accredited" });
    await webhook(pix);
    const ex = await exceptions(o.orderId);
    expect(ex).toHaveLength(1);
    expect((ex[0].detail as { reason: string }).reason).toBe("order_already_paid");
    expect(mp.posts).toBe(0);
  });
  it("cartão EM ANÁLISE (in_process) ligado: link continua entregue", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    await CS.openCheckoutSession(o.orderId);
    const card = fake.pay(fake.prefs.at(-1)! as Pref, { method: "card", status: "in_process", statusDetail: "pending_contingency" });
    await webhook(card);
    expect((await db.payment.findFirstOrThrow({ where: { externalId: card } })).status).toBe("in_analysis");
    expect((await CS.getCheckoutProPublicState(o.orderId)).session?.checkoutUrl).not.toBeNull();
  });
  it("cobrança APROVADA porém RETIDA (meio não aceito — K8): pedido segue aguardando e o link continua entregue", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    await CS.openCheckoutSession(o.orderId);
    const am = fake.pay(fake.prefs.at(-1)! as Pref, { method: "account_money" });
    await webhook(am);
    const ob = await db.checkoutChargeObservation.findUniqueOrThrow({ where: { externalId: am } });
    expect(ob.verdict).toBe("held_method");
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
    expect((await CS.getCheckoutProPublicState(o.orderId)).session?.checkoutUrl).not.toBeNull();
  });
});

describe("S3 — sessão unknown sem preferência: pedido não cancela nunca (sem caminho humano)", () => {
  it("POST recusado com HTTP (ex.: 400/500) → unknown; busca nunca acha; cancelamento recusado após muitas consultas", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    fake.modes = ["lost_before"];                                         // nada criado no MP, resposta = erro
    const v = await CS.openCheckoutSession(o.orderId);
    expect(v.state).toBe("unknown");
    for (let i = 0; i < 3; i++) {
      await db.checkoutSession.update({ where: { id: v.sessionId }, data: { lastReconciledAt: null, nextReconcileAt: new Date(0) } });
      await CS.reconcileCheckoutSession(v.sessionId, { trigger: "manual" });
    }
    expect((await db.checkoutSession.findUniqueOrThrow({ where: { id: v.sessionId } })).state).toBe("unknown");
    await expect(cancelOrder(admin, o.orderId, "teste")).rejects.toThrow(/ainda não foi confirmado/);
    // e não há transição manual: unknown → failed é proibida no banco
    await expect(db.$executeRaw`UPDATE checkout_sessions SET state = 'failed' WHERE id = ${v.sessionId}::uuid`).rejects.toThrow();
  });
});

describe("S4 — webhook de cobrança JÁ ligada com o gateway do Checkout Pro indisponível", () => {
  it("evento é encerrado com 200 (processedAt) e o reenvio vira 'duplicado' — só a descoberta periódica recupera", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    await CS.openCheckoutSession(o.orderId);
    const pref = fake.prefs.at(-1)! as Pref;
    const pid = fake.pay(pref, { method: "pix", status: "pending" });
    await webhook(pid);
    fake.set(pid, { status: "approved", statusDetail: "accredited" });
    // credencial ausente/rotacionada: sem override de gateway e sem MP_ACCESS_TOKEN (.env.test), o adapter real recusa
    class FixedEvt extends RefundMP { override verifyWebhook(_h: Record<string, string | null | undefined>, _b: string, q: Record<string, string | undefined>) { return { valid: true, externalEventId: "evt-fixo-s4", resourceId: q["data.id"] ?? null }; } }
    Pay.setGatewayForTests(new FixedEvt());
    CS.setCheckoutProForTests({ gateway: null });
    let r1: Awaited<ReturnType<typeof webhook>>;
    try { r1 = await webhook(pid); } finally { CS.setCheckoutProForTests({ gateway: fake }); }
    expect(r1).toMatchObject({ accepted: true, processed: false, httpStatus: 200, reason: "not_configured" });
    const inbox = await db.webhookInbox.findFirstOrThrow({ where: { externalId: "evt-fixo-s4" } });
    expect(inbox.processedAt).not.toBeNull();
    // reenvio do MESMO evento (o MP só reenvia em não-2xx; mesmo que reenviasse) com o gateway de volta: duplicado, nada processado
    const r2 = await webhook(pid);
    expect(r2).toMatchObject({ duplicated: true, processed: false });
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
  });
});

describe("S5 — orçamento com KIT (estoque pelos componentes): a conversão reserva o kit, não os componentes", async () => {
  const { setBundleItems } = await import("@/modules/products/products.service");
  const { placeOrderFromQuote } = await import("@/modules/checkout/checkout.service");
  const { getStock } = await import("@/modules/inventory/inventory.service");
  async function kitQuote(allowBackorder: boolean) {
    const kit = await db.product.findUniqueOrThrow({ where: { sku: "KIT-MANUT-P39" } });
    const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
    await db.product.update({ where: { id: kit.id }, data: { status: "active", deletedAt: null, allowBackorder, bundleStockMode: "from_components" } });
    await setBundleItems(admin, kit.id, [{ componentProductId: pix.id, quantity: 100 }]);
    const offer = (await db.productOffer.findFirst({ where: { productId: kit.id } })) ?? (await db.productOffer.create({ data: { productId: kit.id, label: "1 kit", packQty: 1 } }));
    await db.productOffer.update({ where: { id: offer.id }, data: { isActive: true, minQty: 1, qtyStep: 1 } });
    const q = await db.quote.create({ data: { name: "Cliente Kit", email: A.email, phone: "11900000000", status: "accepted", shippingCents: 1500,
      items: { create: [{ productId: kit.id, offerId: offer.id, description: "kit", quantity: 2, unitPriceCents: 10_000, totalCents: 20_000 }] } } });
    return { q, kit, pix };
  }
  const addr = { address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };
  it("kit SEM encomenda: a conversão FALHA (trigger de reserva no próprio kit) mesmo com os componentes em estoque", async () => {
    const { q, kit } = await kitQuote(false);
    expect((await getStock(kit.id)).available).toBeGreaterThanOrEqual(2);     // disponível pelos componentes
    await expect(placeOrderFromQuote(q.id, addr)).rejects.toThrow();
  });
  it("kit COM encomenda: a conversão reserva o KIT e os componentes ficam livres (pagamento depois baixa movimento no kit)", async () => {
    const { q, kit, pix } = await kitQuote(true);
    const before = await getStock(pix.id);
    const r = await placeOrderFromQuote(q.id, addr);
    const rs = await db.stockReservation.findMany({ where: { orderId: r.orderId } });
    expect(rs.map((x) => x.productId)).toEqual([kit.id]);                       // reserva no kit
    expect((await getStock(pix.id)).reserved).toBe(before.reserved);            // componentes NÃO reservados
  });
});
