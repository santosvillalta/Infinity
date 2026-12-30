/**
 * R-241 B-1, acertos da r288 (B1, B2, B3) — banco `_test`, serviços reais, e-mail em memória.
 *  B1  quem chama `deliver()` não espera mais de ~2 s pela gravação de "enviado"; a tarefa da fila tem teto de tempo por rodada.
 *  B2  convite para avaliar: a mesma mensagem (mesmo link, mesma validade) a cada montagem → mesma chave → resposta perdida não duplica.
 *  B3  a chave do provedor considera também o HTML e os cabeçalhos.
 * Ver docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md ("Acertos da revisão r288").
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { ctx, customer, orderFor, setupStore } from "./helpers/stage25";
import { RecordingSender } from "./helpers/stage26";
import * as S from "@/modules/support/support.service";
import * as I from "@/modules/product-feedback/review-invites.service";
import { deliver, deliveryIdempotencyKey, retryDeliveries } from "@/modules/notifications/deliveries.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { verifyInviteToken } from "@/modules/product-feedback/review-invite-token";
import { PRODUCT_REVIEWS_SETTING, REVIEW_INVITES_SETTING, REVIEW_INVITES_SINCE_SETTING } from "@config/product-feedback";
import { supportConfig } from "@config/support";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";

const MIN = 60_000; const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY);
const setting = (key: string, value: unknown) => db.setting.upsert({ where: { key }, create: { key, value: value as never, type: typeof value === "boolean" ? "boolean" : "string", group: "storefront", label: "x" }, update: { value: value as never } });
const C = { id: "", email: "r288.cliente@exemplo.com" };
let caseId = "";

/** Provedor de teste com a regra do Resend: a mesma chave não envia de novo; guarda o que recebeu. */
class IdempotentSender extends RecordingSender {
  keys: (string | undefined)[] = []; seen = new Set<string>(); lostFirstReply = false; calls = 0;
  async send(m: EmailMessage) {
    this.calls++; this.keys.push(m.idempotencyKey);
    if (m.idempotencyKey && this.seen.has(m.idempotencyKey)) return { id: "replay" };
    const r = await super.send(m);
    if (m.idempotencyKey) this.seen.add(m.idempotencyKey);
    if (this.lostFirstReply && this.calls === 1) throw new Error("resposta perdida");     // o e-mail SAIU, mas o provedor "não respondeu"
    return r;
  }
}

const setBreak = (mode: "off" | "sent") => db.$executeRawUnsafe(`UPDATE r288_block SET mode = '${mode}'`);
async function installBreaker() {
  await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS r288_block (mode text NOT NULL)");
  await db.$executeRawUnsafe("DELETE FROM r288_block"); await db.$executeRawUnsafe("INSERT INTO r288_block (mode) VALUES ('off')");
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r288_guard() RETURNS trigger AS $$
    DECLARE m text;
    BEGIN
      SELECT mode INTO m FROM r288_block LIMIT 1;
      IF m = 'sent' AND NEW.status = 'sent' THEN RAISE EXCEPTION 'r288: sem conexao livre'; END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r288_guard ON notification_deliveries");
  await db.$executeRawUnsafe("CREATE TRIGGER r288_guard BEFORE UPDATE ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION r288_guard()");
}
async function removeBreaker() {
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r288_guard ON notification_deliveries");
  await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS r288_guard()"); await db.$executeRawUnsafe("DROP TABLE IF EXISTS r288_block");
}
async function newDelivery(prefix = "r288") {
  const d = await db.notificationDelivery.create({ data: { eventKey: `${prefix}:${randomUUID()}`, template: "support_case_created", entityType: "support_case", entityId: caseId, channel: "email", nextAttemptAt: new Date(Date.now() - MIN) } });
  return d.id;
}

