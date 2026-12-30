/**
 * R-241 parte B-1 — o aviso que JÁ SAIU não sai de novo (banco `_test`, serviços reais, e-mail em memória).
 * Antes da correção: envio ok + gravação de "enviado" falhando → o `catch` tratava como falha de ENVIO e o job mandava outra vez.
 * Ver docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { customer, setupStore } from "./helpers/stage25";
import { RecordingSender } from "./helpers/stage26";
import * as S from "@/modules/support/support.service";
import { deliver, retryDeliveries } from "@/modules/notifications/deliveries.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { supportConfig } from "@config/support";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { randomUUID } from "node:crypto";

const C = { id: "", email: "r241.cliente@exemplo.com" };
let caseId = "";
const mail = new RecordingSender();
const NOW = () => new Date();
const MIN = 60_000;
const NO_WAIT = { recordRetryMs: [0, 0, 0] };

/** Sender que lembra a chave de idempotência e, como o provedor real, não envia de novo a mesma chave. */
class IdempotentSender extends RecordingSender {
  keys: (string | undefined)[] = []; seen = new Set<string>();
  async send(m: EmailMessage) {
    this.keys.push(m.idempotencyKey);
    if (m.idempotencyKey && this.seen.has(m.idempotencyKey)) return { id: "replay" };
    const r = await super.send(m);                                                  // só lembra a chave se o envio deu certo
    if (m.idempotencyKey) this.seen.add(m.idempotencyKey);
    return r;
  }
}

async function newDelivery(template = "support_case_created") {
  const eventKey = `r241:${randomUUID()}`;
  const d = await db.notificationDelivery.create({ data: { eventKey, template, entityType: "support_case", entityId: caseId, channel: "email", nextAttemptAt: new Date(Date.now() - MIN) } });
  return d.id;
}
const row = (id: string) => db.notificationDelivery.findUniqueOrThrow({ where: { id } });

/**
 * Banco que REJEITA gravações (como a falta de conexão livre): um gatilho de teste em `notification_deliveries`, ligado e desligado
 * por uma tabelinha. `sent` = rejeita só a gravação de "enviado"; `all` = rejeita qualquer UPDATE (processo/banco fora).
 */
