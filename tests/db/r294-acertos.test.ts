/**
 * R-241 B-2, acertos da r294 (dinheiro, avisos): (B1) o alerta ao dono na PRIMEIRA falha do e-mail do cliente, mesmo que a 1ª tentativa
 * tenha sido só uma espera (estorno/cancelamento em andamento); (B2) a tarefa que completa os avisos tem o mesmo limite de 1 s de espera por
 * trava que a gravação depois do pagamento; (r290 O3) o envio ao provedor de e-mail tem limite de tempo próprio.
 * Banco `_test`, serviços reais, e-mail em memória. Ver docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md ("Acertos da revisão r294").
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import * as Pay from "@/modules/payments/payments.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { audit } from "@/modules/audit/audit.service";
import { deliver, retryDeliveries } from "@/modules/notifications/deliveries.service";
import { OWNER_SETTINGS } from "@/modules/notifications/owner-notices";
import { ORDER_NOTICE_SINCE_SETTING, sweepMissingOrderNotices } from "@/modules/notifications/order-notices";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { supportConfig } from "@config/support";

const OWNER = "dono.loja@exemplo.com";
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const sent: EmailMessage[] = [];
const attempted: EmailMessage[] = [];                       // tudo o que chegou ao "provedor", inclusive o que pendurou
let mode: "ok" | "fail" | "hang" = "ok";
let n = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const customerMail = (email: string) => sent.filter((m) => m.to === email && /^Pagamento do pedido/.test(m.subject));
const buyer = async () => { const email = `comprador.r294.${++n}@exemplo.com`; return { id: await customer(email), email }; };
const setting = (key: string, value: unknown) => db.setting.upsert({ where: { key }, create: { key, value: value as never, type: "string", group: "notifications", label: "x" }, update: { value: value as never } });
const rows = (orderId: string) => db.notificationDelivery.findMany({ where: { entityType: "order", entityId: orderId }, orderBy: { eventKey: "asc" } });
const failedAlerts = (orderId: string) => db.auditLog.count({ where: { action: "email.failed", entityType: "order", entityId: orderId } });

async function awaiting(email: string, customerId: string) {
  const o = await orderFor(customerId, email, "awaiting_payment");
  const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `ext-${o.orderId}` } });
  return { ...o, paymentId: p.id, totalCents: order.totalCents };
}
const approve = (paymentId: string) => Pay.applyPaymentStatus(paymentId, "approved", { source: "manual" });

/** Banco que RECUSA a gravação de linhas novas na fila (o pedido nasce pago, sem aviso). */
async function installBreaker() {
  await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS r294_block (mode text NOT NULL)");
  await db.$executeRawUnsafe("DELETE FROM r294_block"); await db.$executeRawUnsafe("INSERT INTO r294_block (mode) VALUES ('off')");
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r294_guard_q() RETURNS trigger AS $$
    DECLARE m text;
    BEGIN SELECT mode INTO m FROM r294_block LIMIT 1; IF m = 'insert' THEN RAISE EXCEPTION 'r294: fila recusa'; END IF;
    IF m LIKE 'order:%' AND NEW.entity_id::text = substring(m from 7) THEN RAISE EXCEPTION 'r298: pedido com defeito'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r294_guard_q ON notification_deliveries");
  await db.$executeRawUnsafe("CREATE TRIGGER r294_guard_q BEFORE INSERT ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION r294_guard_q()");
}
const setBreak = (m: string) => db.$executeRawUnsafe(`UPDATE r294_block SET mode = '${m}'`);

beforeAll(async () => {
  await truncateAll(); await setupStore(); await installBreaker();
  setEmailSenderForTests({
    id: "teste", isConfigured: () => true,
    send: async (m) => {
      attempted.push(m);
      if (mode === "fail") throw new Error("provedor fora");
      if (mode === "hang") return new Promise<never>(() => undefined);       // aceita a conexão e nunca responde
      sent.push(m); return { id: null };
    },
  });
}, 180_000);
beforeEach(async () => {
  mode = "ok"; sent.length = 0; attempted.length = 0;
  await setting(OWNER_SETTINGS.email, OWNER);
  await setting(ORDER_NOTICE_SINCE_SETTING, new Date(Date.now() - 30 * DAY).toISOString());
});
afterEach(async () => { await setBreak("off"); });
afterAll(async () => {
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r294_guard_q ON notification_deliveries"); await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS r294_guard_q()"); await db.$executeRawUnsafe("DROP TABLE IF EXISTS r294_block");
  setEmailSenderForTests(null); await truncateAll(); await db.$disconnect();
});