beforeAll(async () => {
  await truncateAll(); await setupStore(); await installBreaker();
  C.id = await customer(C.email);
  const r = await S.createSupportCase(C.id, { intent: "problem", category: "other", message: "Preciso de ajuda com a minha compra, por favor.", createKey: randomUUID() });
  caseId = (await db.supportCase.findUniqueOrThrow({ where: { number: BigInt(r.number) } })).id;
}, 180_000);
beforeEach(async () => { await setBreak("off"); await db.notificationDelivery.deleteMany({ where: { eventKey: { startsWith: "r288:" } } }); });
afterAll(async () => { await removeBreaker(); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-241 B-1 r288 B1 — quem chama não fica preso nas novas tentativas de gravar", () => {
  it("o padrão da configuração é UMA repetição curta (2 s), nunca as esperas longas", () => {
    expect(supportConfig.emailRetry.recordRetryMs).toEqual([2_000]);
    expect(supportConfig.emailRetry.workerBudgetMs).toBeLessThanOrEqual(30_000);
  });

  it("gravação de 'enviado' falhando de vez: UM aviso termina em até ~4 s (antes: ~42 s) e o e-mail saiu uma vez", async () => {
    const s = new IdempotentSender(); setEmailSenderForTests(s);
    const id = await newDelivery(); await setBreak("sent");
    const t = Date.now();
    expect(await deliver(id)).toBe("sent");
    const ms = Date.now() - t;
    expect(ms).toBeLessThan(4_000);
    expect(s.sent).toHaveLength(1);
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { id } })).status).not.toBe("failed");
  }, 120_000);

  it("a tarefa da fila respeita o teto de tempo por rodada: 3 avisos vencidos, teto estourado no 1º → os outros ficam para a próxima rodada, intactos", async () => {
    const s = new IdempotentSender(); setEmailSenderForTests(s);
    const ids = [await newDelivery(), await newDelivery(), await newDelivery()]; await setBreak("sent");
    const t = Date.now();
    const out = await retryDeliveries(new Date(), { budgetMs: 1 });
    expect(Date.now() - t).toBeLessThan(5_000);
    expect(out).toMatchObject({ sent: 1 });
    const rows = await db.notificationDelivery.findMany({ where: { id: { in: ids } } });
    expect(rows.filter((r) => r.attempts === 0)).toHaveLength(2);                          // não foram nem tentados
    expect(s.sent).toHaveLength(1);
    await setBreak("off");
    await retryDeliveries(new Date(Date.now() + 2 * MIN));                                  // próxima rodada pega o resto
    expect(s.sent.length).toBeGreaterThanOrEqual(3);                                        // os 2 restantes saíram; o reservado (1 h) não é reenviado
    expect(s.sent.length).toBeLessThanOrEqual(3);
  }, 120_000);
});

describe("R-241 B-1 r288 B3 — a chave do provedor considera também o HTML e os cabeçalhos", () => {
  const m = { to: "ana@exemplo.com", subject: "Assunto", text: "Corpo", html: "<p>Corpo</p>", headers: { "List-Unsubscribe": "<https://x.test/a>" } };
  it("HTML diferente → chave diferente; cabeçalho diferente → chave diferente; tudo igual → mesma chave", () => {
    const k = deliveryIdempotencyKey("e:1", m);
    expect(deliveryIdempotencyKey("e:1", { ...m })).toBe(k);
    expect(deliveryIdempotencyKey("e:1", { ...m, html: "<p>Corpo</p><img src='nova.jpg'>" })).not.toBe(k);
    expect(deliveryIdempotencyKey("e:1", { ...m, headers: { "List-Unsubscribe": "<https://x.test/b>" } })).not.toBe(k);
    expect(deliveryIdempotencyKey("e:1", { ...m, headers: undefined })).not.toBe(k);
  });
  it("a ordem dos cabeçalhos não muda a chave; continua sem o destinatário e dentro de 256 caracteres", () => {
    const h1 = { "A-Um": "1", "B-Dois": "2" }; const h2 = { "B-Dois": "2", "A-Um": "1" };
    expect(deliveryIdempotencyKey("e:1", { ...m, headers: h1 })).toBe(deliveryIdempotencyKey("e:1", { ...m, headers: h2 }));
    const k = deliveryIdempotencyKey("x".repeat(500), m);
    expect(k.length).toBeLessThanOrEqual(256); expect(k).not.toContain("ana@exemplo.com"); expect(k).toMatch(/^[\w.:\-]+$/);
  });
  it("na fila: a parte visual mudou entre duas tentativas (resposta perdida) → chave NOVA, o provedor não responde 409 e o aviso não fica 'falhou'", async () => {
    const s = new IdempotentSender(); s.lostFirstReply = true; setEmailSenderForTests(s);
    const id = await newDelivery();
    expect(await deliver(id)).toBe("failed");                                               // saiu, mas a resposta se perdeu
    await setting("store.name", "Loja Renomeada LED");                                      // muda o que o e-mail mostra entre as tentativas
    const r = await retryDeliveries(new Date(Date.now() + 6 * MIN));
    await setting("store.name", "Loja do Teste LED");
    expect(r.failed).toBe(0);
    expect((await db.notificationDelivery.findUniqueOrThrow({ where: { id } })).status).toBe("sent");
  }, 60_000);
});

