/**
 * R-04 — gera o par de chaves do backup fora do PC (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.2 e §10). Rode NO COMPUTADOR DO
 * DONO (ou do técnico), não no servidor, e grave FORA da pasta do projeto (revisão A-2):
 *   pnpm ops:backup-keygen <ex.: C:\Users\<você>\Documents\infinity-backup>         → acrescenta .chave-backup
 *   pnpm ops:backup-keygen <arquivo> --senha-propria                                 → você digita a senha (16+ caracteres)
 * Por padrão a FERRAMENTA gera a senha (forte; revisão M-4) e a mostra UMA vez — guarde no gerenciador de senhas. Grava o arquivo da
 * chave PRIVADA cifrado com a senha e mostra a chave PÚBLICA — só ela vai para o servidor (BACKUP_PUBLIC_KEY). Recusa gravar dentro
 * de uma pasta de projeto (git) e nunca sobrescreve um arquivo existente.
 */
import { existsSync, writeFileSync } from "node:fs";
import { generateBackupKeyPair, generatePassphrase, protectPrivateKey } from "@/modules/backup/crypto";
import { keyFilePathProblem, normalizeKeyFilePath } from "@/modules/backup/key-file";
import { passphrase } from "./backup-tty";

async function main() {
  const arg = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!arg) { console.error("Uso: pnpm ops:backup-keygen <arquivo da chave, fora da pasta do projeto> [--senha-propria]"); process.exit(2); }
  const out = normalizeKeyFilePath(arg);
  const problem = keyFilePathProblem(out);
  if (problem) { console.error(`Recusado: ${problem}. Nada foi gravado.`); process.exit(2); }
  if (existsSync(out)) { console.error("Recusado: esse arquivo já existe (nada foi sobrescrito). Escolha outro nome."); process.exit(2); }
  let pass: string; let generated = false;
  if (process.argv.includes("--senha-propria")) {
    const p1 = await passphrase("Senha da chave do backup (mínimo 16 caracteres): ");
    const p2 = process.stdin.isTTY ? await passphrase("Digite a senha DE NOVO: ") : p1;
    if (p1 !== p2) { console.error("As duas senhas não conferem. Nada foi gravado."); process.exit(2); }
    pass = p1;
  } else { pass = generatePassphrase(); generated = true; }
  const k = generateBackupKeyPair();
  writeFileSync(out, protectPrivateKey(k.privateKeyRaw, pass, k.publicKey), { flag: "wx", mode: 0o600 });
  console.log(`Arquivo da chave PRIVADA gravado: ${out}`);
  if (generated) { console.log(""); console.log(`SENHA DA CHAVE (anote AGORA no gerenciador de senhas — ela não aparece de novo): ${pass}`); }
  console.log("");
  console.log("Guarde DUAS cópias do arquivo fora do servidor e fora da pasta do projeto (ex.: um pendrive guardado em casa e outro lugar");
  console.log("que NÃO seja a mesma conta dos backups nem o seu e-mail). Sem o arquivo E a senha, nenhum backup abre — nem para você.");
  console.log("");
  // sozinha na linha (R-04 §13): o dono copia a linha inteira para o `infinity-segredo BACKUP_PUBLIC_KEY`, que recusa "NOME=valor"
  console.log("Chave PÚBLICA (BACKUP_PUBLIC_KEY) — esta, e só esta, vai para o servidor. Copie a linha de baixo inteira:");
  console.log(k.publicKey);
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); });
