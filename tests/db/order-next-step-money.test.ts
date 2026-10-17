/**
 * Revisão do PR #54, MÉDIA-1 — o topo "Próxima ação" do pedido no painel lê as pendências de DINHEIRO com os MESMOS
 * predicados do serviço (banco `_test`, serviços reais, Mercado Pago SIMULADO; valores de K6 simulados). Cobrança retida →
 * nunca "Aguardar pagamento"; disputa → nunca "Separar e preparar" (e o serviço recusa com a MESMA barreira); estorno sem
 * resultado confirmado → manda conferir o estorno (e, quando ele pode ter devolvido tudo, o serviço barra com a MESMA leitura).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Pay from "@/modules/payments/payments.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as Refunds from "@/modules/payments/refunds.service";
import { changeOrderStatus, CHECKOUT_CHARGE_FULFILLMENT_BLOCK, REFUND_FULFILLMENT_BLOCK, orderMoneyAttention } from "@/modules/orders/orders.service";
import { orderNextStep } from "@/modules/orders/next-step";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { createAfterSalesRequest, changeAfterSalesStatus } from "@/modules/after-sales/after-sales.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
/** 2ª revisão do #69 (N-5): a reautenticação antes do estorno é obrigatória no serviço; nos testes de serviço ela não pede código. */
const SEM_REAUT = { beforeRefund: async () => {} };

const A = { id: "", email: "rui.topo@exemplo.com" };
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // K6 SIMULADO
let fake: FakeCheckoutPro; let mp: RefundMP;
const charges = (orderId: string) => db.payment.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const webhook = (id: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });
async function opened() {
  const o = await orderFor(A.id, A.email, "awaiting_payment");
  const v = await CS.openCheckoutSession(o.orderId);
  expect(v.state).toBe("open");
  return { ...o, pref: fake.prefs.at(-1)! as Pref, total: (await orderOf(o.orderId)).totalCents };
}
/** Próxima ação como a página calcula: situação do pedido + pendências de dinheiro lidas pelo serviço. */
async function topOf(orderId: string) {
  const o = await orderOf(orderId);
  const openExceptions = await db.paymentException.count({ where: { orderId, status: "open" } });
  const money = await orderMoneyAttention(admin, orderId);
  return orderNextStep({ status: o.status, hasShipment: false, tracking: null, paymentUnconfirmed: false, openExceptions, cancelHold: false, ...money });
}

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro(); mp = new RefundMP();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(mp); Pay.setCheckoutProObservableForTests(true); Pay.setRefundEffectsBarrierForTests(null);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  Refunds.setCheckoutProRefundChannelForTests(null);
  await truncateAll(); await db.$disconnect();
});

