/**
 * Porta de IDENTIDADE externa para a conta do cliente ("Entrar com o Google"; a Apple fica planejada). Adapters em
 * src/integrations/identity/<provedor>/. O adapter devolve uma identidade CONFERIDA (e-mail comprovado pelo provedor,
 * nonce igual ao pedido) ou um código de erro — nunca inventa dado. Ver docs/05-seguranca/LOGIN_GOOGLE.md.
 */
export type ExchangeInput = { code: string; codeVerifier: string; redirectUri: string; nonce: string };
export type OAuthIdentity = { email: string; emailVerified: boolean; name: string | null; nonce: string };
export type ExchangeResult =
  | { ok: true; identity: OAuthIdentity }
  | { ok: false; error: "provider_unavailable" | "invalid_grant" | "invalid_token" | "email_unverified" };

export interface IdentityProvider {
  id: string;
  /** true = adapter de TESTE (identidade fictícia); recusado em produção */
  isFixture: boolean;
  /** credenciais presentes — sem isso o botão não aparece e nada é chamado */
  isConfigured(): boolean;
  authorizationUrl(i: { state: string; nonce: string; codeChallenge: string; redirectUri: string }): string;
  /** troca o `code` direto com o provedor (back-channel) e confere o token; `signal` limita o tempo */
  exchangeCode(i: ExchangeInput, signal?: AbortSignal): Promise<ExchangeResult>;
}
