/**
 * Mercado Pago — Checkout Pro (Preferences API, fluxo "clássico" ainda suportado; a Orders API é a recomendada para novas
 * integrações — decisão registrada em docs/CHECKOUT_PRO.md §1). Endpoints e campos conferidos no SDK oficial
 * `mercadopago@3.6.1` (commit 59a1f91e, 09/09/2026): `POST/GET/PUT /checkout/preferences[/id]`, `GET /checkout/preferences/search`,
 * `GET /v1/payments/{id}`, `GET /v1/payments/search`, `GET /merchant_orders/{id}`, `GET /merchant_orders/search`, `GET /users/me`.
 *
 * Regras (as mesmas da cobrança direta): UMA requisição por chamada (sem retry; o SDK oficial repetiria 429/5xx/rede), tempo
 * máximo, falha classificada (`mercadoPagoRequest`). Na CRIAÇÃO só "a requisição nem saiu" prova que nada foi criado: qualquer
 * resposta HTTP de erro ou 2xx ilegível = DESCONHECIDO (a sessão fica `unknown` e só a descoberta resolve). O
 * `X-Idempotency-Key` é enviado, mas a idempotência de `POST /checkout/preferences` NÃO é contrato comprovado — por isso não
 * há reenvio. Nada de pagador, cartão ou documento é devolvido em `raw`.
 */
import { env } from "@config/env";
import { checkoutProConfig } from "@config/checkout-pro";
import { GatewayCallError } from "@/modules/payments/ports/payment-gateway";
import type { CheckoutProGateway, CreatePreferenceInput, Paged, PreferenceResult, ProviderAccount, ProviderCharge, ProviderMerchantOrder } from "@/modules/payments/ports/checkout-pro-gateway";
import { MP_EXTERNAL_REFERENCE, MP_PAYMENT_ID, mercadoPagoRequest, type MercadoPagoHttp } from "./mercadopago-gateway";

/** Id de preferência (em geral `<collector>-<uuid>`): só letras, dígitos e hífen vão à URL/query — formato não é contrato. */
export const MP_PREFERENCE_ID = /^[A-Za-z0-9-]{1,120}$/;

type MpPreference = { id?: string; external_reference?: string | null; init_point?: string; collector_id?: number | string; site_id?: string; live_mode?: boolean };
type MpCharge = { id?: number | string; status?: string; status_detail?: string; transaction_amount?: number; currency_id?: string; collector_id?: number | string;
  live_mode?: boolean; external_reference?: string | null; order?: { id?: number | string; type?: string } | null; payment_type_id?: string; payment_method_id?: string;
  installments?: number; fee_details?: { amount?: number }[]; transaction_details?: { net_received_amount?: number }; date_created?: string; date_approved?: string; date_last_updated?: string };
type MpMerchantOrder = { id?: number | string; preference_id?: string | null; external_reference?: string | null; collector?: { id?: number | string } | null; site_id?: string; is_test?: boolean; payments?: { id?: number | string }[] };

const str = (v: unknown) => (v === undefined || v === null || v === "" ? null : String(v));
const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
/** Data ISO do provedor; inválida/ausente = null (nunca "agora"). */
const date = (v: unknown) => { if (typeof v !== "string") return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };
/** Reais (número do gateway) → centavos EXATOS. Valor com fração de centavo ou inválido = null (nunca arredonda para "bater"). */
export function toCents(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  const c = Math.round(v * 100);
  return Math.abs(c - v * 100) < 1e-6 ? c : null;
}

export function parsePreference(p: MpPreference | null | undefined): PreferenceResult | null {
  if (!p || typeof p !== "object" || typeof p.id !== "string" || !MP_PREFERENCE_ID.test(p.id)) return null;
  return { preferenceId: p.id, externalReference: str(p.external_reference), checkoutUrl: typeof p.init_point === "string" ? p.init_point : null,
    liveMode: bool(p.live_mode), collectorId: str(p.collector_id), siteId: str(p.site_id) };
}

