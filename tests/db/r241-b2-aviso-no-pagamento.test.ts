/**
 * R-241 parte B-2 — o aviso de "pagamento aprovado" (cliente) e o de venda (dono) nascem JUNTO com o dinheiro, na fila durável
 * (banco `_test`, serviços reais, e-mail em memória). Antes: depois do commit o código chamava os dois envios fora da transação,
 * com `.catch(() => undefined)`; sem conexão/provedor naquele instante o aviso do cliente se perdia e nada o lembrava.
 * Ver docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md (parte B-2).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { expireReservations, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import * as Pay from "@/modules/payments/payments.service";
import { allocateStockForException } from "@/modules/payments/payment-exceptions.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { retryDeliveries } from "@/modules/notifications/deliveries.service";
import { OWNER_SETTINGS } from "@/modules/notifications/owner-notices";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { ANONYMIZED_DOMAIN } from "@/lib/anonymized-email";

const OWNER = "dono.loja@exemplo.com";
const MIN = 60_000, HOUR = 60 * MIN;
const sent: EmailMessage[] = [];
let failTo: ((to: string) => boolean) | null = null;
let n = 0;
const customerMail = (email: string) => sent.filter((m) => m.to === email && /^Pagamento do pedido/.test(m.subject));
const ownerSales = () => sent.filter((m) => m.to === OWNER && /^Nova venda nº/.test(m.subject));
const buyer = async () => { const email = `comprador.b2.${++n}@exemplo.com`; return { id: await customer(email), email }; };
const setOwner = (email: string) => db.setting.upsert({ where: { key: OWNER_SETTINGS.email }, create: { key: OWNER_SETTINGS.email, value: email, type: "string", group: "notifications", label: "x" }, update: { value: email } });
const rows = (orderId: string) => db.notificationDelivery.findMany({ where: { entityType: "order", entityId: orderId }, orderBy: { eventKey: "asc" } });
const rowOf = async (orderId: string, prefix: string) => (await rows(orderId)).find((r) => r.eventKey.startsWith(prefix));

/** Pedido aguardando pagamento + pagamento pendente (ainda não aprovado). */
async function awaiting(email: string, customerId: string) {
  const o = await orderFor(customerId, email, "awaiting_payment");
  const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
  return { ...o, paymentId: p.id };
}
const approve = (paymentId: string) => Pay.applyPaymentStatus(paymentId, "approved", { source: "manual" });

/** Banco que rejeita gravações na fila (como a falta de conexão livre): gatilho de teste ligado/desligado por uma tabelinha. */
const setBreak = (mode: "off" | "all") => db.$executeRawUnsafe(`UPDATE r241b2_block SET mode = '${mode}'`);
async function installBreaker() {
  await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS r241b2_block (mode text NOT NULL)");
  await db.$executeRawUnsafe("DELETE FROM r241b2_block"); await db.$executeRawUnsafe("INSERT INTO r241b2_block (mode) VALUES ('off')");
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r241b2_guard() RETURNS trigger AS $$
    DECLARE m text;
    BEGIN SELECT mode INTO m FROM r241b2_block LIMIT 1; IF m = 'all' THEN RAISE EXCEPTION 'r241b2: sem conexao livre'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r241b2_guard ON notification_deliveries");
  await db.$executeRawUnsafe("CREATE TRIGGER r241b2_guard BEFORE UPDATE ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION r241b2_guard()");
}
async function removeBreaker() {
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r241b2_guard ON notification_deliveries");
  await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS r241b2_guard()"); await db.$executeRawUnsafe("DROP TABLE IF EXISTS r241b2_block");
}

