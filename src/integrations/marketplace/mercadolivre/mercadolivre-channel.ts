/**
 * Mercado Livre — adapter SOMENTE LEITURA (Etapa 20; Etapa 1 do plano MERCADO_LIVRE_INTEGRACAO.md).
 * Endpoints oficiais usados: `POST /oauth/token` (refresh, pela porta `ChannelAuth`), `GET /users/me`,
 * `GET /users/{id}/items/search`, `GET /items?ids=`, `GET /orders/search`.
 * Nenhum método de escrita existe aqui: não há PUT/POST/DELETE em itens, preços, estoque ou pedidos.
 * Sem credenciais, `isConfigured()` é false e nada é chamado — a integração fica "não configurada",
 * nunca simulada como conectada.
 * R-158 (E1-a): a renovação do token só acontece DENTRO de `store.withRefreshLock` (trava única entre processos), relendo o token
 * sob a trava; `invalid_grant` ⇒ "Reconectar", sem laço. A conta vem do token guardado (sem `/users/me` a cada página — §5.4).
 */
import { env } from "@config/env";
import { channelsConfig } from "@config/channels";
import { ChannelError, type ChannelAccount, type ExternalListing, type ExternalOrder, type Page, type SalesChannelReader } from "@/modules/marketplace/ports/sales-channel";
import type { ChannelAuth, ChannelTokens, ChannelTokenStore, RateGate } from "@/modules/marketplace/ports/channel-auth";
import { MlHttp } from "./mercadolivre-http";
import { MercadoLivreAuth } from "./mercadolivre-auth";

/** @deprecated nome antigo — use `ChannelTokens` da porta */
export type MlTokens = ChannelTokens;
export type TokenStore = ChannelTokenStore;

type ItemsSearch = { results?: string[]; paging?: { total?: number; offset?: number; limit?: number } };
type MlItem = { id?: string; title?: string; seller_custom_field?: string | null; price?: number; original_price?: number | null; available_quantity?: number; status?: string; permalink?: string; attributes?: { id?: string; value_name?: string }[] };
type MlOrder = { id?: number | string; date_created?: string; status?: string;
  order_items?: { item?: { id?: string; title?: string; seller_sku?: string | null; seller_custom_field?: string | null }; quantity?: number; unit_price?: number; sale_fee?: number }[];
  payments?: { shipping_cost?: number }[]; shipping?: { cost?: number } };

const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) : 0);

export class MercadoLivreChannel implements SalesChannelReader {
  id = "mercado_livre";
  private readonly http: MlHttp;
  private readonly auth: ChannelAuth;
  constructor(
    private readonly store: ChannelTokenStore,
    private readonly clientId = env.ML_CLIENT_ID,
    private readonly clientSecret = env.ML_CLIENT_SECRET,
    fetchImpl: typeof fetch = fetch,
    rate: RateGate | null = null,
    auth?: ChannelAuth,
  ) {
    this.http = new MlHttp(fetchImpl, rate);
    this.auth = auth ?? new MercadoLivreAuth(clientId, clientSecret, fetchImpl, rate);
  }

  isConfigured() { return !!(this.clientId && this.clientSecret); }

  private static fresh(t: ChannelTokens | null): boolean {
    const ahead = channelsConfig.mercadoLivre.refreshAheadMinutes * 60_000;
    return !!t?.accessToken && !!t.expiresAt && new Date(t.expiresAt).getTime() - ahead > Date.now();
  }

  /**
   * Token válido. Vencendo (ou a vencer em menos de `refreshAheadMinutes`): renova SOB A TRAVA — relê dentro dela; se outro processo
   * já renovou, usa o novo e não chama o ML (R-158). O token novo é gravado antes de ser usado. Segredos nunca saem daqui.
   */
  private async tokens(): Promise<ChannelTokens> {
    if (!this.isConfigured()) throw new ChannelError("not_configured", "Mercado Livre não configurado.");
    const cached = await this.store.load();
    if (!cached?.accessToken) throw new ChannelError("not_configured", "Conta do Mercado Livre não conectada.");
    if (MercadoLivreChannel.fresh(cached)) return cached;
    return this.store.withRefreshLock(async (current, save) => {
      if (!current?.accessToken) throw new ChannelError("not_configured", "Conta do Mercado Livre não conectada.");
      if (MercadoLivreChannel.fresh(current)) return current;                       // outro processo já renovou
      if (!current.refreshToken) {
        // r227 M-2: sem refresh não há como continuar — "Reconectar" visível + alerta (nunca um "Conectado" que só falha)
        await this.store.markReconnectRequired?.("no_refresh_token");
        throw new ChannelError("reconnect_required", "Token vencido e sem renovação: conecte a conta de novo (o app do ML precisa da permissão offline_access).");
      }
      try {
        const renewed = await this.auth.refresh(current.refreshToken);
        const next = { ...renewed, userId: renewed.userId ?? current.userId ?? null };
        await save(next);
        return next;
      } catch (e) {
        if (e instanceof ChannelError && e.kind === "reconnect_required") await this.store.markReconnectRequired?.("refresh_invalid_grant");
        throw e;
      }
    });
  }

  private async get(path: string): Promise<unknown> {
    return this.http.get(path, (await this.tokens()).accessToken);
  }

  /** id da conta: o guardado com o token; só sem ele pergunta ao ML (uma vez por chamada, não por página). */
  private async accountId(): Promise<string> {
    const t = await this.tokens();
    if (t.userId && /^\d{1,20}$/.test(t.userId)) return t.userId;
    return (await this.getAccount()).id;
  }

  async getAccount(): Promise<ChannelAccount> {
    const me = (await this.get("/users/me")) as { id?: number | string; nickname?: string; site_id?: string; email?: string };
    if (!me.id) throw new ChannelError("invalid_response", "Conta sem identificador.");
    return { id: String(me.id), nickname: me.nickname ?? null, siteId: me.site_id ?? null, email: me.email ?? null };
  }

  /** Anúncios: busca ids paginados e depois os detalhes em lote (`/items?ids=`). */
  async listListings(offset = 0, limit = 50): Promise<Page<ExternalListing>> {
    const accountId = await this.accountId();
    const search = (await this.get(`/users/${accountId}/items/search?offset=${offset}&limit=${limit}`)) as ItemsSearch;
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
    const accountId = await this.accountId();
    const from = since.toISOString();
    const data = (await this.get(`/orders/search?seller=${accountId}&order.date_created.from=${from}&offset=${offset}&limit=${limit}&sort=date_asc`)) as { results?: MlOrder[]; paging?: { total?: number } };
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