export function parseCharge(p: MpCharge | null | undefined): ProviderCharge | null {
  if (!p || typeof p !== "object" || p.id == null || !MP_PAYMENT_ID.test(String(p.id))) return null;
  const mo = p.order && (p.order.type == null || p.order.type === "mercadopago") && p.order.id != null && MP_PAYMENT_ID.test(String(p.order.id)) ? String(p.order.id) : null;
  const fee = Array.isArray(p.fee_details) ? p.fee_details.reduce((s, f) => s + (typeof f?.amount === "number" ? f.amount : 0), 0) : null;
  const pick = ["id", "status", "status_detail", "transaction_amount", "currency_id", "payment_method_id", "payment_type_id", "installments", "date_created", "date_approved", "date_last_updated", "live_mode", "external_reference", "collector_id"] as const;
  const raw = Object.fromEntries(pick.filter((k) => (p as Record<string, unknown>)[k] !== undefined).map((k) => [k, (p as Record<string, unknown>)[k]]));
  return { externalId: String(p.id), status: str(p.status), statusDetail: str(p.status_detail), amountCents: toCents(p.transaction_amount), currencyId: str(p.currency_id),
    collectorId: str(p.collector_id), liveMode: bool(p.live_mode), externalReference: str(p.external_reference), merchantOrderId: mo,
    paymentTypeId: str(p.payment_type_id), paymentMethodId: str(p.payment_method_id), installments: Number.isInteger(p.installments) ? p.installments! : null,
    feeCents: fee != null ? toCents(fee) : null, netCents: toCents(p.transaction_details?.net_received_amount), providerUpdatedAt: date(p.date_last_updated),
    raw: { ...raw, order: mo ? { id: mo } : undefined } };
}

export function parseMerchantOrder(m: MpMerchantOrder | null | undefined): ProviderMerchantOrder | null {
  if (!m || typeof m !== "object" || m.id == null || !MP_PAYMENT_ID.test(String(m.id))) return null;
  const pays = Array.isArray(m.payments) ? m.payments.map((x) => (x?.id != null ? String(x.id) : "")) : [];
  if (pays.some((id) => !MP_PAYMENT_ID.test(id))) return null;                  // item ilegível = lista incompleta = inutilizável
  return { id: String(m.id), preferenceId: str(m.preference_id), externalReference: str(m.external_reference), collectorId: str(m.collector?.id), siteId: str(m.site_id),
    isTest: bool(m.is_test), paymentIds: pays };
}

/** Link de pagamento aceitável: HTTPS, host da lista, sem credencial/porta. Fora disso o link nunca é entregue. */
export function isAllowedCheckoutUrl(u: string | null | undefined, hosts: readonly string[] = checkoutProConfig.checkoutHosts) {
  if (!u) return false;
  try { const x = new URL(u); return x.protocol === "https:" && hosts.includes(x.hostname) && !x.port && !x.username && !x.password; } catch { return false; }
}

const isHttpsUrl = (u: string) => { try { return new URL(u).protocol === "https:"; } catch { return false; } };

/** Corpo da preferência — só o necessário (um item com o total do pedido, e-mail do comprador). */
export function preferenceBody(i: CreatePreferenceInput) {
  return {
    items: [{ id: i.externalReference, title: i.title.slice(0, 120), quantity: 1, currency_id: checkoutProConfig.currency, unit_price: i.amountCents / 100 }],
    external_reference: i.externalReference,
    ...(i.payerEmail ? { payer: { email: i.payerEmail } } : {}),
    payment_methods: { excluded_payment_types: checkoutProConfig.excludedPaymentTypes.map((id) => ({ id })), installments: checkoutProConfig.maxInstallments },
    binary_mode: false,
    expires: true, expiration_date_from: new Date(i.termEndsAt.getTime() - checkoutProConfig.termMinutes * 60_000).toISOString(), expiration_date_to: i.termEndsAt.toISOString(),
    date_of_expiration: i.pixExpiresAt.toISOString(),
    // retorno do navegador só com HTTPS: o Mercado Pago não aceita domínio local (`localhost`) em `back_urls` e mostra erro ao
    // comprador no fim do pagamento. Sem retorno nada se perde — a página de retorno só dispara consulta; a confirmação vem da
    // consulta periódica (job `checkout-pro`) e das notificações assinadas
    ...(isHttpsUrl(i.returnUrl) ? { back_urls: { success: i.returnUrl, pending: i.returnUrl, failure: i.returnUrl }, auto_return: "approved" } : {}),
    // sem `notification_url`: as notificações vêm da configuração de Webhooks da aplicação (assinadas); ver K3
  };
}

