/**
 * Adaptador REAL do Google (revisão do PR #58, MÉDIA-1) com `fetch` simulado: respostas no formato do endpoint de token do
 * Google (gravadas à mão), sem rede. Cobre cada ramo: sucesso, `id_token` inválido em cada campo, 5xx, 4xx, JSON inválido,
 * sem `id_token`, rede/abort e o corpo enviado. O que só o Google real mostra é DEPENDÊNCIA DE HOMOLOGAÇÃO
 * (docs/05-seguranca/LOGIN_GOOGLE.md §9).
 */
import { describe, expect, it } from "vitest";
import { GoogleIdentityProvider } from "../google-identity";

const CLIENT = "cliente.apps.googleusercontent.com";
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const idToken = (c: Record<string, unknown>) => `${b64({ alg: "RS256", kid: "x", typ: "JWT" })}.${b64(c)}.assinatura-nao-checada`;
const claims = (o: Record<string, unknown> = {}) => ({ iss: "https://accounts.google.com", aud: CLIENT, azp: CLIENT, sub: "1234567890",
  email: "Maria.Souza@Exemplo.com", email_verified: true, name: "Maria Souza", nonce: "n-1", iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, ...o });
const input = { code: "4/0Abc-codigo", codeVerifier: "verificador-pkce", redirectUri: "https://loja.exemplo.com/entrar/google/retorno", nonce: "n-1" };

/** `fetch` simulado: guarda a chamada e devolve a resposta pedida (ou lança). */
function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string | URL, init?: RequestInit) => { calls.push({ url: String(url), init: init ?? {} }); return respond(); }) as unknown as typeof fetch;
  return { fn, calls };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const tokenResponse = (c: Record<string, unknown>) => json(200, { access_token: "ya29.x", expires_in: 3599, scope: "openid email profile", token_type: "Bearer", id_token: idToken(c) });

describe("GoogleIdentityProvider (adaptador real, fetch simulado)", () => {
  it("sem credenciais: não configurado e nada é chamado", async () => {
    const f = fakeFetch(() => tokenResponse(claims()));
    const p = new GoogleIdentityProvider(undefined, undefined, f.fn);
    expect(p.isConfigured()).toBe(false);
    expect(await p.exchangeCode(input)).toEqual({ ok: false, error: "provider_unavailable" });
    expect(f.calls).toHaveLength(0);
  });

  it("sucesso: identidade conferida (e-mail em minúsculas, nome, nonce); o corpo leva código, verificador, retorno, cliente, segredo e grant; sem seguir redirecionamento", async () => {
    const f = fakeFetch(() => tokenResponse(claims()));
    const r = await new GoogleIdentityProvider(CLIENT, "segredo-de-teste", f.fn).exchangeCode(input);
    expect(r).toEqual({ ok: true, identity: { email: "maria.souza@exemplo.com", emailVerified: true, name: "Maria Souza", nonce: "n-1" } });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe("https://oauth2.googleapis.com/token");
    expect(f.calls[0]!.init.method).toBe("POST");
    expect(f.calls[0]!.init.redirect).toBe("error");
    expect(Object.fromEntries(new URLSearchParams(String(f.calls[0]!.init.body)))).toEqual({ grant_type: "authorization_code", code: input.code,
      code_verifier: input.codeVerifier, redirect_uri: input.redirectUri, client_id: CLIENT, client_secret: "segredo-de-teste" });
  });

  it("id_token com emissor, destinatário, prazo ou nonce errados → invalid_token; e-mail não comprovado → email_unverified", async () => {
    for (const c of [{ iss: "https://outro.exemplo.com" }, { aud: "outro-cliente" }, { exp: Math.floor(Date.now() / 1000) - 5 }, { nonce: "outro" }, { email: undefined }]) {
      const f = fakeFetch(() => tokenResponse(claims(c)));
      expect(await new GoogleIdentityProvider(CLIENT, "s", f.fn).exchangeCode(input), JSON.stringify(c)).toEqual({ ok: false, error: "invalid_token" });
    }
    const f = fakeFetch(() => tokenResponse(claims({ email_verified: false })));
    expect(await new GoogleIdentityProvider(CLIENT, "s", f.fn).exchangeCode(input)).toEqual({ ok: false, error: "email_unverified" });
  });

  it("Google fora (5xx) → provider_unavailable; código usado/vencido (400 invalid_grant) → invalid_grant", async () => {
    expect(await new GoogleIdentityProvider(CLIENT, "s", fakeFetch(() => json(503, { error: "unavailable" })).fn).exchangeCode(input)).toEqual({ ok: false, error: "provider_unavailable" });
    expect(await new GoogleIdentityProvider(CLIENT, "s", fakeFetch(() => json(400, { error: "invalid_grant", error_description: "Bad Request" })).fn).exchangeCode(input)).toEqual({ ok: false, error: "invalid_grant" });
    expect(await new GoogleIdentityProvider(CLIENT, "s", fakeFetch(() => json(401, { error: "invalid_client" })).fn).exchangeCode(input)).toEqual({ ok: false, error: "invalid_grant" });
  });

  it("resposta sem id_token → invalid_token; JSON inválido → provider_unavailable", async () => {
    expect(await new GoogleIdentityProvider(CLIENT, "s", fakeFetch(() => json(200, { access_token: "x" })).fn).exchangeCode(input)).toEqual({ ok: false, error: "invalid_token" });
    expect(await new GoogleIdentityProvider(CLIENT, "s", fakeFetch(() => new Response("<html>erro</html>", { status: 200 })).fn).exchangeCode(input)).toEqual({ ok: false, error: "provider_unavailable" });
  });

  it("rede caiu ou tempo-limite (abort) → provider_unavailable, sem lançar", async () => {
    const f = fakeFetch(() => { throw new TypeError("fetch failed"); });
    expect(await new GoogleIdentityProvider(CLIENT, "s", f.fn).exchangeCode(input)).toEqual({ ok: false, error: "provider_unavailable" });
    const ac = new AbortController(); ac.abort();
    const slow = fakeFetch(() => { throw Object.assign(new Error("This operation was aborted"), { name: "AbortError" }); });
    expect(await new GoogleIdentityProvider(CLIENT, "s", slow.fn).exchangeCode(input, ac.signal)).toEqual({ ok: false, error: "provider_unavailable" });
    expect(slow.calls[0]!.init.signal).toBe(ac.signal);                                   // o tempo-limite do serviço chega ao fetch
  });
});