describe("topo do pedido × pendências de dinheiro (mesmos predicados do serviço)", () => {
  it("cobrança RETIDA (valor diferente) no pedido aguardando: manda conferir no Mercado Pago, nunca 'Aguardar pagamento'", async () => {
    const o = await opened();
    await webhook(fake.pay(o.pref, { amountCents: 1 } as never));
    expect((await orderOf(o.orderId)).status).toBe("awaiting_payment");
    expect(await CS.chargeInProgress(o.orderId)).toBe("held");                            // a MESMA regra do aviso ao cliente (R-89)
    expect(await orderMoneyAttention(admin, o.orderId)).toMatchObject({ heldCharge: true, chargeBlock: null, refundBlock: null, refundUnconfirmed: false });
    expect(await topOf(o.orderId)).toEqual({ label: "Conferir a cobrança retida no Mercado Pago", target: "mercadopago" });
  });

  it("disputa aberta no pedido pago: 'Resolver a disputa', e o serviço recusa preparar pela MESMA barreira", async () => {
    const o = await opened();
    const id = fake.pay(o.pref);
    await webhook(id);
    fake.set(id, { status: "in_mediation" }); await webhook(id);
    expect((await orderOf(o.orderId)).status).toBe("paid");
    expect(await orderMoneyAttention(admin, o.orderId)).toMatchObject({ chargeBlock: "provider_dispute", heldCharge: false });
    expect(await topOf(o.orderId)).toEqual({ label: "Resolver a disputa no Mercado Pago", target: "mercadopago" });
    await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(CHECKOUT_CHARGE_FULFILLMENT_BLOCK);
  });

  describe("estorno com a resposta perdida (resultado não confirmado)", () => {
    beforeEach(() => { Refunds.setCheckoutProRefundChannelForTests("infinity"); });
    async function paidWithUnknownRefund(cents: (total: number) => number) {
      const o = await opened();
      const ext = fake.pay(o.pref); mp.paidOf.set(ext, o.total); await webhook(ext);
      const [p] = await charges(o.orderId);
      mp.refundModes = ["exec_timeout"];                                                  // executou no gateway, resposta perdida
      const r = await Refunds.requestRefund(admin, { orderId: o.orderId, paymentId: p.id, reason: "adjustment", amountCents: cents(o.total), idempotencyKey: `topo-${p.id}` });
      expect(r.status).toBe("unknown");
      expect((await orderOf(o.orderId)).status).toBe("paid");
      return o;
    }
    it("parcial: manda conferir o estorno, nunca 'Separar e preparar'", async () => {
      const o = await paidWithUnknownRefund(() => 700);
      expect(await orderMoneyAttention(admin, o.orderId)).toMatchObject({ refundUnconfirmed: true, refundBlock: null });
      expect(await topOf(o.orderId)).toEqual({ label: "Conferir o estorno sem resultado confirmado", target: "pagamento" });
    });
    it("pode ter devolvido tudo: a barreira do R-38 aparece na leitura do topo e o serviço recusa preparar com ela", async () => {
      const o = await paidWithUnknownRefund((total) => total);
      expect(await orderMoneyAttention(admin, o.orderId)).toMatchObject({ refundUnconfirmed: true, refundBlock: "possibly_fully_refunded" });
      expect(await topOf(o.orderId)).toEqual({ label: "Conferir o estorno sem resultado confirmado", target: "pagamento" });
      await expect(changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(REFUND_FULFILLMENT_BLOCK);
    });
  });

  it("pedido pago sem pendência: segue a Operação de hoje; a leitura exige permissão de ver pedidos", async () => {
    const o = await opened();
    await webhook(fake.pay(o.pref));
    expect(await orderMoneyAttention(admin, o.orderId)).toEqual({ heldCharge: false, chargeBlock: null, refundBlock: null, refundUnconfirmed: false });
    expect(await topOf(o.orderId)).toEqual({ label: "Separar e preparar", target: "situacao" });
    const semPermissao: SessionUser = { ...admin, id: "00000000-0000-4000-8000-000000000499", permissions: [] };
    await expect(orderMoneyAttention(semPermissao, o.orderId)).rejects.toBeInstanceOf(ForbiddenError);   // baixos parte 3, BAIXA-F do #54
  });
});

describe("baixos parte 3 — BAIXA-A do #54: a leitura do topo não fica esperando a trava da linha do pagamento", () => {
  it("com a linha do pagamento travada por outra transação, a leitura falha em poucos segundos (falha fechada) e volta depois", async () => {
    const o = await opened();
    await webhook(fake.pay(o.pref));
    const [p] = await charges(o.orderId);
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let signal!: () => void; const locked = new Promise<void>((r) => { signal = r; });
    const holder = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${p.id}::uuid FOR UPDATE`;   // ex.: uma transação longa ou parada
      signal(); await gate;
    }, { timeout: 30_000, maxWait: 10_000 });
    await locked;
    let outcome: string;
    try {
      outcome = await Promise.race([
        // BAIXA-6 da revisão do #57: só o limite de espera da trava (55P03) conta como a falha esperada
        orderMoneyAttention(admin, o.orderId).then(() => "abriu", (e: unknown) => (/55P03|lock timeout/.test(String((e as Error)?.message ?? e)) ? "falhou" : `outro erro: ${String(e)}`)),
        new Promise<string>((r) => setTimeout(() => r("esperando"), 8_000)),
      ]);
    } finally { release(); await holder; }
    expect(outcome).toBe("falhou");                                                        // antes: "esperando" (sem limite)
    expect(await orderMoneyAttention(admin, o.orderId)).toMatchObject({ refundBlock: null, heldCharge: false });   // liberada: abre
  }, 20_000);
});

describe("baixos parte 3 — revisão do #57 (MÉDIA-1, BAIXA-6): cancelar pelo PÓS-VENDA com cobrança RETIDA aprovada", () => {
  it("o pedido é cancelado e a reserva liberada; a retida CONTINUA retida (nada a apaga), nenhuma exceção é aberta e o topo segue mandando conferir", async () => {
    const o = await opened();
    await webhook(fake.pay(o.pref, { amountCents: 1 } as never));                           // o cliente pagou; valor divergente → retida
    expect(await CS.chargeInProgress(o.orderId)).toBe("held");
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    const v = (await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.id }, select: { version: true } })).version;
    await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: v });
    expect(await executeCancellation(admin, { requestId: r.id, idempotencyKey: `held-cancel-${r.id}` }, SEM_REAUT)).toEqual({ kind: "cancelled" });
    expect((await orderOf(o.orderId)).status).toBe("cancelled");
    expect(await db.stockReservation.count({ where: { orderId: o.orderId, status: "active" } })).toBe(0);
    const obs = await db.checkoutChargeObservation.findMany({ where: { session: { orderId: o.orderId } }, select: { verdict: true } });
    expect(obs.length).toBeGreaterThan(0);
    expect(obs.every((x) => x.verdict !== "linked")).toBe(true);                            // o dinheiro continua registrado como retido
    expect(await db.paymentException.count({ where: { orderId: o.orderId } })).toBe(0);
    expect(await orderMoneyAttention(admin, o.orderId)).toMatchObject({ heldCharge: true });
    expect(await topOf(o.orderId)).toEqual({ label: "Conferir a cobrança retida no Mercado Pago", target: "mercadopago" });
  });
});
