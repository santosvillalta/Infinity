/**
 * R-38 — segurança da conciliação de ESTORNOS (banco `_test`, serviços reais, gateway falso programável e o adapter REAL do
 * Mercado Pago com `fetch` falso). Invariantes:
 *  - estorno ambíguo nunca libera saldo para outro estorno (status HTTP isolado, busca vazia e prazo NÃO provam nada);
 *  - sem o id do estorno no gateway, nenhuma devolução é atribuída a uma tentativa por valor/data;
 *  - estornos que o gateway registrou sem linha no ledger (painel do MP, resposta perdida) consomem o teto;
 *  - em NENHUM cenário o dinheiro que sai no gateway passa do valor pago.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import { reconcilePendingRefunds, reconcileRefund, reconcileRefundsForPayment, refundSummary, requestRefund, verifyRefundWithGateway } from "@/modules/payments/refunds.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { GatewayCallError, type PaymentGateway, type ProviderRefund, type RefundResult } from "@/modules/payments/ports/payment-gateway";

// ------------------------------------------------------------------ "lado do Mercado Pago" programável
type Mode = "ok" | "not_sent" | "lost_before" | "exec_timeout" | "in_process";
type Stored = ProviderRefund & { key: string | null; hidden: boolean };
class Provider implements PaymentGateway {
  id = "teste"; modes: Mode[] = []; listDown = false; posts = 0; seq = 900_000;
  refunds = new Map<string, Stored[]>();
  isConfigured() { return true; }
  async createPayment(): Promise<never> { throw new Error("não usado"); }
  async getPayment(externalId: string) { return { externalId, status: "approved" as const }; }
  async findPaymentsByReference() { return []; }
  async cancel() { /* nada */ }
  verifyWebhook(_h: Record<string, string | null | undefined>, _b: string, q: Record<string, string | undefined>) {
    return { valid: true, externalEventId: `${q["data.id"]}:${randomUUID()}`, resourceId: q["data.id"] ?? null };
  }
  private add(externalId: string, cents: number, key: string | null, status: ProviderRefund["status"] = "approved", hidden = false) {
    const r: Stored = { providerRefundId: String(++this.seq), amountCents: cents, status, createdAt: new Date(), key, hidden };
    this.refunds.set(externalId, [...(this.refunds.get(externalId) ?? []), r]);
    return r;
  }
  /** Estorno feito DIRETO no painel do Mercado Pago (fora da Infinity). */
  panelRefund(externalId: string, cents: number) { return this.add(externalId, cents, null); }
  async refund(externalId: string, amountCents?: number, key?: string): Promise<RefundResult> {
    this.posts += 1;
    const m = this.modes.shift() ?? "ok";
    if (m === "not_sent") throw new GatewayCallError("not_executed", "not_sent_refused");        // nem saiu: prova de não execução
    if (m === "lost_before") throw new GatewayCallError("unknown", "timeout");                   // não executou, resposta perdida
    const r = (this.refunds.get(externalId) ?? []).find((x) => x.key === key) ?? this.add(externalId, amountCents!, key ?? null, m === "in_process" ? "in_process" : "approved");
    if (m === "exec_timeout") throw new GatewayCallError("unknown", "timeout");                  // EXECUTOU e a resposta se perdeu
    return { externalId, refundedCents: r.amountCents, status: "partially_refunded", providerRefundId: r.providerRefundId, providerStatus: r.status };
  }
  async listRefunds(externalId: string) {
    if (this.listDown) throw new GatewayCallError("unknown", "http_503", 503);
    return (this.refunds.get(externalId) ?? []).filter((x) => !x.hidden).map((x) => ({ providerRefundId: x.providerRefundId, amountCents: x.amountCents, status: x.status, createdAt: x.createdAt }));
  }
  /** Dinheiro que saiu de fato no gateway (inclui o que a busca ainda não mostra). */
  moneyOut(externalId: string) { return (this.refunds.get(externalId) ?? []).filter((x) => x.status === "approved" || x.status === "in_process").reduce((a, x) => a + x.amountCents, 0); }
}

const C = { id: "", email: "r38@exemplo.com" };
let P: Provider;
let extSeq = 8_300_000_000;
const k = () => randomUUID();
const later = (min: number) => new Date(Date.now() + min * 60_000);
async function paid(cents = 10_000) {
  const o = await orderFor(C.id, C.email, "paid");
  const ext = String(++extSeq);
  await db.payment.updateMany({ where: { orderId: o.orderId }, data: { amountCents: cents, externalId: ext } });
  return { ...o, ext, cents, paymentId: (await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).id };
}
const refund = (orderId: string, amountCents?: number, key = k()) => requestRefund(admin, { orderId, reason: "adjustment", ...(amountCents != null ? { amountCents } : {}), idempotencyKey: key });
const row = (id: string) => db.paymentRefund.findUniqueOrThrow({ where: { id } });
/** Tenta devolver TODO o saldo que o sistema aceitar (o cenário de ataque: "sobrou saldo?"). */
async function drain(orderId: string) { await refund(orderId).catch(() => undefined); }

