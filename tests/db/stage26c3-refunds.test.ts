/**
 * 26C.3 (R-03/R-12) — estorno com resultado DESCONHECIDO + conciliação (banco `_test`, serviços reais, gateway falso
 * programável). Invariante principal: o Mercado Pago devolveu dinheiro + a Infinity perdeu a resposta ⇒ a Infinity NUNCA
 * permite devolver o mesmo dinheiro de novo. "Não recebi confirmação" ≠ "não aconteceu".
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, atendimento, customer, estoque, leitor, onHand, orderFor, setupStore, testGateway } from "./helpers/stage25";
import { classifyRefundAttempt, reconcilePendingRefunds, reconcileRefund, reconcileRefundsForPayment, refundSummary, requestRefund, unconfirmedRefundCount, verifyRefundWithGateway } from "@/modules/payments/refunds.service";
import { applyPaymentStatus, handleWebhook, setGatewayForTests } from "@/modules/payments/payments.service";
import { changeAfterSalesStatus, createAfterSalesRequest, listAfterSales, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { GatewayCallError, type PaymentGateway, type ProviderRefund, type RefundResult } from "@/modules/payments/ports/payment-gateway";
import { runReadiness } from "@/modules/ops/readiness";
import { paymentsConfig } from "@config/payments";

// ------------------------------------------------------------------ gateway falso programável (injeção de falha)
type Mode = "ok" | "reject" | "lost_before" | "exec_timeout" | "exec_reset" | "exec_500" | "exec_invalid" | "in_process" | "hang_after_exec";
class FakeProvider implements PaymentGateway {
  id = "teste"; modes: Mode[] = []; listDown = false;
  executed = new Map<string, ProviderRefund[]>(); byKey = new Map<string, ProviderRefund>();
  executions = 0; refundCalls = 0; listCalls = 0; seq = 700_000; hangs: ((r: RefundResult) => void)[] = [];
  isConfigured() { return true; }
  async createPayment(): Promise<never> { throw new Error("não usado"); }
  async getPayment(externalId: string) { return { externalId, status: "approved" as const }; }
  async findPaymentsByReference() { return []; }
  async cancel() { /* nada */ }
  verifyWebhook(_h: Record<string, string | null | undefined>, _b: string, q: Record<string, string | undefined>) {
    return { valid: true, externalEventId: `${q["data.id"]}:${randomUUID()}`, resourceId: q["data.id"] ?? null };
  }
  async refund(externalId: string, amountCents?: number, key?: string): Promise<RefundResult> {
    this.refundCalls += 1;
    const m = this.modes.shift() ?? "ok";
    if (m === "reject") throw new GatewayCallError("not_executed", "http_400", 400);
    if (m === "lost_before") throw new GatewayCallError("unknown", "timeout");
    let r = key ? this.byKey.get(key) : undefined;                    // idempotência do gateway: mesma chave = mesmo estorno
    if (!r) {
      r = { providerRefundId: String(++this.seq), amountCents: amountCents!, status: m === "in_process" ? "in_process" : "approved", createdAt: new Date() };
      this.executed.set(externalId, [...(this.executed.get(externalId) ?? []), r]); if (key) this.byKey.set(key, r); this.executions += 1;
    }
    const ok: RefundResult = { externalId, refundedCents: r.amountCents, status: "partially_refunded", providerRefundId: r.providerRefundId, providerStatus: r.status };
    if (m === "exec_timeout") throw new GatewayCallError("unknown", "timeout");
    if (m === "exec_reset") throw new GatewayCallError("unknown", "connection_reset");
    if (m === "exec_500") throw new GatewayCallError("unknown", "http_500", 500);
    if (m === "exec_invalid") throw new GatewayCallError("unknown", "invalid_response");
    if (m === "hang_after_exec") return new Promise<RefundResult>((res) => this.hangs.push(res));   // "processo caiu": resposta nunca chega a tempo
    return ok;
  }
  async listRefunds(externalId: string) {
    this.listCalls += 1;
    if (this.listDown) throw new GatewayCallError("unknown", "http_503", 503);
    return (this.executed.get(externalId) ?? []).map((x) => ({ ...x }));
  }
  moneyOut(externalId: string) { return (this.executed.get(externalId) ?? []).filter((x) => x.status === "approved").reduce((a, x) => a + x.amountCents, 0); }
}

