/** Porta de pagamento. Adapters em src/integrations/payments. Dados sensíveis de cartão nunca chegam aqui: só o token do gateway. */
import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";

export type CreatePaymentInput = {
  orderId: string; orderNumber: string; amountCents: number; method: PaymentMethod; installments?: number;
  /** Token gerado no navegador pelo SDK do gateway (cartão). Nunca número/CVV. */
  cardToken?: string; paymentMethodId?: string; issuerId?: string;
  payer: { name: string; email: string; document?: string | null; phone?: string | null };
  description: string;
  /** Idempotência no gateway: mesma chave = mesma cobrança. R-37: uma chave por TENTATIVA (`pay-<id do pagamento>`). */
  idempotencyKey: string;
  /** R-37: referência EXCLUSIVA da tentativa (external_reference no gateway) — permite achar a cobrança depois sem usar valor. */
  externalReference: string;
};
export type PaymentResult = {
  externalId: string; status: PaymentStatus; statusDetail?: string | null;
  pixQrCode?: string | null; pixQrBase64?: string | null; pixExpiresAt?: Date | null;
  boletoUrl?: string | null; boletoBarcode?: string | null;
  cardBrand?: string | null; cardLast4?: string | null;
  feeCents?: number | null; netCents?: number | null; raw?: unknown;
};
/** Consulta de pagamento. R-37: inclui a referência da tentativa e os dados de pagamento (QR/boleto) para completar uma
 *  tentativa cuja resposta de criação se perdeu. */
export type PaymentStatusResult = { externalId: string; status: PaymentStatus; statusDetail?: string | null; feeCents?: number | null; netCents?: number | null; amountCents?: number | null; raw?: unknown;
  externalReference?: string | null; pixQrCode?: string | null; pixQrBase64?: string | null; pixExpiresAt?: Date | null; boletoUrl?: string | null; boletoBarcode?: string | null;
  cardBrand?: string | null; cardLast4?: string | null };
/**
 * Resultado de um estorno NO GATEWAY (26C.3). `providerStatus`: `approved` (dinheiro devolvido), `in_process` (aceito, ainda
 * sem conclusão), `rejected`/`cancelled` (não executado). `providerRefundId` = id do ESTORNO no gateway (não do pagamento).
 */
export type ProviderRefundStatus = "approved" | "in_process" | "rejected" | "cancelled" | "unrecognized";
export type RefundResult = { externalId: string; refundedCents: number; status: PaymentStatus; providerRefundId?: string | null; providerStatus?: ProviderRefundStatus; raw?: unknown };
/** Estorno existente no gateway (consulta para conciliação). Só o necessário: id, valor, situação e data. */
export type ProviderRefund = { providerRefundId: string; amountCents: number; status: ProviderRefundStatus; createdAt: Date | null };

/**
 * Falha CLASSIFICADA de uma chamada ao gateway (26C.3). Regra financeira: erro de transporte NÃO prova que nada aconteceu.
 *  - `not_executed`: há evidência de que o gateway NÃO executou (recusa de negócio/validação 4xx definitiva, credencial
 *    recusada, requisição que nem chegou a ser enviada — DNS/conexão recusada);
 *  - `unknown`: pode ter executado (timeout, conexão caída no meio, 5xx, 408/409/429, resposta ilegível após envio).
 * `code` é normalizado e curto (vai para `failure_code`/auditoria); nunca contém corpo, cabeçalho ou segredo.
 */
/**
 * O que o gateway disse ao RECUSAR (4xx/5xx), já LIMPO pelo adapter: código, mensagem e causas sem e-mail, documento, número
 * longo nem token, com tamanho limitado. Serve só para diagnóstico (auditoria); nunca decide efeito financeiro.
 */
export type ProviderErrorDetail = { error: string | null; message: string | null; causes: { code: string | null; description: string | null }[] };
export class GatewayCallError extends Error {
  constructor(readonly outcome: "not_executed" | "unknown", readonly code: string, readonly httpStatus: number | null = null,
    readonly detail: ProviderErrorDetail | null = null) {
    super(`gateway ${outcome}: ${code}`);
    this.name = "GatewayCallError";
  }
}
export type WebhookVerification = { valid: boolean; externalEventId: string | null; resourceId: string | null; reason?: string };

export interface PaymentGateway {
  id: string;
  isConfigured(): boolean;
  createPayment(input: CreatePaymentInput): Promise<PaymentResult>;
  getPayment(externalId: string): Promise<PaymentStatusResult>;
  /** R-37: cobranças com esta referência exata (conciliação de criação com resultado desconhecido). Só CONSULTA. */
  findPaymentsByReference(externalReference: string): Promise<PaymentStatusResult[]>;
  /** `idempotencyKey` (Etapa 25): uma chave POR estorno do ledger — dois estornos parciais de mesmo valor não colidem. */
  refund(externalId: string, amountCents?: number, idempotencyKey?: string): Promise<RefundResult>;
  /** Estornos do pagamento no gateway (26C.3 — conciliação de resultado desconhecido). Só CONSULTA: nunca cria estorno.
   *  R-38: devolve a lista COMPLETA ou lança `GatewayCallError("unknown")` (item ilegível = lista incompleta = inconclusiva). */
  listRefunds(externalId: string): Promise<ProviderRefund[]>;
  cancel(externalId: string): Promise<void>;
  /** Valida assinatura do webhook e devolve o id do recurso a consultar. Nunca confia no corpo. */
  verifyWebhook(headers: Record<string, string | null | undefined>, rawBody: string, query: Record<string, string | undefined>): WebhookVerification;
}
