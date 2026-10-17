/**
 * R-04 (revisão M-2/M-5) — grava, NO SERVIDOR, a prova do teste de restauração feito no computador do dono:
 *   pnpm ops:backup-proof <recibo que a restauração mostrou>
 * Só grava se o recibo bater com um backup que a própria loja registrou (mesmo SHA-256 do .ibk, mesma impressão de chave, mesmas
 * contagens e a MARCA de dentro do manifesto cifrado — 2ª conferência N-2), com banco restaurado não vazio e recibo dos últimos 7 dias.
 * Data e contagens gravadas vêm da auditoria. Depois, declare BACKUP_RESTORE_PROVEN_AT no .env.production.
 */
import { db } from "@/lib/db";
import { decodeReceipt, recordRestoreProof } from "@/modules/backup/proof.service";

async function main() {
  const raw = process.argv[2];
  if (!raw) { console.error("Uso: pnpm ops:backup-proof <recibo da restauração>"); return 2; }
  const r = decodeReceipt(raw);
  const { objectKey } = await recordRestoreProof(r);
  console.log(`Prova gravada (backup.restore.verified): backup ${r.backupId}${objectKey ? ` (${objectKey})` : ""}, ${r.tables} tabelas, ${r.rows} linhas, ${r.files} arquivo(s).`);
  console.log(`Declare no .env.production: BACKUP_RESTORE_PROVEN_AT=${new Date().toISOString().slice(0, 10)}`);
  return 0;
}

main().then(async (c) => { await db.$disconnect(); process.exit(c); })
  .catch(async (e) => { console.error((e as Error)?.message ?? e); await db.$disconnect(); process.exit(1); });