const A = { id: "", email: "ana.26c3@exemplo.com" };
const k = () => randomUUID();
let fake: FakeProvider;
let extSeq = 8_100_000_000;

/**
 * Pedido pago (fluxo real) com PAGAMENTO de `cents` — o teto do estorno é o valor do pagamento. Só o pagamento é ajustado
 * (o pedido tem trava de total consistente com os itens); id numérico no gateway, como o Mercado Pago.
 */
async function paid(cents = 10_000) {
  const o = await orderFor(A.id, A.email, "paid");
  const ext = String(++extSeq);
  await db.payment.updateMany({ where: { orderId: o.orderId }, data: { amountCents: cents, externalId: ext } });
  return { ...o, ext, paymentId: (await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).id };
}
const refund = (orderId: string, amountCents?: number, key = k()) => requestRefund(admin, { orderId, reason: "adjustment", ...(amountCents != null ? { amountCents } : {}), idempotencyKey: key });
const row = (id: string) => db.paymentRefund.findUniqueOrThrow({ where: { id } });
const later = (min: number) => new Date(Date.now() + min * 60_000);
/** O job olha o banco inteiro: pendências de outros testes deste arquivo vão para o futuro (isola a asserção). */
const isolateJob = (keep: string) => db.paymentRefund.updateMany({ where: { id: { not: keep }, status: { in: ["processing", "unknown"] } }, data: { nextReconcileAt: new Date(Date.now() + 365 * 86_400_000) } });
const audits = (action: string, refundId: string) => db.auditLog.count({ where: { action, after: { path: ["refundId"], equals: refundId } } });

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => { fake = new FakeProvider(); setGatewayForTests(fake); resetAfterSalesLimiterForTests(A.id); });
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("classificação pura da tentativa (sem banco)", () => {
  it("sucesso, em processamento, recusa, desconhecido, valor divergente, erro inesperado", () => {
    const res = (p: Partial<RefundResult>): RefundResult => ({ externalId: "1", refundedCents: 4000, status: "partially_refunded", ...p });
    expect(classifyRefundAttempt(4000, res({ providerStatus: "approved", providerRefundId: "9" }), null)).toEqual({ state: "succeeded", code: null, providerRefundId: "9" });
    expect(classifyRefundAttempt(4000, res({ providerStatus: "in_process" }), null).state).toBe("processing");
    expect(classifyRefundAttempt(4000, res({ providerStatus: "rejected" }), null).state).toBe("failed");
    expect(classifyRefundAttempt(4000, res({ providerStatus: "unrecognized" }), null).state).toBe("unknown");
    expect(classifyRefundAttempt(4000, res({ providerStatus: "approved", refundedCents: 3000 }), null)).toMatchObject({ state: "unknown", code: "amount_mismatch" });
    expect(classifyRefundAttempt(4000, null, new GatewayCallError("not_executed", "http_400"))).toMatchObject({ state: "failed", code: "http_400" });
    expect(classifyRefundAttempt(4000, null, new GatewayCallError("unknown", "timeout"))).toMatchObject({ state: "unknown", code: "timeout" });
    expect(classifyRefundAttempt(4000, null, new Error("qualquer coisa"))).toMatchObject({ state: "unknown", code: "unexpected_error" });   // erro genérico NUNCA vira "falhou"
  });
});