beforeAll(async () => { await truncateAll(); await setupStore(); C.id = await customer(C.email); }, 120_000);
beforeEach(() => { P = new Provider(); setGatewayForTests(P); });
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-38 — estorno ambíguo nunca libera saldo", () => {
  it("resposta perdida DEPOIS de executar: UNKNOWN reservado; a conciliação NÃO atribui por valor; nenhum saldo extra; nunca > pago", async () => {
    const o = await paid();
    P.modes = ["exec_timeout"];
    const r = await refund(o.orderId, 4000);
    expect(r.status).toBe("unknown");
    const v = await verifyRefundWithGateway(admin, r.refundId);
    expect(v).toMatchObject({ status: "unknown", code: "identity_unproven" });             // há estorno no MP, mas nada prova que é este
    expect(await row(r.refundId)).toMatchObject({ status: "unknown", providerRefundId: null });
    await drain(o.orderId);
    expect(P.moneyOut(o.ext)).toBeLessThanOrEqual(o.cents);
    expect(P.moneyOut(o.ext)).toBe(4000 + 2000);                                            // 100 − 40 (reservado) − 40 (sem vínculo no MP)
  });

  it("busca vazia por MAIS de 30 min (a busca ainda não mostra o estorno executado): continua UNKNOWN; depois não há devolução dupla", async () => {
    const o = await paid();
    P.modes = ["exec_timeout"];
    const r = await refund(o.orderId, 10_000);
    P.refunds.get(o.ext)![0].hidden = true;                                                  // consulta atrasada
    for (const min of [31, 60 * 24]) {
      const x = await reconcileRefund(r.refundId, { trigger: "manual", actor: admin, now: later(min) });
      expect(x, `${min} min`).toMatchObject({ status: "unknown", code: "not_found_yet" });
    }
    await expect(refund(o.orderId)).rejects.toThrow(/disponível/);
    P.refunds.get(o.ext)![0].hidden = false;
    expect(P.moneyOut(o.ext)).toBe(10_000);
  });

  it("4xx AMBÍGUO no POST (adapter REAL): o gateway executou e respondeu 400 ⇒ UNKNOWN; saldo segue reservado; nunca R$ 200", async () => {
    const o = await paid();
    const executed: { id: number; amount: number; status: string; date_created: string }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      if (init.method === "POST" && url.endsWith("/refunds")) {
        const amount = JSON.parse(String(init.body)).amount ?? 100;
        executed.push({ id: 7_000 + executed.length, amount, status: "approved", date_created: new Date().toISOString() });
        return new Response(JSON.stringify({ message: "bad request", status: 400, cause: [{ code: 4001 }] }), { status: 400 });
      }
      if (url.endsWith("/refunds")) return new Response(JSON.stringify(executed), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;
    setGatewayForTests(new MercadoPagoGateway("APP_USR-teste", "segredo", f, 80));
    const r = await refund(o.orderId, 10_000);
    expect(r.status).toBe("unknown");
    expect(await row(r.refundId)).toMatchObject({ status: "unknown", failureCode: "http_400" });
    await drain(o.orderId);
    expect(executed.reduce((a, x) => a + Math.round(x.amount * 100), 0)).toBe(10_000);
  });

  it("falha REALMENTE definitiva (requisição que nem saiu) ⇒ FAILED; nova tentativa legítima com NOVA chave dentro do teto", async () => {
    const o = await paid();
    P.modes = ["not_sent"];
    const r1 = await refund(o.orderId, 4000);
    expect(r1.status).toBe("failed");
    expect(await row(r1.refundId)).toMatchObject({ status: "failed", failureCode: "not_sent_refused" });
    const r2 = await refund(o.orderId, 10_000);
    expect(r2).toMatchObject({ status: "succeeded", reused: false });
    expect(r2.refundId).not.toBe(r1.refundId);
    expect(P.moneyOut(o.ext)).toBe(10_000);
  });
});

