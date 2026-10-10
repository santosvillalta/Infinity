/**
 * Etapa 26A.7 — WEBHOOK DO MERCADO PAGO endurecido (banco `_test`). Usa o ADAPTER REAL (`MercadoPagoGateway`) com HMAC real
 * e a rede trocada por um `fetch` controlado — nada sai da máquina. Prova: nada é gravado antes da assinatura; tamanho,
 * estrutura e identificador validados; corpo nunca decide status/valor; replay/duplicado/concorrência = um efeito;
 * falha no meio é reprocessada no reenvio; só o mínimo é guardado (sem assinatura, corpo bruto ou dados do pagador).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { db, truncateAll } from "./setup";
import { customer, orderFor, setupStore } from "./helpers/stage25";
import { handleWebhook, setGatewayForTests } from "@/modules/payments/payments.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { parseWebhookBody, WEBHOOK_MAX_BYTES } from "@/modules/payments/webhook-guard";
import { POST } from "@/app/api/webhooks/mercadopago/route";

const SECRET = "segredo-de-teste-26a";
/** "rede" do MP controlada pelo teste: status/valor remotos, falha simulada e contagem de consultas */
const remote = { status: "approved", amount: null as number | null, fail: false, calls: 0, refundLists: 0 };
const fetchImpl = (async (url: string) => {
  remote.calls += 1;
  if (remote.fail) throw new Error("rede fora do ar (simulado)");
  // R-38 (3ª revisão): o webhook processado também CONSULTA os estornos do pagamento (evidência) — contado à parte
  if (String(url).endsWith("/refunds")) { remote.refundLists += 1; return new Response("[]", { status: 200 }); }
  const id = String(url).split("/").pop();
  return new Response(JSON.stringify({ id: Number(id), status: remote.status, transaction_amount: remote.amount,
    payer: { email: "pagador@exemplo.com", identification: { type: "CPF", number: "12345678909" } }, card: { first_six_digits: "503143", last_four_digits: "6351", cardholder: { name: "FULANO" } } }), { status: 200 });
}) as unknown as typeof fetch;
const gw = new MercadoPagoGateway("token-de-teste", SECRET, fetchImpl);

const sign = (id: string, ts = String(Date.now()), requestId = "req-26a") =>
  ({ "x-signature": `ts=${ts},v1=${createHmac("sha256", SECRET).update(`id:${id};request-id:${requestId};ts:${ts};`).digest("hex")}`, "x-request-id": requestId });
const body = (id: string, type = "payment") => JSON.stringify({ action: "payment.updated", type, data: { id } });

let seq = 900_000_000;
/** pedido aguardando pagamento + cobrança do MP com id NUMÉRICO (formato real) */
async function pendingPayment() {
  const cid = await customer(`wh${seq}@exemplo.com`);
  const o = await orderFor(cid, `wh${seq}@exemplo.com`, "awaiting_payment");
  const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { totalCents: true } });
  const externalId = String(++seq);
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "mercadopago", method: "pix", status: "pending", amountCents: order.totalCents, externalId } });
  remote.amount = order.totalCents / 100;
  return { orderId: o.orderId, paymentId: p.id, externalId, totalCents: order.totalCents };
}
const orderStatus = async (id: string) => (await db.order.findUniqueOrThrow({ where: { id } })).status;
const effects = async (orderId: string, paymentId: string) => ({
  paidAudits: await db.auditLog.count({ where: { action: "order.status.paid", entityId: orderId } }),
  webhookTx: await db.paymentTransaction.count({ where: { paymentId, kind: "webhook" } }),
  sales: await db.inventoryMovement.count({ where: { type: "sale", referenceId: { in: (await db.stockReservation.findMany({ where: { orderId }, select: { id: true } })).map((r) => r.id) } } }),
});