describe("r294 B1 — o dono é alertado na PRIMEIRA falha do e-mail do cliente, mesmo depois de uma espera", () => {
  it("1ª tentativa foi só espera (cancelamento em andamento); a 2ª é recusada pelo provedor → `email.failed` UMA vez", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: b.id, type: "cancel", reason: "changed_mind" } });
    await approve(o.paymentId);                                                                // a 1ª tentativa (na hora) fica segurada: conta como tentativa 1, sem falha
    const held = (await rows(o.orderId)).find((r) => r.eventKey.startsWith("order.payment_approved"));
    expect(held?.attempts).toBe(1); expect(held?.status).toBe("pending");
    expect(await failedAlerts(o.orderId)).toBe(0);
    await db.afterSalesRequest.update({ where: { id: req.id }, data: { status: "rejected" } });
    mode = "fail";
    await retryDeliveries(new Date(Date.now() + 6 * MIN));                                     // 1ª FALHA (tentativa 2): antes, sem alerta
    expect(await failedAlerts(o.orderId)).toBe(1);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "email.failed", entityType: "order", entityId: o.orderId } });
    expect(JSON.stringify(log)).not.toContain(b.email);                                        // sem destinatário
    await retryDeliveries(new Date(Date.now() + 1 * HOUR));                                    // outra falha: o alerta não repete
    expect(await failedAlerts(o.orderId)).toBe(1);
  }, 60_000);

  it("1ª tentativa já falha (caso de sempre): continua UM alerta só", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    mode = "fail"; await approve(o.paymentId);
    expect(await failedAlerts(o.orderId)).toBe(1);
    await retryDeliveries(new Date(Date.now() + 6 * MIN)); await retryDeliveries(new Date(Date.now() + 1 * HOUR));
    expect(await failedAlerts(o.orderId)).toBe(1);
  }, 60_000);
});

describe("r294 B2 — a tarefa que completa os avisos não espera sem limite por uma fila travada", () => {
  it("fila travada para gravação (leitura livre): a varredura e a rodada da tarefa terminam em poucos segundos; liberada a trava, os avisos saem", async () => {
    const buyers = await Promise.all([buyer(), buyer(), buyer()]);
    await setBreak("insert");
    const orders = [];
    for (const b of buyers) { const o = await awaiting(b.email, b.id); await approve(o.paymentId); orders.push(o); }   // 3 pedidos pagos SEM aviso
    await setBreak("off");
    const hold = db.$transaction(async (tx) => { await tx.$executeRawUnsafe("LOCK TABLE notification_deliveries IN SHARE MODE"); await sleep(9_000); }, { timeout: 30_000 });
    await sleep(500);
    const t = Date.now();
    await sweepMissingOrderNotices(new Date());
    const sweepMs = Date.now() - t;
    const t2 = Date.now();
    await retryDeliveries(new Date(Date.now() + 1 * MIN));
    const roundMs = Date.now() - t2;
    console.info(`r294 com a fila travada: varredura ${sweepMs} ms, rodada ${roundMs} ms`);
    expect(sweepMs).toBeLessThan(4_000);                                                       // antes: esperava a trava inteira (~9 s)
    expect(roundMs).toBeLessThan(4_000);
    await hold;
    await retryDeliveries(new Date(Date.now() + 2 * MIN));                                     // a trava passou: tudo é completado e enviado
    for (const [i, b] of buyers.entries()) { expect(customerMail(b.email)).toHaveLength(1); expect((await rows(orders[i].orderId)).length).toBe(2); }
  }, 90_000);
});

