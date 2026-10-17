/**
 * R-04 — restauração (e teste trimestral) do backup fora do PC (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.3):
 *   TARGET_DATABASE_URL=<banco NOVO e vazio> pnpm ops:backup-restore --arquivo <backup.ibk> --chave <arquivo da chave> --pasta <pasta NOVA>
 *   (ou --objeto <nome do backup> em vez de --arquivo: baixa pelo destino configurado — use uma credencial de LEITURA só nesta hora)
 * A senha da chave é perguntada no terminal (sem aparecer). Recusa restaurar por cima da produção, num banco com tabelas ou numa
 * pasta com conteúdo. Tudo conferido (contagens e SHA-256) → grava `backup.restore.verified` no banco de produção (DATABASE_URL) e
 * mostra a linha BACKUP_RESTORE_PROVEN_AT para o .env.production.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { restoreBackup } from "@/modules/backup/restore.service";
import { destinationFromEnv, dumperFromEnv } from "@/modules/backup/setup";
import { passphrase } from "./backup-tty";

function arg(name: string) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] ?? "" : ""; }

async function main() {
  const file = arg("--arquivo"), object = arg("--objeto"), key = arg("--chave"), dir = arg("--pasta");
  const target = (process.env.TARGET_DATABASE_URL ?? "").trim(), production = (process.env.DATABASE_URL ?? "").trim();
  if ((!file && !object) || !key || !dir || !target || !production) {
    console.error("Uso: TARGET_DATABASE_URL=<banco NOVO> pnpm ops:backup-restore (--arquivo <backup.ibk> | --objeto <nome>) --chave <arquivo da chave> --pasta <pasta NOVA>");
    console.error("(DATABASE_URL = o banco de produção, onde a verificação fica registrada; nunca o mesmo do TARGET_DATABASE_URL)");
    return 2;
  }
  const work = mkdtempSync(path.join(tmpdir(), "infinity-restore-cli-"));
  try {
    let ibk = file;
    if (object) { ibk = path.join(work, "backup.ibk"); await destinationFromEnv().get(object, ibk); console.log(`Baixado: ${object}`); }
    const pass = await passphrase("Senha da chave do backup: ");
    const r = await restoreBackup({ file: ibk, privateKeyFile: key, passphrase: pass, targetDatabaseUrl: target, productionDatabaseUrl: production,
      targetFilesDir: path.resolve(dir), dumper: dumperFromEnv() });
    console.log(`Restauração CONFERIDA: backup ${r.backupId} (${r.backupCreatedAt}) — ${r.tablesChecked} tabelas, ${r.rows} linhas e ${r.files} arquivo(s) iguais aos do backup.`);
    console.log("Registrado na auditoria (backup.restore.verified). Declare no .env.production do servidor:");
    console.log(`BACKUP_RESTORE_PROVEN_AT=${new Date().toISOString().slice(0, 10)}`);
    console.log("Depois de conferir, apague o banco e a pasta de teste (eles têm dados de clientes).");
    return 0;
  } finally { rmSync(work, { recursive: true, force: true }); }
}

main().then(async (code) => { await db.$disconnect(); process.exit(code); })
  .catch(async (e) => { console.error((e as Error)?.message ?? e); await db.$disconnect(); process.exit(1); });
