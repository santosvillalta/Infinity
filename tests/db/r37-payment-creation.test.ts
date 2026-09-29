/**
 * R-37 — criação de COBRANÇA com resultado ambíguo (banco `_test`, serviços reais, gateway falso programável).
 * Invariante: o Mercado Pago cria a cobrança + a Infinity perde a resposta ⇒ NUNCA uma segunda cobrança da mesma tentativa
 * lógica. "Não recebi resposta" ≠ "não cobrou": persistir antes, chave estável, estado desconhecido, conciliar.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, atendimento, ctx, customer, estoque, leitor, orderFor, setupStore } from "./helpers/stage25";
import * as Pay from "@/modules/payments/payments.service";
import { reconcilePaymentCreation, reconcilePendingCreations, verifyPaymentCreation, unconfirmedPaymentCount } from "@/modules/payments/payment-creation.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { GatewayCallError, type PaymentGateway, type PaymentResult, type PaymentStatusResult } from "@/modules/payments/ports/payment-gateway";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { runReadiness } from "@/modules/ops/readiness";
import { paymentsConfig } from "@config/payments";
import type { PaymentStatus } from "@/generated/prisma/enums";

// ------------------------------------------------------------------ gateway falso programável (lado do "Mercado Pago")
type Mode = "ok" | "reject" | "lost_before" | "exec_timeout" | "exec_reset" | "exec_500" | "exec_invalid" | "exec_plain_error" | "hang" | "hang_before";
let seq = 5_000_000_000;   // ids do gateway únicos na execução inteira (externalId é único no banco)
type Charge = { externalId: string; key: string; ref: string; amountCents: number; method: string; status: PaymentStatus };
class FakeMP implements PaymentGateway {
  id = "teste"; modes: Mode[] = []; searchDown = false; statusOnCreate: PaymentStatus = "pending";
  charges: Charge[] = []; calls = 0; hangs: ((r: PaymentResult) => void)[] = []; delayMs = 0;
  isConfigured() { return true; }
  async createPayment(i: Parameters<PaymentGateway["createPayment"]>[0]): Promise<PaymentResult> {
    this.calls += 1;
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const m = this.modes.shift() ?? "ok";
    if (m === "reject") throw new GatewayCallError("not_executed", "http_400", 400);
    if (m === "lost_before") throw new GatewayCallError("unknown", "timeout");
    if (m === "hang_before") return new Promise<PaymentResult>((res) => this.hangs.push(res));
    let c = this.charges.find((x) => x.key === i.idempotencyKey);                 // idempotência do gateway
    if (!c) { c = { externalId: String(++seq), key: i.idempotencyKey, ref: i.externalReference, amountCents: i.amountCents, method: i.method, status: this.statusOnCreate }; this.charges.push(c); }
    const ok: PaymentResult = { externalId: c.externalId, status: c.status, pixQrCode: `QR-${c.externalId}` };
    if (m === "exec_timeout") throw new GatewayCallError("unknown", "timeout");
    if (m === "exec_reset") throw new GatewayCallError("unknown", "connection_reset");
    if (m === "exec_500") throw new GatewayCallError("unknown", "http_500", 500);
    if (m === "exec_invalid") throw new GatewayCallError("unknown", "invalid_response");
    if (m === "exec_plain_error") throw new Error("qualquer coisa inesperada");
    if (m === "hang") return new Promise<PaymentResult>((res) => this.hangs.push(res));
    return ok;
  }
  private view(c: Charge): PaymentStatusResult { return { externalId: c.externalId, status: c.status, amountCents: c.amountCents, externalReference: c.ref, pixQrCode: `QR-${c.externalId}` }; }
  async getPayment(externalId: string) { const c = this.charges.find((x) => x.externalId === externalId); if (!c) throw new GatewayCallError("unknown", "http_404"); return this.view(c); }
  async findPaymentsByReference(ref: string) { if (this.searchDown) throw new GatewayCallError("unknown", "http_503", 503); return this.charges.filter((x) => x.ref === ref).map((c) => this.view(c)); }
  async refund(externalId: string, amountCents?: number) { return { externalId, refundedCents: amountCents ?? 0, status: "partially_refunded" as const }; }
  async listRefunds() { return []; }
  async cancel() { /* nada */ }
  verifyWebhook(_h: Record<string, string | null | undefined>, _b: string, q: Record<string, string | undefined>) {
    return { valid: true, externalEventId: `${q["data.id"]}:${randomUUID()}`, resourceId: q["data.id"] ?? null };
  }
  chargedFor(orderNumber: string) { return this.charges.filter((c) => c.ref.startsWith(`INF-${orderNumber}-`)); }
}

