/**
 * R-241 B-2, acertos da r291 (DINHEIRO) — um problema no aviso NUNCA segura nem desfaz um pagamento.
 * Antes: as linhas da fila nasciam NA transação da liquidação; fila recusando/travada = pedido de volta a "aguardando pagamento".
 * Depois: a liquidação não toca a fila; o aviso é gravado logo depois do commit (espera curta) e a tarefa `retry-notifications` completa o que faltar.
 * Banco `_test`, serviços reais, e-mail em memória. Ver docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md ("Acertos da revisão r291").
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { expireReservations, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import * as Pay from "@/modules/payments/payments.service";
import { allocateStockForException } from "@/modules/payments/payment-exceptions.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { retryDeliveries } from "@/modules/notifications/deliveries.service";
import { OWNER_SETTINGS } from "@/modules/notifications/owner-notices";
import { ORDER_NOTICE_SINCE_SETTING, noticesAfterPayment, sweepMissingOrderNotices, withinMs } from "@/modules/notifications/order-notices";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { alertConfig } from "@config/security-alerts";

const OWNER = "dono.loja@exemplo.com";
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const sent: EmailMessage[] = [];
let failTo: ((to: string) => boolean) | null = null;
let n = 0;
const customerMail = (email: string) => sent.filter((m) => m.to === email && /^Pagamento do pedido/.test(m.subject));
const ownerSales = (orderId: string) => sent.filter((m) => m.to === OWNER && /^Nova venda nº/.test(m.subject) && m.text.includes(orderId));
const buyer = async () => { const email = `comprador.r291.${++n}@exemplo.com`; return { id: await customer(email), email }; };
const setting = (key: string, value: unknown) => db.setting.upsert({ where: { key }, create: { key, value: value as never, type: "string", group: "notifications", label: "x" }, update: { value: value as never } });
const rows = (orderId: string) => db.notificationDelivery.findMany({ where: { entityType: "order", entityId: orderId }, orderBy: { eventKey: "asc" } });
const kinds = async (orderId: string) => (await rows(orderId)).map((r) => r.eventKey.split(":")[0]).sort();
const orderStatus = async (orderId: string) => (await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } })).status;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function awaiting(email: string, customerId: string) {
  const o = await orderFor(customerId, email, "awaiting_payment");
  const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
  return { ...o, paymentId: p.id, totalCents: order.totalCents };
}
const approve = (paymentId: string) => Pay.applyPaymentStatus(paymentId, "approved", { source: "manual" });

/** Banco que RECUSA a gravação de linhas novas na fila e, noutro modo, o registro `notification.expired` (gatilhos de teste). */
const setBreak = (mode: "off" | "insert" | "audit") => db.$executeRawUnsafe(`UPDATE r291_block SET mode = '${mode}'`);
async function installBreaker() {
  await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS r291_block (mode text NOT NULL)");
  await db.$executeRawUnsafe("DELETE FROM r291_block"); await db.$executeRawUnsafe("INSERT INTO r291_block (mode) VALUES ('off')");
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r291_guard_q() RETURNS trigger AS $$
    DECLARE m text;
    BEGIN SELECT mode INTO m FROM r291_block LIMIT 1; IF m = 'insert' THEN RAISE EXCEPTION 'r291: fila recusa'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r291_guard_a() RETURNS trigger AS $$
    DECLARE m text;
    BEGIN SELECT mode INTO m FROM r291_block LIMIT 1; IF m = 'audit' AND NEW.action = 'notification.expired' THEN RAISE EXCEPTION 'r291: auditoria recusa'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r291_guard_q ON notification_deliveries");
  await db.$executeRawUnsafe("CREATE TRIGGER r291_guard_q BEFORE INSERT ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION r291_guard_q()");
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r291_guard_a ON audit_logs");
  await db.$executeRawUnsafe("CREATE TRIGGER r291_guard_a BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION r291_guard_a()");
}
async function removeBreaker() {
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r291_guard_q ON notification_deliveries"); await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r291_guard_a ON audit_logs");
  await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS r291_guard_q()"); await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS r291_guard_a()"); await db.$executeRawUnsafe("DROP TABLE IF EXISTS r291_block");
}

