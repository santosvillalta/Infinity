/**
 * "Entrar com o Google" na conta do cliente — o fluxo (início e volta). A regra da conta mora em `customer-auth.service`
 * (`signInWithVerifiedEmail`: uma regra só, com o R-104). Chave `CUSTOMER_GOOGLE_SIGNIN` DESLIGADA por padrão.
 * Ver docs/05-seguranca/LOGIN_GOOGLE.md.
 */
import { createHash, randomBytes } from "node:crypto";
import { env } from "@config/env";
import { customerAccount } from "@config/customer-account";
import { createRateLimiter } from "@/lib/rate-limit";
import { isProductionRuntime } from "@/lib/runtime-env";
import { safeBack } from "@/lib/safe-back";
import { GoogleIdentityProvider } from "@/integrations/identity/google/google-identity";
import { FixtureIdentityProvider } from "@/integrations/identity/fixture/fixture-identity";
import type { IdentityProvider } from "./ports/identity-provider";
import { pkceChallenge, sameSecret } from "./google-oauth";
import { openGoogleState, sealGoogleState, signInWithGoogleCode, signInWithVerifiedEmail, type ConfirmationTicket, type Session } from "./customer-auth.service";

const G = customerAccount.google;
const limiter = createRateLimiter(customerAccount.rate.googlePerIp);
/** volta já usada (o mesmo cookie não abre duas sessões): hash do state → prazo. Por processo; o `code` do Google também é de uso único. */
const usedStates = new Map<string, number>();

let testProvider: IdentityProvider | null = null;
export function setIdentityProviderForTests(p: IdentityProvider | null) {
  if (p && isProductionRuntime(process.env)) throw new Error("setIdentityProviderForTests é só para testes: recusado em produção.");
  testProvider = p;
}
export function resetGoogleSignInLimitsForTests(ip: string) { limiter.reset(`conta-google-ip:${ip}`); usedStates.clear(); }

function provider(): IdentityProvider | null {
  if (testProvider) return testProvider;
  if (env.GOOGLE_OAUTH_MODE === "fixture") return isProductionRuntime(process.env) ? null : new FixtureIdentityProvider();
  return new GoogleIdentityProvider(env.GOOGLE_OAUTH_CLIENT_ID, env.GOOGLE_OAUTH_CLIENT_SECRET);
}

/** O botão só aparece (e as rotas só respondem) com a chave ligada E o provedor configurado. */
export function googleSignInAvailable(): boolean {
  return env.CUSTOMER_GOOGLE_SIGNIN === "on" && !!provider()?.isConfigured();
}

const redirectUri = () => `${env.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "")}${G.redirectPath}`;
const random = () => randomBytes(32).toString("base64url");
const ipAllowed = (ip: string | null) => !ip || limiter.hit(`conta-google-ip:${ip}`).allowed;
const stateKey = (state: string) => createHash("sha256").update(state).digest("hex");

export type GoogleStart = { ok: true; url: string; cookie: { value: string; expires: Date } } | { ok: false; reason: "disabled" | "limited" };

/** Início: state, nonce e PKCE no cookie assinado deste navegador; URL de autorização do provedor. */
export async function startGoogleSignIn(back: unknown, ctx: { ip: string | null }): Promise<GoogleStart> {
  const p = provider();
  if (env.CUSTOMER_GOOGLE_SIGNIN !== "on" || !p?.isConfigured()) return { ok: false, reason: "disabled" };
  if (!ipAllowed(ctx.ip)) return { ok: false, reason: "limited" };
  const state = random(); const nonce = random(); const verifier = random();
  const expires = new Date(Date.now() + G.stateTtlMinutes * 60_000);
  const value = sealGoogleState({ state, nonce, verifier, back: safeBack(back), exp: expires.getTime() });
  return { ok: true, url: p.authorizationUrl({ state, nonce, codeChallenge: pkceChallenge(verifier), redirectUri: redirectUri() }), cookie: { value, expires } };
}