const A = { id: "", email: "ana.r37@exemplo.com" };
let fake: FakeMP;
/** Pedido aguardando pagamento de EXATAMENTE R$ 100 (produto R$ 75 + frete R$ 25), pelo checkout real. */
const order100 = async () => {
  const o = await orderFor(A.id, A.email, "awaiting_payment");
  expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).totalCents).toBe(10_000);
  return o;
};
const pay = (orderId: string, method: "pix" | "boleto" = "pix") => Pay.payOrder({ orderId, method });
const attempts = (orderId: string) => db.payment.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
const activeReservations = (orderId: string) => db.stockReservation.count({ where: { orderId, status: "active" } });
const webhook = (externalId: string) => Pay.handleWebhook("teste", {}, JSON.stringify({ type: "payment", data: { id: externalId } }), { "data.id": externalId });
const later = (min: number) => new Date(Date.now() + min * 60_000);
/** Tira da fila do job as tentativas pendentes de OUTROS testes (isolamento: o job é global). */
const parkOthers = (keep: string) => db.payment.updateMany({ where: { id: { not: keep }, creationStatus: { in: ["requesting", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365), createdAt: later(60 * 24 * 365) } });
const audits = (action: string, paymentId: string) => db.auditLog.count({ where: { action, entityId: paymentId } });

beforeAll(async () => {
  await truncateAll(); await setupStore(); A.id = await customer(A.email);
  await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 7_500 });   // + frete 25,00 = R$ 100
}, 120_000);
beforeEach(() => { fake = new FakeMP(); Pay.setGatewayForTests(fake); });
afterAll(async () => { Pay.setGatewayForTests(null); vi.restoreAllMocks(); await truncateAll(); await db.$disconnect(); });

describe("16 — TESTE PRINCIPAL: R$ 100, o gateway CRIA a cobrança e a resposta se perde", () => {
  it("UNKNOWN; pedido único; reserva coerente; refresh/retry/outra forma não cobram de novo; webhook converge; UMA cobrança de R$ 100", async () => {
    const o = await order100();
    const reservas = await activeReservations(o.orderId);
    fake.modes = ["exec_timeout"];
    const r1 = await pay(o.orderId);
    expect(r1).toMatchObject({ confirming: true, reused: false });
    const [t] = await attempts(o.orderId);
    expect(t).toMatchObject({ creationStatus: "unknown", failureCode: "timeout", externalId: null, amountCents: 10_000, attemptKey: `pay-${t.id}`, externalReference: `INF-${o.orderNumber}-${t.id}` });
    expect(await db.order.count({ where: { number: BigInt(o.orderNumber) } })).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
    expect(await activeReservations(o.orderId)).toBe(reservas);                                   // reserva intacta
    // refresh (leitura) + repetir a MESMA operação + tentar outra forma: nenhuma chamada nova ao gateway
    expect(await Pay.getPublicPaymentState(o.orderId)).toMatchObject({ creationStatus: "unknown" });
    const r2 = await pay(o.orderId); const r3 = await pay(o.orderId, "boleto");
    expect(fake.calls).toBe(1);
    expect(new Set([r1.paymentId, r2.paymentId, r3.paymentId]).size).toBe(1);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(1);
    // o pagamento (Pix) é aprovado no gateway → webhook liga a cobrança à tentativa pela referência exclusiva
    fake.charges[0].status = "approved";
    expect(await webhook(fake.charges[0].externalId)).toMatchObject({ processed: true, paymentId: t.id });
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ creationStatus: "created", externalId: fake.charges[0].externalId, status: "approved" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    const cobrado = fake.chargedFor(o.orderNumber);
    expect(cobrado).toHaveLength(1);
    expect(cobrado.reduce((s, c) => s + c.amountCents, 0)).toBe(10_000);                           // nunca R$ 200
    expect(await audits("payment.created", t.id)).toBe(1);
  });
});

