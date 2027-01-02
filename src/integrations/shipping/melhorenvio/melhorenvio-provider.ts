import type { ShippingProvider, QuoteInput, ShippingOption } from "@/modules/shipping/ports/shipping-provider";
import { env } from "@config/env";
import { shippingConfig } from "@config/shipping";
import { getSetting } from "@/modules/settings/settings.service";
import { isProductionRuntime } from "@/lib/runtime-env";
import { recordOpsSignal } from "@/modules/ops/ops-signals";

/**
 * Melhor Envio — cotação real (`POST /api/v2/me/shipment/calculate`, docs oficiais consultadas na Etapa 2).
 * Sem credenciais (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md A4) `isConfigured()` é false e o serviço nem chama: cai no fallback.
 * Nunca inventa preço/prazo: usa só o que a API devolve; erro, timeout ou resposta inválida → [].
 */
type ApiService = { id?: number; name?: string; company?: { name?: string }; price?: string | number; custom_price?: string | number; delivery_time?: number; custom_delivery_time?: number; error?: string };

/** E-mail aceito no cabeçalho: endereço simples, sem espaço, parêntese, aspas nem quebra de linha (nada de injeção de cabeçalho). */
const HEADER_EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
/** Endereço dentro de `Nome <email>` (formato do EMAIL_FROM) ou o próprio e-mail. */
function bareEmail(v: string | null | undefined) {
  const s = String(v ?? "").trim();
  const m = /<([^<>]+)>\s*$/.exec(s);
  const e = (m ? m[1] : s).trim();
  return e.length <= 254 && HEADER_EMAIL.test(e) ? e : null;
}

/** Por que não veio preço (a consulta do pedido diz a verdade na tela; o checkout continua recebendo só a lista vazia). */
export type QuoteFailure = "not_connected" | "refused" | "no_response" | "no_service";

export class MelhorEnvioProvider implements ShippingProvider {
  id = "melhorenvio";
  constructor(private readonly token?: string, private readonly sandbox = env.ME_SANDBOX, private readonly fetchImpl: typeof fetch = fetch,
    private readonly emailFrom: string = env.EMAIL_FROM) {}
  private baseUrl() { return this.sandbox ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br"; }
  /** Sandbox em produção é recusado: um token de sandbox colado por engano nunca cobra o preço do sandbox de cliente real. */
  private sandboxInProduction() { return this.sandbox && isProductionRuntime(); }
  isConfigured() { return !this.sandboxInProduction() && !!(this.token ?? env.ME_CLIENT_SECRET); }
  /**
   * User-Agent EXIGIDO pela documentação oficial: nome da aplicação + e-mail de contato técnico ("Aplicação (email)").
   * Preferido: o e-mail de contato da loja (Painel → Empresa, `store.email`); sem ele, o remetente do e-mail transacional
   * (`EMAIL_FROM`). Nunca inventa e-mail: sem nenhum válido, vai só o nome.
   */
  private async userAgent() {
    const email = bareEmail(await getSetting<string>("store.email", "")) ?? bareEmail(this.emailFrom);
    return email ? `Infinity Technology (${email})` : "Infinity Technology";
  }

  async quote(input: QuoteInput): Promise<ShippingOption[]> {
    const r = await this.quoteDetailed(input);
    return r.ok ? r.options : [];
  }

  async quoteDetailed(input: QuoteInput): Promise<{ ok: true; options: ShippingOption[] } | { ok: false; reason: QuoteFailure }> {
    const no = (reason: QuoteFailure) => ({ ok: false as const, reason });
    const token = this.token ?? env.ME_CLIENT_SECRET;
    if (!token || this.sandboxInProduction()) return no("not_connected");
    const userAgent = await this.userAgent().catch(() => "Infinity Technology");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), shippingConfig.quoteTimeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl()}/api/v2/me/shipment/calculate`, {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}`, "User-Agent": userAgent },
        body: JSON.stringify({
          from: { postal_code: input.originZip }, to: { postal_code: input.destinationZip },
          products: input.packages.map((p, i) => ({ id: String(i), width: p.widthMm / 10, height: p.heightMm / 10, length: p.lengthMm / 10, weight: p.weightGrams / 1000, insurance_value: p.unitPriceCents / 100, quantity: p.quantity })),
        }),
      });
      if (!res.ok) {
        // token vencido ou apagado (401/403): antes caía em silêncio para a tabela/retirada — agora vira o alerta de operação (R-23, §9).
        // Provedor fora (5xx) não é token: segue só o fallback. O sinal nunca lança e grava no máximo 1 linha a cada 5 min.
        // `void` (revisão do #163, M-1): a cotação do checkout nunca espera a gravação do sinal
        if (res.status === 401 || res.status === 403) { void recordOpsSignal("shipping_auth_failed", { key: "melhorenvio", status: res.status }); return no("refused"); }
        return no(res.status === 422 ? "no_service" : "no_response");
      }
      const data = (await res.json()) as ApiService[];
      if (!Array.isArray(data)) return no("no_response");
      // preço vazio ou que não é número descarta a opção (nunca vira R$ 0,00); "0" de verdade segue aceito
      const priced = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v));
      const options = data.filter((s) => !s.error && priced(s.custom_price ?? s.price)).map((s) => {
        const price = Number(s.custom_price ?? s.price);
        const eta = s.custom_delivery_time ?? s.delivery_time ?? null;
        return {
          providerId: this.id, serviceCode: String(s.id ?? s.name ?? "service"),
          displayName: [s.company?.name, s.name].filter(Boolean).join(" ") || "Envio",
          priceCents: Math.round(price * 100), priceStatus: "quoted", etaDays: typeof eta === "number" ? eta : null, estimated: false,
        } satisfies ShippingOption;
      }).filter((o) => Number.isFinite(o.priceCents) && o.priceCents >= 0);
      return options.length ? { ok: true as const, options } : no("no_service");
    } catch { return no("no_response"); } finally { clearTimeout(timer); }
  }
}