export type GoogleFinish =
  | { ok: true; session: Session; back: string; created: boolean }
  | { ok: false; reason: "disabled" | "invalid" | "limited" | "provider" }
  /** M-1 (LOGIN_GOOGLE.md §10): conta existente fora do Gmail — código no e-mail; o comprovante vai para o cookie deste navegador */
  | { ok: false; reason: "code"; ticket: ConfirmationTicket; back: string };

/**
 * Volta: confere o cookie assinado e o `state` (uso único), troca o `code` direto com o provedor (com o verificador do
 * PKCE e o nonce) e entra pela regra da conta. Qualquer falha = recusa NEUTRA (nada diz se o e-mail tem conta).
 */
export async function finishGoogleSignIn(q: { code?: string | null; state?: string | null; error?: string | null }, cookieValue: string | null | undefined, ctx: { ip: string | null }): Promise<GoogleFinish> {
  const p = provider();
  if (env.CUSTOMER_GOOGLE_SIGNIN !== "on" || !p?.isConfigured()) return { ok: false, reason: "disabled" };
  if (!ipAllowed(ctx.ip)) return { ok: false, reason: "limited" };
  const saved = openGoogleState(cookieValue);
  if (!saved || typeof q.state !== "string" || !sameSecret(q.state, saved.state)) return { ok: false, reason: "invalid" };
  const key = stateKey(saved.state);
  for (const [k, exp] of usedStates) if (exp <= Date.now()) usedStates.delete(k);
  if (usedStates.has(key)) return { ok: false, reason: "invalid" };
  usedStates.set(key, saved.exp);                                    // uso único, antes de chamar o provedor
  if (q.error || typeof q.code !== "string" || !q.code || q.code.length > 2_000) return { ok: false, reason: "invalid" };
  let r: Awaited<ReturnType<IdentityProvider["exchangeCode"]>>;
  try { r = await p.exchangeCode({ code: q.code, codeVerifier: saved.verifier, redirectUri: redirectUri(), nonce: saved.nonce }, AbortSignal.timeout(G.timeoutMs)); }
  catch { return { ok: false, reason: "provider" }; }
  if (!r.ok) return { ok: false, reason: r.error === "provider_unavailable" ? "provider" : "invalid" };
  if (!r.identity.emailVerified || !sameSecret(r.identity.nonce, saved.nonce)) return { ok: false, reason: "invalid" };
  let signed: Awaited<ReturnType<typeof signInWithVerifiedEmail>>;
  // B-5 (auditoria de 23/10/2026): erro de banco (40P01, 2º P2002, banco fora) vira a recusa neutra, nunca um 500. D-12: o IP vai junto
  try { signed = await signInWithVerifiedEmail({ email: r.identity.email, name: r.identity.name }, "google", { ip: ctx.ip }); }
  catch (e) { console.warn(`[google] falha ao entrar: ${(e as Error)?.name ?? "erro"}`); return { ok: false, reason: "provider" }; }
  if (!signed.ok) return signed.reason === "code" ? { ok: false, reason: "code", ticket: signed.ticket, back: saved.back } : { ok: false, reason: "invalid" };
  return { ok: true, session: signed.session, back: saved.back, created: signed.created };
}

export type GoogleCodeConfirm = { ok: true; session: Session; created: boolean } | { ok: false; reason: "disabled" | "invalid" | "limited" | "locked" | "provider" };

/** M-1: a tela `/entrar/google/codigo` — código do e-mail + o comprovante deste navegador. Chave desligada → recusa. */
export async function confirmGoogleSignInCode(raw: unknown, ticket: { token?: unknown; email?: unknown; name?: unknown } | null, ctx: { ip: string | null }): Promise<GoogleCodeConfirm> {
  if (!googleSignInAvailable()) return { ok: false, reason: "disabled" };
  try {
    const r = await signInWithGoogleCode(raw, ticket, ctx);
    return r.ok ? { ok: true, session: r.session, created: r.created } : r;
  } catch (e) { console.warn(`[google] falha ao confirmar o código: ${(e as Error)?.name ?? "erro"}`); return { ok: false, reason: "provider" }; }
}