describe("32 — TESTE PRINCIPAL: R$ 100 pago, R$ 40 executado com timeout", () => {
  it("fica UNKNOWN, R$ 40 reservados, R$ 100 recusado, nunca R$ 140; conciliação confirma os R$ 40", async () => {
    const o = await paid(10_000);
    fake.modes = ["exec_timeout"];
    const r1 = await refund(o.orderId, 4000);
    expect(r1.status).toBe("unknown");
    expect(fake.moneyOut(o.ext)).toBe(4000);                                                   // o gateway DEVOLVEU
    const s = (await refundSummary(o.orderId))!;
    expect(s).toMatchObject({ unknown: 4000, active: 4000, availableCents: 6000 });            // no máximo R$ 60 disponíveis
    await expect(refund(o.orderId, 10_000)).rejects.toThrow(/máximo permitido/);               // R$ 100: RECUSADO
    await expect(refund(o.orderId)).resolves.toMatchObject({ amountCents: 6000 });             // "vazio = máximo" = R$ 60, nunca toca os R$ 40
    expect(fake.moneyOut(o.ext)).toBe(10_000);                                                 // total devolvido = pago (nunca R$ 140)
    await expect(refund(o.orderId, 1)).rejects.toThrow(/disponível/);
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("partially_refunded");   // só o CONFIRMADO (R$ 60) conta
    // conciliação: encontra os R$ 40 no gateway → SUCCEEDED (id do gateway gravado), pagamento total
    const c = await verifyRefundWithGateway(admin, r1.refundId);
    expect(c).toMatchObject({ status: "succeeded", changed: true });
    expect(await row(r1.refundId)).toMatchObject({ status: "succeeded", lastReconcileCode: "found_approved", nextReconcileAt: null });
    expect((await row(r1.refundId)).providerRefundId).toMatch(/^\d+$/);
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("refunded");
    expect((await refundSummary(o.orderId))!).toMatchObject({ succeeded: 10_000, unknown: 0, availableCents: 0 });
    expect(await audits("refund.unknown", r1.refundId)).toBe(1);
    expect(await audits("refund.reconciled.succeeded", r1.refundId)).toBe(1);
  });
});

describe("33/34 — estorno total desconhecido · falha definitiva", () => {
  it("R$ 100 UNKNOWN: nenhum outro estorno pode ser criado", async () => {
    const o = await paid(10_000);
    fake.modes = ["exec_reset"];
    expect((await refund(o.orderId)).status).toBe("unknown");
    for (const v of [undefined, 1, 5000, 10_000]) await expect(refund(o.orderId, v)).rejects.toThrow(/disponível|máximo/);
    expect(fake.executions).toBe(1);
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("approved");   // UNKNOWN não marca pagamento estornado
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");            // nem inventa status de pedido
  });
  it("R$ 40 com evidência inequívoca de NÃO execução → FAILED; saldo volta a R$ 100", async () => {
    const o = await paid(10_000);
    fake.modes = ["reject"];
    const r = await refund(o.orderId, 4000);
    expect(r.status).toBe("failed");
    expect(await row(r.refundId)).toMatchObject({ status: "failed", failureCode: "http_400" });
    expect((await refundSummary(o.orderId))!.availableCents).toBe(10_000);
    expect(fake.moneyOut(o.ext)).toBe(0);
  });
});