const setBreak = (mode: "off" | "sent" | "all") => db.$executeRawUnsafe(`UPDATE r241_block SET mode = '${mode}'`);
async function installBreaker() {
  await db.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS r241_block (mode text NOT NULL)");
  await db.$executeRawUnsafe("DELETE FROM r241_block"); await db.$executeRawUnsafe("INSERT INTO r241_block (mode) VALUES ('off')");
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r241_guard() RETURNS trigger AS $$
    DECLARE m text;
    BEGIN
      SELECT mode INTO m FROM r241_block LIMIT 1;
      IF m = 'all' OR (m = 'sent' AND NEW.status = 'sent') THEN RAISE EXCEPTION 'r241: sem conexao livre'; END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`);
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r241_guard ON notification_deliveries");
  await db.$executeRawUnsafe("CREATE TRIGGER r241_guard BEFORE UPDATE ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION r241_guard()");
}
async function removeBreaker() {
  await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS r241_guard ON notification_deliveries");
  await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS r241_guard()"); await db.$executeRawUnsafe("DROP TABLE IF EXISTS r241_block");
}

/** Provedor de teste: depois de "enviar", liga a quebra do banco (o e-mail SAIU e a gravação seguinte cai). */
class BreakingSender extends IdempotentSender {
  constructor(public after: "sent" | "all" | "none", public thenFail = false, private readonly offAfterMs = 0) { super(); }
  async send(m: EmailMessage) {
    if (this.thenFail) { await setBreak("all"); throw new Error("provedor fora"); }   // cai antes de enviar E antes de gravar a falha
    const r = await super.send(m);
    if (this.after !== "none") { await setBreak(this.after); if (this.offAfterMs) setTimeout(() => { setBreak("off").then(() => undefined, () => undefined); }, this.offAfterMs); }
    return r;   // (PrismaPromise é preguiçosa: por isso o `.then` no setTimeout acima)
  }
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  C.id = await customer(C.email);
  setEmailSenderForTests(mail); await installBreaker();
  const r = await S.createSupportCase(C.id, { intent: "problem", category: "other", message: "Preciso de ajuda com a minha compra, por favor.", createKey: randomUUID() });
  caseId = (await db.supportCase.findUniqueOrThrow({ where: { number: BigInt(r.number) } })).id;
}, 180_000);
beforeEach(async () => { mail.sent = []; mail.fail = false; await db.notificationDelivery.deleteMany({ where: { eventKey: { startsWith: "r241:" } } }); });   // cada caso começa sem sobras dos anteriores (o job lê TODAS as linhas devidas)
afterEach(async () => { await setBreak("off"); setEmailSenderForTests(mail); });
afterAll(async () => { await removeBreaker(); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-241 B-1 — enviado e não gravado NÃO é falha de envio", () => {
  it("envio ok e a gravação de 'enviado' cai UMA vez: a gravação é repetida e sai 1 e-mail só", async () => {
    const s = new BreakingSender("sent", false, 250); setEmailSenderForTests(s);   // o banco volta 250 ms depois do envio, antes da 2ª tentativa de gravar
    const id = await newDelivery();
    expect(await deliver(id, { now: NOW(), recordRetryMs: [600, 600, 600] })).toBe("sent");
    expect(s.sent).toHaveLength(1);
    expect(await row(id)).toMatchObject({ status: "sent", lastError: null });
    expect(await retryDeliveries(new Date(Date.now() + 2 * 60 * MIN))).toMatchObject({ sent: 0 });
    expect(s.sent).toHaveLength(1);
  });

  it("envio ok e NENHUMA gravação possível (banco fora por mais de 8 s): não vira 'failed/send_failed' e o job não reenvia na hora", async () => {
    const s = new BreakingSender("sent"); setEmailSenderForTests(s);
    const id = await newDelivery();
    expect(await deliver(id, { now: NOW(), ...NO_WAIT })).toBe("sent");           // o e-mail saiu
    await setBreak("off");                                                         // banco volta
    const r = await row(id);
    expect(r.status).not.toBe("failed");
    expect(r.lastError).toBeNull();
    expect(s.sent).toHaveLength(1);
    await retryDeliveries(new Date(Date.now() + 10 * MIN));                        // job logo em seguida
    await retryDeliveries(new Date(Date.now() + 50 * MIN));
    expect(s.sent).toHaveLength(1);                                                // antes: 2 (o job reenviava)
  });

  it("mesmo assim, se o job voltar depois da trava, o provedor recebe a MESMA chave de idempotência (e barra a repetição)", async () => {
    const s = new BreakingSender("sent"); setEmailSenderForTests(s);
    const id = await newDelivery();
    await deliver(id, { now: NOW(), ...NO_WAIT });
    await setBreak("off"); s.after = "none";
    await retryDeliveries(new Date(Date.now() + 61 * MIN));                        // passou a trava de 1 h
    expect(s.keys).toHaveLength(2);
    expect(s.keys[0]).toBeTruthy();
    expect(s.keys[1]).toBe(s.keys[0]);
    expect(s.sent).toHaveLength(1);                                                // o provedor (simulado) não enviou de novo
    expect(s.keys[0]!.length).toBeLessThanOrEqual(256);
    expect(s.keys[0]).not.toContain(C.email);                                      // o destinatário não aparece em claro na chave
  });

  it("falha REAL de envio continua recuperável: volta em ~5 min e sai uma vez", async () => {
    const s = new BreakingSender("none"); s.fail = true; setEmailSenderForTests(s);
    const id = await newDelivery();
    const t0 = NOW();
    expect(await deliver(id, { now: t0, ...NO_WAIT })).toBe("failed");
    const r = await row(id);
    expect(r).toMatchObject({ status: "failed", lastError: "send_failed" });
    expect(r.nextAttemptAt.getTime()).toBeLessThanOrEqual(t0.getTime() + supportConfig.emailRetry.minDelayMs + 5_000);   // não fica preso na trava de 1 h
    s.fail = false;
    expect(await retryDeliveries(new Date(t0.getTime() + 6 * MIN))).toMatchObject({ sent: 1 });
    expect(s.sent).toHaveLength(1);
    expect(await row(id)).toMatchObject({ status: "sent" });
  });

  it("o processo/banco cai ENTRE a trava e o envio: o aviso atrasa até 1 h (nunca some, nunca sai em dobro)", async () => {
    const s = new BreakingSender("none", true); setEmailSenderForTests(s);        // a trava é gravada; o envio falha e a volta para 5 min também
    const id = await newDelivery();
    const t0 = NOW();
    await deliver(id, { now: t0, ...NO_WAIT }).catch(() => undefined);
    await setBreak("off"); s.thenFail = false as never;
    expect((await row(id)).status).toBe("pending");
    await retryDeliveries(new Date(t0.getTime() + 10 * MIN));
    expect(s.sent).toHaveLength(0);                                                // ainda na trava
    await retryDeliveries(new Date(t0.getTime() + 61 * MIN));
    expect(s.sent).toHaveLength(1);                                                // depois dela, sai
    expect(await row(id)).toMatchObject({ status: "sent" });
  });

  it("duas chamadas ao mesmo tempo (envio na hora + job): 1 e-mail só", async () => {
    const s = new BreakingSender("none"); setEmailSenderForTests(s);
    const id = await newDelivery();
    const t = NOW();
    const out = await Promise.all([deliver(id, { now: t, ...NO_WAIT }), deliver(id, { now: t, ...NO_WAIT })]);
    expect([...out].sort()).toEqual(["sent", "skipped"]);
    expect(s.sent).toHaveLength(1);
  });

  it("reenvio manual de aviso já enviado continua não enviando de novo", async () => {
    const s = new BreakingSender("none"); setEmailSenderForTests(s);
    const id = await newDelivery();
    await deliver(id, { now: NOW(), ...NO_WAIT });
    expect(await deliver(id, { force: true, now: NOW(), ...NO_WAIT })).toBe("skipped");
    expect(s.sent).toHaveLength(1);
  });

  it("avisos diferentes têm chaves diferentes (event_key), e o mesmo aviso repete a mesma chave", async () => {
    const s = new BreakingSender("none"); setEmailSenderForTests(s);
    const a = await newDelivery(); const b = await newDelivery();
    await deliver(a, { now: NOW(), ...NO_WAIT }); await deliver(b, { now: NOW(), ...NO_WAIT });
    expect(s.keys[0]).toBeTruthy(); expect(s.keys[1]).toBeTruthy();
    expect(s.keys[0]).not.toBe(s.keys[1]);
  });
});
