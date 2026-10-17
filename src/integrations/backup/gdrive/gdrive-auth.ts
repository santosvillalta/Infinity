/**
 * Autorização do Google Drive para o backup (R-04, revisão M-3) — roda no COMPUTADOR DO TÉCNICO, uma vez: abre a página de
 * consentimento do Google com o escopo FIXO `drive.file` (o sistema só enxerga o que ele mesmo criou), recebe o código numa porta
 * local (127.0.0.1), troca pelo "refresh token" com PKCE e confere que o Google concedeu só esse escopo. Usado por
 * `pnpm ops:backup-gdrive-auth`.
 */
import { createHash, randomBytes } from "node:crypto";
import { DRIVE_FILE_SCOPE } from "./gdrive-backup-destination";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export function pkcePair() {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function buildAuthUrl(o: { clientId: string; redirectUri: string; state: string; codeChallenge: string }) {
  return `${AUTH_URL}?${new URLSearchParams({ client_id: o.clientId, redirect_uri: o.redirectUri, response_type: "code", scope: DRIVE_FILE_SCOPE,
    access_type: "offline", prompt: "consent", state: o.state, code_challenge: o.codeChallenge, code_challenge_method: "S256" })}`;
}

/** Troca o código pelo refresh token; recusa se o Google concedeu escopo diferente de `drive.file`. */
export async function exchangeCode(o: { clientId: string; clientSecret: string; code: string; codeVerifier: string; redirectUri: string; http?: typeof fetch }) {
  const r = await (o.http ?? fetch)(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: o.clientId, client_secret: o.clientSecret, code: o.code, code_verifier: o.codeVerifier,
      redirect_uri: o.redirectUri, grant_type: "authorization_code" }) });
  const j = (await r.json().catch(() => ({}))) as { refresh_token?: string; scope?: string; error?: string };
  if (!r.ok) throw new Error(`o Google recusou a troca do código (${j.error ?? r.status})`);
  const scopes = String(j.scope ?? "").split(" ").map((x) => x.trim()).filter(Boolean);
  if (scopes.length !== 1 || scopes[0] !== DRIVE_FILE_SCOPE) throw new Error("o Google concedeu escopo diferente de drive.file — refaça a autorização marcando só o acesso aos arquivos criados pelo app");
  if (!j.refresh_token) throw new Error("o Google não devolveu o refresh token (refaça com prompt=consent)");
  return j.refresh_token;
}