// ====================================================================================================== B2
const tokenOf = (m: { text: string }) => /\/avaliar\/(?!nao-quero)([A-Za-z0-9._-]+)/.exec(m.text)![1]!;

describe("R-241 B-1 r288 B2 — convite para avaliar: a mesma mensagem a cada montagem", () => {
  async function inviteSetup() {
    await setting(PRODUCT_REVIEWS_SETTING, true); await setting(REVIEW_INVITES_SETTING, true); await setting(REVIEW_INVITES_SINCE_SETTING, ago(400).toISOString());
    await db.notificationDelivery.deleteMany({ where: { template: "review_invite" } }); await db.order.updateMany({ data: { status: "cancelled" } });
    const email = `comprador.r288.${Date.now()}@exemplo.com`; const id = await customer(email);
    setEmailSenderForTests(new RecordingSender());                                           // e-mails do próprio pedido de teste não contam
    const r = await orderFor(id, email, "delivered");
    await db.order.update({ where: { id: r.orderId }, data: { deliveredAt: ago(8), shippedAt: ago(11), placedWithoutAccount: false } });
    await db.shipment.updateMany({ where: { orderId: r.orderId }, data: { deliveredAt: ago(8), postedAt: ago(11) } });
    await db.notificationDelivery.deleteMany({ where: { template: { not: "review_invite" } } });   // sobras de outros avisos não entram na conta
    return { orderId: r.orderId, productId: ctx.productId };
  }

  it("resposta perdida: o convite montado de novo tem o MESMO texto e a MESMA chave → o provedor barra e sai 1 convite só", async () => {
    await inviteSetup();
    const s = new IdempotentSender(); s.lostFirstReply = true; setEmailSenderForTests(s);
    await I.sendReviewInvites(new Date(), 50);                                              // 1ª tentativa: e-mail saiu, resposta perdida → falhou
    expect(s.calls).toBe(1);
    await new Promise((r) => setTimeout(r, 1_200));                                         // passa mais de 1 s: a validade em segundos mudaria no código antigo
    await retryDeliveries(new Date(Date.now() + 6 * MIN));
    expect(s.calls).toBe(2);
    expect(s.keys[1]).toBe(s.keys[0]);                                                      // antes: chaves diferentes (o convite saía em dobro)
    expect(s.sent).toHaveLength(1);
    expect((await db.notificationDelivery.findFirstOrThrow({ where: { template: "review_invite" } })).status).toBe("sent");
  }, 60_000);

  it("a validade do link parte da CRIAÇÃO do aviso (30 dias) e o prazo do cliente não encurta no envio imediato", async () => {
    const { orderId } = await inviteSetup();
    const s = new IdempotentSender(); setEmailSenderForTests(s);
    const t0 = Date.now();
    await I.sendReviewInvites(new Date(), 50);
    expect(s.sent).toHaveLength(1);
    const d = await db.notificationDelivery.findFirstOrThrow({ where: { template: "review_invite", entityId: orderId } });
    const tok = tokenOf(s.sent[0]!);
    const check = verifyInviteToken(tok, Date.now());
    expect(check.ok).toBe(true);
    const exp = Number(tok.split(".")[2]);
    expect(exp).toBe(Math.floor(d.createdAt.getTime() / 1000) + 30 * 86_400);               // a conta é da criação
    expect(exp * 1000 - t0).toBeGreaterThan(30 * DAY - 15_000);                              // o cliente tem os 30 dias (menos o tempo de envio de poucos segundos)
  }, 60_000);

  it("convite reenviado pela fila horas depois: o link continua válido para o cliente, nunca vale mais que 30 dias à frente", async () => {
    await inviteSetup();
    const s = new IdempotentSender(); s.lostFirstReply = true; setEmailSenderForTests(s);
    await I.sendReviewInvites(new Date(), 50);
    await db.notificationDelivery.updateMany({ where: { template: "review_invite" }, data: { createdAt: new Date(Date.now() - 3 * 3600_000) } });   // o aviso nasceu há 3 h
    await db.notificationDelivery.updateMany({ where: { template: "review_invite" }, data: { nextAttemptAt: new Date(Date.now() - MIN) } });
    await retryDeliveries(new Date());
    const tok = tokenOf(s.sent[s.sent.length - 1]!);
    expect(verifyInviteToken(tok, Date.now()).ok).toBe(true);                               // dentro do limite de "link forjado" e ainda não vencido
    expect(Number(tok.split(".")[2]) * 1000).toBeLessThanOrEqual(Date.now() + 30 * DAY + 60_000);
  }, 60_000);
});
