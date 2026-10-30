/**
 * R-04 (revisão M-3; §13) — autoriza o Google Drive do dono para o backup, com o escopo FIXO `drive.file`, e CRIA a pasta do backup.
 * Rode NO COMPUTADOR DO DONO (não no servidor), na janela dele — o token aparece na tela —, com o aplicativo OAuth do tipo
 * "App para computador" criado no Google Cloud (passo a passo: docs/07-lancamento/GUIA_BACKUP_GOOGLE_DRIVE.md):
 *   pnpm ops:backup-gdrive-auth                      → pergunta o ID e a chave secreta do cliente (a chave sem aparecer)
 *   pnpm ops:backup-gdrive-auth --sem-criar-pasta    → só renova a autorização (a pasta que já existe continua valendo)
 * (BACKUP_GDRIVE_CLIENT_ID/SECRET no ambiente também valem — ensaio.) Mostra um endereço para abrir no navegador (o dono entra na
 * conta Google dele e autoriza); o Google volta para uma porta local (127.0.0.1); o comando cria a pasta COM a autorização do app
 * (§13, G-1: com `drive.file` o app não enxerga pasta criada à mão) e mostra, só no fim, BACKUP_GDRIVE_REFRESH_TOKEN e
 * BACKUP_GDRIVE_FOLDER_ID para o .env.production do servidor (pelo `infinity-segredo`).
 */
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { buildAuthUrl, createBackupFolder, exchangeCodeForTokens, oauthClientFrom, pkcePair } from "@/integrations/backup/gdrive/gdrive-auth";
import { askLine, askSecret, isInteractive } from "./backup-tty";

async function main() {
  const known = new Set(["--sem-criar-pasta"]);
  const bad = process.argv.slice(2).find((a) => !known.has(a));
  if (bad) { console.error("Uso: pnpm ops:backup-gdrive-auth [--sem-criar-pasta]"); return 2; }
  const client = await oauthClientFrom(process.env, { interactive: isInteractive(), ask: askLine, askSecret });
  if ("error" in client) { console.error(client.error); return 2; }
  const { clientId, clientSecret } = client;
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
  const tokens = await exchangeCodeForTokens({ clientId, clientSecret, code: code.code, codeVerifier: verifier, redirectUri: code.redirectUri });
  // a pasta é criada ANTES de mostrar qualquer coisa: se falhar, nada sai pela metade (rodar de novo é seguro)
  const folderId = process.argv.includes("--sem-criar-pasta") ? null : await createBackupFolder({ accessToken: tokens.accessToken });
  console.log("\nAutorização conferida (escopo drive.file).");
  if (folderId) console.log("Pasta \"Infinity - backups (não apague)\" criada no seu Google Drive (Meu Drive). Não apague essa pasta nem a mude de lugar.");
  // cada valor SOZINHO na linha (o dono copia a linha inteira; o infinity-segredo recusa "NOME=valor")
  console.log("Cole no servidor com o infinity-segredo (guia, Parte 4) — os valores abaixo NÃO vão para o chat:\n");
  console.log("BACKUP_GDRIVE_REFRESH_TOKEN — copie a linha de baixo inteira:");
  console.log(tokens.refreshToken);
  if (folderId) {
    // revisão do #161, BAIXA-1: numa RENOVAÇÃO o id novo mandaria as cópias para uma pasta vazia (as antigas ficam na outra)
    console.log("\nBACKUP_GDRIVE_FOLDER_ID — copie a linha de baixo inteira (SÓ na primeira vez; se está renovando, NÃO cole este — rode de novo com --sem-criar-pasta):");
    console.log(folderId);
  }
  else console.log("\n(sem pasta nova: continue com o BACKUP_GDRIVE_FOLDER_ID que já está no servidor)");
  return 0;
}

main().then((c) => process.exit(c)).catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); });