describe("31 — cenários com o gateway falso", () => {
  it("A/J/K) sucesso; dois parciais válidos; L) acima do teto recusado", async () => {
    const o = await paid(10_000);
    expect((await refund(o.orderId, 3000)).status).toBe("succeeded");
    expect((await refund(o.orderId, 3000)).status).toBe("succeeded");
    await expect(refund(o.orderId, 4001)).rejects.toThrow(/máximo permitido/);
    expect((await refundSummary(o.orderId))!).toMatchObject({ succeeded: 6000, availableCents: 4000 });
    expect(fake.moneyOut(o.ext)).toBe(6000);
  });
  it("E) 500 depois de executar → UNKNOWN; D) conexão caída → UNKNOWN; resposta ilegível → UNKNOWN", async () => {
    for (const m of ["exec_500", "exec_reset", "exec_invalid"] as Mode[]) {
      const o = await paid(10_000); fake.modes = [m];
      const r = await refund(o.orderId, 2500);
      expect(r.status, m).toBe("unknown");
      expect((await refundSummary(o.orderId))!.availableCents, m).toBe(7500);
    }
  });
  it("in_process → PROCESSING (reservado) com id do gateway; conciliação conclui quando o gateway aprova", async () => {
    const o = await paid(10_000); fake.modes = ["in_process"];
    const r = await refund(o.orderId, 2000);
    expect(r.status).toBe("processing");
    const x = await row(r.refundId);
    expect(x.providerRefundId).toMatch(/^\d+$/); expect(x.nextReconcileAt).not.toBeNull();
    expect((await refundSummary(o.orderId))!.availableCents).toBe(8000);
    fake.executed.get(o.ext)![0].status = "approved";
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin })).toMatchObject({ status: "succeeded" });
  });
  it("F) nova tentativa com a MESMA chave enquanto UNKNOWN = o mesmo estorno (nenhuma chamada nova ao gateway)", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout"]; const key = k();
    const r1 = await refund(o.orderId, 4000, key);
    const r2 = await refund(o.orderId, 4000, key);
    expect(r2).toMatchObject({ refundId: r1.refundId, status: "unknown", reused: true });
    expect(fake.refundCalls).toBe(1);
  });
  it("G/H/I) conciliação: encontra SUCCEEDED · não executado só DEPOIS da janela · consulta falha = continua UNKNOWN", async () => {
    // I: gateway fora do ar na consulta → nada muda
    const o = await paid(10_000); fake.modes = ["lost_before"];                                // pedido perdido ANTES de executar
    const r = await refund(o.orderId, 4000);
    expect(r.status).toBe("unknown");
    fake.listDown = true;
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin })).toMatchObject({ status: "unknown", code: "query_http_503", changed: false });
    fake.listDown = false;
    // H antes da janela: ausência NÃO prova nada
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin, now: later(1) })).toMatchObject({ status: "unknown", code: "not_found_yet" });
    expect((await refundSummary(o.orderId))!.availableCents).toBe(6000);
    // H depois da janela: ausência confirmada → FAILED (não executado) e saldo liberado
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin, now: later(paymentsConfig.refundReconcile.notFoundGraceMinutes + 1) })).toMatchObject({ status: "failed", code: "not_found_at_provider", changed: true });
    expect((await refundSummary(o.orderId))!.availableCents).toBe(10_000);
    expect(await audits("refund.reconcile.checked", r.refundId)).toBe(2);                     // verificações manuais inconclusivas auditadas
    expect(await audits("refund.reconciled.failed", r.refundId)).toBe(1);
  });
  it("estorno com id do gateway conhecido que some da consulta NUNCA vira 'não executado'", async () => {
    const o = await paid(10_000); fake.modes = ["in_process"];
    const r = await refund(o.orderId, 1000);
    fake.executed.set(o.ext, []);
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin, now: later(600) })).toMatchObject({ status: "processing", code: "not_listed_by_id" });
  });
  it("dois estornos desconhecidos de MESMO valor recebem ids DIFERENTES do gateway (nunca um estorno para duas linhas)", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout", "exec_timeout"];
    const r1 = await refund(o.orderId, 2000); const r2 = await refund(o.orderId, 2000);
    await Promise.all([reconcileRefund(r1.refundId, { trigger: "manual", actor: admin }), reconcileRefund(r2.refundId, { trigger: "manual", actor: admin })]);
    const [x1, x2] = await Promise.all([row(r1.refundId), row(r2.refundId)]);
    expect(x1.status).toBe("succeeded"); expect(x2.status).toBe("succeeded");
    expect(x1.providerRefundId).not.toBe(x2.providerRefundId);
    await expect(db.paymentRefund.update({ where: { id: r2.refundId }, data: { providerRefundId: x1.providerRefundId } })).rejects.toThrow();   // índice único
  });
});

