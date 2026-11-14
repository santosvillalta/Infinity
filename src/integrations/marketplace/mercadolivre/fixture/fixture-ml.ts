/**
 * Mercado Livre — adapter de TESTE (`ML_CHANNEL_MODE=fixture`): conta, anúncios e pedidos FICTÍCIOS para E2E e capturas do painel.
 * Nunca integração real: nenhuma rede. Recusado em produção (o módulo só o constrói fora de `isProductionRuntime`; a prontidão
 * `TEST_ADAPTERS` acusa). O "Permitir" do ML é simulado: a URL de autorização volta direto ao callback com um `code` que carrega o
 * `code_challenge` — a troca confere o `code_verifier` (PKCE S256) de verdade, então o fluxo do módulo é o mesmo do real.
 * Dados: nenhum dado real (anúncios de exemplo, comprador sem nome).
 */
import { createHash } from "node:crypto";
import { ChannelError, type ChannelAccount, type ExternalListing, type ExternalOrder, type Page, type SalesChannelReader } from "@/modules/marketplace/ports/sales-channel";
import type { ChannelAuth, ChannelTokens, ExternalAccountInfo } from "@/modules/marketplace/ports/channel-auth";
import type { BulkResult, ExternalListingFull, ExternalOrderFull, ListingMirrorReader, ScanCursor } from "@/modules/marketplace/ports/listing-mirror";

export const FIXTURE_ML_ACCOUNT: ExternalAccountInfo = { id: "900000001", nickname: "LOJA-TESTE-INFINITY", siteId: "MLB", isTestUser: false };
const CODE_PREFIX = "FIXTURE-CODE-";

export class FixtureMercadoLivreAuth implements ChannelAuth {
  constructor(private readonly account: ExternalAccountInfo = FIXTURE_ML_ACCOUNT) {}
  isConfigured() { return true; }
  buildAuthorizeUrl(i: { state: string; codeChallenge: string; redirectUri: string }): string {
    const u = new URL(i.redirectUri);
    u.search = new URLSearchParams({ code: `${CODE_PREFIX}${i.codeChallenge}`, state: i.state }).toString();
    return u.toString();
  }
  async exchangeCode(i: { code: string; codeVerifier: string }): Promise<ChannelTokens> {
    if (!i.code.startsWith(CODE_PREFIX)) throw new ChannelError("reconnect_required", "O Mercado Livre não aceitou a autorização: conecte a conta de novo.");
    const challenge = createHash("sha256").update(i.codeVerifier).digest("base64url");
    if (i.code.slice(CODE_PREFIX.length) !== challenge) throw new ChannelError("reconnect_required", "O Mercado Livre não aceitou a autorização: conecte a conta de novo.");
    return this.issue();
  }
  async refresh(): Promise<ChannelTokens> { return this.issue(); }
  async whoAmI(): Promise<ExternalAccountInfo> { return { ...this.account }; }
  private issue(): ChannelTokens {
    const n = createHash("sha256").update(String(Math.random())).digest("hex").slice(0, 16);
    return { accessToken: `FIXTURE-ACCESS-${n}`, refreshToken: `FIXTURE-REFRESH-${n}`, expiresAt: new Date(Date.now() + 6 * 3600_000).toISOString(), userId: this.account.id };
  }
}

const L = (externalId: string, title: string, sku: string | null, priceCents: number, qty: number, status = "active"): ExternalListing =>
  ({ externalId, title, sku, priceCents, promoPriceCents: null, availableQuantity: qty, status, permalink: null });