describe("17 — resultados da criação", () => {
  it("sucesso normal: tentativa criada com QR; chave e referência da tentativa foram ao gateway", async () => {
    const o = await order100();
    const r = await pay(o.orderId);
    expect(r).toMatchObject({ confirming: false, pixQrCode: expect.stringMatching(/^QR-/) });
    expect(fake.charges[0]).toMatchObject({ key: `pay-${r.paymentId}`, ref: `INF-${o.orderNumber}-${r.paymentId}`, amountCents: 10_000 });
  });
  it("erro definitivo (recusa 400): tentativa `failed`, nada apagado, nova tentativa = NOVA chave; total cobrado = 1", async () => {
    const o = await order100(); fake.modes = ["reject"];
    await expect(pay(o.orderId)).rejects.toThrow(Pay.PaymentUnavailableError);
    const r = await pay(o.orderId);
    const ts = await attempts(o.orderId);
    expect(ts.map((x) => x.creationStatus)).toEqual(["failed", "created"]);
    expect(ts[0].attemptKey).not.toBe(ts[1].attemptKey);
    expect(r.paymentId).toBe(ts[1].id);
    expect(fake.chargedFor(o.orderNumber)).toHaveLength(1);
  });
  it.each(["exec_reset", "exec_500", "exec_invalid", "exec_plain_error"] as Mode[])("%s depois de criar → UNKNOWN (nunca failed); conciliação encontra e completa", async (m) => {
    const o = await order100(); fake.modes = [m];
    const r = await pay(o.orderId);
    expect(r.confirming).toBe(true);
    expect((await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).creationStatus).toBe("unknown");
    expect(await reconcilePaymentCreation(r.paymentId, { trigger: "manual", actor: admin })).toMatchObject({ status: "created" });
    expect(await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).toMatchObject({ creationStatus: "created", pixQrCode: expect.stringMatching(/^QR-/) });
    expect(fake.chargedFor(o.orderNumber)).toHaveLength(1);
  });
  it("timeout ANTES de criar: UNKNOWN; ausência só vira `failed` depois da janela; então nova tentativa é permitida", async () => {
    const o = await order100(); fake.modes = ["lost_before"];
    const r = await pay(o.orderId);
    expect(await reconcilePaymentCreation(r.paymentId, { trigger: "manual", actor: admin, now: later(1) })).toMatchObject({ status: "unknown", code: "not_found_yet" });
    await expect(pay(o.orderId)).resolves.toMatchObject({ paymentId: r.paymentId, confirming: true });   // ainda bloqueado
    expect(await reconcilePaymentCreation(r.paymentId, { trigger: "manual", actor: admin, now: later(paymentsConfig.creationReconcile.notFoundGraceMinutes + 1) }))
      .toMatchObject({ status: "failed", code: "not_found_at_provider" });
    const nova = await pay(o.orderId);
    expect(nova.paymentId).not.toBe(r.paymentId);
    expect(fake.chargedFor(o.orderNumber)).toHaveLength(1);
  });
  it("busca indisponível: continua UNKNOWN (nada inventado); várias cobranças com a mesma referência: não escolhe, audita", async () => {
    const o = await order100(); fake.modes = ["exec_timeout"];
    const r = await pay(o.orderId);
    fake.searchDown = true;
    expect(await reconcilePaymentCreation(r.paymentId, { trigger: "manual", actor: admin, now: later(60) })).toMatchObject({ status: "unknown", code: "query_http_503" });
    fake.searchDown = false;
    fake.charges.push({ ...fake.charges[0], externalId: String(++seq), key: "outra" });
    expect(await reconcilePaymentCreation(r.paymentId, { trigger: "manual", actor: admin, now: later(61) })).toMatchObject({ status: "unknown", code: "multiple_found" });
    expect(await audits("payment.reconcile.checked", r.paymentId)).toBe(2);
  });
  it.each([["pending", "awaiting_payment"], ["approved", "paid"], ["rejected", "cancelled"]] as [PaymentStatus, string][])("situação na criação %s → pedido %s pelo fluxo de sempre", async (st, pedido) => {
    const o = await order100(); fake.statusOnCreate = st;
    await pay(o.orderId);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe(pedido);
  });
  it("cobrança expirada/cancelada no gateway (webhook) cancela o pedido pelo fluxo existente", async () => {
    const o = await order100();
    await pay(o.orderId);
    fake.charges[0].status = "cancelled";
    await webhook(fake.charges[0].externalId);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("cancelled");
  });
});