describe("36 — idempotência e 14 — concorrência", () => {
  it("mesmo pedido lógico 10× (simultâneo): 1 linha, 1 execução no gateway", async () => {
    const o = await paid(10_000); fake.modes = Array(10).fill("exec_timeout"); const key = k();
    const rs = await Promise.all(Array.from({ length: 10 }, () => refund(o.orderId, 4000, key)));
    expect(new Set(rs.map((x) => x.refundId)).size).toBe(1);
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(1);
    expect(fake.executions).toBe(1); expect(fake.refundCalls).toBe(1);
  });
  it("M/C) dois admins ao mesmo tempo, chaves diferentes, mesmo saldo: nunca passa do pago (nem com UNKNOWN no meio)", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout", "exec_timeout", "exec_timeout"];
    const rs = await Promise.allSettled([6000, 6000, 6000].map((v) => refund(o.orderId, v)));
    expect(rs.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(fake.moneyOut(o.ext)).toBe(6000);
    expect((await refundSummary(o.orderId))!).toMatchObject({ unknown: 6000, availableCents: 4000 });
  });
  it("D) UNKNOWN + tentativa de novo estorno do valor ambíguo com OUTRA chave: recusado", async () => {
    const o = await paid(5000); fake.modes = ["exec_timeout"];
    await refund(o.orderId, 5000);
    await expect(refund(o.orderId, 5000)).rejects.toThrow(/disponível/);
    expect(fake.moneyOut(o.ext)).toBe(5000);
  });
  it("E/F) conciliação manual + job + webhook simultâneos: UMA transição, UMA auditoria, UM 'payment.refunded'", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout"];
    const r = await refund(o.orderId, 4000);
    await db.paymentRefund.update({ where: { id: r.refundId }, data: { nextReconcileAt: new Date(Date.now() - 1000) } });
    await Promise.all([
      reconcileRefund(r.refundId, { trigger: "manual", actor: admin }), reconcileRefund(r.refundId, { trigger: "job" }),
      reconcileRefundsForPayment(o.paymentId), reconcileRefund(r.refundId, { trigger: "manual", actor: admin }),
    ]);
    expect((await row(r.refundId)).status).toBe("succeeded");
    expect(await audits("refund.reconciled.succeeded", r.refundId)).toBe(1);
    expect(await audits("payment.refunded", r.refundId)).toBe(1);
    expect(fake.listCalls).toBe(1);                                                            // claim: uma consulta só
  });
  it("G) retry técnico depois de timeout reusa a mesma chave no gateway (nunca nova operação financeira)", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout"]; const key = k();
    const r = await refund(o.orderId, 4000, key);
    await refund(o.orderId, 4000, key); await refund(o.orderId, 4000, key);
    expect(fake.refundCalls).toBe(1);
    expect([...fake.byKey.keys()]).toEqual([`refund-${r.refundId}`]);                         // chave estável = id do estorno
  });
});

describe("15/35 — crash window: gateway executou, processo 'caiu' antes de gravar", () => {
  it("fica PROCESSING (reservado); o job concilia depois; resposta tardia não duplica efeitos", async () => {
    const o = await paid(10_000); fake.modes = ["hang_after_exec"];
    const pending = refund(o.orderId, 4000);                                                    // nunca termina a tempo
    await vi.waitFor(async () => expect(fake.hangs).toHaveLength(1));
    const x = await db.paymentRefund.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(x.status).toBe("processing");
    await isolateJob(x.id);
    expect((await refundSummary(o.orderId))!.availableCents).toBe(6000);                       // reservado mesmo sem resposta
    expect((await reconcilePendingRefunds(later(1))).checked).toBe(0);                         // ainda recente: o job não mexe
    const j = await reconcilePendingRefunds(later(paymentsConfig.refundReconcile.staleProcessingMinutes + 1));
    expect(j).toMatchObject({ checked: 1, succeeded: 1 });
    expect((await row(x.id)).status).toBe("succeeded");
    // a resposta finalmente chega (processo "reinicia"): nada é gravado de novo
    fake.hangs[0]({ externalId: o.ext, refundedCents: 4000, status: "partially_refunded", providerRefundId: (await row(x.id)).providerRefundId, providerStatus: "approved" });
    expect((await pending).status).toBe("succeeded");
    expect(await audits("payment.refunded", x.id)).toBe(1);
    expect(fake.moneyOut(o.ext)).toBe(4000);
  });
});

