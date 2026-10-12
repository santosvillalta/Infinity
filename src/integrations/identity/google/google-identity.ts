/**
 * Adapter do Google (OpenID Connect) para "Entrar com o Google" na conta do cliente. Troca o `code` DIRETO com o Google
 * (back-channel, com o segredo do cliente e o verificador do PKCE) e confere o `id_token` dessa resposta
 * (`verifyGoogleIdToken`). Nada é guardado: nem tokens, nem o identificador da conta do Google. Nenhum dado do Google vai
 * para log. Ver docs/05-seguranca/LOGIN_GOOGLE.md.
 */
import type { ExchangeInput, ExchangeResult, IdentityProvider } from "@/modules/customers/ports/identity-provider";
import { buildGoogleAuthorizationUrl, GOOGLE_TOKEN_URL, verifyGoogleIdToken } from "@/modules/customers/google-oauth";

export class GoogleIdentityProvider implements IdentityProvider {
  id = "google";
  isFixture = false;
  constructor(private readonly clientId: string | undefined, private readonly clientSecret: string | undefined, private readonly fetchFn: typeof fetch = fetch) {}

  isConfigured() { return !!this.clientId && !!this.clientSecret; }

  authorizationUrl(i: { state: string; nonce: string; codeChallenge: string; redirectUri: string }) {
    return buildGoogleAuthorizationUrl({ clientId: this.clientId!, ...i });
  }

  async exchangeCode(i: ExchangeInput, signal?: AbortSignal): Promise<ExchangeResult> {
    if (!this.isConfigured()) return { ok: false, error: "provider_unavailable" };
    let res: Response;
    try {
      res = await this.fetchFn(GOOGLE_TOKEN_URL, { method: "POST", signal, redirect: "error",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({ grant_type: "authorization_code", code: i.code, code_verifier: i.codeVerifier, redirect_uri: i.redirectUri,
          client_id: this.clientId!, client_secret: this.clientSecret! }).toString() });
    } catch { return { ok: false, error: "provider_unavailable" }; }   // rede, tempo-limite: tentar de novo
    if (res.status >= 500) return { ok: false, error: "provider_unavailable" };
    if (!res.ok) return { ok: false, error: "invalid_grant" };          // code usado, vencido ou de outro cliente
    let body: { id_token?: unknown };
    try { body = (await res.json()) as { id_token?: unknown }; } catch { return { ok: false, error: "provider_unavailable" }; }
    if (typeof body.id_token !== "string") return { ok: false, error: "invalid_token" };
    const v = verifyGoogleIdToken(body.id_token, { clientId: this.clientId!, nonce: i.nonce });
    if (!v.ok) return { ok: false, error: v.error };
    return { ok: true, identity: { email: v.email, emailVerified: true, name: v.name, nonce: i.nonce } };
  }
}