describe("cobrança TARDIA (aparece no gateway depois de a tentativa virar `failed`)", () => {
  const failAfterGrace = async (orderId: string) => {
    fake.modes = ["lost_before"];
    const r = await pay(orderId);
    await reconcilePaymentCreation(r.paymentId, { trigger: "manual", actor: admin, now: later(paymentsConfig.creationReconcile.notFoundGraceMinutes + 1) });
    const t = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
    expect(t.creationStatus).toBe("failed");
    // o gateway "materializa" a cobrança daquela tentativa só agora
    fake.charges.push({ externalId: String(++seq), key: t.attemptKey!, ref: t.externalReference!, amountCents: t.amountCents, method: "pix", status: "pending" });
    return t;
  };
  it("sem outra tentativa viva: o webhook liga a cobrança tardia à tentativa dona da referência (nada fica sem dono)", async () => {
    const o = await order100();
    const t = await failAfterGrace(o.orderId);
    expect(await webhook(fake.charges.at(-1)!.externalId)).toMatchObject({ processed: true, paymentId: t.id });
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ creationStatus: "created", status: "pending" });
  });
  it("com OUTRA tentativa viva: o banco barra duas vivas; conflito auditado para revisão manual; a tentativa nova fica intacta", async () => {
    const o = await order100();
    const t = await failAfterGrace(o.orderId);
    const tardia = fake.charges.at(-1)!.externalId;
    const nova = await pay(o.orderId);
    expect(nova.paymentId).not.toBe(t.id);
    const r = await webhook(tardia);
    expect(r.processed).toBe(false);
    expect(await audits("payment.attach.conflict", t.id)).toBe(1);
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ creationStatus: "failed", externalId: null });
    expect(await db.payment.findUniqueOrThrow({ where: { id: nova.paymentId } })).toMatchObject({ creationStatus: "created", status: "pending" });
  });
});

describe("9 — duplicidade e concorrência", () => {
  it("10 requisições simultâneas (clique duplo, duas abas): 1 tentativa, 1 chamada ao gateway", async () => {
    const o = await order100(); fake.delayMs = 20;
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => pay(o.orderId, i % 2 ? "boleto" : "pix")));
    expect(new Set(rs.map((x) => x.paymentId)).size).toBe(1);
    expect(fake.calls).toBe(1);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(1);
  });
  it("10 simultâneas com a resposta PERDIDA: 1 tentativa, 1 cobrança", async () => {
    const o = await order100(); fake.delayMs = 20; fake.modes = ["exec_timeout"];
    await Promise.all(Array.from({ length: 10 }, () => pay(o.orderId)));
    expect(fake.calls).toBe(1);
    expect(fake.chargedFor(o.orderNumber)).toHaveLength(1);
  });
  it("banco barra uma 2ª tentativa viva mesmo sem o serviço (índice único)", async () => {
    const o = await order100(); fake.modes = ["exec_timeout"];
    await pay(o.orderId);
    await expect(db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 10_000, creationStatus: "requesting" } })).rejects.toThrow();
  });
});

