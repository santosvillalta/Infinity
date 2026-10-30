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

type CodeExchange = { clientId: string; clientSecret: string; code: string; codeVerifier: string; redirectUri: string; http?: typeof fetch };

/**
 * Troca o código pelo refresh token e pelo token de ACESSO (este só para criar a pasta agora — R-04 §13, G-1); recusa se o Google
 * concedeu escopo diferente de `drive.file`.
 */
export async function exchangeCodeForTokens(o: CodeExchange) {
  const r = await (o.http ?? fetch)(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: o.clientId, client_secret: o.clientSecret, code: o.code, code_verifier: o.codeVerifier,
      redirect_uri: o.redirectUri, grant_type: "authorization_code" }) });
  const j = (await r.json().catch(() => ({}))) as { refresh_token?: string; access_token?: string; scope?: string; error?: string };
  if (!r.ok) throw new Error(`o Google recusou a troca do código (${j.error ?? r.status})`);
  const scopes = String(j.scope ?? "").split(" ").map((x) => x.trim()).filter(Boolean);
  if (scopes.length !== 1 || scopes[0] !== DRIVE_FILE_SCOPE) throw new Error("o Google concedeu escopo diferente de drive.file — refaça a autorização marcando só o acesso aos arquivos criados pelo app");
  if (!j.refresh_token) throw new Error("o Google não devolveu o refresh token (refaça com prompt=consent)");
  if (!j.access_token) throw new Error("o Google não devolveu o token de acesso — rode de novo");
  return { refreshToken: j.refresh_token, accessToken: j.access_token };
}

/** Só o refresh token (uso antigo). */
export async function exchangeCode(o: CodeExchange) { return (await exchangeCodeForTokens(o)).refreshToken; }

const FOLDER_MIME = "application/vnd.google-apps.folder";
const FOLDER_ID = /^[A-Za-z0-9_-]{5,200}$/;   // o mesmo formato que o destino aceita em BACKUP_GDRIVE_FOLDER_ID

/**
 * R-04 §13, G-1: cria a pasta do backup COM A AUTORIZAÇÃO DO APP. Com `drive.file` o app só enxerga o que ele mesmo criou — uma pasta
 * feita à mão no site do Drive dá 404 em todo envio. Fica no "Meu Drive" da conta do dono. Nenhum token vai para a mensagem de erro.
 */
export async function createBackupFolder(o: { accessToken: string; name?: string; http?: typeof fetch }) {
  const r = await (o.http ?? fetch)("https://www.googleapis.com/drive/v3/files?fields=id,mimeType", { method: "POST",
    headers: { Authorization: `Bearer ${o.accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ name: o.name ?? "Infinity - backups (não apague)", mimeType: FOLDER_MIME, appProperties: { infinityBackupFolder: "1" } }) });
  const j = (await r.json().catch(() => ({}))) as { id?: unknown; error?: { message?: string } };
  if (!r.ok) {
    const msg = String(j.error?.message ?? "");
    if (/has not been used|is disabled|accessNotConfigured/i.test(msg)) throw new Error("a API do Google Drive não está ativada no projeto do Google Cloud — ative-a (guia, Parte 1) e rode de novo");
    throw new Error(`o Google Drive recusou criar a pasta (${r.status})`);
  }
  if (typeof j.id !== "string" || !FOLDER_ID.test(j.id)) throw new Error("o Google Drive não devolveu o identificador da pasta — rode de novo");
  return j.id;
}

type Prompts = { interactive: boolean; ask: (q: string) => Promise<string>; askSecret: (q: string) => Promise<string> };

/**
 * R-04 §13, G-2: o ID e o segredo do cliente OAuth. Do ambiente (ensaio) ou, sem ele e com terminal, PERGUNTADOS — o segredo sem eco.
 * No PowerShell, `$env:…="…"` fica no histórico (arquivo em texto no perfil do Windows).
 */
export async function oauthClientFrom(env: Record<string, string | undefined>, p: Prompts): Promise<{ clientId: string; clientSecret: string } | { error: string }> {
  let clientId = (env.BACKUP_GDRIVE_CLIENT_ID ?? "").trim(), clientSecret = (env.BACKUP_GDRIVE_CLIENT_SECRET ?? "").trim();
  if (!clientId || !clientSecret) {
    if (!p.interactive) return { error: "Defina BACKUP_GDRIVE_CLIENT_ID e BACKUP_GDRIVE_CLIENT_SECRET (aplicativo OAuth \"App para computador\") ou rode num terminal, que o comando pergunta." };
    if (!clientId) clientId = (await p.ask("Cole o ID do cliente (termina em .apps.googleusercontent.com) e tecle Enter: ")).trim();
    if (!clientSecret) clientSecret = (await p.askSecret("Cole a chave secreta do cliente e tecle Enter (não aparece na tela): ")).trim();
    if (!clientId || !clientSecret) return { error: "ID ou chave secreta vazios — nada foi feito." };
  }
  return { clientId, clientSecret };
}
