/**
 * Lembrete de pagamento (decisão do dono, 12/10/2026) — banco `_test`, serviços reais, Mercado Pago SIMULADO, e-mail em
 * memória. O relógio do job é passado como parâmetro (`now`): a reserva nasce com 30 min e o job "olha" minutos depois.
 * Ver docs/04-pagamentos/LEMBRETE_PAGAMENTO.md.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { cancelOrder } from "@/modules/orders/orders.service";
import { expireReservations } from "@/modules/inventory/inventory.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import * as Pay from "@/modules/payments/payments.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { runPaymentReminders } from "@/modules/payments/payment-reminder.service";

const ACCOUNT = "123456";
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: ACCOUNT };
const later = (min: number) => new Date(Date.now() + min * 60_000);
const sent: EmailMessage[] = [];
let failMail = false;
let fake: FakeCheckoutPro;
let n = 0;
const REMINDER = /falta só o pagamento/;
const reminders = (to?: string) => sent.filter((m) => REMINDER.test(m.subject) && (!to || m.to === to));
const claims = (orderId: string) => db.auditLog.count({ where: { entityType: "order", entityId: orderId, action: "payment_reminder.claimed" } });

/** Pedido DA conta (cliente com e-mail comprovado). */
async function accountOrder() {
  const email = `conta${++n}@exemplo.com`;
  const id = await customer(email);
  return { ...(await orderFor(id, email, "awaiting_payment")), email };
}
/** Pedido feito sem conta (visitante). */
async function guestOrder() {
  const email = `visitante${++n}@exemplo.com`;
  const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
  const o = await placeOrder(t, null, { name: "Visitante Teste", email, phone: "11999990000", address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
  return { ...o, email };
}
async function endsAt(orderId: string) {
  return (await db.stockReservation.findFirstOrThrow({ where: { orderId, status: "active" }, orderBy: { expiresAt: "asc" } })).expiresAt;
}
/** O job "olha" quando faltam `left` minutos para o fim da reserva do pedido. */
async function runAt(orderId: string, left: number) {
  const end = await endsAt(orderId);
  return runPaymentReminders(new Date(end.getTime() - left * 60_000));
}
/** Sessão do Checkout Pro no estado pedido, pelas transições permitidas (nasce `creating`; `term_elapsed` só vem de `open`). */
async function session(orderId: string, state: "unknown" | "term_elapsed") {
  if (state === "term_elapsed") {
    expect(await CS.openCheckoutSession(orderId)).toMatchObject({ state: "open" });
    await db.checkoutSession.updateMany({ where: { orderId }, data: { state } });
    return;
  }
  const total = (await db.order.findUniqueOrThrow({ where: { id: orderId } })).totalCents;
  const id = randomUUID();
  await db.checkoutSession.create({ data: { id, orderId, gateway: fake.id, state: "creating", amountCents: total, methods: ["credit_card", "pix"],
    idempotencyKey: `cps-${id}`, externalReference: `INFS-${id}`, expectedEnvironment: "homologation", expectedAccountId: ACCOUNT, termEndsAt: later(30) } });
  await db.checkoutSession.update({ where: { id }, data: { state } });
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { if (failMail) throw new Error("provedor fora"); sent.push(m); return { id: null }; } });
}, 120_000);
beforeEach(() => {
  failMail = false; env.PAYMENT_REMINDER_EMAIL = "on";
  fake = new FakeCheckoutPro();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  Pay.setCheckoutProObservableForTests(true);
});
afterAll(async () => {
  CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); Pay.setCheckoutProObservableForTests(false);
  setEmailSenderForTests(null); env.PAYMENT_REMINDER_EMAIL = "on";
  await truncateAll(); await db.$disconnect();
});