describe("8/15 — webhook e janelas de queda", () => {
  it("B) webhook chega ANTES da resposta: converge para UM pagamento; a resposta tardia não duplica efeitos nem estoque", async () => {
    const o = await order100(); fake.modes = ["hang"]; fake.statusOnCreate = "approved";
    const pending = pay(o.orderId);
    await vi.waitFor(() => expect(fake.hangs).toHaveLength(1));
    const t = (await attempts(o.orderId))[0];
    expect(t.creationStatus).toBe("requesting");
    await webhook(fake.charges[0].externalId);                                                  // chega antes
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ creationStatus: "created", status: "approved" });
    const consumos = await db.inventoryMovement.count({ where: { referenceId: o.orderId } });
    fake.hangs[0]({ externalId: fake.charges[0].externalId, status: "approved", pixQrCode: "QR-tardio" });
    expect((await pending).paymentId).toBe(t.id);
    expect(await db.inventoryMovement.count({ where: { referenceId: o.orderId } })).toBe(consumos);   // estoque consumido 1×
    expect(await audits("payment.created", t.id)).toBe(1);
    expect(fake.chargedFor(o.orderNumber)).toHaveLength(1);
  });
  it("webhook DEPOIS da resposta: só atualiza a situação (nada de novo anexo)", async () => {
    const o = await order100();
    const r = await pay(o.orderId);
    fake.charges[0].status = "approved";
    await webhook(fake.charges[0].externalId);
    expect(await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).toMatchObject({ status: "approved", creationStatus: "created" });
    expect(await audits("payment.created", r.paymentId)).toBe(1);
  });
  it("A) tentativa gravada e o processo caiu ANTES de o gateway criar: `requesting` preso → job; ausência → `failed` só após a janela", async () => {
    const o = await order100(); fake.modes = ["hang_before"];
    void pay(o.orderId);                                                                         // nunca termina ("caiu")
    await vi.waitFor(() => expect(fake.hangs).toHaveLength(1));
    const t = (await attempts(o.orderId))[0];
    await parkOthers(t.id);
    expect((await reconcilePendingCreations(later(1))).checked).toBe(0);                         // recente: não mexe
    expect(await reconcilePendingCreations(later(paymentsConfig.creationReconcile.staleRequestingMinutes + 1))).toMatchObject({ checked: 1, created: 0 });
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ creationStatus: "unknown", lastReconcileCode: "not_found_yet" });
    await expect(pay(o.orderId)).resolves.toMatchObject({ paymentId: t.id, confirming: true });  // ainda bloqueia nova cobrança
    await reconcilePaymentCreation(t.id, { trigger: "manual", actor: admin, now: later(paymentsConfig.creationReconcile.notFoundGraceMinutes + 5) });
    expect((await db.payment.findUniqueOrThrow({ where: { id: t.id } })).creationStatus).toBe("failed");
    expect(fake.chargedFor(o.orderNumber)).toHaveLength(0);
  });
  it("B) gateway CRIOU e o processo caiu antes de receber a resposta: `requesting` preso → o job encontra e completa", async () => {
    const o = await order100(); fake.modes = ["hang"];
    void pay(o.orderId);
    await vi.waitFor(() => expect(fake.hangs).toHaveLength(1));
    const t = (await attempts(o.orderId))[0];
    await parkOthers(t.id);
    expect(await reconcilePendingCreations(later(paymentsConfig.creationReconcile.staleRequestingMinutes + 1))).toMatchObject({ created: 1 });
    expect((await db.payment.findUniqueOrThrow({ where: { id: t.id } })).creationStatus).toBe("created");
    expect(fake.chargedFor(o.orderNumber)).toHaveLength(1);
  });
  it("C) resposta chegou e a gravação falhou ANTES do commit (falha real do banco): `requesting` → conciliação converge, sem 2ª cobrança", async () => {
    const o = await order100();
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION r37_crash() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'processo caiu antes do commit'; END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(`CREATE TRIGGER r37_crash BEFORE UPDATE OF external_id ON payments FOR EACH ROW WHEN (NEW.external_id IS NOT NULL) EXECUTE FUNCTION r37_crash()`);
    try { await expect(pay(o.orderId)).rejects.toThrow(/processo caiu/); }
    finally { await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS r37_crash ON payments`); await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS r37_crash()`); }
    const t = (await attempts(o.orderId))[0];
    expect(t).toMatchObject({ creationStatus: "requesting", externalId: null });
    await expect(pay(o.orderId)).resolves.toMatchObject({ paymentId: t.id, confirming: true });  // cliente tenta de novo: mesma tentativa
    expect(fake.calls).toBe(1);
    await reconcilePaymentCreation(t.id, { trigger: "manual", actor: admin, now: later(5) });
    expect((await db.payment.findUniqueOrThrow({ where: { id: t.id } })).creationStatus).toBe("created");
    expect(fake.chargedFor(o.orderNumber)).toHaveLength(1);
  });
  it("conciliação manual + job + cliente + webhook simultâneos: UM anexo, UMA auditoria", async () => {
    const o = await order100(); fake.modes = ["exec_timeout"];
    const r = await pay(o.orderId);
    await db.payment.update({ where: { id: r.paymentId }, data: { nextReconcileAt: new Date(Date.now() - 1000), lastReconciledAt: null } });
    await Promise.all([reconcilePaymentCreation(r.paymentId, { trigger: "manual", actor: admin }), reconcilePaymentCreation(r.paymentId, { trigger: "job" }),
      Pay.verifyPaymentAsCustomer({ customerId: A.id }, o.orderId), webhook(fake.charges[0].externalId)]);
    expect((await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).creationStatus).toBe("created");
    expect(await audits("payment.created", r.paymentId)).toBe(1);
  });
});

