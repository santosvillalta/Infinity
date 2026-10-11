/**
 * R-87 — pedido feito sem entrar na conta (decisões do dono, 10 e 11/10/2026): a conta nunca é alterada; o pedido fica
 * marcado; na conta, sem endereço, observação, nota fiscal e Pagar (pós-venda continua); a sessão da dona do e-mail não abre
 * a página pública do pedido marcado; quem comprou sem conta pede cancelamento, troca e devolução pela permissão do pedido
 * (R-71), com confirmação por e-mail. Ver docs/05-seguranca/R-87_PEDIDO_SEM_CONTA.md.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus } from "@/modules/payments/payments.service";
import { openCheckoutSessionAs } from "@/modules/payments/checkout-charges.service";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";
import { addOwnedOrder, canAccessOrder, parseOwnedOrders } from "@/modules/orders/order-access";
import { getCustomerDocument, getCustomerOrderDetail, listCustomerOrderSummaries } from "@/modules/customers/customer-account.service";
import * as AS from "@/modules/after-sales/after-sales.service";
import { withdrawalWindow } from "@/modules/after-sales/after-sales-model";
import { REASONS } from "@config/after-sales";
import * as Q from "@/modules/quotes/quotes.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";

const mailer = new ConsoleEmailSender();
const ADDR = { zip: "04567-000", street: "Rua do Comprador", number: "77", district: "Centro", city: "São Paulo", state: "SP" };
const ACCOUNT = { name: "Dona da Conta", phone: "11911112222", document: "39053344705" };
const grant = (orderId: string) => ({ ownedOrderIds: parseOwnedOrders(addOwnedOrder(undefined, orderId)) });

/** Conta CONFIRMADA (com senha) — a dona do e-mail. */
async function account(email: string) {
  return (await db.customer.create({ data: { email, name: ACCOUNT.name, phone: ACCOUNT.phone, document: ACCOUNT.document, documentType: "cpf", isGuest: false,
    passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$teste$teste", emailVerifiedAt: new Date() } })).id;
}
/** Checkout real; `customerId` = sessão (null = sem entrar na conta). Estado avançado pelo fluxo de pagamento/expedição. */
async function checkout(email: string, customerId: string | null, state: "awaiting_payment" | "paid" | "shipped" | "delivered" = "awaiting_payment", cartToken = Cart.newCartToken()) {
  await Cart.addItem(cartToken, null, ctx.off100, 1);
  const o = await placeOrder(cartToken, customerId, { name: "Quem Comprou", email, phone: "11933334444", document: "52998224725", address: ADDR,
    shippingOptionId: "internal_table:table", notes: "deixar com o porteiro" });
  if (state !== "awaiting_payment") {
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
    await applyPaymentStatus(p.id, "approved", { source: "manual" });
    if (state === "shipped" || state === "delivered") {
      await changeOrderStatus(admin, o.orderId, "preparing");
      await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `TESTE${o.orderNumber}BR`, markShipped: true });
      if (state === "delivered") await changeOrderStatus(admin, o.orderId, "delivered");
    }
  }
  return { ...o, cartToken };
}
const flag = async (orderId: string) => (await db.order.findUniqueOrThrow({ where: { id: orderId } }) as unknown as { placedWithoutAccount: boolean }).placedWithoutAccount;

beforeAll(async () => { await truncateAll(); await setupStore(); setEmailSenderForTests(mailer); });
beforeEach(() => { mailer.sent.length = 0; });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-87 — checkout sem entrar na conta nunca altera a conta", () => {
  it("e-mail de conta confirmada: nome, telefone e documento intactos; nenhum endereço; carrinho sem cliente; pedido marcado e na conta", async () => {
    const email = "r87-dona@exemplo.com"; const id = await account(email);
    const o = await checkout(email, null);
    const c = await db.customer.findUniqueOrThrow({ where: { id } });
    expect({ name: c.name, phone: c.phone, document: c.document }).toEqual(ACCOUNT);
    expect(await db.address.count({ where: { customerId: id } })).toBe(0);
    expect((await db.cart.findUniqueOrThrow({ where: { sessionToken: o.cartToken } })).customerId).toBeNull();
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.customerId).toBe(id);                                                       // aparece na conta (marcado)
    expect(order.customerSnapshot).toMatchObject({ name: "Quem Comprou", phone: "11933334444" });   // os dados ficam no pedido
    expect(await flag(o.orderId)).toBe(true);
  });

  it("com sessão: pedido NÃO marcado e o comportamento atual continua (endereço salvo na conta)", async () => {
    const email = "r87-logada@exemplo.com"; const id = await account(email);
    const o = await checkout(email, id);
    expect(await flag(o.orderId)).toBe(false);
    expect(await db.address.count({ where: { customerId: id } })).toBe(1);
  });

  it("orçamento convertido: pedido marcado (o pedido de orçamento é público) e a conta intacta", async () => {
    const email = "r87-orcamento@exemplo.com"; const id = await account(email);
    const r = await Q.requestQuote({ name: "Quem Pediu", email, phone: "11955556666", items: [{ offerId: ctx.off100, quantity: 1 }] });
    await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
    await Q.updateQuoteTerms(admin, r.quoteId, { shippingCents: 0, validUntil: new Date(Date.now() + 5 * 86_400_000) });
    await Q.changeQuoteStatus(admin, r.quoteId, "sent");
    await Q.respondToQuote({ quoteId: r.quoteId, accept: true }, { customerEmail: email }, { ip: "r87" });
    const conv = await Q.convertQuoteToOrder(admin, r.quoteId, { name: "Quem Pediu", email, phone: "11955556666", address: ADDR });
    expect(await flag(conv.orderId)).toBe(true);
    const c = await db.customer.findUniqueOrThrow({ where: { id } });
    expect({ name: c.name, phone: c.phone, document: c.document }).toEqual(ACCOUNT);
    expect(await db.address.count({ where: { customerId: id } })).toBe(0);
  });
});

