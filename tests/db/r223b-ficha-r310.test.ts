/**
 * R-223, PR B — acertos da revisão r310 (os casos do revisor, escritos antes da correção), pelos serviços reais e banco `_test`, com
 * Mercado Pago SIMULADO e dados de EXEMPLO: estorno feito no painel do Mercado Pago conta; endereço de compra sem conta não vira o da
 * pessoa; atendimento aberto pela loja não é atribuído ao cliente; a soma por cliente continua igual à da lista e à do Financeiro.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro, type Pref } from "./helpers/fake-checkout-pro";
import { RefundMP } from "./helpers/fake-mp-refunds";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { openCustomerProfile } from "@/modules/customers/customer-profile.service";
import { openCustomersPanel } from "@/modules/customers/customers-admin.service";
import { getKpis } from "@/modules/finance/finance.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as Pay from "@/modules/payments/payments.service";

const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };
let fake: FakeCheckoutPro; let mp: RefundMP;
const orderOf = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const webhook = (id: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id } }), { "data.id": id });

/** Pedido pago por cobrança do Checkout Pro (cartão aprovado, consultado por id). */
async function paid(customerId: string, email: string) {
  const o = await orderFor(customerId, email, "awaiting_payment");
  await CS.openCheckoutSession(o.orderId);
  const pref = fake.prefs.at(-1)! as Pref;
  const total = (await orderOf(o.orderId)).totalCents;
  const ext = fake.pay(pref);
  mp.paidOf.set(ext, total);
  await webhook(ext);
  return { ...o, ext, total };
}
/** Estorno feito no PAINEL do Mercado Pago + a notificação que a loja já trata. */
async function panelRefund(o: { ext: string }, cents: number, total = false) {
  mp.panel(o.ext, cents);
  if (total) fake.set(o.ext, { status: "refunded" });
  await webhook(o.ext);
}
/** Compra SEM entrar na conta, digitando o e-mail de alguém, paga. */
async function semConta(email: string, street: string) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
  const o = await placeOrder(t, null, { name: "Pessoa Diferente", email, phone: "11988887777", address: { zip: "04567-000", street, number: "99", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: (await orderOf(o.orderId)).totalCents, externalId: `ext-${o.orderId}` } });
  await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" });
  return o;
}

beforeAll(async () => { await truncateAll(); await setupStore(); }, 120_000);
beforeEach(() => {
  fake = new FakeCheckoutPro(); mp = new RefundMP();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setGatewayForTests(mp); Pay.setCheckoutProObservableForTests(true);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setGatewayForTests(null); Pay.setCheckoutProObservableForTests(false);
  await truncateAll(); await db.$disconnect();
});

describe("M1: estorno feito no painel do Mercado Pago", () => {
  it("total e parcial contam em 'Pedidos estornados'; o dinheiro segue igual ao da lista e ao do Financeiro", async () => {
    const id = await customer("m1@exemplo.test");
    const a = await paid(id, "m1@exemplo.test"); const b = await paid(id, "m1@exemplo.test"); const c = await paid(id, "m1@exemplo.test");
    expect((await openCustomerProfile(admin, id)).relationship.refunds).toBe(0);
    await panelRefund(a, a.total, true); await panelRefund(b, 700);
    const f = await openCustomerProfile(admin, id);
    expect(f.relationship.refunds).toBe(2);
    expect(f.totals.paidCents).toBe(b.total + c.total - 700);
    const linha = (await openCustomersPanel(admin, { q: "m1@exemplo.test" })).list.rows[0]!;
    expect(f.totals).toMatchObject({ paidCents: linha.paidCents, paidOrders: linha.paidOrders });
    expect(f.totals.paidCents).toBe(Number((await getKpis(admin, { channel: "site" })).revenueCents)); // só este cliente comprou até aqui
  });
});

describe("M2: compra sem conta não vira dado da pessoa", () => {
  it("conta com cadastro sem endereço salvo: a compra de outra pessoa com o e-mail dela não aparece no Contato", async () => {
    const id = await customer("vitima@exemplo.test");
    await db.customer.update({ where: { id }, data: { name: "Dona Da Conta", phone: "11900001111" } });
    await semConta("vitima@exemplo.test", "Rua de Outra Pessoa");
    const f = await openCustomerProfile(admin, id);
    expect(f.address).toBeNull();
    expect(f.phone).toBe("11900001111");
    expect(f.orders[0]!.withoutAccount).toBe(true);
    expect(JSON.stringify(f)).not.toMatch(/Rua de Outra Pessoa|Pessoa Diferente|88887777/);
  });
  it("cliente sem conta: mostra o endereço do pedido, marcado como do e-mail digitado", async () => {
    await semConta("sem_conta@exemplo.test", "Rua do Visitante");
    const { id } = await db.customer.findUniqueOrThrow({ where: { email: "sem_conta@exemplo.test" }, select: { id: true } });
    expect((await openCustomerProfile(admin, id)).address).toMatchObject({ street: "Rua do Visitante", fromOrder: true, unproven: true });
  });
});

describe("B1: atendimento aberto pela loja", () => {
  it("não é atribuído ao cliente; o aberto pelo cliente continua dele", async () => {
    const id = await customer("b1@exemplo.test");
    const o = await semConta("b1@exemplo.test", "Rua X");
    await db.supportCase.create({ data: { customerId: id, orderId: o.orderId, origin: "staff", intent: "question", category: "other", subject: "A loja escreveu", waitingSince: new Date() } });
    await db.supportCase.create({ data: { customerId: id, category: "other", subject: "O cliente escreveu", waitingSince: new Date() } });
    const f = await openCustomerProfile(admin, id);
    expect(f.timeline.filter((t) => t.kind === "support").map((t) => t.byStore).sort()).toEqual([false, true]);
  });
});