describe("11/13 — pedido, admin, RBAC e acesso do cliente", () => {
  it("admin NÃO cancela pedido com cobrança de resultado desconhecido; RBAC da verificação; cliente só vê o próprio", async () => {
    const o = await order100(); fake.modes = ["exec_timeout"];
    const r = await pay(o.orderId);
    await expect(Pay.cancelOrderPayment(admin, o.orderId, "teste")).rejects.toThrow(/ainda não foi confirmado/);
    await expect(verifyPaymentCreation(estoque, r.paymentId)).rejects.toThrow(/orders.read/);
    const outra = await customer(`outra.${randomUUID().slice(0, 6)}@exemplo.com`);
    await expect(Pay.verifyPaymentAsCustomer({ customerId: outra }, o.orderId)).rejects.toThrow();
    expect(await verifyPaymentCreation(leitor, r.paymentId)).toMatchObject({ status: "created" });   // financeiro verifica
    expect(await verifyPaymentCreation(atendimento, r.paymentId)).toMatchObject({ status: "skipped" }); // já resolvido
  });
  it("detecção: readiness WARNING com cobrança sem confirmação; nenhum dado de cartão persistido", async () => {
    const o = await order100(); fake.modes = ["exec_timeout"];
    await Pay.payOrder({ orderId: o.orderId, method: "credit_card", cardToken: "tok_SEGREDO_123" });
    expect(await unconfirmedPaymentCount()).toBeGreaterThanOrEqual(1);
    const rd = await runReadiness({ DATABASE_URL: "postgresql://x" });
    expect(rd.checks.find((c) => c.id === "PAYMENTS_UNCONFIRMED")).toMatchObject({ status: "WARNING" });
    const row = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(JSON.stringify(row)).not.toContain("tok_SEGREDO_123");
    const aud = await db.auditLog.findMany({ where: { entityId: row.id } });
    expect(JSON.stringify(aud)).not.toContain("tok_SEGREDO_123");
  });
  it("legado (antes da R-37): pendente sem id no gateway e sem referência própria concilia pelo nº do pedido só com UMA do mesmo valor", async () => {
    const o = await order100();
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: 10_000, creationStatus: "unknown", nextReconcileAt: new Date() } });
    fake.charges.push({ externalId: String(++seq), key: "legado", ref: String(o.orderNumber), amountCents: 10_000, method: "pix", status: "pending" });
    expect(await reconcilePaymentCreation(p.id, { trigger: "manual", actor: admin })).toMatchObject({ status: "created" });
  });
});