beforeAll(async () => {
  await truncateAll(); await setupStore(); await installBreaker();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { if (failTo?.(m.to)) throw new Error("provedor fora"); sent.push(m); return { id: null }; } });
}, 180_000);
beforeEach(async () => {
  failTo = null; sent.length = 0;
  await setting(OWNER_SETTINGS.email, OWNER);
  await setting(ORDER_NOTICE_SINCE_SETTING, new Date(Date.now() - 30 * DAY).toISOString());            // a "instalação" foi há 30 dias
});
afterEach(async () => { await setBreak("off"); });
afterAll(async () => { await removeBreaker(); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("r291 M1 — o pagamento NUNCA depende da fila de avisos", () => {
  it("a fila RECUSA a gravação: o pagamento é confirmado (pedido pago) e a tarefa grava e envia o que faltou, um de cada", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await setBreak("insert");
    await approve(o.paymentId);                                                              // antes: lançava e o pedido voltava a "aguardando pagamento"
    expect(await orderStatus(o.orderId)).toBe("paid");
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).toMatchObject({ status: "approved" });
    expect(await rows(o.orderId)).toHaveLength(0);
    expect(customerMail(b.email)).toHaveLength(0);
    await setBreak("off");
    await retryDeliveries(new Date(Date.now() + 1 * MIN));
    expect(await kinds(o.orderId)).toEqual(["order.payment_approved", "owner.sale"]);
    expect(customerMail(b.email)).toHaveLength(1);
    expect(ownerSales(o.orderId)).toHaveLength(1);
    await retryDeliveries(new Date(Date.now() + 2 * HOUR));                                  // rodar de novo não repete nada
    expect(customerMail(b.email)).toHaveLength(1); expect(ownerSales(o.orderId)).toHaveLength(1);
  }, 60_000);

  it("a fila TRAVADA por outra transação: o pedido fica pago e a resposta sai em poucos segundos (antes: esperava a trava)", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    const hold = db.$transaction(async (tx) => { await tx.$executeRawUnsafe("LOCK TABLE notification_deliveries IN ACCESS EXCLUSIVE MODE"); await sleep(9_000); }, { timeout: 30_000 });
    await sleep(500);
    const t = Date.now();
    await approve(o.paymentId);
    const ms = Date.now() - t;
    console.info(`r291 tempo para confirmar o pagamento com a fila travada: ${ms} ms`);
    expect(await orderStatus(o.orderId)).toBe("paid");
    expect(ms).toBeLessThan(7_000);
    await hold;
    await retryDeliveries(new Date(Date.now() + 1 * MIN));                                   // a trava passou: a tarefa completa
    expect(customerMail(b.email)).toHaveLength(1); expect(ownerSales(o.orderId)).toHaveLength(1);
  }, 60_000);

  it("a espera por conexão livre tem teto: um trabalho pendurado não segura quem chamou (withinMs)", async () => {
    const t = Date.now();
    const r = await withinMs(300, new Promise<string>(() => undefined)).catch((e: Error) => e.message);
    expect(Date.now() - t).toBeLessThan(1_500);
    expect(String(r)).toMatch(/tempo/i);
    expect(await withinMs(1_000, Promise.resolve("ok"))).toBe("ok");
  });

  it("o processo cai entre o commit e o aviso (nenhuma linha): a tarefa acha o pedido pago e grava, mesmas chaves", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await approve(o.paymentId);
    await db.notificationDelivery.deleteMany({ where: { entityId: o.orderId } });             // como se a queda tivesse acontecido antes de gravar...
    await db.auditLog.deleteMany({ where: { entityId: o.orderId, action: "email.sent.payment_approved" } });   // ...e de enviar
    sent.length = 0;
    await retryDeliveries(new Date(Date.now() + 1 * MIN));
    expect(await kinds(o.orderId)).toEqual(["order.payment_approved", "owner.sale"]);
    expect(customerMail(b.email)).toHaveLength(1); expect(ownerSales(o.orderId)).toHaveLength(1);
  }, 60_000);

  it("app e tarefa ao mesmo tempo: UM aviso de cada", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await setBreak("insert"); await approve(o.paymentId); await setBreak("off");
    await Promise.all([noticesAfterPayment(o.orderId), sweepMissingOrderNotices(new Date()), retryDeliveries(new Date(Date.now() + 1 * MIN)), noticesAfterPayment(o.orderId)]);
    await retryDeliveries(new Date(Date.now() + 2 * MIN));
    expect(await kinds(o.orderId)).toEqual(["order.payment_approved", "owner.sale"]);
    expect(customerMail(b.email)).toHaveLength(1); expect(ownerSales(o.orderId)).toHaveLength(1);
  }, 60_000);

  it("só falta o aviso do DONO (o do cliente já saiu): a tarefa grava só esse", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await approve(o.paymentId);
    await db.notificationDelivery.deleteMany({ where: { entityId: o.orderId, eventKey: { startsWith: "owner." } } });
    sent.length = 0;
    await retryDeliveries(new Date(Date.now() + 1 * MIN));
    expect(customerMail(b.email)).toHaveLength(0); expect(ownerSales(o.orderId)).toHaveLength(1);
    expect(await kinds(o.orderId)).toEqual(["order.payment_approved", "owner.sale"]);
  }, 60_000);
});

