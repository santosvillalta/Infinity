/**
 * R-04 (revisão M-3) — autoriza o Google Drive do dono para o backup, com o escopo FIXO `drive.file`. Rode NO COMPUTADOR DO TÉCNICO
 * (não no servidor), com o aplicativo OAuth do tipo "App para computador" criado no Google Cloud (passo a passo no Manual, cap. 10):
 *   BACKUP_GDRIVE_CLIENT_ID=… BACKUP_GDRIVE_CLIENT_SECRET=… pnpm ops:backup-gdrive-auth
 * Mostra um endereço para abrir no navegador (o dono entra na conta Google dele e autoriza); o Google volta para uma porta local
 * (127.0.0.1) e o comando mostra a linha BACKUP_GDRIVE_REFRESH_TOKEN=… para o .env.production do servidor.
 */
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { buildAuthUrl, exchangeCode, pkcePair } from "@/integrations/backup/gdrive/gdrive-auth";

async function main() {
  const clientId = (process.env.BACKUP_GDRIVE_CLIENT_ID ?? "").trim(), clientSecret = (process.env.BACKUP_GDRIVE_CLIENT_SECRET ?? "").trim();
  if (!clientId || !clientSecret) { console.error("Defina BACKUP_GDRIVE_CLIENT_ID e BACKUP_GDRIVE_CLIENT_SECRET (aplicativo OAuth \"App para computador\")."); return 2; }
  const state = randomBytes(16).toString("base64url"); const { verifier, challenge } = pkcePair();
  const code = await new Promise<{ code: string; redirectUri: string }>((resolve, reject) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? "/", "http://127.0.0.1");
      const ok = u.searchParams.get("state") === state && u.searchParams.get("code");
      res.writeHead(ok ? 200 : 400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(ok ? "Autorizado. Pode fechar esta janela e voltar ao terminal." : "Autorização recusada ou inválida. Volte ao terminal.");
      server.close();
      if (ok) resolve({ code: String(u.searchParams.get("code")), redirectUri }); else reject(new Error(`autorização não concluída (${u.searchParams.get("error") ?? "estado inválido"})`));
    });
    let redirectUri = "";
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address(); redirectUri = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
      console.log("Abra este endereço no navegador, entre na conta Google do DONO e autorize (só acesso aos arquivos criados pelo app):\n");
      console.log(buildAuthUrl({ clientId, redirectUri, state, codeChallenge: challenge }));
      console.log("\nEsperando a autorização…");
    });
    setTimeout(() => { server.close(); reject(new Error("tempo esgotado (10 min) — rode de novo")); }, 600_000).unref();
  });
  const refresh = await exchangeCode({ clientId, clientSecret, code: code.code, codeVerifier: verifier, redirectUri: code.redirectUri });
  console.log("\nAutorização conferida (escopo drive.file). Coloque no .env.production do servidor, junto com o id da pasta:");
  console.log(`BACKUP_GDRIVE_REFRESH_TOKEN=${refresh}`);
  return 0;
}

main().then((c) => process.exit(c)).catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); });