beforeAll(async () => { await truncateAll(); await setupStore(); setGatewayForTests(gw); }, 120_000);
beforeEach(() => { remote.status = "approved"; remote.fail = false; remote.calls = 0; remote.refundLists = 0; });
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("26A.7 — webhook: ordem segura e rejeições (nada gravado, nada consultado)", () => {
  it("evento válido: paga uma vez; inbox guarda SÓ o mínimo; transação sem dados do pagador", async () => {
    const x = await pendingPayment();
    const r = await handleWebhook("mercadopago", sign(x.externalId, "1001"), body(x.externalId), { "data.id": x.externalId });
    expect(r).toMatchObject({ accepted: true, processed: true, changed: true, httpStatus: 200 });
    expect(await orderStatus(x.orderId)).toBe("paid");
    const inbox = await db.webhookInbox.findFirstOrThrow({ where: { externalId: `${x.externalId}:1001` } });
    expect(inbox.signatureValid).toBe(true); expect(inbox.processedAt).not.toBeNull();
    expect(inbox.body).toEqual({ type: "payment", action: "payment.updated", dataId: x.externalId });
    expect(JSON.stringify(inbox.headers)).not.toMatch(/x-signature|v1=/);                     // assinatura nunca é guardada
    const tx = await db.paymentTransaction.findFirstOrThrow({ where: { paymentId: x.paymentId, kind: "webhook" } });
    expect(JSON.stringify(tx.raw)).not.toMatch(/pagador@|12345678909|503143|FULANO|payer|card/);  // minimização
  });

  it("assinatura AUSENTE ou INVÁLIDA → 401, nada gravado, gateway não consultado", async () => {
    const x = await pendingPayment();
    const semAssinatura = await handleWebhook("mercadopago", { "x-request-id": "r" }, body(x.externalId), { "data.id": x.externalId });
    const errada = await handleWebhook("mercadopago", { "x-signature": "ts=1,v1=" + "0".repeat(64), "x-request-id": "req-26a" }, body(x.externalId), { "data.id": x.externalId });
    const ts = "1234";
    const forjada = createHmac("sha256", "segredo-do-atacante").update(`id:${x.externalId};request-id:req-26a;ts:${ts};`).digest("hex");
    const outroSegredo = await handleWebhook("mercadopago", { "x-signature": `ts=${ts},v1=${forjada}`, "x-request-id": "req-26a" }, body(x.externalId), { "data.id": x.externalId });
    for (const r of [semAssinatura, errada, outroSegredo]) { expect(r.accepted).toBe(false); expect(r.httpStatus).toBe(401); }
    expect(await db.webhookInbox.count({ where: { externalId: { startsWith: x.externalId } } })).toBe(0);
    expect(remote.calls).toBe(0);
    expect(await orderStatus(x.orderId)).toBe("awaiting_payment");
  });

  it("resourceId inválido (vazio, gigante, com caminho, não numérico) → recusado ANTES de chegar à URL da API", async () => {
    for (const id of ["", "1".repeat(40), "123/refunds", "../../v1/users/me", "12a", "12 3", "%2e%2e"]) {
      const r = await handleWebhook("mercadopago", sign(id), body("1"), { "data.id": id });
      expect(r.accepted, id).toBe(false);
    }
    expect(remote.calls).toBe(0);
    await expect(gw.getPayment("123/refunds")).rejects.toThrow(/inválido/);                     // o adapter também recusa
    expect(remote.calls).toBe(0);
    expect(await db.webhookInbox.count()).toBe(1);                                               // só a do teste anterior
  });

  it("payload vazio, malformado, estruturalmente inválido ou acima do limite → 400/413 sem gravar", async () => {
    const x = await pendingPayment();
    const casos: [string, number][] = [["", 400], ["{nao-e-json", 400], ["[1,2]", 400], ['"texto"', 400], [JSON.stringify({ data: "x" }), 400],
      [JSON.stringify({ type: "t".repeat(200) }), 400], [JSON.stringify({ data: { id: { $gt: 1 } } }), 400], ["x".repeat(WEBHOOK_MAX_BYTES + 1), 413]];
    for (const [raw, code] of casos) {
      const r = await handleWebhook("mercadopago", sign(x.externalId), raw, { "data.id": x.externalId });
      expect(r.httpStatus, raw.slice(0, 20)).toBe(code); expect(r.accepted).toBe(false);
    }
    expect(await db.webhookInbox.count({ where: { externalId: { startsWith: x.externalId } } })).toBe(0);
    expect(remote.calls).toBe(0);
  });

  it("id do corpo diferente do id ASSINADO → recusado (não dá para trocar o recurso depois de assinar)", async () => {
    const x = await pendingPayment();
    const r = await handleWebhook("mercadopago", sign(x.externalId), body("999"), { "data.id": x.externalId });
    expect(r).toMatchObject({ accepted: false, httpStatus: 400 });
    expect(remote.calls).toBe(0);
  });

  it("outro tópico (merchant_order) é aceito e IGNORADO: sem consulta, sem gravação", async () => {
    const x = await pendingPayment();
    const r = await handleWebhook("mercadopago", sign(x.externalId), body(x.externalId, "merchant_order"), { "data.id": x.externalId });
    expect(r).toMatchObject({ accepted: true, processed: false, reason: "tipo de evento ignorado" });
    expect(remote.calls).toBe(0);
    expect(await db.webhookInbox.count({ where: { externalId: { startsWith: x.externalId } } })).toBe(0);
  });
});