describe("r291 — o que a tarefa NÃO cria", () => {
  it("pedido pago SEM ESTOQUE com exceção aberta: nenhum aviso (nem pela tarefa)", async () => {
    const b = await buyer(); const o = await orderFor(b.id, b.email, "awaiting_payment");
    await expireReservations(new Date(Date.now() + 31 * MIN));
    const { available } = await getStock(ctx.productId);
    await recordMovement(admin, { productId: ctx.productId, type: "out", quantity: available, note: "teste r291: sem estoque" });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
    await approve(p.id);
    await retryDeliveries(new Date(Date.now() + 1 * MIN));
    expect(await rows(o.orderId)).toHaveLength(0); expect(customerMail(b.email)).toHaveLength(0);
    await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: available, note: "teste r291: reposição" });
  }, 60_000);

  it("pedido confirmado ANTES da instalação (marcador depois do pagamento): nenhum aviso", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await setBreak("insert"); await approve(o.paymentId); await setBreak("off");
    await setting(ORDER_NOTICE_SINCE_SETTING, new Date(Date.now() + 1 * HOUR).toISOString());
    await retryDeliveries(new Date(Date.now() + 1 * MIN));
    expect(await rows(o.orderId)).toHaveLength(0); expect(customerMail(b.email)).toHaveLength(0);
  }, 60_000);

  it("na 1ª rodada o marcador nasce (e a rodada não varre o passado)", async () => {
    await db.setting.deleteMany({ where: { key: ORDER_NOTICE_SINCE_SETTING } });
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await setBreak("insert"); await approve(o.paymentId); await setBreak("off");
    await retryDeliveries(new Date());
    const m = await db.setting.findUniqueOrThrow({ where: { key: ORDER_NOTICE_SINCE_SETTING } });
    expect(Number.isFinite(new Date(String(m.value)).getTime())).toBe(true);
    expect(await rows(o.orderId)).toHaveLength(0);                                            // pago antes do marcador: fica fora
  }, 60_000);

  it("pedido já avisado pela versão ANTIGA (`email.sent.payment_approved`): o cliente não recebe outro", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await setBreak("insert"); await approve(o.paymentId); await setBreak("off");
    await db.auditLog.create({ data: { actorType: "system", action: "email.sent.payment_approved", entityType: "order", entityId: o.orderId, after: {} } });
    await retryDeliveries(new Date(Date.now() + 1 * MIN));
    expect(customerMail(b.email)).toHaveLength(0);                                            // (a linha, se nascer, fecha como "já enviado" sem e-mail)
    expect((await rows(o.orderId)).filter((r) => r.eventKey.startsWith("order.payment_approved")).every((r) => r.status !== "failed")).toBe(true);
  }, 60_000);

  it("pedido ENVIADO ou ENTREGUE: nenhum 'Pagamento aprovado' (nem pela tarefa, nem na hora do envio)", async () => {
    for (const st of ["shipped", "delivered"] as const) {
      const b = await buyer(); const o = await awaiting(b.email, b.id);
      failTo = () => true;                                                                     // o provedor está fora: as linhas ficam esperando
      await approve(o.paymentId);
      failTo = null;
      await db.order.update({ where: { id: o.orderId }, data: { status: st } });
      await retryDeliveries(new Date(Date.now() + 6 * MIN));
      expect(customerMail(b.email)).toHaveLength(0);
      expect(ownerSales(o.orderId)).toHaveLength(0);
    }
  }, 90_000);
});

describe("r291 — exceção 'pago sem estoque' resolvida DIAS depois", () => {
  it("resolvida no 3º dia com a fila recusando: o pagamento/resolução ficam, e a tarefa grava e envia contando do dia da resolução", async () => {
    const b = await buyer(); const o = await orderFor(b.id, b.email, "awaiting_payment");
    await expireReservations(new Date(Date.now() + 31 * MIN));
    const { available } = await getStock(ctx.productId);
    await recordMovement(admin, { productId: ctx.productId, type: "out", quantity: available, note: "teste r291: sem estoque (3º dia)" });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
    await approve(p.id);
    await db.order.update({ where: { id: o.orderId }, data: { paidAt: new Date(Date.now() - 3 * DAY) } });            // pago há 3 dias
    await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: available, note: "teste r291: reposição (3º dia)" });
    const ex = await db.paymentException.findFirstOrThrow({ where: { orderId: o.orderId, kind: "paid_without_stock" } });
    await setBreak("insert");
    expect(await allocateStockForException(admin, ex.id)).toMatchObject({ resolved: true });                          // antes: a fila recusando desfazia a resolução
    await setBreak("off");
    expect(await rows(o.orderId)).toHaveLength(0);
    await retryDeliveries(new Date(Date.now() + 1 * MIN));
    const rs = await rows(o.orderId);
    expect(rs.map((r) => r.eventKey.split(":")[0]).sort()).toEqual(["order.payment_approved", "owner.sale"]);
    expect(Math.abs(rs[0]!.createdAt.getTime() - Date.now())).toBeLessThan(5 * MIN);                                   // o prazo de 48 h conta da resolução, não do pagamento
    expect(customerMail(b.email)).toHaveLength(1); expect(ownerSales(o.orderId)).toHaveLength(1);
    await retryDeliveries(new Date(Date.now() + 3 * HOUR));
    expect(customerMail(b.email)).toHaveLength(1);
  }, 90_000);
});