describe("25/26 — backoff e gateway fora do ar (1 min / 10 min / 1 h)", () => {
  it("consulta falhando: continua UNKNOWN e reservado, tentativas e próxima verificação crescem; volta → concilia", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout"];
    const r = await refund(o.orderId, 4000);
    await isolateJob(r.refundId);
    const first = (await row(r.refundId)).nextReconcileAt!;
    expect(first.getTime()).toBeGreaterThan(Date.now());
    fake.listDown = true;
    let prevGap = 0;
    for (const min of [paymentsConfig.refundReconcile.baseBackoffMinutes + 1, 10, 60]) {
      const cur = await row(r.refundId);
      const now = new Date(Math.max(Date.now() + min * 60_000, cur.nextReconcileAt!.getTime() + 1000));
      await reconcilePendingRefunds(now);
      const after = await row(r.refundId);
      expect(after.status).toBe("unknown");
      expect(after.lastReconcileCode).toBe("query_http_503");
      const gap = after.nextReconcileAt!.getTime() - now.getTime();
      expect(gap).toBeGreaterThan(prevGap); prevGap = gap;
      expect((await refundSummary(o.orderId))!.availableCents).toBe(6000);
    }
    expect((await row(r.refundId)).reconcileAttempts).toBe(3);
    fake.listDown = false;
    await reconcilePendingRefunds(new Date((await row(r.refundId)).nextReconcileAt!.getTime() + 1000));
    expect((await row(r.refundId)).status).toBe("succeeded");
    expect(fake.moneyOut(o.ext)).toBe(4000);
  });
  it("o job respeita a agenda (não bombardeia o gateway) e para depois do limite, sem liberar o saldo", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout"];
    const r = await refund(o.orderId, 4000);
    await isolateJob(r.refundId);
    fake.listDown = true;
    await reconcilePendingRefunds(new Date(Date.now() + 3 * 60_000));
    const calls = fake.listCalls;
    await reconcilePendingRefunds(new Date(Date.now() + 4 * 60_000));                          // antes da próxima agenda: não consulta
    expect(fake.listCalls).toBe(calls);
    await db.paymentRefund.update({ where: { id: r.refundId }, data: { reconcileAttempts: paymentsConfig.refundReconcile.maxAutoAttempts - 1, nextReconcileAt: new Date(Date.now() - 1000) } });
    await reconcilePendingRefunds(later(10));
    expect(await row(r.refundId)).toMatchObject({ status: "unknown", nextReconcileAt: null });   // job para; continua reservado e visível
    expect(await unconfirmedRefundCount()).toBeGreaterThanOrEqual(1);
    expect((await refundSummary(o.orderId))!.availableCents).toBe(6000);
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin, now: later(11) })).toMatchObject({ status: "unknown" });   // manual segue disponível
  });
});

describe("13 — RBAC · 17 — pagamento · 19 — estoque · 20 — e-mail", () => {
  it("atendimento e estoque NÃO verificam/estornam; financeiro e admin sim", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout"];
    const r = await refund(o.orderId, 1000);
    await expect(verifyRefundWithGateway(atendimento, r.refundId)).rejects.toThrow(/refunds.execute/);
    await expect(verifyRefundWithGateway(estoque, r.refundId)).rejects.toThrow();
    await expect(requestRefund(atendimento, { orderId: o.orderId, reason: "adjustment", amountCents: 100, idempotencyKey: k() })).rejects.toThrow(/refunds.execute/);
    expect(await verifyRefundWithGateway(leitor, r.refundId)).toMatchObject({ status: "succeeded" });   // financeiro
  });
  it("UNKNOWN não mexe em estoque nem manda 'reembolso concluído'; conclusão manda uma vez", async () => {
    const o = await paid(10_000); const stock = await onHand(); fake.modes = ["exec_timeout"];
    const r = await refund(o.orderId, 1000);
    const sent = (ev: string) => db.auditLog.count({ where: { action: `email.sent.refund.${ev}`, entityId: r.refundId } });
    expect(await sent("requested")).toBe(1);
    expect(await sent("completed")).toBe(0);
    expect(await onHand()).toBe(stock);
    await verifyRefundWithGateway(admin, r.refundId);
    expect(await sent("completed")).toBe(1);
    expect(await onHand()).toBe(stock);                                                         // estorno parcial ≠ mercadoria de volta
  });
  it("webhook/polling com o pagamento 'approved' NÃO desfaz estorno parcial já confirmado", async () => {
    const o = await paid(10_000);
    await refund(o.orderId, 2000);
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("partially_refunded");
    await applyPaymentStatus(o.paymentId, "approved", { source: "webhook" });
    await applyPaymentStatus(o.paymentId, "approved", { source: "poll" });
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("partially_refunded");
  });
  it("16) webhook do pagamento concilia o estorno desconhecido (e segue idempotente)", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout"];
    const r = await refund(o.orderId, 3000);
    const body = JSON.stringify({ type: "payment", action: "payment.updated", data: { id: o.ext } });
    const w = await handleWebhook("teste", {}, body, { "data.id": o.ext });
    expect(w).toMatchObject({ accepted: true, processed: true });
    expect((await row(r.refundId)).status).toBe("succeeded");
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("partially_refunded");
  });
});

