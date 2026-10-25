/**
 * Mercado Pago — Checkout Transparente (Bricks no navegador + /v1/payments no servidor).
 * Documentação verificada na Etapa 2: webhook assinado por `x-signature` (ts/v1, HMAC-SHA256 sobre
 * `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`), IPN descontinuado, estorno em /v1/payments/{id}/refunds.
 * Sem credenciais o gateway fica inativo; nada é simulado.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@config/env";
import { GatewayCallError, type ProviderErrorDetail, type CreatePaymentInput, type PaymentGateway, type PaymentResult, type PaymentStatusResult, type ProviderRefund, type ProviderRefundStatus, type RefundResult, type WebhookVerification } from "@/modules/payments/ports/payment-gateway";
import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";

type MpPayment = { id?: number | string; status?: string; status_detail?: string; transaction_amount?: number; external_reference?: string | null;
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
const methodToMp: Record<PaymentMethod, string | undefined> = { pix: "pix", boleto: "bolbradesco", credit_card: undefined, debit_card: undefined, account_money: undefined };

/** Id de pagamento do Mercado Pago: numérico (26A.7). Qualquer outra coisa não chega à URL da API. */
export const MP_PAYMENT_ID = /^\d{1,20}$/;
/** R-37: referência da tentativa (`INF-<nº do pedido>-<uuid>`, ou o nº do pedido em pagamentos antigos). Só isso vai à query. */
export const MP_EXTERNAL_REFERENCE = /^[A-Za-z0-9-]{1,64}$/;

type MpRefund = { id?: number | string; payment_id?: number | string; amount?: number; status?: string; date_created?: string };

/** Situação do ESTORNO no Mercado Pago → vocabulário da porta. Desconhecida = `unrecognized` (nunca vira sucesso nem falha). */
export function mapRefundStatus(s: string | undefined): ProviderRefundStatus {
  switch (s) {
    case "approved": return "approved";
    case "in_process": case "authorized": case "pending": return "in_process";
    case "rejected": return "rejected";
    case "cancelled": return "cancelled";
    default: return "unrecognized";
  }
}

/** Estorno do MP → porta. Sem id numérico ou valor válido = inutilizável (null). */
export function parseRefund(r: MpRefund | null | undefined): ProviderRefund | null {
  if (!r || typeof r !== "object") return null;
  const id = r.id != null ? String(r.id) : "";
  if (!MP_PAYMENT_ID.test(id) || typeof r.amount !== "number" || !Number.isFinite(r.amount) || r.amount <= 0) return null;
  const created = r.date_created ? new Date(r.date_created) : null;
  return { providerRefundId: id, amountCents: Math.round(r.amount * 100), status: mapRefundStatus(r.status), createdAt: created && !Number.isNaN(created.getTime()) ? created : null };
}

/** O que se guarda de um estorno do gateway: só id, pagamento, valor, situação e data (nada de pagador/cartão). */
export function safeRefundRaw(r: MpRefund & Record<string, unknown>) {
  const pick = ["id", "payment_id", "amount", "status", "date_created"] as const;
  return Object.fromEntries(pick.filter((k) => r[k] !== undefined).map((k) => [k, r[k]]));
}

/**
 * Falha HTTP → efeito financeiro (26C.3). `not_executed` só quando o gateway AVALIOU e RECUSOU a requisição: 400 (inválida /
 * regra de negócio), 401/403 (credencial), 404 (pagamento inexistente), 422 (validação). Todo o resto — 408, 409 (chave
 * em uso/conflito), 425, 429 (limite: o próprio SDK repete), 5xx e códigos inesperados — é DESCONHECIDO.
 */
export function classifyHttpFailure(status: number, detail: ProviderErrorDetail | null = null): GatewayCallError {
  const definitive = [400, 401, 403, 404, 422];
  return new GatewayCallError(definitive.includes(status) ? "not_executed" : "unknown", `http_${status}`, status, detail);
}