describe("R-38 — correspondência: nunca por valor", () => {
  it("dois estornos de MESMO valor + um do painel: nenhuma linha sem id é atribuída; o que não executou nunca vira 'concluído'", async () => {
    const o = await paid();
    P.modes = ["lost_before"];
    const a = await refund(o.orderId, 3000);                                                 // não executou (resposta perdida)
    P.panelRefund(o.ext, 3000);                                                              // alguém devolveu 30 no painel
    P.modes = ["exec_timeout"];
    const b = await refund(o.orderId, 1000).catch(() => null);                               // teto: 100 − 30 (A) − 30 (painel) = 40
    expect(b).not.toBeNull();
    for (const id of [a.refundId, b!.refundId]) {
      const x = await reconcileRefund(id, { trigger: "manual", actor: admin });
      expect(x).toMatchObject({ status: "unknown", code: "identity_unproven" });
    }
    expect(await row(a.refundId)).toMatchObject({ status: "unknown" });                     // antes: "succeeded" pelo estorno do painel
    await drain(o.orderId);
    expect(P.moneyOut(o.ext)).toBeLessThanOrEqual(o.cents);
  });

  it("estorno feito DIRETO no painel (sem linha no ledger) consome o teto: pedido de R$ 100 é recusado; máximo = o que sobrou", async () => {
    const o = await paid();
    P.panelRefund(o.ext, 5000);
    await expect(refund(o.orderId, 10_000)).rejects.toThrow(/máximo permitido[\s\S]*sem vínculo/);
    expect((await refund(o.orderId)).status).toBe("succeeded");                             // o restante: 50
    expect(P.moneyOut(o.ext)).toBe(10_000);
    // R-38 (3ª revisão): painel + sistema = valor inteiro, provado por id ⇒ o pagamento fica ESTORNADO por inteiro (evidência)
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("refunded");
    await expect(refund(o.orderId, 1)).rejects.toThrow(/Não há pagamento aprovado/);
  });

  it("consulta indisponível ao pedir um estorno novo ⇒ nada é criado nem enviado (o teto não pode ser provado)", async () => {
    const o = await paid();
    P.listDown = true;
    await expect(refund(o.orderId, 1000)).rejects.toThrow(/Não foi possível confirmar/);
    expect(P.posts).toBe(0);
    expect(await db.paymentRefund.count({ where: { orderId: o.orderId } })).toBe(0);
  });

  it("id divergente na consulta: a linha com id só é resolvida pelo SEU id (estorno de mesmo valor com outro id não serve)", async () => {
    const o = await paid();
    P.modes = ["in_process"];
    const r = await refund(o.orderId, 2000);
    const mine = await row(r.refundId);
    expect(mine.providerRefundId).toMatch(/^\d+$/);
    P.refunds.get(o.ext)![0].hidden = true;                                                  // o nosso some da lista...
    P.panelRefund(o.ext, 2000);                                                               // ...e aparece outro de mesmo valor
    expect(await reconcileRefund(r.refundId, { trigger: "manual", actor: admin })).toMatchObject({ status: "processing", code: "not_listed_by_id" });
    expect((await row(r.refundId)).status).toBe("processing");
  });
});

describe("R-38 — concorrência, eventos duplicados e fora de ordem", () => {
  it("teto sob concorrência: 10 pedidos simultâneos de R$ 20 com R$ 30 devolvidos no painel ⇒ no máximo R$ 70 pelo sistema; nunca > pago", async () => {
    const o = await paid();
    P.panelRefund(o.ext, 3000);
    const rs = await Promise.allSettled(Array.from({ length: 10 }, () => refund(o.orderId, 2000)));
    const ok = rs.filter((x) => x.status === "fulfilled").length;
    expect(ok).toBeLessThanOrEqual(3);                                                        // 3 × 20 = 60 ≤ 70
    expect(P.moneyOut(o.ext)).toBeLessThanOrEqual(o.cents);
  });

  it("webhook + job + verificação manual simultâneos: UMA conclusão, UM efeito; evento repetido e 'em processamento' atrasado não regridem", async () => {
    const o = await paid();
    P.modes = ["in_process"];
    const r = await refund(o.orderId, 10_000);
    P.refunds.get(o.ext)![0].status = "approved";
    await db.paymentRefund.update({ where: { id: r.refundId }, data: { nextReconcileAt: new Date(Date.now() - 1000), lastReconciledAt: null } });
    await db.paymentRefund.updateMany({ where: { id: { not: r.refundId }, status: { in: ["processing", "unknown"] } }, data: { nextReconcileAt: later(60 * 24 * 365) } });
    await Promise.all([reconcileRefundsForPayment(o.paymentId), reconcilePendingRefunds(), verifyRefundWithGateway(admin, r.refundId).catch(() => null)]);
    expect((await row(r.refundId)).status).toBe("succeeded");
    expect(await db.auditLog.count({ where: { action: "payment.refunded", entityId: o.paymentId } })).toBe(1);
    P.refunds.get(o.ext)![0].status = "in_process";                                          // evento antigo / fora de ordem
    await reconcileRefundsForPayment(o.paymentId);
    expect((await row(r.refundId)).status).toBe("succeeded");
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("refunded");
    expect(P.moneyOut(o.ext)).toBe(10_000);
  });
});

describe("R-38 × R-37 — a cobrança ADICIONAL nunca é o alvo do estorno do pedido", () => {
  it("pedido com cobrança adicional (order_already_paid): estorno e resumo usam o pagamento que FINANCIOU o pedido", async () => {
    const o = await paid();
    await refund(o.orderId, 1000);                                                            // a legítima: estorno parcial (deixa de ser "viva")
    expect((await db.payment.findUniqueOrThrow({ where: { id: o.paymentId } })).status).toBe("partially_refunded");
    const dup = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "approved", amountCents: 10_000, externalId: String(++extSeq), creationStatus: "created" } });
    await db.paymentException.create({ data: { orderId: o.orderId, paymentId: dup.id, kind: "unmatched_provider_payment", detail: { reason: "order_already_paid", externalId: dup.externalId } } });
    expect((await refundSummary(o.orderId))!.paymentId).toBe(o.paymentId);
    const r = await refund(o.orderId, 1000);
    expect((await row(r.refundId)).paymentId).toBe(o.paymentId);
    expect(P.moneyOut(dup.externalId!)).toBe(0);
  });
});
