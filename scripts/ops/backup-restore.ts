/**
 * R-04 — restauração (e teste trimestral) do backup fora do PC (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.3 e §10). Roda NO
 * COMPUTADOR do dono/técnico — a chave privada nunca vai ao servidor (revisão M-5):
 *   TARGET_DATABASE_URL=<banco NOVO, papel comum dono só dele> pnpm ops:backup-restore --arquivo <backup.ibk> --chave <arquivo .chave-backup> --pasta <pasta NOVA>
 *   (ou --objeto <nome do backup>: baixa pelo destino configurado, com uma credencial de LEITURA usada só nesta hora)
 * A senha da chave é perguntada no terminal (sem aparecer). Recusa alvo superusuário, banco com objetos, pasta com conteúdo e o
 * banco de produção (se DATABASE_URL estiver definido). Antes de restaurar, MOSTRA o SHA-256, a impressão da chave e a data do
 * backup e pede "SIM". No fim, mostra o RECIBO: no servidor, `pnpm ops:backup-proof <recibo>` grava a prova.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { restoreBackup, type RestorePreview } from "@/modules/backup/restore.service";
import { encodeReceipt } from "@/modules/backup/proof.service";
import { destinationFromEnv, dumperFromEnv } from "@/modules/backup/setup";
import { parseBackupKey } from "@/modules/backup/retention";
import { confirmYes, passphrase } from "./backup-tty";

function arg(name: string) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] ?? "" : ""; }

async function main() {
  const file = arg("--arquivo"), object = arg("--objeto"), key = arg("--chave"), dir = arg("--pasta");
  const target = (process.env.TARGET_DATABASE_URL ?? "").trim(), production = (process.env.DATABASE_URL ?? "").trim() || undefined;
  if ((!file && !object) || !key || !dir || !target) {
    console.error("Uso: TARGET_DATABASE_URL=<banco NOVO, papel comum> pnpm ops:backup-restore (--arquivo <backup.ibk> | --objeto <nome>) --chave <arquivo .chave-backup> --pasta <pasta NOVA>");
    return 2;
  }
  const work = mkdtempSync(path.join(tmpdir(), "infinity-restore-cli-"));
  try {
    let ibk = file; let notes: string[] = [];
    if (object) {
      const d = destinationFromEnv();
      const meta = (await d.list(object)).find((o) => o.key === object);
      ibk = path.join(work, "backup.ibk"); await d.get(object, ibk);
      if (meta?.writtenAt) {
        notes.push(`Gravado pelo provedor em: ${meta.writtenAt.toISOString()}`);
        const named = parseBackupKey(object);
        if (named && Math.abs(named.getTime() - meta.writtenAt.getTime()) > 86_400_000)
          notes.push("ATENÇÃO: a data do NOME e a data de GRAVAÇÃO diferem em mais de 1 dia — pode ser um backup forjado ou retrodatado. Confira antes de seguir.");
      }
    } else notes = ["Confira no painel do provedor a data em que este arquivo foi gravado (deve ser a mesma do nome)."];
    const pass = await passphrase("Senha da chave do backup: ");
    const show = async (i: RestorePreview) => {
      console.log(`\nBackup ${i.backupId} — feito em ${i.backupCreatedAt} (última migration: ${i.lastMigration ?? "?"})`);
      console.log(`SHA-256 do arquivo: ${i.ibkSha256}`);
      console.log(`Impressão da chave: ${i.keyId}`);
      console.log(`${i.tables} tabelas, ${i.rows} linhas, ${i.files} arquivo(s)`);
      for (const n of notes) console.log(n);
      console.log("Um backup que abre não prova que veio da loja: no servidor, a prova só é gravada se este SHA-256 for de um backup da loja.");
      return confirmYes("Digite SIM para restaurar no banco e na pasta NOVOS: ");
    };
    const r = await restoreBackup({ file: ibk, privateKeyFile: key, passphrase: pass, targetDatabaseUrl: target, productionDatabaseUrl: production,
      targetFilesDir: path.resolve(dir), dumper: dumperFromEnv(), confirm: show });
    console.log(`\nRestauração CONFERIDA: ${r.tables} tabelas, ${r.rows} linhas e ${r.files} arquivo(s) iguais aos do backup.`);
    console.log("Agora, NO SERVIDOR, grave a prova com o recibo abaixo (ele não tem segredo):");
    console.log(`pnpm ops:backup-proof ${encodeReceipt(r)}`);
    console.log("Depois de conferir, apague o banco e a pasta de teste (eles têm dados de clientes).");
    return 0;
  } finally { rmSync(work, { recursive: true, force: true }); }
}

main().then((code) => process.exit(code)).catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); });