describe("envio único dentro da janela", () => {
  it("pedido DA conta, faltando 9 min: UM e-mail com o horário de Brasília e o link da conta; a segunda rodada não reenvia", async () => {
    const o = await accountOrder();
    await runAt(o.orderId, 9);
    const [m, ...rest] = reminders(o.email);
    expect(rest).toHaveLength(0);
    const hhmm = (await endsAt(o.orderId)).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    expect(m.subject).toBe(`Pedido ${o.orderNumber}: falta só o pagamento`);
    expect(m.text).toContain(`Seus itens estão separados até ${hhmm} (horário de Brasília). Falta só concluir o pagamento.`);
    expect(m.text).toContain(`/minha-conta/pedidos/${o.orderNumber}`);
    expect(m.text).not.toMatch(/R\$/);
    for (const c of ["#ff4a5a", "prefers-color-scheme: dark", ">Pagar pedido<"]) expect(m.html, c).toContain(c);          // layout único da marca (PR #68)
    expect(await claims(o.orderId)).toBe(1);
    expect(await db.auditLog.count({ where: { entityType: "order", entityId: o.orderId, action: "email.sent.payment_reminder" } })).toBe(1);
    await runAt(o.orderId, 8); await runAt(o.orderId, 6);
    expect(reminders(o.email)).toHaveLength(1);
  });

  it("pedido SEM conta: link de 'Meus pedidos' com o número preenchido", async () => {
    const o = await guestOrder();
    await runAt(o.orderId, 7);
    const [m] = reminders(o.email);
    expect(m.text).toContain(`/meus-pedidos?numero=${o.orderNumber}`);
    expect(m.text).not.toContain("/minha-conta");
  });

  it("fora da janela: faltando 15 min, 4 min ou já vencida → nada (e nenhuma marca)", async () => {
    const o = await accountOrder();
    await runAt(o.orderId, 15); await runAt(o.orderId, 4); await runAt(o.orderId, -1);
    expect(reminders(o.email)).toHaveLength(0);
    expect(await claims(o.orderId)).toBe(0);
  });
});

describe("cobrança em andamento (R-89) e Checkout Pro", () => {
  it("Pix gerado (pagamento pendente) → não envia; contraprova: Pix recusado → envia", async () => {
    const o = await accountOrder();
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 100, externalId: `pix-${o.orderId}` } });
    await runAt(o.orderId, 9);
    expect(reminders(o.email)).toHaveLength(0);
    expect(await claims(o.orderId)).toBe(0);
    await db.payment.update({ where: { id: p.id }, data: { status: "rejected" } });
    await runAt(o.orderId, 8);
    expect(reminders(o.email)).toHaveLength(1);
  });

  it("tentativa de cobrança com resultado DESCONHECIDO → não envia", async () => {
    const o = await accountOrder();
    await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", creationStatus: "unknown", amountCents: 100 } });
    await runAt(o.orderId, 9);
    expect(reminders(o.email)).toHaveLength(0);
  });

  it("cobrança RETIDA pela conferência → não envia; contraprova: a retida foi recusada no Mercado Pago → envia", async () => {
    const o = await accountOrder();
    const obs = await db.checkoutChargeObservation.create({ data: { externalId: String(9_000_000_000 + n), orderId: o.orderId, verdict: "held_method", firstSource: "webhook", lastSource: "webhook" } });
    await runAt(o.orderId, 9);
    expect(reminders(o.email)).toHaveLength(0);
    expect(await claims(o.orderId)).toBe(0);
    await db.checkoutChargeObservation.update({ where: { id: obs.id }, data: { providerStatus: "rejected" } });
    await runAt(o.orderId, 8);
    expect(reminders(o.email)).toHaveLength(1);
  });

  it("sessão do Checkout Pro com resultado desconhecido ou com o prazo vencido → não envia", async () => {
    const a = await accountOrder(); await session(a.orderId, "unknown");
    const b = await accountOrder(); await session(b.orderId, "term_elapsed");
    await runAt(a.orderId, 9); await runAt(b.orderId, 9);
    expect(reminders(a.email)).toHaveLength(0);
    expect(reminders(b.email)).toHaveLength(0);
  });

  it("sessão ABERTA com link (cliente abriu o Mercado Pago e não pagou) → envia", async () => {
    const o = await accountOrder();
    expect(await CS.openCheckoutSession(o.orderId)).toMatchObject({ state: "open" });
    await runAt(o.orderId, 9);
    expect(reminders(o.email)).toHaveLength(1);
  });

  it("nenhum meio de pagamento ligado (Checkout Pro desligado, cobrança direta desligada) → não envia; contraprova: religado → envia", async () => {
    const o = await accountOrder();
    CS.setCheckoutProForTests({ gateway: fake, env: { ...ON, CHECKOUT_PRO_ENABLED: false }, observed: SIM_OBSERVED, contracts: null });
    Pay.setDirectChargeForTests(false);                                                  // o ambiente de teste liga a cobrança direta
    try {
      expect(CS.checkoutProOffered() || Pay.directChargeReady()).toBe(false);
      await runAt(o.orderId, 9);
      expect(reminders(o.email)).toHaveLength(0);
      expect(await claims(o.orderId)).toBe(0);
    } finally {
      Pay.setDirectChargeForTests(null);
      CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
    }
    await runAt(o.orderId, 8);
    expect(reminders(o.email)).toHaveLength(1);
  });
});