describe("4 — cancelamento: decisão ≠ efeito financeiro", () => {
  it("cancelamento aprovado + estorno UNKNOWN: solicitação CONTINUA aprovada, não re-executa, entra na fila de ação; conciliação conclui", async () => {
    const o = await paid(10_000);
    const req = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    await changeAfterSalesStatus(admin, { id: req.id, to: "approved", version: 1 });
    fake.modes = ["exec_timeout"];
    const out = await executeCancellation(admin, { requestId: req.id, idempotencyKey: k() });
    expect(out).toMatchObject({ kind: "refund", refund: { status: "unknown" } });
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("approved");
    await expect(executeCancellation(admin, { requestId: req.id, idempotencyKey: k() })).rejects.toThrow(/disponível/);
    expect(fake.executions).toBe(1);
    const fila = await listAfterSales(admin, { status: "acao" });
    expect(fila.items.some((x: { id: string }) => x.id === req.id)).toBe(true);
    await verifyRefundWithGateway(admin, out.kind === "refund" ? out.refund.refundId : "");
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("completed");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("refunded");
  });
});

describe("adapter REAL do Mercado Pago pelo serviço real (fetch falso)", () => {
  it("timeout na criação → UNKNOWN; consulta GET /refunds encontra → SUCCEEDED; nenhum segundo POST", async () => {
    const o = await paid(10_000);
    const calls: { method: string; url: string }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ method: String(init.method), url });
      if (init.method === "POST") return new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(init.signal!.reason)));   // executa e some
      return new Response(JSON.stringify([{ id: 99887766, amount: 40, status: "approved", date_created: new Date().toISOString() }]), { status: 200 });
    }) as unknown as typeof fetch;
    setGatewayForTests(new MercadoPagoGateway("APP_USR-teste", "segredo", f, 80));
    const r = await refund(o.orderId, 4000);
    expect(r.status).toBe("unknown");
    expect(await row(r.refundId)).toMatchObject({ failureCode: "timeout" });
    expect(await verifyRefundWithGateway(admin, r.refundId)).toMatchObject({ status: "succeeded" });
    expect(await row(r.refundId)).toMatchObject({ providerRefundId: "99887766" });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
});

describe("41/46 — detecção e readiness", () => {
  it("estorno sem confirmação aparece na readiness (WARNING) e homologação real ausente bloqueia", async () => {
    const o = await paid(10_000); fake.modes = ["exec_timeout"];
    await refund(o.orderId, 500);
    const r = await runReadiness({ DATABASE_URL: "postgresql://x" });
    expect(r.checks.find((c) => c.id === "REFUNDS_UNCONFIRMED")).toMatchObject({ status: "WARNING" });
    expect(r.checks.find((c) => c.id === "PAYMENT_HOMOLOGATION")).toMatchObject({ status: "BLOCKED" });
    expect((await runReadiness({ DATABASE_URL: "postgresql://x", MP_HOMOLOGATED_AT: "2026-10-15" })).checks.find((c) => c.id === "PAYMENT_HOMOLOGATION")!.status).toBe("READY");
    expect((await runReadiness({ DATABASE_URL: "postgresql://x", MP_HOMOLOGATED_AT: "ontem" })).checks.find((c) => c.id === "PAYMENT_HOMOLOGATION")!.status).toBe("BLOCKED");
  });
  it("gateway legado sem providerStatus continua valendo como concluído (compatibilidade da porta)", async () => {
    setGatewayForTests(testGateway);
    const o = await paid(10_000);
    expect((await refund(o.orderId, 1000)).status).toBe("succeeded");
  });
});