describe("26A.7 — webhook: corpo nunca decide; um único efeito", () => {
  it("status ADULTERADO no corpo não vale: o gateway diz pendente → pedido continua aguardando", async () => {
    const x = await pendingPayment();
    remote.status = "pending";
    const r = await handleWebhook("mercadopago", sign(x.externalId, "2001"), JSON.stringify({ type: "payment", data: { id: x.externalId, status: "approved" }, status: "approved" }), { "data.id": x.externalId });
    expect(r.processed).toBe(true); expect(r.changed).toBe(false);
    expect(await orderStatus(x.orderId)).toBe("awaiting_payment");
  });

  it("valor ADULTERADO (gateway devolve valor diferente do pedido) → nada muda, auditado", async () => {
    const x = await pendingPayment();
    remote.amount = 1;                                                                            // R$ 1,00 ≠ total do pedido
    const r = await handleWebhook("mercadopago", sign(x.externalId, "3001"), body(x.externalId), { "data.id": x.externalId });
    expect(r).toMatchObject({ processed: false, reason: "valor divergente" });
    expect(await orderStatus(x.orderId)).toBe("awaiting_payment");
    expect(await db.auditLog.count({ where: { action: "payment.webhook.amount_mismatch", entityId: x.paymentId } })).toBe(1);
  });

  it("mesmo evento 20× (replay/retry) → um único efeito lógico; o gateway é consultado uma vez", async () => {
    const x = await pendingPayment();
    const h = sign(x.externalId, "4001");
    const rs = [];
    for (let i = 0; i < 20; i++) rs.push(await handleWebhook("mercadopago", h, body(x.externalId), { "data.id": x.externalId }));
    expect(rs.filter((r) => r.processed)).toHaveLength(1);
    expect(rs.slice(1).every((r) => r.duplicated && !r.processed)).toBe(true);
    expect(remote.calls - remote.refundLists).toBe(1);                 // o pagamento: uma consulta
    expect(remote.refundLists).toBe(1);                                // os estornos: uma consulta — os 19 replays não consultam nada
    expect(await effects(x.orderId, x.paymentId)).toEqual({ paidAudits: 1, webhookTx: 1, sales: 1 });
  });

  it("eventos DIFERENTES do mesmo pagamento (novos ts) e reenvios concorrentes → pedido pago uma vez, estoque baixado uma vez", async () => {
    const x = await pendingPayment();
    const same = sign(x.externalId, "5001");
    await Promise.all([
      ...Array.from({ length: 5 }, () => handleWebhook("mercadopago", same, body(x.externalId), { "data.id": x.externalId })),
      ...Array.from({ length: 5 }, (_, i) => handleWebhook("mercadopago", sign(x.externalId, String(5100 + i)), body(x.externalId), { "data.id": x.externalId })),
    ]);
    expect(await orderStatus(x.orderId)).toBe("paid");
    expect(await effects(x.orderId, x.paymentId)).toEqual({ paidAudits: 1, webhookTx: 1, sales: 1 });
    expect(await db.webhookInbox.count({ where: { externalId: `${x.externalId}:5001` } })).toBe(1);
  });

  it("falha DEPOIS de gravar (gateway fora do ar) → reenvio do mesmo evento reprocessa e conclui, sem duplicar", async () => {
    const x = await pendingPayment();
    const h = sign(x.externalId, "6001");
    remote.fail = true;
    await expect(handleWebhook("mercadopago", h, body(x.externalId), { "data.id": x.externalId })).rejects.toThrow();
    const pend = await db.webhookInbox.findFirstOrThrow({ where: { externalId: `${x.externalId}:6001` } });
    expect(pend.processedAt).toBeNull(); expect(pend.error).toMatch(/tentado de novo/);
    expect(await orderStatus(x.orderId)).toBe("awaiting_payment");
    remote.fail = false;
    const retry = await handleWebhook("mercadopago", h, body(x.externalId), { "data.id": x.externalId });
    expect(retry).toMatchObject({ processed: true, duplicated: true, changed: true });
    const again = await handleWebhook("mercadopago", h, body(x.externalId), { "data.id": x.externalId });
    expect(again).toMatchObject({ processed: false, duplicated: true });
    expect(await effects(x.orderId, x.paymentId)).toEqual({ paidAudits: 1, webhookTx: 1, sales: 1 });
  });
});

