/**
 * R-04 — restauração (e teste trimestral) do backup fora do PC (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.3, §10 e §11). Roda NO
 * COMPUTADOR do dono/técnico — a chave privada nunca vai ao servidor (revisão M-5):
 *   TARGET_DATABASE_URL=<banco NOVO, papel comum dono só dele> pnpm ops:backup-restore --arquivo <backup.ibk> --chave <arquivo .chave-backup> --pasta <pasta NOVA>
 *   (ou --objeto <nome do backup> [--versao <id>]: baixa pelo destino configurado, com uma credencial de LEITURA usada só nesta hora)
 * Com `--objeto` no S3, lista as VERSÕES do nome: o app nunca grava duas vezes o mesmo nome, então mais de uma versão = suspeita (quem
 * invadiu o servidor pode ter gravado por cima) → recusa seguir sem `--versao` (2ª conferência N-1).
 * A senha da chave é perguntada no terminal (sem aparecer). Recusa alvo superusuário (ou membro de papel perigoso), banco com objetos,
 * pasta com conteúdo e o banco de produção (se DATABASE_URL estiver definido). Antes de restaurar, MOSTRA o SHA-256, a impressão da
 * chave e a data do backup e pede "SIM" (Ctrl+C = cancelar). No fim, mostra o RECIBO: no servidor, `pnpm ops:backup-proof <recibo>`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { restoreBackup, type RestorePreview } from "@/modules/backup/restore.service";
import { encodeReceipt } from "@/modules/backup/proof.service";
import { destinationFromEnv, dumperFromEnv } from "@/modules/backup/setup";
import { fetchBackupObject, SourceRefusedError } from "@/modules/backup/restore-source";
import { confirmYes, passphrase } from "./backup-tty";

function arg(name: string) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] ?? "" : ""; }

async function main() {
  const file = arg("--arquivo"), object = arg("--objeto"), version = arg("--versao"), key = arg("--chave"), dir = arg("--pasta");
  const target = (process.env.TARGET_DATABASE_URL ?? "").trim(), production = (process.env.DATABASE_URL ?? "").trim() || undefined;
  if ((!file && !object) || !key || !dir || !target || (version && !object)) {
    console.error("Uso: TARGET_DATABASE_URL=<banco NOVO, papel comum> pnpm ops:backup-restore (--arquivo <backup.ibk> | --objeto <nome> [--versao <id>]) --chave <arquivo .chave-backup> --pasta <pasta NOVA>");
    return 2;
  }
  const work = mkdtempSync(path.join(tmpdir(), "infinity-restore-cli-"));
  try {
    let ibk = file; let notes: string[] = [];
    if (object) {
      ibk = path.join(work, "backup.ibk");
      try { notes = await fetchBackupObject(destinationFromEnv(), object, version || undefined, ibk); }
      catch (e) { if (e instanceof SourceRefusedError) { console.error(`Recusado: ${e.message}`); return 1; } throw e; }
    } else notes = ["Confira no painel do provedor a data em que este arquivo foi gravado (deve ser a mesma do nome) e se o nome tem uma versão só."];
    const pass = await passphrase("Senha da chave do backup: ");
    const show = async (i: RestorePreview) => {
      console.log(`\nBackup ${i.backupId} — feito em ${i.backupCreatedAt} (última migration: ${i.lastMigration ?? "?"})`);
      console.log(`SHA-256 do arquivo: ${i.ibkSha256}`);
      console.log(`Impressão da chave: ${i.keyId}`);
      console.log(`${i.tables} tabelas, ${i.rows} linhas, ${i.files} arquivo(s)`);
      for (const n of notes) console.log(n);
      console.log("Um backup que abre não prova que veio da loja: no servidor, a prova só é gravada se este backup for um dos que a loja registrou.");
      return confirmYes("Digite SIM para restaurar no banco e na pasta NOVOS (Ctrl+C cancela): ");
    };
    const r = await restoreBackup({ file: ibk, privateKeyFile: key, passphrase: pass, targetDatabaseUrl: target, productionDatabaseUrl: production,
      targetFilesDir: path.resolve(dir), dumper: dumperFromEnv(), confirm: show });
    console.log(`\nRestauração CONFERIDA: ${r.tables} tabelas, ${r.rows} linhas e ${r.files} arquivo(s) iguais aos do backup.`);
    console.log("Agora, NO SERVIDOR, grave a prova com o recibo abaixo (ele não abre nenhum backup; só prova que este foi aberto com a chave):");
    console.log(`pnpm ops:backup-proof ${encodeReceipt(r)}`);
    console.log("Depois de conferir, apague o banco e a pasta de teste (eles têm dados de clientes).");
    return 0;
  } finally { rmSync(work, { recursive: true, force: true }); }
}

main().then((code) => process.exit(code)).catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); });
