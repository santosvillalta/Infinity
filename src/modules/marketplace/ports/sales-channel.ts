/**
 * Porta de canal de venda — SOMENTE LEITURA nesta fase (Etapa 20).
 * Não existe método de escrita aqui: publicar/editar/pausar anúncio, alterar preço ou estoque
 * no marketplace não é possível pela interface. Sincronização futura exigirá nova porta + confirmação.
 */
export type ChannelAccount = { id: string; nickname: string | null; siteId: string | null; email: string | null };
export type ExternalListing = {
  externalId: string; title: string; sku: string | null; priceCents: number | null; promoPriceCents: number | null;
  /** Quantidade anunciada no canal: dado EXTERNO, nunca estoque físico. */
  availableQuantity: number | null; status: string | null; permalink: string | null; raw?: unknown;
};
export type ExternalOrderItem = { externalItemId: string; sku: string | null; title: string; quantity: number; unitPriceCents: number; feeCents: number; shippingCents: number };
export type ExternalOrder = { externalOrderId: string; /** nº do pacote, quando o pedido faz parte de um (R-163) */ packId?: string | null; orderedAt: Date; status: string | null; items: ExternalOrderItem[]; raw?: unknown };
export type Page<T> = { items: T[]; total: number | null; nextOffset: number | null };

export interface SalesChannelReader {
  id: string;
  isConfigured(): boolean;
  getAccount(): Promise<ChannelAccount>;
  listListings(offset?: number, limit?: number): Promise<Page<ExternalListing>>;
  listOrders(since: Date, offset?: number, limit?: number): Promise<Page<ExternalOrder>>;
}

/** Erros normalizados: a interface administrativa mostra o estado sem vazar detalhe do provedor. */
/** `reconnect_required` (R-158): o canal recusou a renovação de vez (`invalid_grant`) — só "Conectar de novo" resolve. */
/** `not_found` (r228 M-1): o recurso não existe (404) — problema DAQUELE recurso, nunca do canal inteiro. */
export type ChannelErrorKind = "not_configured" | "unauthorized" | "token_expired" | "reconnect_required" | "rate_limited" | "timeout" | "unavailable" | "invalid_response" | "not_found";
export class ChannelError extends Error {
  constructor(public readonly kind: ChannelErrorKind, message: string, public readonly retryAfterSeconds?: number) { super(message); this.name = "ChannelError"; }
}