describe("r294 (r290 O3) — o envio ao provedor de e-mail tem limite de tempo próprio", () => {
  it("provedor que aceita a conexão e nunca responde: a entrega volta como falha dentro do limite; o reenvio leva a MESMA chave do provedor", async () => {
    const old = supportConfig.emailRetry.sendTimeoutMs;
    (supportConfig.emailRetry as { sendTimeoutMs: number }).sendTimeoutMs = 500;
    try {
      const b = await buyer(); const o = await awaiting(b.email, b.id);
      mode = "fail"; await approve(o.paymentId);                                               // linhas criadas e falhas
      const row = (await rows(o.orderId)).find((r) => r.eventKey.startsWith("order.payment_approved"))!;
      attempted.length = 0; mode = "hang";
      const t = Date.now();
      const r = await deliver(row.id, { force: true });
      const ms = Date.now() - t;
      expect(r).toBe("failed");
      expect(ms).toBeLessThan(3_000);                                                          // antes: pendurava para sempre
      expect((await db.notificationDelivery.findUniqueOrThrow({ where: { id: row.id } })).lastError).toBe("send_failed");
      expect(attempted).toHaveLength(1);
      mode = "ok";
      expect(await deliver(row.id, { force: true })).toBe("sent");                             // o e-mail "pode ter saído": a chave é a mesma, o provedor barra a repetição
      expect(attempted).toHaveLength(2);
      expect(attempted[1].idempotencyKey).toBeTruthy();
      expect(attempted[1].idempotencyKey).toBe(attempted[0].idempotencyKey);
    } finally { (supportConfig.emailRetry as { sendTimeoutMs: number }).sendTimeoutMs = old; }
  }, 60_000);
});

describe("r298 M1 — o alerta é um por AVISO (pedido + tipo), não por pedido", () => {
  it("outro e-mail do mesmo pedido já tinha falhado: o `pagamento aprovado` que falha depois ainda alerta o dono", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    await audit({ actorType: "system", action: "email.failed", entityType: "order", entityId: o.orderId, after: { kind: "order_received", error: "send_failed" } });   // "pedido recebido" falhou ontem
    mode = "fail"; await approve(o.paymentId);
    expect(await failedAlerts(o.orderId)).toBe(2);                                             // o de ontem + o do pagamento aprovado (antes: ficava em 1)
    const mine = await db.auditLog.count({ where: { action: "email.failed", entityType: "order", entityId: o.orderId, after: { path: ["kind"], equals: "payment_approved" } } });
    expect(mine).toBe(1);
    await retryDeliveries(new Date(Date.now() + 6 * MIN));                                     // outra falha do mesmo aviso: não repete
    expect(await failedAlerts(o.orderId)).toBe(2);
  }, 60_000);
});

describe("r298 M2 — um pedido que falha sempre não deixa os outros sem aviso", () => {
  it("o mais antigo falha SEMPRE na gravação (erro que não é de trava): os outros 3 clientes e o dono são avisados; a fila travada ainda para a varredura", async () => {
    const buyers = [await buyer(), await buyer(), await buyer(), await buyer()];
    await setBreak("insert");
    const orders: Awaited<ReturnType<typeof awaiting>>[] = [];
    for (const b of buyers) { const o = await awaiting(b.email, b.id); await approve(o.paymentId); orders.push(o); await sleep(20); }   // o 1º é o mais antigo
    await setBreak(`order:${orders[0].orderId}`);
    for (let i = 1; i <= 3; i++) await retryDeliveries(new Date(Date.now() + i * MIN));        // várias rodadas: o defeituoso nunca completa
    for (const [i, b] of buyers.entries()) {
      if (i === 0) { expect(customerMail(b.email)).toHaveLength(0); continue; }
      expect(customerMail(b.email), `pedido ${i + 1}`).toHaveLength(1);                      // antes: 0 (a varredura parava no 1º erro)
      expect(sent.filter((m) => m.to === OWNER && m.text.includes(orders[i].orderId)).length).toBe(1);
    }
  }, 90_000);
});

