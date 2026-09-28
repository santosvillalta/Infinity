/**
 * Mercado Livre — adapter SOMENTE LEITURA (Etapa 20).
 * Endpoints oficiais usados: `POST /oauth/token` (refresh), `GET /users/me`,
 * `GET /users/{id}/items/search`, `GET /items?ids=`, `GET /orders/search`.
 * Nenhum método de escrita existe aqui: não há PUT/POST/DELETE em itens, preços, estoque ou pedidos.
 * Sem credenciais, `isConfigured()` é false e nada é chamado — a integração fica "não configurada",
 * nunca simulada como conectada.
 */
import { env } from "@config/env";
import { ChannelError, type ChannelAccount, type ExternalListing, type ExternalOrder, type Page, type SalesChannelReader } from "@/modules/marketplace/ports/sales-channel";

const API = "https://api.mercadolibre.com";
const TIMEOUT_MS = 8000;

export type MlTokens = { accessToken: string; refreshToken: string | null; expiresAt: string | null; userId?: string | null };
export type TokenStore = { load(): Promise<MlTokens | null>; save(tokens: MlTokens): Promise<void> };

type ItemsSearch = { results?: string[]; paging?: { total?: number; offset?: number; limit?: number } };
type MlItem = { id?: string; title?: string; seller_custom_field?: string | null; price?: number; original_price?: number | null; available_quantity?: number; status?: string; permalink?: string; attributes?: { id?: string; value_name?: string }[] };
type MlOrder = { id?: number | string; date_created?: string; status?: string;
  order_items?: { item?: { id?: string; title?: string; seller_sku?: string | null; seller_custom_field?: string | null }; quantity?: number; unit_price?: number; sale_fee?: number }[];
  payments?: { shipping_cost?: number }[]; shipping?: { cost?: number } };

const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) : 0);

