/**
 * "Entrar com o Google" — partes PURAS do fluxo OpenID Connect (authorization code + PKCE). Sem banco e sem rede.
 * Ver docs/05-seguranca/LOGIN_GOOGLE.md §2.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

/** URL de autorização: só o necessário (e-mail e nome), PKCE S256 e a escolha da conta a cada vez. */
export function buildGoogleAuthorizationUrl(i: { clientId: string; redirectUri: string; state: string; nonce: string; codeChallenge: string }): string {
  const u = new URL(GOOGLE_AUTHORIZE_URL);
  u.search = new URLSearchParams({ client_id: i.clientId, redirect_uri: i.redirectUri, response_type: "code", scope: "openid email profile",
    state: i.state, nonce: i.nonce, code_challenge: i.codeChallenge, code_challenge_method: "S256", prompt: "select_account" }).toString();
  return u.toString();
}

/** PKCE S256: base64url(sha256(verificador)). */
export const pkceChallenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

/** O que o navegador guarda entre o início e a volta (cookie httpOnly, assinado, de poucos minutos). */
export type OAuthStateCookie = { state: string; nonce: string; verifier: string; back: string; exp: number };

const mac = (data: string, secret: string) => createHmac("sha256", secret).update(`google-oauth-state|${data}`).digest("base64url");

export function encodeOAuthStateCookie(p: OAuthStateCookie, secret: string): string {
  const data = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `${data}.${mac(data, secret)}`;
}

/** Assinatura errada, prazo vencido ou conteúdo malformado → `null` (nada é aceito sem a assinatura do servidor). */
export function decodeOAuthStateCookie(value: string | null | undefined, secret: string, now = new Date()): OAuthStateCookie | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const parts = value.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [data, given] = parts as [string, string];
  const expected = mac(data, secret);
  if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<OAuthStateCookie>;
    const str = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 512;
    if (!str(p.state) || !str(p.nonce) || !str(p.verifier) || !str(p.back) || typeof p.exp !== "number" || p.exp <= now.getTime()) return null;
    return { state: p.state!, nonce: p.nonce!, verifier: p.verifier!, back: p.back!, exp: p.exp };
  } catch { return null; }
}

/**
 * M-1 da auditoria de 23/10/2026 (LOGIN_GOOGLE.md §10): o Google é DONO do endereço só no Gmail. Para os outros domínios, o
 * `email_verified` diz que o e-mail foi comprovado quando a conta Google nasceu — não que a pessoa ainda o controla. O `hd` não
 * resolve (um domínio vencido e recriado como Workspace também o traz). Domínio inteiro, sem subdomínio nem sufixo.
 */
const GOOGLE_OWNED_DOMAINS = ["gmail.com", "googlemail.com"];
export function isGoogleOwnedEmail(email: string): boolean {
  const at = email.lastIndexOf("@");
  return at > 0 && GOOGLE_OWNED_DOMAINS.includes(email.slice(at + 1).trim().toLowerCase());
}

/**
 * Comprovante do código do Google (M-1; baixa 5 da revisão do #101): token aleatório deste navegador, e-mail, nome do Google e prazo,
 * ASSINADO com o segredo do servidor (rótulo próprio). Forjado, adulterado ou vencido → `null`: nenhum código é conferido — e, por isso,
 * nenhuma tentativa errada é gravada contra o e-mail de outra pessoa (sem assinatura, qualquer um travava o caminho por 24 h).
 */
export type CodeTicketCookie = { token: string; email: string; name?: string; exp: number };
const ticketMac = (data: string, secret: string) => createHmac("sha256", secret).update(`google-code-ticket|${data}`).digest("base64url");
export function encodeCodeTicketCookie(t: CodeTicketCookie, secret: string): string {
  const data = Buffer.from(JSON.stringify(t)).toString("base64url");
  return `${data}.${ticketMac(data, secret)}`;
}
export function decodeCodeTicketCookie(value: string | null | undefined, secret: string, now = new Date()): CodeTicketCookie | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const parts = value.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [data, given] = parts as [string, string];
  const expected = ticketMac(data, secret);
  if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<CodeTicketCookie>;
    if (typeof p.token !== "string" || typeof p.email !== "string" || typeof p.exp !== "number" || p.exp <= now.getTime()) return null;
    return { token: p.token, email: p.email, exp: p.exp, ...(typeof p.name === "string" ? { name: p.name } : {}) };
  } catch { return null; }
}

/** Comparação de tempo constante (o `state` da volta com o do cookie). */
export function sameSecret(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest(); const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y) && a.length === b.length;
}

export type VerifiedGoogleIdentity = { ok: true; email: string; emailVerified: true; name: string | null } | { ok: false; error: "invalid_token" | "email_unverified" };

/**
 * Confere o `id_token` recebido DIRETO do endpoint de token do Google (back-channel, TLS): pela especificação do OpenID
 * Connect (3.1.3.7), esse caminho dispensa a checagem da assinatura. Confere emissor, destinatário, prazo, nonce e o e-mail
 * COMPROVADO. Nunca usar com token vindo do navegador.
 */
export function verifyGoogleIdToken(idToken: string, o: { clientId: string; nonce: string; now?: Date }): VerifiedGoogleIdentity {
  const bad = { ok: false as const, error: "invalid_token" as const };
  const parts = typeof idToken === "string" ? idToken.split(".") : [];
  if (parts.length !== 3 || !parts[1]) return bad;
  let c: Record<string, unknown>;
  try { c = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>; } catch { return bad; }
  if (!c || typeof c !== "object") return bad;
  const now = (o.now ?? new Date()).getTime() / 1000;
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (typeof c.iss !== "string" || !GOOGLE_ISSUERS.includes(c.iss)) return bad;
  if (!aud.includes(o.clientId)) return bad;
  if (typeof c.exp !== "number" || c.exp <= now) return bad;
  if (typeof c.nonce !== "string" || !sameSecret(c.nonce, o.nonce)) return bad;
  const email = typeof c.email === "string" ? c.email.trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) return bad;
  if (c.email_verified !== true) return { ok: false, error: "email_unverified" };
  const name = typeof c.name === "string" && c.name.trim() ? c.name.trim() : null;
  return { ok: true, email, emailVerified: true, name };
}