describe("r298 B1 — o mesmo limite de 1 s também na reserva da linha e no encerramento por idade", () => {
  it("fila travada: `deliver` não espera a trava (volta skipped em ~1 s) e a linha segue vencida", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    mode = "fail"; await approve(o.paymentId); mode = "ok";
    const row = (await rows(o.orderId)).find((r) => r.eventKey.startsWith("order.payment_approved"))!;
    const hold = db.$transaction(async (tx) => { await tx.$executeRawUnsafe("LOCK TABLE notification_deliveries IN SHARE MODE"); await sleep(9_000); }, { timeout: 30_000 });
    await sleep(500);
    const t = Date.now();
    expect(await deliver(row.id, { force: true })).toBe("skipped");
    const ms = Date.now() - t;
    console.info(`r298 deliver com a fila travada: ${ms} ms`);
    expect(ms).toBeLessThan(4_000);                                                            // antes: esperava a trava inteira (~9 s)
    await hold;
    expect(await deliver(row.id, { force: true })).toBe("sent");                               // liberada a trava, sai
  }, 60_000);

  it("aviso vencido por idade com a fila travada: o encerramento não espera a trava; liberada, encerra e registra", async () => {
    const b = await buyer(); const o = await awaiting(b.email, b.id);
    mode = "fail"; await approve(o.paymentId); mode = "ok";
    const old = new Date(Date.now() - 49 * HOUR);
    await db.notificationDelivery.updateMany({ where: { entityId: o.orderId }, data: { createdAt: old } });
    const hold = db.$transaction(async (tx) => { await tx.$executeRawUnsafe("LOCK TABLE notification_deliveries IN SHARE MODE"); await sleep(9_000); }, { timeout: 30_000 });
    await sleep(500);
    const t = Date.now();
    await retryDeliveries(new Date());
    const ms = Date.now() - t;
    console.info(`r298 encerramento com a fila travada: ${ms} ms`);
    expect(ms).toBeLessThan(4_000);                                                            // antes: esperava a trava (~9 s)
    await hold;
    await retryDeliveries(new Date());
    expect(await db.auditLog.count({ where: { action: "notification.expired", entityType: "order", entityId: o.orderId } })).toBeGreaterThanOrEqual(1);
  }, 60_000);
});

describe("r298 O1 — o envio nunca passa do que resta do teto da rodada", () => {
  it("provedor pendurado, 2 avisos vencidos, teto de 4 s: o 1º leva no máximo o que resta, o 2º fica para a próxima rodada SEM virar falha", async () => {
    const oldSend = supportConfig.emailRetry.sendTimeoutMs, oldMin = supportConfig.emailRetry.minSendMs;
    (supportConfig.emailRetry as { sendTimeoutMs: number }).sendTimeoutMs = 3_000; (supportConfig.emailRetry as { minSendMs: number }).minSendMs = 1_500;
    try {
      await db.notificationDelivery.deleteMany({});                                            // só os avisos deste teste existem
      await setting(ORDER_NOTICE_SINCE_SETTING, new Date().toISOString());                     // a varredura não recria os de pedidos antigos
      const b = await buyer(); const o = await awaiting(b.email, b.id);
      mode = "fail"; await approve(o.paymentId); await sleep(2_500);                           // deixa terminar qualquer envio em andamento do aviso depois do pagamento
      const before = await rows(o.orderId);
      expect(before.length).toBe(2);
      attempted.length = 0; mode = "hang";
      const t = Date.now();
      await retryDeliveries(new Date(Date.now() + 10 * MIN), { budgetMs: 4_000 });
      const ms = Date.now() - t;
      console.info(`r298 rodada com teto de 4 s e provedor pendurado: ${ms} ms, tentativas ${attempted.length}`);
      expect(attempted).toHaveLength(1);                                                       // antes: 2 (cada envio com os 3 s inteiros)
      expect(ms).toBeLessThan(5_000);
      const after = await rows(o.orderId);
      const untouched = after.filter((r) => r.attempts === before.find((x) => x.id === r.id)!.attempts);
      expect(untouched).toHaveLength(1);                                                       // o 2º não foi nem reservado nem contado como falha
    } finally { (supportConfig.emailRetry as { sendTimeoutMs: number }).sendTimeoutMs = oldSend; (supportConfig.emailRetry as { minSendMs: number }).minSendMs = oldMin; mode = "ok"; }
  }, 60_000);
});
