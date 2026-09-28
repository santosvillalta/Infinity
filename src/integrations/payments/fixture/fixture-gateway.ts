/**
 * Gateway de pagamento de TESTE (Etapa 25) — NÃO é integração real e não move dinheiro. Só atende pagamentos gravados com
 * `gateway = "fixture"` (criados por scripts de prévia em banco `_test`) e só fora de produção (`PAYMENT_GATEWAY_MODE=fixture`;
 * `getGateway` recusa em produção). Estorno: sucesso determinístico; valor terminado em 13 centavos simula recusa.
 */
import type { PaymentGateway, PaymentResult, PaymentStatusResult, RefundResult } from "@/modules/payments/ports/payment-gateway";

export class FixturePaymentGateway implements PaymentGateway {
  id = "fixture";
  isConfigured() { return true; }
  async createPayment(): Promise<PaymentResult> { throw new Error("gateway de teste não cria cobranças"); }
  async getPayment(externalId: string): Promise<PaymentStatusResult> { return { externalId, status: "approved" }; }
  async refund(externalId: string, amountCents?: number): Promise<RefundResult> {
    if (amountCents != null && amountCents % 100 === 13) throw new Error("recusa simulada do gateway de teste");
    return { externalId, refundedCents: amountCents ?? 0, status: amountCents != null ? "partially_refunded" : "refunded", raw: { fixture: true } };
  }
  async cancel() { /* nada a cancelar */ }
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null, reason: "gateway de teste não recebe webhook" }; }
}