export class MercadoPagoCheckoutPro implements CheckoutProGateway {
  id = "mercadopago";
  private readonly http: MercadoPagoHttp;
  constructor(accessToken = env.MP_ACCESS_TOKEN, fetchImpl: typeof fetch = fetch, timeoutMs: number = env.PAYMENT_GATEWAY_TIMEOUT_MS) {
    this.http = { accessToken, fetchImpl, timeoutMs };
  }
  isConfigured() { return !!this.http.accessToken; }
  private async get<T>(path: string): Promise<T> {
    const r = await mercadoPagoRequest<T>(this.http, path, { method: "GET" });
    if (r == null) throw new GatewayCallError("unknown", this.http.accessToken ? "invalid_response" : "not_configured");
    return r;
  }

  async getAccount(): Promise<ProviderAccount> {
    const u = await this.get<{ id?: number | string; site_id?: string }>("/users/me");
    const id = str(u.id);
    if (!id) throw new GatewayCallError("unknown", "invalid_response");
    return { accountId: id, siteId: str(u.site_id) };
  }

  async createPreference(input: CreatePreferenceInput): Promise<PreferenceResult> {
    if (!MP_EXTERNAL_REFERENCE.test(input.externalReference)) throw new GatewayCallError("not_executed", "invalid_reference");
    if (!this.http.accessToken) throw new GatewayCallError("not_executed", "not_configured");
    const p = await mercadoPagoRequest<MpPreference>(this.http, "/checkout/preferences", { method: "POST", body: JSON.stringify(preferenceBody(input)), idempotencyKey: input.idempotencyKey })
      .catch((e: unknown) => {
        // qualquer RESPOSTA HTTP chegou ao servidor: sem contrato que prove "nada criado" ⇒ desconhecido
        if (e instanceof GatewayCallError && e.outcome === "not_executed" && e.httpStatus != null) throw new GatewayCallError("unknown", e.code, e.httpStatus);
        throw e;
      });
    const parsed = parsePreference(p);
    if (!parsed) throw new GatewayCallError("unknown", "invalid_response");
    return parsed;
  }

  async findPreferencesByReference(externalReference: string): Promise<PreferenceResult[]> {
    if (!MP_EXTERNAL_REFERENCE.test(externalReference)) throw new GatewayCallError("not_executed", "invalid_reference");
    const out: PreferenceResult[] = [];
    const { pageSize, maxPages } = checkoutProConfig.search;
    for (let page = 0; page < maxPages; page++) {
      const q = new URLSearchParams({ external_reference: externalReference, limit: String(pageSize), offset: String(page * pageSize) });
      const r = await this.get<{ elements?: unknown; total?: number }>(`/checkout/preferences/search?${q}`);
      if (!Array.isArray(r.elements)) throw new GatewayCallError("unknown", "invalid_response");
      const parsed = (r.elements as MpPreference[]).map(parsePreference);
      if (parsed.some((x) => !x)) throw new GatewayCallError("unknown", "incomplete_list");
      out.push(...(parsed as PreferenceResult[]));
      if (r.elements.length < pageSize || (typeof r.total === "number" && out.length >= r.total)) return out.filter((p) => p.externalReference === externalReference);
    }
    throw new GatewayCallError("unknown", "too_many_results");          // lista incompleta = inconclusiva (não decide nada)
  }

