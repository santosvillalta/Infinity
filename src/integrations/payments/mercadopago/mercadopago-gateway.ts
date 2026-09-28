/**
 * Mercado Pago — Checkout Transparente (Bricks no navegador + /v1/payments no servidor).
 * Documentação verificada na Etapa 2: webhook assinado por `x-signature` (ts/v1, HMAC-SHA256 sobre
 * `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`), IPN descontinuado, estorno em /v1/payments/{id}/refunds.
 * Sem credenciais o gateway fica inativo; nada é simulado.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@config/env";
import type { CreatePaymentInput, PaymentGateway, PaymentResult, PaymentStatusResult, RefundResult, WebhookVerification } from "@/modules/payments/ports/payment-gateway";
import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";

type MpPayment = { id?: number | string; status?: string; status_detail?: string; transaction_amount?: number;
  point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string; expiration_date?: string } };
  transaction_details?: { external_resource_url?: string }; barcode?: { content?: string };
  card?: { last_four_digits?: string }; payment_method_id?: string;
  fee_details?: { amount?: number }[]; transaction_details_total_paid_amount?: number; net_received_amount?: number };

/** status do MP → status do domínio (docs oficiais). */
export function mapStatus(s: string | undefined): PaymentStatus {
  switch (s) {
    case "approved": return "approved";
    case "authorized": case "in_process": case "in_mediation": return "in_analysis";
    case "rejected": return "rejected";
    case "cancelled": return "cancelled";
    case "refunded": return "refunded";
    case "charged_back": return "chargeback";
    default: return "pending";
  }
}
const methodToMp: Record<PaymentMethod, string | undefined> = { pix: "pix", boleto: "bolbradesco", credit_card: undefined, debit_card: undefined };

/** Id de pagamento do Mercado Pago: numérico (26A.7). Qualquer outra coisa não chega à URL da API. */
export const MP_PAYMENT_ID = /^\d{1,20}$/;

/**
 * O que guardamos do pagamento (26A.7 — minimização): só o operacional. O objeto do MP traz e-mail/CPF do pagador,
 * nome do titular e dígitos do cartão — nada disso é necessário para conciliar, então não é persistido.
 */