describe("r291 B1 — estorno ou cancelamento em andamento não envia", () => {
  it("estorno em processamento (valor cheio): nenhum e-mail (cliente nem dono); some o estorno → sai uma vez", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = () => true; await approve(o.paymentId); failTo = null;                            // linhas na fila, nada saiu
    const id = randomUUID();
    await db.paymentRefund.create({ data: { id, paymentId: o.paymentId, orderId: o.orderId, amountCents: o.totalCents, status: "processing", mode: "gateway", reason: "adjustment", idempotencyKey: `r291-${id}` } });
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(customerMail(b.email)).toHaveLength(0); expect(ownerSales(o.orderId)).toHaveLength(0);
    expect((await rows(o.orderId)).every((r) => r.status !== "sent")).toBe(true);
    await db.paymentRefund.delete({ where: { id } });
    await retryDeliveries(new Date(Date.now() + 3 * HOUR));
    expect(customerMail(b.email)).toHaveLength(1); expect(ownerSales(o.orderId)).toHaveLength(1);
  }, 60_000);

  it("pedido de cancelamento em andamento: nenhum e-mail; cancelamento encerrado e o pedido segue pago → sai", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = () => true; await approve(o.paymentId); failTo = null;
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: b.id, type: "cancel", reason: "changed_mind" } });
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(customerMail(b.email)).toHaveLength(0); expect(ownerSales(o.orderId)).toHaveLength(0);
    await db.afterSalesRequest.update({ where: { id: req.id }, data: { status: "rejected" } });
    await retryDeliveries(new Date(Date.now() + 3 * HOUR));
    expect(customerMail(b.email)).toHaveLength(1); expect(ownerSales(o.orderId)).toHaveLength(1);
  }, 60_000);
});

describe("r291 M2/O2 — o dono continua alertado; vencimento e registro juntos", () => {
  it("o e-mail do cliente falha: grava `email.failed` UMA vez (sem destinatário) e os alertas de operação leem `email.failed` e `notification.expired`", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = (to) => to === b.email; await approve(o.paymentId);
    await retryDeliveries(new Date(Date.now() + 6 * MIN)); await retryDeliveries(new Date(Date.now() + 30 * MIN));
    const logs = await db.auditLog.findMany({ where: { action: "email.failed", entityType: "order", entityId: o.orderId } });
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0])).not.toContain(b.email);
    expect([...alertConfig.opsActions]).toEqual(expect.arrayContaining(["email.failed", "notification.expired"]));
  }, 60_000);

  it("passou de 48 h: a linha encerra e `notification.expired` é gravado JUNTO; se o registro falhar nada muda e a próxima rodada repete", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    failTo = (to) => to === b.email; await approve(o.paymentId); failTo = null;
    await db.notificationDelivery.updateMany({ where: { entityId: o.orderId, eventKey: { startsWith: "order.payment_approved" } }, data: { createdAt: new Date(Date.now() - 49 * HOUR) } });
    await setBreak("audit");
    await retryDeliveries(new Date());
    const meio = await db.notificationDelivery.findFirstOrThrow({ where: { entityId: o.orderId, eventKey: { startsWith: "order.payment_approved" } } });
    expect(meio.nextAttemptAt.getUTCFullYear()).toBeLessThan(9999);                               // NÃO ficou "encerrada" sem o registro (meio-termo = o defeito O2)
    expect(await db.auditLog.count({ where: { action: "notification.expired", entityId: o.orderId } })).toBe(0);
    await setBreak("off");
    await retryDeliveries(new Date()); await retryDeliveries(new Date(Date.now() + 1 * MIN));
    expect(await db.auditLog.count({ where: { action: "notification.expired", entityId: o.orderId } })).toBe(1);
    expect(customerMail(b.email)).toHaveLength(0);
  }, 60_000);
});
