/**
 * R-04 — gera o par de chaves do backup fora do PC (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.2). Rode NO COMPUTADOR DO
 * DONO (ou do técnico), não no servidor:
 *   pnpm ops:backup-keygen <arquivo da chave privada, ex.: chave-backup-infinity.json>
 * Pergunta a senha duas vezes (mínimo 12 caracteres, sem aparecer na tela), grava o arquivo da chave PRIVADA cifrado com a senha e
 * mostra a chave PÚBLICA — só ela vai para o servidor (BACKUP_PUBLIC_KEY). Nunca sobrescreve um arquivo existente.
 */
import { existsSync, writeFileSync } from "node:fs";
import { generateBackupKeyPair, protectPrivateKey } from "@/modules/backup/crypto";
import { passphrase } from "./backup-tty";

async function main() {
  const out = process.argv[2];
  if (!out) { console.error("Uso: pnpm ops:backup-keygen <arquivo da chave privada>"); process.exit(2); }
  if (existsSync(out)) { console.error("Recusado: esse arquivo já existe (nada foi sobrescrito). Escolha outro nome."); process.exit(2); }
  const p1 = await passphrase("Senha da chave do backup (mínimo 12 caracteres): ");
  const p2 = process.stdin.isTTY ? await passphrase("Digite a senha DE NOVO: ") : p1;
  if (p1 !== p2) { console.error("As duas senhas não conferem. Nada foi gravado."); process.exit(2); }
  const k = generateBackupKeyPair();
  writeFileSync(out, protectPrivateKey(k.privateKeyRaw, p1, k.publicKey), { flag: "wx", mode: 0o600 });
  console.log(`Arquivo da chave PRIVADA gravado: ${out}`);
  console.log("Guarde DUAS cópias dele fora do servidor (ex.: um pendrive e a sua nuvem pessoal) e a senha no gerenciador de senhas.");
  console.log("Sem o arquivo E a senha, nenhum backup abre — nem para você.");
  console.log("");
  console.log("Chave PÚBLICA — esta (e só esta) vai para o .env.production do servidor:");
  console.log(`BACKUP_PUBLIC_KEY=${k.publicKey}`);
}

main().catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); });
