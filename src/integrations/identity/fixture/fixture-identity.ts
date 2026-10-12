/**
 * Adapter de TESTE para "Entrar com o Google" (`GOOGLE_OAUTH_MODE=fixture`): sem Google. A "autorização" volta direto para
 * o retorno da loja com um `code` que leva o nonce; a troca devolve uma identidade FICTÍCIA (`@exemplo.com`). Só para E2E e
 * capturas — recusado em produção (o serviço não o usa com `isProductionRuntime`) e acusado pela prontidão.
 */
import type { ExchangeInput, ExchangeResult, IdentityProvider } from "@/modules/customers/ports/identity-provider";

export const FIXTURE_GOOGLE_IDENTITY = { email: "cliente.google@exemplo.com", name: "Cliente Google (teste)" };

export class FixtureIdentityProvider implements IdentityProvider {
  id = "fixture";
  isFixture = true;
  isConfigured() { return true; }
  authorizationUrl(i: { state: string; nonce: string; codeChallenge: string; redirectUri: string }) {
    const u = new URL(i.redirectUri);
    u.searchParams.set("code", `fx.${Buffer.from(i.nonce).toString("base64url")}`);
    u.searchParams.set("state", i.state);
    return u.toString();
  }
  async exchangeCode(i: ExchangeInput): Promise<ExchangeResult> {
    const [tag, enc] = i.code.split(".");
    if (tag !== "fx" || !enc || Buffer.from(enc, "base64url").toString("utf8") !== i.nonce) return { ok: false, error: "invalid_grant" };
    return { ok: true, identity: { ...FIXTURE_GOOGLE_IDENTITY, emailVerified: true, nonce: i.nonce } };
  }
}
