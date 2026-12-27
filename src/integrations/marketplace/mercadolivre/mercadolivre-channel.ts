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
import { mapBulk, mapOrder } from "./mercadolivre-mappers";
import type { BulkResult, ExternalOrderFull, ListingMirrorReader, ScanCursor } from "@/modules/marketplace/ports/listing-mirror";

const BULK_MAX = 20;          // tamanho do lote em /items/bulk (máximo não publicado — §5.4: começar com 20)
const OFFSET_MAX = 1000;      // acima disto, só scan (§4.5)
const validIds = (v: unknown) => (Array.isArray(v) ? v.filter((i): i is string => typeof i === "string" && /^[A-Z]{3}\d{1,15}$/.test(i)) : []);

/** @deprecated nome antigo — use `ChannelTokens` da porta */
export type MlTokens = ChannelTokens;
export type TokenStore = ChannelTokenStore;

type ItemsSearch = { results?: string[]; paging?: { total?: number; offset?: number; limit?: number } };
type MlOrder = { id?: number | string; pack_id?: number | string | null; date_created?: string; status?: string;
  order_items?: { item?: { id?: string; title?: string; seller_sku?: string | null; seller_custom_field?: string | null }; quantity?: number; unit_price?: number; sale_fee?: number }[];
  payments?: { shipping_cost?: number }[]; shipping?: { cost?: number } };

const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) : 0);

export class MercadoLivreChannel implements SalesChannelReader, ListingMirrorReader {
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

  /**
   * Anúncios (leitura antiga do botão "Atualizar anúncios"): ids paginados e detalhes por `/items/bulk` (R-171: o `/items?ids=` está em
   * descontinuação); SKU = atributo `SELLER_SKU` com reserva em `seller_custom_field`.
   */
  async listListings(offset = 0, limit = 50): Promise<Page<ExternalListing>> {
    const { ids, total, next } = await this.listListingIds({ mode: "offset", offset }, Math.min(limit, 100));
    if (ids.length === 0) return { items: [], total, nextOffset: null };
    const items: ExternalListing[] = [];
    for (let i = 0; i < ids.length; i += BULK_MAX) {
      const r = await this.getListings(ids.slice(i, i + BULK_MAX));
      for (const l of r.ok) items.push({ externalId: l.externalId, title: l.title, sku: l.sellerSku ?? l.sellerCustomField, priceCents: l.priceCents,
        promoPriceCents: l.promoPriceCents, availableQuantity: l.availableQuantity, status: l.status, permalink: l.permalink });
    }
    return { items, total, nextOffset: next && next.mode === "offset" ? next.offset : null };
  }

  // ------------------------------------------------------------------------------------------- espelho (E1-b, porta ListingMirrorReader)
  /** Ids dos anúncios: `offset`/`limit` (máx. 100) até 1.000; depois `search_type=scan` com `scroll_id` (§4.5). */
  async listListingIds(cursor: ScanCursor, limit = 100): Promise<{ ids: string[]; next: ScanCursor | null; total: number | null }> {
    const accountId = await this.accountId();
    const lim = Math.max(1, Math.min(limit, 100));
    if (cursor.mode === "offset" && cursor.offset + lim <= OFFSET_MAX) {
      const r = (await this.get(`/users/${accountId}/items/search?offset=${cursor.offset}&limit=${lim}`)) as ItemsSearch;
      const ids = validIds(r.results); const total = typeof r.paging?.total === "number" ? r.paging.total : null;
      const end = cursor.offset + lim;
      const next: ScanCursor | null = ids.length < lim || (total != null && end >= total) ? null : end >= OFFSET_MAX ? { mode: "scan", scrollId: null } : { mode: "offset", offset: end };
      return { ids, next, total };
    }
    const scrollId = cursor.mode === "scan" ? cursor.scrollId : null;
    const q = `search_type=scan&limit=${lim}${scrollId ? `&scroll_id=${encodeURIComponent(scrollId)}` : ""}`;
    const r = (await this.get(`/users/${accountId}/items/search?${q}`)) as ItemsSearch & { scroll_id?: unknown };
    const ids = validIds(r.results); const nextScroll = typeof r.scroll_id === "string" && /^[A-Za-z0-9+/=_-]{1,4000}$/.test(r.scroll_id) ? r.scroll_id : null;
    return { ids, next: ids.length > 0 && nextScroll ? { mode: "scan", scrollId: nextScroll } : null, total: typeof r.paging?.total === "number" ? r.paging.total : null };
  }

  /** Detalhes por `/items/bulk` (até 20). Item com código ≠ 200 vai para `failed`, sem derrubar o lote. */
  async getListings(ids: string[]): Promise<BulkResult> {
    const ok = ids.filter((id) => /^[A-Z]{3}\d{1,15}$/.test(id)).slice(0, BULK_MAX);
    if (ok.length === 0) return { ok: [], failed: [] };
    return mapBulk(await this.get(`/items/bulk?ids=${ok.join(",")}`), ok);
  }

  async getOrder(externalOrderId: string): Promise<ExternalOrderFull> {
    if (!/^\d{1,20}$/.test(externalOrderId)) throw new ChannelError("invalid_response", "Número de pedido inválido.");
    const o = mapOrder(await this.get(`/orders/${externalOrderId}`));
    if (!o) throw new ChannelError("invalid_response", "Resposta inválida do Mercado Livre.");
    return o;
  }

  /** Pedidos por DATA DE ATUALIZAÇÃO (vê pagamento e cancelamento posteriores; a busca do vendedor ainda esconde os cancelados — §4.4). */
  async searchOrders(q: { updatedFrom: Date; offset: number }): Promise<{ items: ExternalOrderFull[]; nextOffset: number | null; total: number | null }> {
    const accountId = await this.accountId();
    const limit = 50;
    const data = (await this.get(`/orders/search?seller=${accountId}&order.date_last_updated.from=${encodeURIComponent(q.updatedFrom.toISOString())}&sort=date_asc&offset=${q.offset}&limit=${limit}`)) as { results?: unknown; paging?: { total?: number } };
    const results = Array.isArray(data.results) ? data.results : [];
    const items = results.map(mapOrder).filter((o): o is ExternalOrderFull => !!o);
    const total = typeof data.paging?.total === "number" ? data.paging.total : null;
    const nextOffset = results.length === limit && (total == null || q.offset + limit < total) ? q.offset + limit : null;
    return { items, nextOffset, total };
  }

  /** Avisos que falharam (`GET /missed_feeds?app_id=`, guardados 2 dias — §4.3). Só devolve a lista crua: quem chama valida tudo. */
  async getMissedNotifications(): Promise<unknown[]> {
    if (!this.clientId || !/^\d{1,20}$/.test(this.clientId)) return [];
    const r = (await this.get(`/missed_feeds?app_id=${this.clientId}`)) as { messages?: unknown; results?: unknown };
    const list = Array.isArray(r.messages) ? r.messages : Array.isArray(r.results) ? r.results : Array.isArray(r) ? (r as unknown[]) : [];
    return list.slice(0, 500);
  }

  /** Renova se estiver para vencer (job de manutenção da conexão — evita os "4 meses sem chamada" do §4.2). */
  async refreshIfNeeded(): Promise<void> { await this.tokens(); }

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
        externalOrderId: String(o.id), packId: o.pack_id == null ? null : String(o.pack_id), orderedAt: new Date(o.date_created!), status: o.status ?? null,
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
