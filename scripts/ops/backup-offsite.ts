/**
 * R-04 — backup fora do PC (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1):
 *   pnpm ops:backup-offsite              → um backup agora (saída 0 = ok, 1 = falhou, 2 = configuração)
 *   pnpm ops:backup-offsite --agendado   → serviço `backup` do compose: acorda a cada 10 min; depois de BACKUP_HOUR (horário de
 *                                          Brasília), sem backup bem-sucedido no dia e com menos de 3 falhas no dia, roda.
 * Logs em JSON de uma linha, sem segredo, sem caminho do servidor e sem dado de cliente.
 */
import { db } from "@/lib/db";
import { runOffsiteBackup, type BackupRunResult } from "@/modules/backup/backup.service";
import { backupDue, todayBackupStatus } from "@/modules/backup/scheduler";
import { backupHour, backupSetupFromEnv, BackupConfigError, signalBackupConfigInvalid } from "@/modules/backup/setup";

const log = (event: string, data: Record<string, unknown> = {}) =>
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), component: "backup", event, ...data })}\n`);

async function once(): Promise<BackupRunResult> {
  const r = await runOffsiteBackup(backupSetupFromEnv());
  log(`backup.${r.status}`, { objectKey: r.objectKey, bytes: r.bytes, files: r.files, deleted: r.deleted, reason: r.reason });
  return r;
}

async function scheduled() {
  let stopping = false;
  for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => { log("shutdown.requested", { signal: s }); stopping = true; });
  log("started", { hour: backupHour(), everyMinutes: 10 });
  let lastConfigLog = 0;
  while (!stopping) {
    try {
      const now = new Date();
      if (backupDue({ now, hour: backupHour(), ...(await todayBackupStatus(now)) })) await once();
    } catch (e) {
      // configuração errada não derruba o serviço (a prontidão já bloqueia e diz o quê); avisa no log uma vez por hora
      if (e instanceof BackupConfigError) {
        if (Date.now() - lastConfigLog > 3_600_000) { log("backup.config_invalid", { reason: e.message }); lastConfigLog = Date.now(); }
        await signalBackupConfigInvalid();   // R-23: com o destino escolhido, vira o alerta de operação por e-mail (nunca lança)
      }
      else log("backup.error", { reason: String((e as Error)?.message ?? e).slice(0, 200) });
    }
    for (let i = 0; i < 600 && !stopping; i++) await new Promise((r) => setTimeout(r, 1000));
  }
}

async function main() {
  if (process.argv.includes("--agendado")) { await scheduled(); return 0; }
  try { return (await once()).status === "failed" ? 1 : 0; }
  catch (e) { if (e instanceof BackupConfigError) { console.error(`Configuração do backup: ${e.message}`); return 2; } throw e; }
}

main().then(async (code) => { await db.$disconnect(); process.exit(code); })
  .catch(async (e) => { console.error((e as Error)?.message ?? e); await db.$disconnect(); process.exit(1); });