  async expirePreference(preferenceId: string, at: Date): Promise<void> {
    if (!MP_PREFERENCE_ID.test(preferenceId)) throw new GatewayCallError("not_executed", "invalid_preference_id");
    await mercadoPagoRequest(this.http, `/checkout/preferences/${preferenceId}`, { method: "PUT", body: JSON.stringify({ expires: true, expiration_date_to: at.toISOString() }) });
  }

  async getCharge(externalId: string): Promise<ProviderCharge> {
    if (!MP_PAYMENT_ID.test(externalId)) throw new GatewayCallError("not_executed", "invalid_payment_id");
    const c = parseCharge(await this.get<MpCharge>(`/v1/payments/${externalId}`));
    if (!c || c.externalId !== externalId) throw new GatewayCallError("unknown", "invalid_response");
    return c;
  }

  async searchChargeIdsByReference(externalReference: string): Promise<Paged<string>> {
    if (!MP_EXTERNAL_REFERENCE.test(externalReference)) throw new GatewayCallError("not_executed", "invalid_reference");
    const ids: string[] = [];
    const { pageSize, maxPages } = checkoutProConfig.search;
    for (let page = 0; page < maxPages; page++) {
      const q = new URLSearchParams({ external_reference: externalReference, sort: "date_created", criteria: "asc", limit: String(pageSize), offset: String(page * pageSize) });
      const r = await this.get<{ results?: unknown; paging?: { total?: number } }>(`/v1/payments/search?${q}`);
      if (!Array.isArray(r.results)) throw new GatewayCallError("unknown", "invalid_response");
      for (const x of r.results as MpCharge[]) {
        if (x?.id == null || !MP_PAYMENT_ID.test(String(x.id))) throw new GatewayCallError("unknown", "incomplete_list");
        if (x.external_reference === externalReference && !ids.includes(String(x.id))) ids.push(String(x.id));
      }
      const total = r.paging?.total;
      if (r.results.length < pageSize || (typeof total === "number" && (page + 1) * pageSize >= total)) return { items: ids, complete: true };
    }
    return { items: ids, complete: false };
  }

  async searchMerchantOrdersByPreference(preferenceId: string): Promise<Paged<ProviderMerchantOrder>> {
    if (!MP_PREFERENCE_ID.test(preferenceId)) throw new GatewayCallError("not_executed", "invalid_preference_id");
    const out: ProviderMerchantOrder[] = [];
    const { pageSize, maxPages } = checkoutProConfig.search;
    for (let page = 0; page < maxPages; page++) {
      const q = new URLSearchParams({ preference_id: preferenceId, limit: String(pageSize), offset: String(page * pageSize) });
      const r = await this.get<{ elements?: unknown; total?: number }>(`/merchant_orders/search?${q}`);
      if (r.elements == null && r.total === 0) return { items: out, complete: true };
      if (!Array.isArray(r.elements)) throw new GatewayCallError("unknown", "invalid_response");
      const parsed = (r.elements as MpMerchantOrder[]).map(parseMerchantOrder);
      if (parsed.some((x) => !x)) throw new GatewayCallError("unknown", "incomplete_list");
      out.push(...(parsed as ProviderMerchantOrder[]).filter((m) => m.preferenceId === preferenceId));
      if (r.elements.length < pageSize || (typeof r.total === "number" && (page + 1) * pageSize >= r.total)) return { items: out, complete: true };
    }
    return { items: out, complete: false };
  }

  async getMerchantOrder(id: string): Promise<ProviderMerchantOrder> {
    if (!MP_PAYMENT_ID.test(id)) throw new GatewayCallError("not_executed", "invalid_merchant_order_id");
    const m = parseMerchantOrder(await this.get<MpMerchantOrder>(`/merchant_orders/${id}`));
    if (!m || m.id !== id) throw new GatewayCallError("unknown", "invalid_response");
    return m;
  }

  async cancelCharge(externalId: string): Promise<void> {
    if (!MP_PAYMENT_ID.test(externalId)) throw new GatewayCallError("not_executed", "invalid_payment_id");
    await mercadoPagoRequest(this.http, `/v1/payments/${externalId}`, { method: "PUT", body: JSON.stringify({ status: "cancelled" }) });
  }
}
