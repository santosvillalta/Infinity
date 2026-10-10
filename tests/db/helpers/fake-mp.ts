/**
 * R-37 — "lado do Mercado Pago" programável para os testes de banco: guarda as cobranças criadas (idempotência por chave),
 * injeta falhas depois/antes de criar e responde à busca por referência. Nada sai da máquina.
 */
import { randomUUID } from "node:crypto";
import { GatewayCallError, type PaymentGateway, type PaymentResult, type PaymentStatusResult, type ProviderRefund, type RefundResult } from "@/modules/payments/ports/payment-gateway";
import type { PaymentStatus } from "@/generated/prisma/enums";

export type Mode = "ok" | "reject" | "lost_before" | "exec_timeout" | "exec_reset" | "exec_500" | "exec_invalid" | "exec_plain_error" | "hang" | "hang_before";
let seq = 5_000_000_000;   // ids do gateway únicos na execução inteira (externalId é único no banco)
export const nextGatewayId = () => String(++seq);
export type Charge = { externalId: string; key: string; ref: string; amountCents: number; method: string; status: PaymentStatus };

export class FakeMP implements PaymentGateway {
  id = "teste"; modes: Mode[] = []; searchDown = false; statusOnCreate: PaymentStatus = "pending";
  charges: Charge[] = []; calls = 0; hangs: ((r: PaymentResult) => void)[] = []; delayMs = 0;
  /** Estornos feitos NO PAINEL do gateway (fora da Infinity), por cobrança. */
  providerRefunds = new Map<string, ProviderRefund[]>();
  isConfigured() { return true; }
  async createPayment(i: Parameters<PaymentGateway["createPayment"]>[0]): Promise<PaymentResult> {
    this.calls += 1;
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const m = this.modes.shift() ?? "ok";
    // única falha de criação PROVADA definitiva: a requisição nem saiu (conexão recusada) — status HTTP 4xx não prova (PR #4)
    if (m === "reject") throw new GatewayCallError("not_executed", "not_sent_refused");
    if (m === "lost_before") throw new GatewayCallError("unknown", "timeout");
    if (m === "hang_before") return new Promise<PaymentResult>((res) => this.hangs.push(res));
    let c = this.charges.find((x) => x.key === i.idempotencyKey);                 // idempotência do gateway
    if (!c) { c = { externalId: nextGatewayId(), key: i.idempotencyKey, ref: i.externalReference, amountCents: i.amountCents, method: i.method, status: this.statusOnCreate }; this.charges.push(c); }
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
  async getPayment(externalId: string) { const c = this.charges.find((x) => x.externalId === externalId); if (!c) throw new GatewayCallError("not_executed", "http_404", 404); return this.view(c); }   // como o adapter real (classifyHttpFailure)
  async findPaymentsByReference(ref: string) { if (this.searchDown) throw new GatewayCallError("unknown", "http_503", 503); return this.charges.filter((x) => x.ref === ref).map((c) => this.view(c)); }
  async refund(externalId: string, amountCents?: number): Promise<RefundResult> { return { externalId, refundedCents: amountCents ?? 0, status: "partially_refunded" as const }; }
  async listRefunds(externalId: string) { return [...(this.providerRefunds.get(externalId) ?? [])]; }
  /** Estorno pelo PAINEL do gateway: parcial mantém a cobrança "approved" (como o MP); o total a deixa "refunded". */
  refundInPanel(externalId: string, cents: number) {
    const c = this.charges.find((x) => x.externalId === externalId)!;
    const list = [...(this.providerRefunds.get(externalId) ?? []), { providerRefundId: nextGatewayId(), amountCents: cents, status: "approved" as const, createdAt: new Date() }];
    this.providerRefunds.set(externalId, list);
    if (list.reduce((s, x) => s + x.amountCents, 0) >= c.amountCents) c.status = "refunded";
  }
  async cancel() { /* nada */ }
  verifyWebhook(_h: Record<string, string | null | undefined>, _b: string, q: Record<string, string | undefined>) {
    return { valid: true, externalEventId: `${q["data.id"]}:${randomUUID()}`, resourceId: q["data.id"] ?? null };
  }
  chargedFor(orderNumber: string) { return this.charges.filter((c) => c.ref.startsWith(`INF-${orderNumber}-`)); }
}
