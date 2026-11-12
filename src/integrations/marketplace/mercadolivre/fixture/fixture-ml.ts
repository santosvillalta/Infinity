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
