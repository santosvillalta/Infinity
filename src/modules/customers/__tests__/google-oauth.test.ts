/**
 * "Entrar com o Google" — partes PURAS do fluxo OpenID Connect (docs/05-seguranca/LOGIN_GOOGLE.md §2 e §7): URL de
 * autorização com PKCE S256, cookie do `state` assinado e com prazo, e a conferência do `id_token` recebido DIRETO do Google.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildGoogleAuthorizationUrl, decodeOAuthStateCookie, encodeOAuthStateCookie, pkceChallenge, verifyGoogleIdToken } from "../google-oauth";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const idToken = (claims: Record<string, unknown>) => `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.assinatura`;
const NOW = new Date("2026-10-11T18:00:00Z");
const base = { iss: "https://accounts.google.com", aud: "cliente.apps.googleusercontent.com", exp: NOW.getTime() / 1000 + 300, nonce: "n-123", email: "Maria@Exemplo.com", email_verified: true, name: "Maria Souza" };
const opts = { clientId: "cliente.apps.googleusercontent.com", nonce: "n-123", now: NOW };

describe("URL de autorização", () => {
  it("leva client_id, redirect_uri, code, openid email profile, state, nonce, PKCE S256 e a escolha de conta", () => {
    const u = new URL(buildGoogleAuthorizationUrl({ clientId: "cliente.apps.googleusercontent.com", redirectUri: "https://loja.exemplo.com/entrar/google/retorno", state: "s-1", nonce: "n-1", codeChallenge: "c-1" }));
    expect(`${u.origin}${u.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(u.searchParams)).toEqual({ client_id: "cliente.apps.googleusercontent.com", redirect_uri: "https://loja.exemplo.com/entrar/google/retorno",
      response_type: "code", scope: "openid email profile", state: "s-1", nonce: "n-1", code_challenge: "c-1", code_challenge_method: "S256", prompt: "select_account" });
  });
  it("PKCE S256: base64url(sha256(verificador)), sem preenchimento", () => {
    const v = "verificador-de-teste-com-tamanho-suficiente-0123456789";
    expect(pkceChallenge(v)).toBe(createHash("sha256").update(v).digest("base64url"));
    expect(pkceChallenge(v)).not.toMatch(/[=+/]/);
  });
});

describe("cookie do state (assinado, com prazo, uso único no serviço)", () => {
  const secret = "segredo-de-teste-com-32-caracteres-ou-mais!!";
  const payload = { state: "s-1", nonce: "n-1", verifier: "v-1", back: "/minha-conta", exp: NOW.getTime() + 600_000 };
  it("ida e volta", () => {
    expect(decodeOAuthStateCookie(encodeOAuthStateCookie(payload, secret), secret, NOW)).toEqual(payload);
  });
  it("adulterado, com outra chave, vencido ou malformado → null", () => {
    const v = encodeOAuthStateCookie(payload, secret);
    const [data, mac] = v.split(".");
    const forged = `${b64({ ...payload, back: "/checkout" })}.${mac}`;
    expect(decodeOAuthStateCookie(forged, secret, NOW)).toBeNull();
    expect(decodeOAuthStateCookie(`${data}.${mac}x`, secret, NOW)).toBeNull();
    expect(decodeOAuthStateCookie(v, "outra-chave-de-teste-com-32-caracteres-ou-mais", NOW)).toBeNull();
    expect(decodeOAuthStateCookie(v, secret, new Date(payload.exp + 1))).toBeNull();
    for (const bad of ["", "sem-ponto", ".", "a.b.c", undefined]) expect(decodeOAuthStateCookie(bad as string, secret, NOW)).toBeNull();
  });
});

describe("id_token recebido direto do Google (sem assinatura checada: TLS do back-channel, OIDC 3.1.3.7)", () => {
  it("válido → e-mail em minúsculas, comprovado, com o nome", () => {
    expect(verifyGoogleIdToken(idToken(base), opts)).toEqual({ ok: true, email: "maria@exemplo.com", emailVerified: true, name: "Maria Souza" });
    expect(verifyGoogleIdToken(idToken({ ...base, iss: "accounts.google.com" }), opts)).toMatchObject({ ok: true });
    expect(verifyGoogleIdToken(idToken({ ...base, aud: ["outro", opts.clientId] }), opts)).toMatchObject({ ok: true });
    expect(verifyGoogleIdToken(idToken({ ...base, name: undefined }), opts)).toEqual({ ok: true, email: "maria@exemplo.com", emailVerified: true, name: null });
  });
  it("emissor, destinatário, prazo, nonce ou e-mail errados → recusa", () => {
    for (const claims of [
      { ...base, iss: "https://accounts.example.com" },
      { ...base, aud: "outro-cliente" },
      { ...base, exp: NOW.getTime() / 1000 - 1 },
      { ...base, nonce: "outro" },
      { ...base, nonce: undefined },
      { ...base, email: undefined },
      { ...base, email: "sem-arroba" },
    ]) expect(verifyGoogleIdToken(idToken(claims), opts), JSON.stringify(claims)).toEqual({ ok: false, error: "invalid_token" });
  });
  it("e-mail NÃO comprovado no Google → recusa (nunca liga conta por e-mail sem prova)", () => {
    expect(verifyGoogleIdToken(idToken({ ...base, email_verified: false }), opts)).toEqual({ ok: false, error: "email_unverified" });
    expect(verifyGoogleIdToken(idToken({ ...base, email_verified: "false" }), opts)).toEqual({ ok: false, error: "email_unverified" });
  });
  it("token malformado → recusa", () => {
    for (const t of ["", "a.b", "a.%%%.c", `${b64({})}.${Buffer.from("não é json").toString("base64url")}.x`]) expect(verifyGoogleIdToken(t, opts)).toEqual({ ok: false, error: "invalid_token" });
  });
});
