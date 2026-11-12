/**
 * Mercado Livre — OAuth 2.0 (authorization code + PKCE S256), MERCADO_LIVRE_INTEGRACAO.md §4.2 e §5.1.
 * Endpoints oficiais: `https://auth.mercadolivre.com.br/authorization` (o dono clica "Permitir"), `POST /oauth/token`
 * (`authorization_code` e `refresh_token`), `GET /users/me`. O `client_secret` só existe aqui, no servidor.
 * O ML NÃO confere o `state`: quem confere é o módulo (`ml-oauth.service.ts`).
 */
import { env } from "@config/env";
import { ChannelError } from "@/modules/marketplace/ports/sales-channel";
import type { ChannelAuth, ChannelTokens, ExternalAccountInfo, RateGate } from "@/modules/marketplace/ports/channel-auth";
import { ML_AUTH, MlHttp } from "./mercadolivre-http";

const DEFAULT_TTL_S = 21600;   // 6 h (§4.2)

export function tokensFromResponse(json: Record<string, unknown>, previous?: ChannelTokens | null): ChannelTokens {
  const access = json.access_token;
  if (typeof access !== "string" || access.length < 10 || access.length > 4096) throw new ChannelError("invalid_response", "Resposta inválida do Mercado Livre.");
  const refresh = typeof json.refresh_token === "string" && json.refresh_token.length <= 4096 ? json.refresh_token : null;
  const ttl = typeof json.expires_in === "number" && json.expires_in > 0 && json.expires_in <= 86_400 * 7 ? json.expires_in : DEFAULT_TTL_S;
  const uid = typeof json.user_id === "number" || (typeof json.user_id === "string" && /^\d{1,20}$/.test(json.user_id)) ? String(json.user_id) : previous?.userId ?? null;
  return { accessToken: access, refreshToken: refresh ?? previous?.refreshToken ?? null, expiresAt: new Date(Date.now() + ttl * 1000).toISOString(), userId: uid };
}

export class MercadoLivreAuth implements ChannelAuth {
  private readonly http: MlHttp;
  constructor(
    private readonly clientId = env.ML_CLIENT_ID,
    private readonly clientSecret = env.ML_CLIENT_SECRET,
    fetchImpl: typeof fetch = fetch,
    rate: RateGate | null = null,
  ) { this.http = new MlHttp(fetchImpl, rate); }

  isConfigured() { return !!(this.clientId && this.clientSecret); }

  private need() { if (!this.isConfigured()) throw new ChannelError("not_configured", "Mercado Livre não configurado."); }

  buildAuthorizeUrl(i: { state: string; codeChallenge: string; redirectUri: string }): string {
    this.need();
    const u = new URL(ML_AUTH);
    u.search = new URLSearchParams({ response_type: "code", client_id: this.clientId!, redirect_uri: i.redirectUri, state: i.state,
      code_challenge: i.codeChallenge, code_challenge_method: "S256" }).toString();
    return u.toString();
  }

  async exchangeCode(i: { code: string; codeVerifier: string; redirectUri: string }): Promise<ChannelTokens> {
    this.need();
    const json = await this.http.oauthToken({ grant_type: "authorization_code", client_id: this.clientId!, client_secret: this.clientSecret!,
      code: i.code, redirect_uri: i.redirectUri, code_verifier: i.codeVerifier });
    return tokensFromResponse(json);
  }

  async refresh(refreshToken: string): Promise<ChannelTokens> {
    this.need();
    const json = await this.http.oauthToken({ grant_type: "refresh_token", client_id: this.clientId!, client_secret: this.clientSecret!, refresh_token: refreshToken });
    return tokensFromResponse(json, { accessToken: "", refreshToken, expiresAt: null });
  }

  async whoAmI(accessToken: string): Promise<ExternalAccountInfo> {
    const me = (await this.http.get("/users/me", accessToken)) as { id?: unknown; nickname?: unknown; site_id?: unknown; tags?: unknown };
    if (!(typeof me.id === "number" || (typeof me.id === "string" && /^\d{1,20}$/.test(me.id)))) throw new ChannelError("invalid_response", "Conta sem identificador.");
    const tags = Array.isArray(me.tags) ? me.tags.filter((t): t is string => typeof t === "string") : [];
    return { id: String(me.id), nickname: typeof me.nickname === "string" ? me.nickname.slice(0, 120) : null,
      siteId: typeof me.site_id === "string" ? me.site_id.slice(0, 8) : null, isTestUser: tags.includes("test_user") };
  }
}