describe("R-87 — acesso público ao pedido marcado", () => {
  it("a sessão da dona do e-mail não abre (página, pagar); a permissão do pedido abre; pedido não marcado abre pela sessão", async () => {
    const email = "r87-acesso@exemplo.com"; const id = await account(email);
    const semConta = await checkout(email, null);
    const comConta = await checkout(email, id);
    expect(await canAccessOrder(semConta.orderId, { customerId: id })).toBe(false);
    await expect(openCheckoutSessionAs({ customerId: id }, semConta.orderId)).rejects.toThrow(/Pedido/);
    expect(await canAccessOrder(semConta.orderId, grant(semConta.orderId))).toBe(true);
    expect(await canAccessOrder(comConta.orderId, { customerId: id })).toBe(true);
  });
});

describe("R-87 — Minha conta (B revisada)", () => {
  it("pedido marcado: sem endereço, observação e documentos (download recusado); aviso; pós-venda continua", async () => {
    const email = "r87-conta@exemplo.com"; const id = await account(email);
    const o = await checkout(email, null, "paid");
    const doc = await db.orderDocument.create({ data: { orderId: o.orderId, kind: "nfe_danfe", title: "DANFE", storageKey: `teste/r87-${o.orderId}.pdf`, contentType: "application/pdf", sizeBytes: 10, source: "test_fixture" } });
    const d = await getCustomerOrderDetail(id, o.orderNumber);
    expect(d).not.toBeNull();
    expect(d).toMatchObject({ placedWithoutAccount: true, address: null, notes: null, documents: [] });
    expect(JSON.stringify(d)).not.toMatch(/Rua do Comprador|porteiro|DANFE/);
    expect(d!.eligibility.cancel.allowed).toBe(true);                                         // cancelamento continua
    expect(await getCustomerDocument(id, doc.id)).toBeNull();
    const list = await listCustomerOrderSummaries(id, 1);
    expect(list.items.find((i) => i.number === o.orderNumber)).toMatchObject({ placedWithoutAccount: true, action: null });
  });
});