export class MercadoLivreChannel implements SalesChannelReader {
  id = "mercado_livre";
  constructor(
    private readonly store: TokenStore,
    private readonly clientId = env.ML_CLIENT_ID,
    private readonly clientSecret = env.ML_CLIENT_SECRET,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  isConfigured() { return !!(this.clientId && this.clientSecret); }

  /** Token válido: renova pelo refresh_token quando expirado. Segredos nunca saem daqui. */
  private async accessToken(): Promise<string> {
    if (!this.isConfigured()) throw new ChannelError("not_configured", "Mercado Livre não configurado.");
    const tokens = await this.store.load();
    if (!tokens?.accessToken) throw new ChannelError("not_configured", "Conta do Mercado Livre não conectada.");
    const expired = tokens.expiresAt ? new Date(tokens.expiresAt).getTime() - 60_000 <= Date.now() : false;
    if (!expired) return tokens.accessToken;
    if (!tokens.refreshToken) throw new ChannelError("token_expired", "Token expirado e sem refresh token: reconecte a conta.");
    const body = new URLSearchParams({ grant_type: "refresh_token", client_id: this.clientId!, client_secret: this.clientSecret!, refresh_token: tokens.refreshToken });
    const res = await this.raw(`${API}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body });
    const json = (await this.json(res)) as { access_token?: string; refresh_token?: string; expires_in?: number; user_id?: number };
    if (!json.access_token) throw new ChannelError("token_expired", "Não foi possível renovar o token: reconecte a conta.");
    const renewed: MlTokens = { accessToken: json.access_token, refreshToken: json.refresh_token ?? tokens.refreshToken,
      expiresAt: new Date(Date.now() + (json.expires_in ?? 21600) * 1000).toISOString(), userId: json.user_id ? String(json.user_id) : tokens.userId ?? null };
    await this.store.save(renewed);
    return renewed.accessToken;
  }

  private async raw(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch {
      throw new ChannelError("timeout", "O Mercado Livre não respondeu a tempo.");
    } finally { clearTimeout(timer); }
  }

  private async json(res: Response): Promise<unknown> {
    if (res.status === 401) throw new ChannelError("token_expired", "Autorização recusada pelo Mercado Livre: reconecte a conta.");
    if (res.status === 403) throw new ChannelError("unauthorized", "Sem permissão para este recurso no Mercado Livre.");
    if (res.status === 429) throw new ChannelError("rate_limited", "Limite de requisições do Mercado Livre atingido. Tente em instantes.", Number(res.headers?.get?.("retry-after") ?? 60));
    if (res.status >= 500) throw new ChannelError("unavailable", "Mercado Livre indisponível no momento.");
    let data: unknown;
    try { data = await res.json(); } catch { throw new ChannelError("invalid_response", "Resposta inválida do Mercado Livre."); }
    if (!res.ok) throw new ChannelError("unavailable", "Falha na leitura do Mercado Livre.");
    if (data === null || typeof data !== "object") throw new ChannelError("invalid_response", "Resposta inválida do Mercado Livre.");
    return data;
  }

  private async get(path: string): Promise<unknown> {
    const token = await this.accessToken();
    const res = await this.raw(`${API}${path}`, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    return this.json(res);
  }

  async getAccount(): Promise<ChannelAccount> {
    const me = (await this.get("/users/me")) as { id?: number | string; nickname?: string; site_id?: string; email?: string };
    if (!me.id) throw new ChannelError("invalid_response", "Conta sem identificador.");
    return { id: String(me.id), nickname: me.nickname ?? null, siteId: me.site_id ?? null, email: me.email ?? null };
  }

  /** Anúncios: busca ids paginados e depois os detalhes em lote (`/items?ids=`). */
  async listListings(offset = 0, limit = 50): Promise<Page<ExternalListing>> {
    const account = await this.getAccount();
    const search = (await this.get(`/users/${account.id}/items/search?offset=${offset}&limit=${limit}`)) as ItemsSearch;
    const ids = Array.isArray(search.results) ? search.results.filter((i) => typeof i === "string") : [];
    const total = typeof search.paging?.total === "number" ? search.paging.total : null;
    if (ids.length === 0) return { items: [], total, nextOffset: null };
    const detalhes = (await this.get(`/items?ids=${ids.join(",")}`)) as unknown;
    const lista = Array.isArray(detalhes) ? (detalhes as { code?: number; body?: MlItem }[]) : [];
    const items: ExternalListing[] = lista.filter((d) => d?.body?.id).map((d) => {
      const b = d.body!;
      const gtin = b.attributes?.find((a) => a.id === "GTIN")?.value_name ?? null;
      void gtin; // GTIN não entra em produto automaticamente (nenhum dado é criado por inferência)
      return {
        externalId: String(b.id), title: b.title ?? "", sku: b.seller_custom_field ?? null,
        priceCents: typeof b.price === "number" ? cents(b.price) : null,
        promoPriceCents: typeof b.original_price === "number" && typeof b.price === "number" && b.original_price > b.price ? cents(b.price) : null,
        availableQuantity: typeof b.available_quantity === "number" ? b.available_quantity : null,
        status: b.status ?? null, permalink: b.permalink ?? null, raw: b,
      };
    });
    const nextOffset = total != null && offset + limit < total ? offset + limit : ids.length === limit ? offset + limit : null;
    return { items, total, nextOffset };
  }

  /** Pedidos pagos a partir de uma data. Paginação por offset/limit do `/orders/search`. */
  async listOrders(since: Date, offset = 0, limit = 50): Promise<Page<ExternalOrder>> {
    const account = await this.getAccount();
    const from = since.toISOString();
    const data = (await this.get(`/orders/search?seller=${account.id}&order.date_created.from=${from}&offset=${offset}&limit=${limit}&sort=date_asc`)) as { results?: MlOrder[]; paging?: { total?: number } };
    const results = Array.isArray(data.results) ? data.results : [];
    const total = typeof data.paging?.total === "number" ? data.paging.total : null;
    const items: ExternalOrder[] = results.filter((o) => o?.id && o.date_created).map((o) => {
      const shippingCents = cents(o.shipping?.cost ?? o.payments?.[0]?.shipping_cost ?? 0);
      const linhas = Array.isArray(o.order_items) ? o.order_items : [];
      return {
        externalOrderId: String(o.id), orderedAt: new Date(o.date_created!), status: o.status ?? null,
        items: linhas.filter((l) => l?.item?.id).map((l, idx) => ({
          externalItemId: String(l.item!.id), title: l.item!.title ?? "",
          sku: l.item!.seller_sku ?? l.item!.seller_custom_field ?? null,
          quantity: Number(l.quantity ?? 1), unitPriceCents: cents(l.unit_price), feeCents: cents(l.sale_fee),
          // frete do pedido é atribuído à primeira linha (pode ser negativo); demais ficam zeradas
          shippingCents: idx === 0 ? shippingCents : 0,
        })),
        raw: o,
      };
    });
    const nextOffset = total != null && offset + limit < total ? offset + limit : results.length === limit ? offset + limit : null;
    return { items, total, nextOffset };
  }
}