describe("adapter REAL do Mercado Pago pelo serviço real (fetch falso)", () => {
  it("POST com X-Idempotency-Key da tentativa e external_reference exclusivo; timeout → UNKNOWN; busca → anexa; nenhum 2º POST", async () => {
    const o = await order100();
    const calls: { method: string; url: string; key?: string; body?: string }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>;
      calls.push({ method: String(init.method), url, key: h["X-Idempotency-Key"], body: init.body as string | undefined });
      if (init.method === "POST") return new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(init.signal!.reason)));   // cria e some
      const ref = new URL(url).searchParams.get("external_reference");
      if (url.includes("/v1/payments/search")) return new Response(JSON.stringify({ results: [{ id: 123456789, status: "pending", transaction_amount: 100, external_reference: ref }], paging: { total: 1 } }), { status: 200 });
      return new Response(JSON.stringify({ id: 123456789, status: "pending", transaction_amount: 100, external_reference: calls.find((c) => c.method === "POST") ? JSON.parse(calls.find((c) => c.method === "POST")!.body!).external_reference : null,
        point_of_interaction: { transaction_data: { qr_code: "000201REAL" } } }), { status: 200 });
    }) as unknown as typeof fetch;
    Pay.setGatewayForTests(new MercadoPagoGateway("APP_USR-teste", "segredo", f, 80));
    const r = await pay(o.orderId);
    expect(r.confirming).toBe(true);
    const t = await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.key).toBe(`pay-${t.id}`);
    expect(JSON.parse(post.body!).external_reference).toBe(t.externalReference);
    expect(await verifyPaymentCreation(admin, t.id)).toMatchObject({ status: "created" });
    expect(await db.payment.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ externalId: "123456789", pixQrCode: "000201REAL" });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
});

describe("adapter do Mercado Pago — criação e busca (sem banco)", () => {
  const input = { orderId: randomUUID(), orderNumber: "1", amountCents: 10_000, method: "pix" as const, description: "Pedido 1", idempotencyKey: "pay-x", externalReference: "INF-1-abc", payer: { name: "Ana", email: "a@exemplo.com" } };
  const mp = (h: (url: string, init: RequestInit) => Response | Promise<Response>) => new MercadoPagoGateway("APP_USR-teste", "segredo", (async (u: string, i: RequestInit) => h(u, i)) as unknown as typeof fetch, 80);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  it("2xx sem id identificável na criação = resultado DESCONHECIDO (nunca 'não criou')", async () => {
    await expect(mp(() => json({ status: "pending" })).createPayment(input)).rejects.toMatchObject({ outcome: "unknown", code: "invalid_response" });
    await expect(mp(() => json({ id: "abc;drop", status: "pending" })).createPayment(input)).rejects.toMatchObject({ outcome: "unknown" });
  });
  it("recusa 400 = não criada; 500/timeout/queda = desconhecido", async () => {
    await expect(mp(() => json({}, 400)).createPayment(input)).rejects.toMatchObject({ outcome: "not_executed" });
    await expect(mp(() => json({}, 500)).createPayment(input)).rejects.toMatchObject({ outcome: "unknown" });
    await expect(mp(() => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }); }).createPayment(input)).rejects.toMatchObject({ outcome: "unknown" });
  });
  it("busca por external_reference: URL/ordenação corretas, só correspondência EXATA, resposta sem `results` = desconhecido", async () => {
    let url = "";
    const g = mp((u) => { url = u; return json({ results: [{ id: 11, status: "approved", transaction_amount: 100, external_reference: "INF-1-abc" }, { id: 12, status: "pending", transaction_amount: 100, external_reference: "INF-1-abcd" }, { id: "x y", external_reference: "INF-1-abc" }], paging: {} }); });
    const r = await g.findPaymentsByReference("INF-1-abc");
    expect(new URL(url).pathname).toBe("/v1/payments/search");
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ external_reference: "INF-1-abc", sort: "date_created", criteria: "desc", limit: "10" });
    expect(r).toEqual([expect.objectContaining({ externalId: "11", status: "approved", amountCents: 10_000, externalReference: "INF-1-abc" })]);
    await expect(mp(() => json({ paging: {} })).findPaymentsByReference("INF-1-abc")).rejects.toMatchObject({ outcome: "unknown", code: "invalid_response" });
    await expect(g.findPaymentsByReference("INF-1&x=1")).rejects.toMatchObject({ code: "invalid_reference" });
  });
});
