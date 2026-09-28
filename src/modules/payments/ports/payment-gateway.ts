/** Porta de pagamento. Adapters em src/integrations/payments. Dados sensíveis de cartão nunca chegam aqui: só o token do gateway. */
import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";

export type CreatePaymentInput = {
  orderId: string; orderNumber: string; amountCents: number; method: PaymentMethod; installments?: number;
  /** Token gerado no navegador pelo SDK do gateway (cartão). Nunca número/CVV. */
  cardToken?: string; paymentMethodId?: string; issuerId?: string;
  payer: { name: string; email: string; document?: string | null; phone?: string | null };
  description: string;
  /** Idempotência no gateway: mesma chave = mesma cobrança. */
  idempotencyKey: string;
};
export type PaymentResult = {
  externalId: string; status: PaymentStatus; statusDetail?: string | null;
  pixQrCode?: string | null; pixQrBase64?: string | null; pixExpiresAt?: Date | null;
  boletoUrl?: string | null; boletoBarcode?: string | null;
  cardBrand?: string | null; cardLast4?: string | null;
  feeCents?: number | null; netCents?: number | null; raw?: unknown;
};
export type PaymentStatusResult = { externalId: string; status: PaymentStatus; statusDetail?: string | null; feeCents?: number | null; netCents?: number | null; amountCents?: number | null; raw?: unknown };
export type RefundResult = { externalId: string; refundedCents: number; status: PaymentStatus; raw?: unknown };
export type WebhookVerification = { valid: boolean; externalEventId: string | null; resourceId: string | null; reason?: string };

export interface PaymentGateway {
  id: string;
  isConfigured(): boolean;
  createPayment(input: CreatePaymentInput): Promise<PaymentResult>;
  getPayment(externalId: string): Promise<PaymentStatusResult>;
  /** `idempotencyKey` (Etapa 25): uma chave POR estorno do ledger — dois estornos parciais de mesmo valor não colidem. */
  refund(externalId: string, amountCents?: number, idempotencyKey?: string): Promise<RefundResult>;
  cancel(externalId: string): Promise<void>;
  /** Valida assinatura do webhook e devolve o id do recurso a consultar. Nunca confia no corpo. */
  verifyWebhook(headers: Record<string, string | null | undefined>, rawBody: string, query: Record<string, string | undefined>): WebhookVerification;
}