beforeAll(async () => {
  await truncateAll(); await setupStore(); await installBreaker();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { if (failTo?.(m.to)) throw new Error("provedor fora"); sent.push(m); return { id: null }; } });
}, 180_000);
beforeEach(async () => { failTo = null; sent.length = 0; await setOwner(OWNER); });
afterEach(async () => { await setBreak("off"); });
afterAll(async () => { await removeBreaker(); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-241 B-2 — o aviso nasce junto com o pagamento", () => {
  it("provedor de e-mail FORA na hora do pagamento: pedido pago, avisos na fila; quando o provedor volta, o job manda o do cliente e o do dono, uma vez", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = () => true;
    await approve(o.paymentId);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect(customerMail(b.email)).toHaveLength(0);
    expect(await rowOf(o.orderId, "order.payment_approved:")).toBeTruthy();               // a obrigação existe (antes: só o do dono)
    failTo = null;
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(customerMail(b.email)).toHaveLength(1);                                         // antes: 0 — perdido para sempre
    expect(ownerSales().filter((m) => m.text.includes(o.orderId))).toHaveLength(1);
    await retryDeliveries(new Date(Date.now() + 2 * HOUR));
    expect(customerMail(b.email)).toHaveLength(1);
  });

  it("o processo/banco cai DEPOIS do commit (nem o claim do envio acontece): as linhas já existem e o job cumpre", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await setBreak("all");                                                                 // depois do commit, gravar na fila falha
    // a transação do pagamento também grava na fila (INSERT passa: o gatilho só barra UPDATE), o envio pós-commit é que não consegue reservar
    await approve(o.paymentId);
    await setBreak("off");
    expect((await rows(o.orderId)).length).toBeGreaterThanOrEqual(2);                      // cliente + dono, nascidas com o dinheiro
    expect(customerMail(b.email)).toHaveLength(0);
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(customerMail(b.email)).toHaveLength(1);
    expect(ownerSales().filter((m) => m.text.includes(o.orderId))).toHaveLength(1);
  });

  it("aviso repetido do provedor e dois pagamentos aprovados ao mesmo tempo: 1 e-mail ao cliente e 1 ao dono", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await Promise.all([approve(o.paymentId), approve(o.paymentId)]);
    await approve(o.paymentId);
    expect(customerMail(b.email)).toHaveLength(1);
    expect(ownerSales().filter((m) => m.text.includes(o.orderId))).toHaveLength(1);
    expect((await rows(o.orderId)).filter((r) => r.eventKey.startsWith("order.payment_approved:"))).toHaveLength(1);
  });

  it("o e-mail do cliente é IDÊNTICO ao do envio antigo (mesma função de montagem)", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await approve(o.paymentId);
    const [m] = customerMail(b.email);
    const { buildOrderEmail } = await import("@/modules/notifications/notifications.service");
    const built = await buildOrderEmail(o.orderId, "payment_approved");
    expect("content" in built && built.content).toBeTruthy();
    if ("content" in built) expect({ subject: m.subject, text: m.text, html: m.html }).toEqual({ subject: built.content.subject, text: built.content.text, html: built.content.html });
    expect(m.subject).toBe(`Pagamento do pedido ${o.orderNumber} aprovado`);
  });

  it("registro antigo `email.sent.payment_approved` (versão anterior já avisou): o cliente NÃO recebe outro e a linha fecha como enviada", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = () => true;
    await approve(o.paymentId);
    await db.auditLog.create({ data: { actorType: "system", action: "email.sent.payment_approved", entityType: "order", entityId: o.orderId, after: { to: "c***@exemplo.com", sender: "teste", externalId: null } } });
    failTo = null;
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(customerMail(b.email)).toHaveLength(0);
    expect((await rowOf(o.orderId, "order.payment_approved:"))?.status).toBe("sent");
  });
});

describe("R-241 B-2 — o que NÃO pode sair", () => {
  it("pedido CANCELADO antes de o aviso sair: nada é enviado (cliente nem dono) e a linha fica visível com código", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = () => true;
    await approve(o.paymentId);
    await db.order.update({ where: { id: o.orderId }, data: { status: "cancelled", cancelledAt: new Date() } });
    failTo = null;
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(customerMail(b.email)).toHaveLength(0);
    expect(ownerSales().filter((m) => m.text.includes(o.orderId))).toHaveLength(0);
    expect(await rowOf(o.orderId, "order.payment_approved:")).toMatchObject({ status: "failed", lastError: "entity_missing" });
  });

  it("titular removido (e-mail anonimizado): nada sai e não vira falha de envio", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = () => true;
    await approve(o.paymentId);
    await db.order.update({ where: { id: o.orderId }, data: { customerSnapshot: { name: "Cliente removido", email: `removido-${"a".repeat(24)}@${ANONYMIZED_DOMAIN}` } } });
    failTo = null;
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(sent.filter((m) => m.to.endsWith(`@${ANONYMIZED_DOMAIN}`))).toHaveLength(0);
    const r = await rowOf(o.orderId, "order.payment_approved:");
    expect(r).toMatchObject({ status: "failed", lastError: "no_recipient" });
    expect(await db.auditLog.count({ where: { entityType: "order", entityId: o.orderId, action: "email.skipped.payment_approved" } })).toBe(1);
  });

  it("estoque faltando: nenhuma linha de aviso; depois de resolvida a exceção, 1 e-mail de cada, pela mesma chave", async () => {
    const b = await buyer();
    const o = await orderFor(b.id, b.email, "awaiting_payment");
    await expireReservations(new Date(Date.now() + 31 * MIN));
    const { available } = await getStock(ctx.productId);
    await recordMovement(admin, { productId: ctx.productId, type: "out", quantity: available, note: "teste b2: sem estoque" });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
    await approve(p.id);
    expect(await rows(o.orderId)).toHaveLength(0);
    expect(customerMail(b.email)).toHaveLength(0);
    await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: available, note: "teste b2: reposição" });
    const ex = await db.paymentException.findFirstOrThrow({ where: { orderId: o.orderId, kind: "paid_without_stock" } });
    expect(await allocateStockForException(admin, ex.id)).toMatchObject({ resolved: true });
    expect(customerMail(b.email)).toHaveLength(1);
    expect(ownerSales().filter((m) => m.text.includes(o.orderId))).toHaveLength(1);
    expect((await rows(o.orderId)).map((r) => r.eventKey.split(":")[0]).sort()).toEqual(["order.payment_approved", "owner.sale"]);
  });

  it("dono sem e-mail configurado: só o aviso do cliente é gravado", async () => {
    await setOwner("");
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await approve(o.paymentId);
    expect((await rows(o.orderId)).map((r) => r.eventKey.split(":")[0])).toEqual(["order.payment_approved"]);
    expect(customerMail(b.email)).toHaveLength(1);
  });
});