describe("R-87 — pós-venda de quem comprou sem conta (pela permissão do pedido)", () => {
  it("cancelamento SEM foto e SEM texto: criado para o cliente do pedido, auditado via order_link; clique duplo = a mesma; e-mail com o próximo passo e Meus pedidos", async () => {
    const email = "r87-visitante@exemplo.com";
    const o = await checkout(email, null, "paid");
    const owner = (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).customerId;
    const r1 = await AS.createAfterSalesRequestFromOrderLink(grant(o.orderId), o.orderId, { type: "cancel", reason: "changed_mind" });
    const r2 = await AS.createAfterSalesRequestFromOrderLink(grant(o.orderId), o.orderId, { type: "cancel", reason: "changed_mind" });
    expect(r1.status).toBe("created"); expect(r2).toEqual({ status: "existing", id: r1.id });
    const req = await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r1.id } });
    expect(req).toMatchObject({ orderId: o.orderId, customerId: owner, type: "cancel", details: null });
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "after_sales.created", entityId: r1.id } });
    expect(log.after).toMatchObject({ via: "order_link" });
    const m = mailer.sent.filter((x) => x.to === email).at(-1);
    expect(m?.text).toMatch(/recebida/i);
    expect(m?.text).toMatch(/Próximo passo/);
    expect(m?.text).toContain("/meus-pedidos");
    expect(m?.text).not.toContain("/minha-conta/");
  });

  it("sem permissão, com a permissão de OUTRO pedido ou só com a sessão de outra pessoa: \"pedido inexistente\"; nada é criado", async () => {
    const a = await checkout("r87-a@exemplo.com", null, "paid"); const b = await checkout("r87-b@exemplo.com", null, "paid");
    for (const access of [{}, grant(b.orderId), { customerId: (await db.order.findUniqueOrThrow({ where: { id: b.orderId } })).customerId }])
      await expect(AS.createAfterSalesRequestFromOrderLink(access, a.orderId, { type: "cancel", reason: "changed_mind" })).rejects.toThrow(/Pedido/);
    expect(await db.afterSalesRequest.count({ where: { orderId: a.orderId } })).toBe(0);
  });

  it("a regra de quando pode pedir continua: pedido enviado não aceita cancelamento", async () => {
    const o = await checkout("r87-enviado@exemplo.com", null, "shipped");
    await expect(AS.createAfterSalesRequestFromOrderLink(grant(o.orderId), o.orderId, { type: "cancel", reason: "changed_mind" })).rejects.toThrow(/enviado|postado/);
  });

  it("troca entra como motivo da devolução (\"Quero trocar o produto\"); e-mail da devolução fala das fotos SEM link quebrado", async () => {
    expect(REASONS.return.find((r) => r.code === "exchange")?.label).toBe("Quero trocar o produto");
    const email = "r87-troca@exemplo.com";
    const o = await checkout(email, null, "delivered");
    const r = await AS.createAfterSalesRequestFromOrderLink(grant(o.orderId), o.orderId, { type: "return", reason: "exchange" });
    expect(r.status).toBe("created");
    const m = mailer.sent.filter((x) => x.to === email).at(-1);
    expect(m?.text).toMatch(/foto/i);
    expect(m?.text).not.toMatch(/WhatsApp|wa\.me|undefined|null/);                         // WhatsApp não configurado no teste
  });

  it("conta (pedido não marcado, cliente com senha): o e-mail continua apontando para Minha conta", async () => {
    const email = "r87-conta-email@exemplo.com"; const id = await account(email);
    const o = await checkout(email, id, "paid");
    await AS.createAfterSalesRequest(id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    expect(mailer.sent.filter((x) => x.to === email).at(-1)?.text).toContain(`/minha-conta/pedidos/${o.orderNumber}`);
  });
});

describe("R-87 — selo de arrependimento no painel (condição d)", () => {
  const day = 86_400_000; const now = new Date("2026-10-20T12:00:00Z");
  it("cancelamento antes da entrega: sempre; devolução até 7 dias da entrega; sem data de entrega: sim (lado seguro)", () => {
    expect(withdrawalWindow("cancel", now, null)).toBe(true);
    expect(withdrawalWindow("return", now, new Date(now.getTime() - 7 * day))).toBe(true);
    expect(withdrawalWindow("return", now, new Date(now.getTime() - 7 * day - 60_000))).toBe(false);
    expect(withdrawalWindow("return", now, null)).toBe(true);
    expect(withdrawalWindow("cancel", now, new Date(now.getTime() - 8 * day))).toBe(false);
  });
});

describe("R-87 — pedidos antigos (preenchimento da migration)", () => {
  it("marca os sem prova de sessão e os de orçamento; deixa os com `order.placed` de cliente", async () => {
    const email = "r87-antigos@exemplo.com"; const id = await account(email);
    const logado = await checkout(email, id); const visitante = await checkout(email, null);
    await db.$executeRawUnsafe(`UPDATE orders SET placed_without_account = false WHERE id IN ('${logado.orderId}', '${visitante.orderId}')`);
    const sql = readFileSync("prisma/migrations/20261028130000_orders_placed_without_account/migration.sql", "utf8");
    const at = sql.indexOf("UPDATE"); const backfill = sql.slice(at, sql.indexOf(";", at) + 1);   // só o preenchimento
    await db.$executeRawUnsafe(backfill);
    expect(await flag(logado.orderId)).toBe(false);
    expect(await flag(visitante.orderId)).toBe(true);
  });
});
