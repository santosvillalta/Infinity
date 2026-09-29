/**
 * Gateway de pagamento de TESTE (Etapa 25) — NÃO é integração real e não move dinheiro. Só atende pagamentos gravados com
 * `gateway = "fixture"` (criados por scripts de prévia em banco `_test`) e só fora de produção (`PAYMENT_GATEWAY_MODE=fixture`;
 * `getGateway` recusa em produção).
 * Estorno — comportamento determinístico pelos CENTAVOS do valor (26C.3: injeção de falha pelo MESMO serviço real):
 *   ,13 → recusa do gateway (não executado)            ,17 → EXECUTA e a resposta se perde (timeout) → resultado desconhecido
 *   ,19 → NÃO executa e a resposta se perde (timeout)   demais → concluído
 * Os estornos "executados" ficam em memória do processo (servidor da prévia/E2E) para a consulta de conciliação.
 */
import { GatewayCallError, type PaymentGateway, type PaymentResult, type PaymentStatusResult, type ProviderRefund, type RefundResult } from "@/modules/payments/ports/payment-gateway";

const executed = new Map<string, ProviderRefund[]>();
const byKey = new Map<string, ProviderRefund>();
let seq = 9_000_000_000;

export class FixturePaymentGateway implements PaymentGateway {
  id = "fixture";
  isConfigured() { return true; }
  async createPayment(): Promise<PaymentResult> { throw new Error("gateway de teste não cria cobranças"); }
  async getPayment(externalId: string): Promise<PaymentStatusResult> { return { externalId, status: "approved" }; }
  async refund(externalId: string, amountCents?: number, idempotencyKey?: string): Promise<RefundResult> {
    const cents = amountCents ?? 0;
    if (cents % 100 === 13) throw new GatewayCallError("not_executed", "http_400", 400);
    if (cents % 100 === 19) throw new GatewayCallError("unknown", "timeout");
    // mesma chave = mesmo estorno (idempotência do gateway)
    const again = idempotencyKey ? byKey.get(idempotencyKey) : undefined;
    const r = again ?? { providerRefundId: String(++seq), amountCents: cents, status: "approved" as const, createdAt: new Date() };
    if (!again) { executed.set(externalId, [...(executed.get(externalId) ?? []), r]); if (idempotencyKey) byKey.set(idempotencyKey, r); }
    if (cents % 100 === 17) throw new GatewayCallError("unknown", "timeout");
    return { externalId, refundedCents: cents, status: amountCents != null ? "partially_refunded" : "refunded", providerRefundId: r.providerRefundId, providerStatus: "approved", raw: { fixture: true } };
  }
  async listRefunds(externalId: string): Promise<ProviderRefund[]> { return [...(executed.get(externalId) ?? [])]; }
  async cancel() { /* nada a cancelar */ }
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null, reason: "gateway de teste não recebe webhook" }; }
}