export function safeRaw(p: MpPayment & Record<string, unknown>) {
  const pick = ["id", "status", "status_detail", "transaction_amount", "currency_id", "payment_method_id", "payment_type_id", "installments", "date_created", "date_approved", "date_last_updated", "live_mode"] as const;
  return Object.fromEntries(pick.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
}

export class MercadoPagoGateway implements PaymentGateway {
  id = "mercadopago";
  constructor(private readonly accessToken = env.MP_ACCESS_TOKEN, private readonly webhookSecret = env.MP_WEBHOOK_SECRET, private readonly fetchImpl: typeof fetch = fetch) {}
  isConfigured() { return !!this.accessToken; }

  private async call<T>(path: string, init: RequestInit & { idempotencyKey?: string }): Promise<T | null> {
    if (!this.accessToken) return null;
    const { idempotencyKey, ...rest } = init;
    try {
      const res = await this.fetchImpl(`https://api.mercadopago.com${path}`, {
        ...rest,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.accessToken}`, ...(idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : {}), ...(rest.headers ?? {}) },
      });
      const body = (await res.json().catch(() => null)) as T | null;
      if (!res.ok) throw new Error(`Mercado Pago ${res.status}: ${JSON.stringify(body)?.slice(0, 200)}`);
      return body;
    } catch (e) { throw e instanceof Error ? e : new Error("Falha na comunicação com o gateway"); }
  }

  private toResult(p: MpPayment): PaymentResult {
    const tx = p.point_of_interaction?.transaction_data;
    const fee = p.fee_details?.reduce((s, f) => s + (f.amount ?? 0), 0);
    return {
      externalId: String(p.id), status: mapStatus(p.status), statusDetail: p.status_detail ?? null,
      pixQrCode: tx?.qr_code ?? null, pixQrBase64: tx?.qr_code_base64 ?? null, pixExpiresAt: tx?.expiration_date ? new Date(tx.expiration_date) : null,
      boletoUrl: p.transaction_details?.external_resource_url ?? null, boletoBarcode: p.barcode?.content ?? null,
      cardBrand: p.payment_method_id ?? null, cardLast4: p.card?.last_four_digits ?? null,
      feeCents: fee != null ? Math.round(fee * 100) : null,
      netCents: p.net_received_amount != null ? Math.round(p.net_received_amount * 100) : null,
      raw: safeRaw(p as MpPayment & Record<string, unknown>),
    };
  }

  async createPayment(input: CreatePaymentInput): Promise<PaymentResult> {
    const [first, ...restName] = input.payer.name.trim().split(" ");
    const body: Record<string, unknown> = {
      transaction_amount: input.amountCents / 100,
      description: input.description,
      payment_method_id: input.paymentMethodId ?? methodToMp[input.method],
      payer: { email: input.payer.email, first_name: first, last_name: restName.join(" ") || first,
        ...(input.payer.document ? { identification: { type: input.payer.document.length > 11 ? "CNPJ" : "CPF", number: input.payer.document } } : {}) },
      external_reference: input.orderNumber,
      ...(input.cardToken ? { token: input.cardToken, installments: input.installments ?? 1, ...(input.issuerId ? { issuer_id: input.issuerId } : {}) } : {}),
    };
    const p = await this.call<MpPayment>("/v1/payments", { method: "POST", body: JSON.stringify(body), idempotencyKey: input.idempotencyKey });
    if (!p?.id) throw new Error("Gateway não retornou o pagamento");
    return this.toResult(p);
  }

  async getPayment(externalId: string): Promise<PaymentStatusResult> {
    if (!MP_PAYMENT_ID.test(externalId)) throw new Error("Identificador de pagamento inválido");
    const p = await this.call<MpPayment>(`/v1/payments/${externalId}`, { method: "GET" });
    if (!p?.id) throw new Error("Pagamento não encontrado no gateway");
    const r = this.toResult(p);
    return { externalId: r.externalId, status: r.status, statusDetail: r.statusDetail, feeCents: r.feeCents, netCents: r.netCents, amountCents: p.transaction_amount != null ? Math.round(p.transaction_amount * 100) : null, raw: r.raw };
  }

  async refund(externalId: string, amountCents?: number, idempotencyKey?: string): Promise<RefundResult> {
    if (!MP_PAYMENT_ID.test(externalId)) throw new Error("Identificador de pagamento inválido");
    // chave do LEDGER quando existe (Etapa 25): a antiga `refund-<id>-<valor>` fazia dois estornos parciais de mesmo valor
    // virarem um só no gateway; mantida como fallback para chamadas antigas
    const r = await this.call<{ id?: number; amount?: number; status?: string }>(`/v1/payments/${externalId}/refunds`, {
      method: "POST", body: JSON.stringify(amountCents != null ? { amount: amountCents / 100 } : {}), idempotencyKey: idempotencyKey ?? `refund-${externalId}-${amountCents ?? "full"}`,
    });
    const refunded = r?.amount != null ? Math.round(r.amount * 100) : (amountCents ?? 0);
    return { externalId, refundedCents: refunded, status: amountCents != null ? "partially_refunded" : "refunded", raw: r };
  }

  async cancel(externalId: string): Promise<void> {
    if (!MP_PAYMENT_ID.test(externalId)) throw new Error("Identificador de pagamento inválido");
    await this.call(`/v1/payments/${externalId}`, { method: "PUT", body: JSON.stringify({ status: "cancelled" }) });
  }

  /** Assinatura obrigatória: sem secret configurado, nenhum webhook é aceito. */
  verifyWebhook(headers: Record<string, string | null | undefined>, _rawBody: string, query: Record<string, string | undefined>): WebhookVerification {
    const rawId = query["data.id"] ?? query.id ?? null;
    // 26A.7: só id numérico do MP entra no manifesto e segue adiante (vazio, gigante ou com outros caracteres = recusado)
    const resourceId = rawId != null && MP_PAYMENT_ID.test(rawId) ? rawId : null;
    if (!this.webhookSecret) return { valid: false, externalEventId: null, resourceId, reason: "webhook secret não configurado" };
    if (rawId != null && !resourceId) return { valid: false, externalEventId: null, resourceId: null, reason: "identificador inválido" };
    const signature = headers["x-signature"] ?? headers["X-Signature"];
    const requestId = headers["x-request-id"] ?? headers["X-Request-Id"] ?? "";
    if (!signature || !resourceId) return { valid: false, externalEventId: null, resourceId, reason: "assinatura ou id ausente" };
    const parts = Object.fromEntries(String(signature).split(",").map((kv) => kv.split("=").map((v) => v.trim())) as [string, string][]);
    const ts = parts.ts; const v1 = parts.v1;
    if (!ts || !v1 || !/^\d{1,16}$/.test(ts) || !/^[0-9a-f]{64}$/i.test(v1) || String(requestId).length > 128) return { valid: false, externalEventId: null, resourceId, reason: "assinatura malformada" };
    const manifest = `id:${resourceId};request-id:${requestId};ts:${ts};`;
    const expected = createHmac("sha256", this.webhookSecret).update(manifest).digest("hex");
    const a = Buffer.from(expected, "utf8"); const b = Buffer.from(v1, "utf8");
    const valid = a.length === b.length && timingSafeEqual(a, b);
    return { valid, externalEventId: valid ? `${resourceId}:${ts}` : null, resourceId, reason: valid ? undefined : "assinatura inválida" };
  }
}