describe("R-241 B-2 — os dois avisos são independentes", () => {
  it("o do DONO falha e o do cliente sai; depois o do dono sai pelo job", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = (to) => to === OWNER;
    await approve(o.paymentId);
    expect(customerMail(b.email)).toHaveLength(1);
    expect(await rowOf(o.orderId, "owner.sale:")).toMatchObject({ status: "failed", lastError: "send_failed" });
    failTo = null;
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(ownerSales().filter((m) => m.text.includes(o.orderId))).toHaveLength(1);
    expect(customerMail(b.email)).toHaveLength(1);
  });

  it("o do CLIENTE falha e o do dono sai", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = (to) => to === b.email;
    await approve(o.paymentId);
    expect(ownerSales().filter((m) => m.text.includes(o.orderId))).toHaveLength(1);
    expect(customerMail(b.email)).toHaveLength(0);
    expect(await rowOf(o.orderId, "order.payment_approved:")).toMatchObject({ status: "failed", lastError: "send_failed" });
  });
});

describe("R-241 B-2 — tentativas espaçadas até o teto de 48 h", () => {
  it("o intervalo cresce (5 min, 15 min, 1 h, 3 h…) e passa das 4 tentativas de antes", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = () => true;
    const t0 = new Date();
    await approve(o.paymentId);
    const gaps: number[] = [];
    let now = t0.getTime();
    for (let i = 0; i < 6; i++) {
      const r = await rowOf(o.orderId, "order.payment_approved:");
      if (!r) throw new Error("linha do cliente ausente");
      gaps.push(Math.round((r.nextAttemptAt.getTime() - now) / MIN));
      now = r.nextAttemptAt.getTime() + 1_000;
      await retryDeliveries(new Date(now));
    }
    expect(gaps[0]).toBeGreaterThanOrEqual(4); expect(gaps[0]).toBeLessThanOrEqual(6);      // 1ª espera ~5 min
    expect(gaps[1]).toBeGreaterThanOrEqual(14); expect(gaps[1]).toBeLessThanOrEqual(16);    // 2ª ~15 min
    expect(gaps[2]).toBeGreaterThanOrEqual(59); expect(gaps[2]).toBeLessThanOrEqual(61);    // 3ª ~1 h
    expect((await rowOf(o.orderId, "order.payment_approved:"))!.attempts).toBeGreaterThan(4);  // antes: parava na 4ª
    failTo = null;
    await retryDeliveries(new Date(now + 25 * HOUR));                                       // ≈ 47 h depois do pagamento: ainda dentro das 48 h
    expect(customerMail(b.email)).toHaveLength(1);
  });

  it("depois de 48 h o job NÃO envia mais, deixa a linha visível (failed) e registra `notification.expired` uma única vez", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = () => true;
    await approve(o.paymentId);
    await db.notificationDelivery.updateMany({ where: { entityType: "order", entityId: o.orderId }, data: { createdAt: new Date(Date.now() - 49 * HOUR) } });
    failTo = null;
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    await retryDeliveries(new Date(Date.now() + 7 * HOUR));
    expect(customerMail(b.email)).toHaveLength(0);
    expect(ownerSales().filter((m) => m.text.includes(o.orderId))).toHaveLength(0);
    expect(await rowOf(o.orderId, "order.payment_approved:")).toMatchObject({ status: "failed" });
    expect(await db.auditLog.count({ where: { entityType: "order", entityId: o.orderId, action: "notification.expired" } })).toBe(2);   // cliente + dono, uma vez cada
  });
});
