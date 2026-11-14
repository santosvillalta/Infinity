/**
 * Mercado Livre — HTTP comum (MERCADO_LIVRE_INTEGRACAO.md §6.4): tempo-limite, balde de taxa e mapa de erros num lugar só, usado pela
 * leitura (`mercadolivre-channel.ts`) e pela autorização (`mercadolivre-auth.ts`). Só GET e o POST de `/oauth/token`: nenhuma
 * escrita em anúncio, preço, estoque ou pedido existe aqui.
 * Mensagens de erro curtas e fixas: nunca o corpo da resposta, o token, a URL com parâmetros nem o segredo.
 */
import { ChannelError } from "@/modules/marketplace/ports/sales-channel";
import type { RateGate } from "@/modules/marketplace/ports/channel-auth";

export const ML_API = "https://api.mercadolibre.com";
export const ML_AUTH = "https://auth.mercadolivre.com.br/authorization";
const TIMEOUT_MS = 8000;

/** `Retry-After` em segundos (número) ou data HTTP; fora disso, 60 s. Teto 15 min (§5.4). */
export function retryAfterSeconds(v: string | null | undefined): number {
  const s = String(v ?? "").trim();
  if (/^\d{1,6}$/.test(s)) return Math.min(Number(s), 900);
  const d = Date.parse(s);
  if (Number.isFinite(d)) return Math.max(1, Math.min(Math.ceil((d - Date.now()) / 1000), 900));
  return 60;
}

export class MlHttp {
  constructor(private readonly fetchImpl: typeof fetch = fetch, private readonly rate: RateGate | null = null) {}

  /**
   * Uma chamada: consome a ficha do balde ANTES (commit antes do HTTP — B-R2), com tempo-limite. PRIVADA (r227 M-3): de fora só existem
   * `get` (leitura) e `oauthToken` (o único POST) — nenhum caminho para PUT/POST/DELETE em anúncio, preço, estoque ou pedido.
   */
  private async raw(url: string, init: { method: "GET" | "POST"; headers: Record<string, string>; body?: string }): Promise<Response> {
    if (init.method === "POST" && url !== `${ML_API}/oauth/token`) throw new ChannelError("invalid_response", "Chamada não permitida.");
    if (this.rate) await this.rate.take();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch {
      throw new ChannelError("timeout", "O Mercado Livre não respondeu a tempo.");
    } finally { clearTimeout(timer); }
  }

  /** Corpo JSON de uma resposta de LEITURA, com os erros normalizados. */
  async json(res: Response): Promise<unknown> {
    if (res.status === 401) throw new ChannelError("token_expired", "Autorização recusada pelo Mercado Livre: reconecte a conta.");
    if (res.status === 403) throw new ChannelError("unauthorized", "Sem permissão para este recurso no Mercado Livre.");
    if (res.status === 404) throw new ChannelError("not_found", "Recurso não encontrado no Mercado Livre.");
    if (res.status === 429) throw new ChannelError("rate_limited", "Limite de requisições do Mercado Livre atingido. Tente em instantes.", retryAfterSeconds(res.headers?.get?.("retry-after")));
    if (res.status >= 500) throw new ChannelError("unavailable", "Mercado Livre indisponível no momento.");
    // 206 + X-Content-Missing = resposta PARCIAL (§4.4): nunca gravar meia verdade — lido de novo depois
    if (res.status === 206) throw new ChannelError("unavailable", "O Mercado Livre devolveu uma resposta parcial; a loja lê de novo depois.");
    let data: unknown;
    try { data = await res.json(); } catch { throw new ChannelError("invalid_response", "Resposta inválida do Mercado Livre."); }
    if (!res.ok) throw new ChannelError("unavailable", "Falha na leitura do Mercado Livre.");
    if (data === null || typeof data !== "object") throw new ChannelError("invalid_response", "Resposta inválida do Mercado Livre.");
    return data;
  }

  async get(path: string, accessToken: string): Promise<unknown> {
    if (!path.startsWith("/")) throw new ChannelError("invalid_response", "Caminho inválido.");
    const res = await this.raw(`${ML_API}${path}`, { method: "GET", headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } });
    return this.json(res);
  }

  /**
   * `POST /oauth/token` (form, parâmetros NO CORPO — §4.2). 400 com `invalid_grant` ⇒ `reconnect_required` (code usado/errado, PKCE
   * errado ou refresh já gasto/revogado); `invalid_client`/`unauthorized_application` ⇒ `unauthorized` (chave do app errada ou app
   * bloqueado). O corpo de erro do ML nunca vai para a mensagem.
   */
  async oauthToken(params: Record<string, string>): Promise<Record<string, unknown>> {
    const res = await this.raw(`${ML_API}/oauth/token`, { method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(params).toString() });
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      let err = "";
      try { const b = (await res.json()) as { error?: unknown }; err = typeof b?.error === "string" ? b.error : ""; } catch { /* corpo ignorado */ }
      if (err === "invalid_grant") throw new ChannelError("reconnect_required", "O Mercado Livre não aceitou a autorização: conecte a conta de novo.");
      if (err === "invalid_client" || err === "unauthorized_application" || err === "unauthorized_client")
        throw new ChannelError("unauthorized", "O Mercado Livre recusou a chave do aplicativo (confira ML_CLIENT_ID/ML_CLIENT_SECRET no servidor).");
      throw new ChannelError("unauthorized", "O Mercado Livre recusou o pedido de autorização.");
    }
    return (await this.json(res)) as Record<string, unknown>;
  }
}