/** Espelho de TESTE (E1-b): anúncios e vendas FICTÍCIOS para E2E e capturas — nenhum dado real, comprador só com apelido inventado. */
export class FixtureMercadoLivreMirror implements ListingMirrorReader {
  private static readonly listings: ExternalListingFull[] = [
    { externalId: "MLB9000000001", title: "Exemplo — 100 un Pixel P3.9 Outdoor", status: "active", subStatus: [], permalink: null, listingType: "gold_special", logisticType: "cross_docking",
      isFulfillment: false, userProductId: null, familyId: null, priceCents: 4975, promoPriceCents: 4826, availableQuantity: 65, sellerSku: "PIX-P39-OUT", sellerCustomField: null, variations: [] },
    { externalId: "MLB9000000002", title: "Exemplo — Receiving Card (2 modelos)", status: "active", subStatus: [], permalink: null, listingType: "gold_pro", logisticType: "fulfillment",
      isFulfillment: true, userProductId: null, familyId: null, priceCents: 19750, promoPriceCents: null, availableQuantity: 12, sellerSku: null, sellerCustomField: null,
      variations: [
        { externalVariationId: "1001", userProductId: "MLBU900001", sellerSku: "RCV-DH7508", sellerCustomField: null, attributesLabel: "DH7508", priceCents: 19750, availableQuantity: 12 },
        { externalVariationId: "1002", userProductId: "MLBU900002", sellerSku: "SEM-PRODUTO-TESTE", sellerCustomField: null, attributesLabel: "DH7512", priceCents: 19750, availableQuantity: 0 },
      ] },
    { externalId: "MLB9000000003", title: "Exemplo — Pixel P2.9 (código divergente)", status: "paused", subStatus: ["out_of_stock"], permalink: null, listingType: "gold_special", logisticType: "self_service",
      isFulfillment: false, userProductId: null, familyId: null, priceCents: 3990, promoPriceCents: null, availableQuantity: 0, sellerSku: "P2.9", sellerCustomField: "P3.9", variations: [] },
  ];
  private static order(id: string, status: string, hoursAgo: number, items: { item: string; variation?: string; sku: string | null; title: string; qty: number; cents: number; fee: number }[], pack: string | null = null): ExternalOrderFull {
    const at = new Date(Date.now() - hoursAgo * 3600_000);
    return { externalOrderId: id, packId: pack, status, statusDetail: null, tags: status === "paid" ? ["paid"] : [], orderedAt: at, closedAt: status === "paid" ? at : null, updatedAt: new Date(at.getTime() + 60_000),
      shippingId: "4000000001", buyer: { id: "777000111", nickname: "COMPRADOR.TESTE" },
      items: items.map((i) => ({ externalItemId: i.item, externalVariationId: i.variation ?? null, sellerSku: i.sku, title: i.title, quantity: i.qty, unitPriceCents: i.cents, saleFeeCents: i.fee })) };
  }
  private static readonly orders: ExternalOrderFull[] = [
    FixtureMercadoLivreMirror.order("2000000000000001", "paid", 3, [{ item: "MLB9000000001", sku: "PIX-P39-OUT", title: "Exemplo — 100 un Pixel P3.9 Outdoor", qty: 1, cents: 4975, fee: 796 }]),
    FixtureMercadoLivreMirror.order("2000000000000002", "paid", 26, [{ item: "MLB9000000002", variation: "1001", sku: "RCV-DH7508", title: "Exemplo — Receiving Card (2 modelos)", qty: 1, cents: 19750, fee: 3160 }], "3000000000000001"),
    FixtureMercadoLivreMirror.order("2000000000000003", "paid", 26, [{ item: "MLB9000000002", variation: "1002", sku: "SEM-PRODUTO-TESTE", title: "Exemplo — Receiving Card (2 modelos)", qty: 1, cents: 19750, fee: 3160 }], "3000000000000001"),
    FixtureMercadoLivreMirror.order("2000000000000004", "cancelled", 50, [{ item: "MLB9000000003", sku: null, title: "Exemplo — Pixel P2.9 (código divergente)", qty: 2, cents: 3990, fee: 640 }]),
  ];
  async listListingIds(): Promise<{ ids: string[]; next: ScanCursor | null; total: number | null }> {
    return { ids: FixtureMercadoLivreMirror.listings.map((l) => l.externalId), next: null, total: FixtureMercadoLivreMirror.listings.length };
  }
  async getListings(ids: string[]): Promise<BulkResult> { return { ok: FixtureMercadoLivreMirror.listings.filter((l) => ids.includes(l.externalId)), failed: [] }; }
  async getOrder(id: string): Promise<ExternalOrderFull> {
    const o = FixtureMercadoLivreMirror.orders.find((x) => x.externalOrderId === id);
    if (!o) throw new ChannelError("invalid_response", "Pedido de teste inexistente.");
    return o;
  }
  async searchOrders(): Promise<{ items: ExternalOrderFull[]; nextOffset: number | null; total: number | null }> {
    // como o ML: a busca do vendedor NÃO devolve o cancelado (ele aparece só pela releitura)
    const items = FixtureMercadoLivreMirror.orders.filter((o) => o.status !== "cancelled");
    return { items, nextOffset: null, total: items.length };
  }
}

/** Leitor de TESTE: poucos anúncios e pedidos fictícios, sem rede. */
export class FixtureMercadoLivreReader implements SalesChannelReader {
  id = "mercado_livre";
  isConfigured() { return true; }
  async getAccount(): Promise<ChannelAccount> { return { id: FIXTURE_ML_ACCOUNT.id, nickname: FIXTURE_ML_ACCOUNT.nickname, siteId: FIXTURE_ML_ACCOUNT.siteId, email: null }; }
  async listListings(): Promise<Page<ExternalListing>> {
    return { items: [L("MLB9000000001", "Exemplo — 100 un Pixel P3.9", "EXEMPLO-PIXEL", 4975, 65), L("MLB9000000002", "Exemplo — Receiving Card", null, 19750, 3, "paused")], total: 2, nextOffset: null };
  }
  async listOrders(): Promise<Page<ExternalOrder>> { return { items: [], total: 0, nextOffset: null }; }
}