/** Teto do corpo de erro INTERPRETADO (em caracteres): acima disso não se faz o parse e o resumo fica nulo. O corpo já foi lido
 * pelo `res.text()` (limitado pelo tempo máximo da chamada); o teto só evita o custo de interpretar uma resposta anômala. */
const PROVIDER_ERROR_MAX_BYTES = 64 * 1024;
/** Janela lida de cada texto ANTES dos filtros (V-52: os filtros nunca rodam sobre o texto inteiro). */
const PROVIDER_TEXT_WINDOW = 2_000;
/**
 * Texto do gateway para diagnóstico. Troca por marcador: token (`APP_USR-…`/`TEST-…`, maiúsculo ou não, `Bearer …`,
 * `access_token=`/`token=`/`key=`/`secret=`), e-mail, número com 6+ dígitos (CPF, cartão, telefone, id — com ponto, traço,
 * barra, espaço ou parênteses) e a query de URL. Tira caracteres de controle, de largura zero e de direção (bidi) e metade de
 * caractere (surrogate solto), e corta por caractere. NÃO reconhece nome nem endereço por extenso: o que vai ao MP na
 * preferência é só e-mail (limpo), título fixo, referência e a URL de retorno.
 */
function cleanProviderText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.slice(0, PROVIDER_TEXT_WINDOW)
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
    // controle vira espaço ANTES dos filtros (revisão do #142): "123<U+0001>456…" não escapa do filtro de número
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    // largura zero e direção (bidi), inclusive os isolados U+2066–2069 e o U+061C
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\u061c\ufeff]/g, "")
    .replace(/(https?:\/\/)[^\s/@<>"']+@/gi, "$1<credencial>@")
    .replace(/(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/gi, "$1?<…>")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "<token>")
    .replace(/(?<![A-Za-z0-9])((?:[A-Za-z0-9]+_)*(?:token|key|secret))("?\s*[=:]\s*"?)[^&\s"'<>,}]+/gi, "$1$2<token>")
    .replace(/\b(?:APP_USR|TEST)[-_][A-Za-z0-9_-]+/gi, "<token>")
    .replace(/[^\s@<>"']{1,64}@[^\s@<>"']{1,255}/g, (m) => (/\.[^.]+$/.test(m) ? "<email>" : m))
    .replace(LONG_NUMBER, "<número>")
    .replace(/\s+/g, " ")
    .trim();
  return t ? Array.from(t).slice(0, max).join("") : null;
}
const PROVIDER_CODE = /^[A-Za-z0-9_.-]{1,40}$/;
/** Número com 6+ dígitos (CPF, cartão, telefone, id), com ponto, traço, barra, espaço ou parênteses no meio. */
const LONG_NUMBER = /\d(?:[\s()./-]{0,2}\d){5,}/g;
/** Código do gateway: formato curto E sem número longo (um "código" 12345678909 seria um CPF). */
const safeCode = (v: string) => PROVIDER_CODE.test(v) && !new RegExp(LONG_NUMBER.source).test(v);
/**
 * Resumo LIMPO do corpo de erro do Mercado Pago (`{ message, error, status, cause: [{ code, description }] }`) para diagnóstico:
 * compra-teste real de 25/10/2026 (preferência recusada com HTTP 400 sem nenhum motivo gravado). Corpo ilegível, vazio ou fora
 * do formato = null. Nunca guarda o corpo cru.
 */
export function providerErrorDetail(text: string): ProviderErrorDetail | null {
  if (text.length > PROVIDER_ERROR_MAX_BYTES) return null;
  let b: unknown;
  try { b = JSON.parse(text); } catch { return null; }
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const o = b as { message?: unknown; error?: unknown; cause?: unknown };
  const code = (c: unknown) => (typeof c === "string" || typeof c === "number") && safeCode(String(c)) ? String(c) : null;
  const causes = (Array.isArray(o.cause) ? o.cause : []).slice(0, 5)
    .map((c) => (c && typeof c === "object" ? { code: code((c as { code?: unknown }).code), description: cleanProviderText((c as { description?: unknown }).description, 120) } : null))
    .filter((c): c is { code: string | null; description: string | null } => c !== null);
  return { error: typeof o.error === "string" && safeCode(o.error) ? o.error : null, message: cleanProviderText(o.message, 200), causes };
}

/** Código normalizado de um erro de transporte (fetch/undici). */
export function transportCode(e: unknown): string {
  const err = e as { name?: string; code?: string; cause?: { code?: string; name?: string } } | null;
  if (err?.name === "TimeoutError" || err?.name === "AbortError" || err?.cause?.name === "TimeoutError") return "timeout";
  const code = err?.cause?.code ?? err?.code ?? "";
  if (["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "ETIMEDOUT"].includes(code)) return "timeout";
  if (["ECONNRESET", "EPIPE", "UND_ERR_SOCKET", "UND_ERR_CLOSED"].includes(code)) return "connection_reset";
  if (["ENOTFOUND", "EAI_AGAIN"].includes(code)) return "not_sent_dns";
  if (code === "ECONNREFUSED") return "not_sent_refused";
  if (code === "UND_ERR_CONNECT_TIMEOUT") return "not_sent_connect_timeout";
  if (/^(CERT_|ERR_TLS_|UNABLE_TO_VERIFY|DEPTH_ZERO|SELF_SIGNED)/.test(code)) return "not_sent_tls";
  return "network_error";
}

/**
 * Erro ANTES de qualquer resposta HTTP. Só é `not_executed` quando a requisição comprovadamente não saiu desta máquina
 * (DNS, conexão recusada, conexão/TLS não estabelecidos). Timeout, reset e erro de rede genérico = DESCONHECIDO: o corpo
 * pode ter chegado e o gateway pode ter executado.
 */
export function classifyTransportError(e: unknown): GatewayCallError {
  if (e instanceof GatewayCallError) return e;
  const code = transportCode(e);
  return new GatewayCallError(code.startsWith("not_sent_") ? "not_executed" : "unknown", code);
}

export type MercadoPagoHttp = { accessToken: string | undefined; fetchImpl: typeof fetch; timeoutMs: number };
/**
 * Chamada HTTP com TEMPO MÁXIMO (26C.3 — `PAYMENT_GATEWAY_TIMEOUT_MS`) e falha CLASSIFICADA (`GatewayCallError`): o chamador
 * decide o efeito financeiro pela classificação, nunca pela mensagem. Do corpo de uma RECUSA só vai para o erro o resumo LIMPO
 * (`providerErrorDetail`, para diagnóstico); nada de corpo cru nem de cabeçalho.
 * UMA requisição: nenhum retry automático aqui (o SDK oficial repete 429/5xx/erro de rede — este código não usa o SDK).
 * Compartilhada pela cobrança direta e pelo Checkout Pro.
 */
export async function mercadoPagoRequest<T>(http: MercadoPagoHttp, path: string, init: RequestInit & { idempotencyKey?: string }): Promise<T | null> {
  if (!http.accessToken) return null;
  const { idempotencyKey, ...rest } = init;
  let res: Response;
  try {
    res = await http.fetchImpl(`https://api.mercadopago.com${path}`, {
      ...rest,
      signal: AbortSignal.timeout(http.timeoutMs),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${http.accessToken}`, ...(idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : {}), ...(rest.headers ?? {}) },
    });
  } catch (e) { throw classifyTransportError(e); }
  let text: string;
  try { text = await res.text(); } catch (e) { throw res.ok ? new GatewayCallError("unknown", transportCode(e) === "timeout" ? "timeout" : "response_lost", res.status) : classifyHttpFailure(res.status); }
  if (!res.ok) throw classifyHttpFailure(res.status, providerErrorDetail(text));
  if (!text) return null;
  try { return JSON.parse(text) as T; } catch { throw new GatewayCallError("unknown", "invalid_response", res.status); }
}

/**
 * O que guardamos do pagamento (26A.7 — minimização): só o operacional. O objeto do MP traz e-mail/CPF do pagador,
 * nome do titular e dígitos do cartão — nada disso é necessário para conciliar, então não é persistido.
 */
export function safeRaw(p: MpPayment & Record<string, unknown>) {
  const pick = ["id", "status", "status_detail", "transaction_amount", "currency_id", "payment_method_id", "payment_type_id", "installments", "date_created", "date_approved", "date_last_updated", "live_mode", "external_reference"] as const;
  return Object.fromEntries(pick.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
}

export class MercadoPagoGateway implements PaymentGateway {
  id = "mercadopago";
  constructor(private readonly accessToken = env.MP_ACCESS_TOKEN, private readonly webhookSecret = env.MP_WEBHOOK_SECRET, private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs: number = env.PAYMENT_GATEWAY_TIMEOUT_MS) {}
  isConfigured() { return !!this.accessToken; }

  /** Chamada HTTP única (sem retry) com tempo máximo e falha classificada — `mercadoPagoRequest`. */
  private call<T>(path: string, init: RequestInit & { idempotencyKey?: string }): Promise<T | null> {
    return mercadoPagoRequest<T>({ accessToken: this.accessToken, fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs }, path, init);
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
      external_reference: input.externalReference,
      ...(input.cardToken ? { token: input.cardToken, installments: input.installments ?? 1, ...(input.issuerId ? { issuer_id: input.issuerId } : {}) } : {}),
    };
    // R-37: a chamada já sai com timeout e falha classificada (`call`); 2xx sem pagamento identificável = o pedido CHEGOU e
    // pode ter criado a cobrança → desconhecido (nunca "falhou")
    // Verificação final do PR #4 — na CRIAÇÃO, "não criada" só com prova: a requisição NEM SAIU (DNS, conexão recusada ou não
    // estabelecida — `not_sent_*`, fato do transporte). QUALQUER resposta HTTP (400/401/403/422 inclusive, com ou sem corpo)
    // chegou ao servidor e nenhuma documentação integral do MP consultável prova que um status/corpo de erro de
    // `POST /v1/payments` garante que nada foi criado ⇒ desconhecido: a tentativa fica viva e a conciliação consulta.
    const p = await this.call<MpPayment>("/v1/payments", { method: "POST", body: JSON.stringify(body), idempotencyKey: input.idempotencyKey })
      .catch((e: unknown) => {
        if (e instanceof GatewayCallError && e.outcome === "not_executed" && e.httpStatus != null) throw new GatewayCallError("unknown", e.code, e.httpStatus);
        throw e;
      });
    if (!p?.id || !MP_PAYMENT_ID.test(String(p.id))) throw new GatewayCallError("unknown", "invalid_response");
    return this.toResult(p);
  }

  /** Pagamento completo (situação, valor, referência da tentativa e dados de pagamento — QR/boleto) para conciliar. */
  private toStatus(p: MpPayment): PaymentStatusResult {
    const r = this.toResult(p);
    return { externalId: r.externalId, status: r.status, statusDetail: r.statusDetail, feeCents: r.feeCents, netCents: r.netCents,
      amountCents: p.transaction_amount != null ? Math.round(p.transaction_amount * 100) : null, raw: r.raw, externalReference: p.external_reference ?? null,
      pixQrCode: r.pixQrCode, pixQrBase64: r.pixQrBase64, pixExpiresAt: r.pixExpiresAt, boletoUrl: r.boletoUrl, boletoBarcode: r.boletoBarcode, cardBrand: r.cardBrand, cardLast4: r.cardLast4 };
  }

  async getPayment(externalId: string): Promise<PaymentStatusResult> {
    if (!MP_PAYMENT_ID.test(externalId)) throw new Error("Identificador de pagamento inválido");
    const p = await this.call<MpPayment>(`/v1/payments/${externalId}`, { method: "GET" });
    if (!p?.id) throw new GatewayCallError("unknown", "invalid_response");
    return this.toStatus(p);
  }

  /**
   * R-37 — cobranças com esta `external_reference` EXATA (GET /v1/payments/search; SDK oficial `payment.search`). Só consulta.
   * A referência é exclusiva da tentativa, então 0 = não criada (depois da janela de tolerância), 1 = a cobrança da tentativa.
   */
  async findPaymentsByReference(externalReference: string): Promise<PaymentStatusResult[]> {
    if (!MP_EXTERNAL_REFERENCE.test(externalReference)) throw new GatewayCallError("not_executed", "invalid_reference");
    const q = new URLSearchParams({ external_reference: externalReference, sort: "date_created", criteria: "desc", limit: "10" });
    const r = await this.call<{ results?: unknown }>(`/v1/payments/search?${q}`, { method: "GET" });
    if (!r || !Array.isArray(r.results)) throw new GatewayCallError("unknown", "invalid_response");
    return (r.results as MpPayment[]).filter((p) => p && p.id != null && MP_PAYMENT_ID.test(String(p.id)) && p.external_reference === externalReference).map((p) => this.toStatus(p));
  }

  /**
   * Estorno (POST /v1/payments/{id}/refunds). `X-Idempotency-Key` = chave do LEDGER (`refund-<id do estorno>`): a mesma
   * operação lógica nunca vira dois estornos no gateway. O SDK oficial repete este POST com a MESMA chave em erro de rede e
   * 429/5xx — ou seja, para o Mercado Pago esses casos são "pode ter acontecido", nunca "não aconteceu".
   * Aqui NÃO há retry automático: resultado desconhecido volta como `GatewayCallError("unknown")` e a conciliação consulta.
   * R-38: "não executado" só com PROVA — a requisição nem saiu (DNS/conexão recusada ou não estabelecida) ou falhou a
   * validação LOCAL do id (nada enviado). Qualquer resposta HTTP de erro (400/401/403/404/422 inclusive) chegou ao servidor e
   * nenhuma documentação integral consultável prova que ela garante "nenhum estorno executado" ⇒ desconhecido (saldo reservado).
   */
  async refund(externalId: string, amountCents?: number, idempotencyKey?: string): Promise<RefundResult> {
    if (!MP_PAYMENT_ID.test(externalId)) throw new GatewayCallError("not_executed", "invalid_payment_id");
    const r = await this.call<MpRefund>(`/v1/payments/${externalId}/refunds`, {
      method: "POST", body: JSON.stringify(amountCents != null ? { amount: amountCents / 100 } : {}), idempotencyKey: idempotencyKey ?? `refund-${externalId}-${amountCents ?? "full"}`,
    }).catch((e: unknown) => {
      if (e instanceof GatewayCallError && e.outcome === "not_executed" && e.httpStatus != null) throw new GatewayCallError("unknown", e.code, e.httpStatus);
      throw e;
    });
    // 2xx sem estorno identificável: o pedido chegou e pode ter sido executado — nunca "falhou"
    const parsed = r ? parseRefund(r) : null;
    if (!parsed) throw new GatewayCallError("unknown", "invalid_response");
    return { externalId, refundedCents: parsed.amountCents, status: amountCents != null ? "partially_refunded" : "refunded",
      providerRefundId: parsed.providerRefundId, providerStatus: parsed.status, raw: safeRefundRaw(r as MpRefund & Record<string, unknown>) };
  }

  /** Estornos do pagamento (GET /v1/payments/{id}/refunds) — só consulta, para a conciliação. */
  async listRefunds(externalId: string): Promise<ProviderRefund[]> {
    if (!MP_PAYMENT_ID.test(externalId)) throw new GatewayCallError("not_executed", "invalid_payment_id");
    const list = await this.call<unknown>(`/v1/payments/${externalId}/refunds`, { method: "GET" });
    if (!Array.isArray(list)) throw new GatewayCallError("unknown", "invalid_response");
    // R-38: um item ilegível (sem id/valor) é um estorno que NÃO sabemos quanto devolveu — descartá-lo tornaria a lista
    // incompleta e o teto/conciliação calculariam a menos. Lista incompleta ⇒ consulta inconclusiva (nada é decidido).
    const parsed = list.map((x) => parseRefund(x as MpRefund));
    if (parsed.some((x) => x == null)) throw new GatewayCallError("unknown", "incomplete_list");
    return parsed as ProviderRefund[];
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
