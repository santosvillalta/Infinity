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
 * LGPD, PR-L2 (R-08 §14.6): exige `--lapides <arquivo>` (a lista de fora mais nova) ou `--sem-lapides`. Depois da conferência das contagens,
 * grava a marca de restauração no banco novo e, com a lista, reaplica as lápides no banco e na pasta novos ANTES de liberar.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { restoreBackup, type RestorePreview } from "@/modules/backup/restore.service";
import { encodeReceipt } from "@/modules/backup/proof.service";
import { destinationFromEnv, dumperFromEnv } from "@/modules/backup/setup";
import { fetchBackupObject, SourceRefusedError } from "@/modules/backup/restore-source";
import { confirmYes, passphrase } from "./backup-tty";
import { parseBackupRestoreArgs } from "./backup-restore-args";
import { createDbClient } from "@/lib/db";
import { openRestoreMark, parseTombstoneList, reapplyTombstones, type TombstoneList } from "@/modules/privacy/privacy-tombstones.service";

const USAGE = "Uso: TARGET_DATABASE_URL=<banco NOVO, papel comum> pnpm ops:backup-restore (--arquivo <backup.ibk> | --objeto <nome> [--versao <id>]) --chave <arquivo .chave-backup> --pasta <pasta NOVA> (--lapides <lista de fora mais nova> | --sem-lapides)";

async function main() {
  const a = parseBackupRestoreArgs(process.argv.slice(2));
  const target = (process.env.TARGET_DATABASE_URL ?? "").trim(), production = (process.env.DATABASE_URL ?? "").trim() || undefined;
  if ("error" in a || !target) { console.error(`Recusado: ${"error" in a ? a.error : "falta TARGET_DATABASE_URL"}.`); console.error(USAGE); return 2; }
  const { file, object, version, key, dir } = a;
  // a lista é conferida ANTES de restaurar qualquer coisa (lista inválida → nada acontece)
  let list: TombstoneList | null = null; let listSha = "";
  if (a.lapides) {
    let text = "";
    try { text = readFileSync(a.lapides, "utf8"); } catch { console.error("Recusado: não deu para ler o arquivo de --lapides. Nada foi restaurado."); return 2; }
    const p = parseTombstoneList(text);
    if ("error" in p) { console.error(`Recusado: --lapides não é uma lista de lápides válida (${p.error}). Nada foi restaurado.`); return 2; }
    list = p; listSha = createHash("sha256").update(text).digest("hex");
    console.log(`Lista de lápides de ${p.geradoEm.slice(0, 10)} com ${p.lapides.length} lápide(s): confira com o registro de pedidos de privacidade (R-08 §5).`);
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
    // LGPD (R-08 §14.6): marca de restauração + lápides da lista de fora, antes de liberar o banco
    const client = createDbClient(target);
    try {
      const [t] = await client.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public.privacy_restore_marks') IS NOT NULL AS ok`;
      if (!t?.ok) console.error("ATENÇÃO: backup anterior à migration 20261028200000 (sem as tabelas da LGPD): rode as migrations no banco novo e depois `pnpm ops:privacy-reapply --lista <arquivo>`. NÃO aponte o app antes disso.");
      else {
        await openRestoreMark(client, "backup-restore");
        if (list) {
          const x = await reapplyTombstones(client, list, { filesDir: path.resolve(dir), listSha256: listSha });
          console.log(`Lápides reaplicadas: ${x.aplicadas} titular(es) anonimizado(s) de novo · ${x.jaPresentes} já no backup · ${x.semDados} sem dados neste backup · ${x.arquivosApagados} arquivo(s) apagado(s) da pasta nova.`);
        } else console.error("ATENÇÃO (--sem-lapides): o banco novo ficou MARCADO e a prontidão bloqueia até `pnpm ops:privacy-reapply --lista <lista de fora mais nova> --pasta <pasta nova>`. NÃO aponte o app antes disso.");
      }
    } finally { await client.$disconnect(); }
    console.log("Agora, NO SERVIDOR, grave a prova com o recibo abaixo (ele não abre nenhum backup; só prova que este foi aberto com a chave):");
    console.log(`pnpm ops:backup-proof ${encodeReceipt(r)}`);
    console.log("Depois de conferir, apague o banco e a pasta de teste (eles têm dados de clientes).");
    return 0;
  } finally { rmSync(work, { recursive: true, force: true }); }
}

main().then((code) => process.exit(code)).catch((e) => { console.error((e as Error)?.message ?? e); process.exit(1); });