describe("pedido pago, cancelado; reserva realocada; falhas; corrida; chave", () => {
  it("pedido PAGO → não envia", async () => {
    const email = `pago${++n}@exemplo.com`;
    const o = await orderFor(await customer(email), email, "paid");
    await runPaymentReminders(later(21));
    expect(reminders(email)).toHaveLength(0);
    expect(await claims(o.orderId)).toBe(0);
  });

  it("pedido CANCELADO → não envia", async () => {
    const o = await accountOrder();
    const end = await endsAt(o.orderId);
    await cancelOrder(admin, o.orderId, "teste do lembrete");
    await runPaymentReminders(new Date(end.getTime() - 9 * 60_000));
    expect(reminders(o.email)).toHaveLength(0);
  });

  it("reserva vencida e liberada → não envia; reserva REALOCADA depois de um lembrete → nenhum segundo", async () => {
    const o = await accountOrder();
    await runAt(o.orderId, 9);
    expect(reminders(o.email)).toHaveLength(1);
    const end = await endsAt(o.orderId);
    await expireReservations(new Date(end.getTime() + 60_000));
    expect(await db.stockReservation.count({ where: { orderId: o.orderId, status: "active" } })).toBe(0);
    expect(await CS.openCheckoutSession(o.orderId)).toMatchObject({ state: "open" });      // realoca com prazo novo
    await runAt(o.orderId, 9);
    expect(reminders(o.email)).toHaveLength(1);
  });

  it("provedor de e-mail fora: fica `email.failed` e o lembrete NÃO é tentado de novo (no máximo uma vez)", async () => {
    const o = await accountOrder();
    failMail = true;
    await runAt(o.orderId, 9);
    failMail = false;
    await runAt(o.orderId, 8);
    expect(reminders(o.email)).toHaveLength(0);
    expect(await claims(o.orderId)).toBe(1);
    expect(await db.auditLog.count({ where: { entityType: "order", entityId: o.orderId, action: "email.failed" } })).toBe(1);
  });

  it("duas rodadas AO MESMO TEMPO (duas cópias do worker, sem a trava do job) → um e-mail só", async () => {
    const o = await accountOrder();
    const end = await endsAt(o.orderId);
    const at = new Date(end.getTime() - 9 * 60_000);
    await Promise.all([runPaymentReminders(at), runPaymentReminders(at), runPaymentReminders(at)]);
    expect(reminders(o.email)).toHaveLength(1);
    expect(await claims(o.orderId)).toBe(1);
  });

  it("chave PAYMENT_REMINDER_EMAIL=off → nada sai, nada é marcado", async () => {
    const o = await accountOrder();
    env.PAYMENT_REMINDER_EMAIL = "off";
    await runAt(o.orderId, 9);
    expect(reminders(o.email)).toHaveLength(0);
    expect(await claims(o.orderId)).toBe(0);
  });
});

describe("worker", () => {
  it("job `payment-reminders` no worker existente: a cada 60 s, trava própria (22_011)", async () => {
    const { JOBS } = await import("@/jobs/runner");
    expect(JOBS.find((j) => j.name === "payment-reminders")).toMatchObject({ lockKey: 22_011, everySeconds: 60 });
    expect(new Set(JOBS.map((j) => j.lockKey)).size).toBe(JOBS.length);
  });
});