describe("26A.7 — rota HTTP: tamanho e content-type antes do serviço; resposta sem stack", () => {
  const req = (raw: string, headers: Record<string, string>, id = "1") =>
    new NextRequest(`http://localhost/api/webhooks/mercadopago?data.id=${encodeURIComponent(id)}&type=payment`, { method: "POST", body: raw, headers });

  it("content-type inesperado → 415; payload acima do limite → 413 (mesmo com Content-Length mentiroso)", async () => {
    expect((await POST(req("{}", { "content-type": "text/plain" }))).status).toBe(415);
    expect((await POST(req("x".repeat(WEBHOOK_MAX_BYTES + 10), { "content-type": "application/json" }))).status).toBe(413);
    expect((await POST(req("x".repeat(WEBHOOK_MAX_BYTES + 10), { "content-type": "application/json", "content-length": "10" }))).status).toBe(413);
  });

  it("assinatura inválida → 401 com corpo mínimo (sem stack, sem eco do payload)", async () => {
    const res = await POST(req(body("1"), { "content-type": "application/json", "x-signature": "ts=1,v1=abc", "x-request-id": "r" }));
    expect(res.status).toBe(401);
    const text = await res.text();
    expect(text).not.toMatch(/at \w+ \(|Error:|stack|payment\.updated/);
  });

  it("evento válido pela rota HTTP → 200 e pedido pago", async () => {
    const x = await pendingPayment();
    const res = await POST(req(body(x.externalId), { "content-type": "application/json; charset=utf-8", ...sign(x.externalId, "7001") }, x.externalId));
    expect(res.status).toBe(200);
    expect(await orderStatus(x.orderId)).toBe("paid");
  });

  it("parser: só devolve os campos usados (nunca status/valor do corpo)", () => {
    const p = parseWebhookBody(JSON.stringify({ type: "payment", action: "a", data: { id: 42, status: "approved", amount: 1 }, status: "approved" }));
    expect(p).toEqual({ ok: true, type: "payment", action: "a", dataId: "42" });
  });
  it("parser: formato LEGADO (`{resource, topic}`) — `topic` vira o tipo; `topic` inválido é recusado (revisão do PR #9)", () => {
    expect(parseWebhookBody(JSON.stringify({ resource: "https://api.mercadolibre.com/merchant_orders/9", topic: "merchant_order" })))
      .toEqual({ ok: true, type: "merchant_order", action: null, dataId: null });
    expect(parseWebhookBody(JSON.stringify({ type: "payment", topic: "merchant_order" }))).toMatchObject({ type: "payment" });   // `type` vence
    expect(parseWebhookBody(JSON.stringify({ topic: { x: 1 } }))).toEqual({ ok: false, reason: "payload estruturalmente inválido" });
  });
});
