/**
 * Quando o serviço `backup` roda (R-04; docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1, item 9): depois de BACKUP_HOUR
 * (horário de Brasília), se ainda não houve backup bem-sucedido no dia e houve menos de 3 falhas no dia. A memória é a
 * auditoria (reiniciar o container não faz rodar de novo nem perder a conta das tentativas).
 */
import { db } from "@/lib/db";

const SP_OFFSET_MS = 3 * 3_600_000;   // UTC−3, sem horário de verão desde 2019 (mesma regra do resto do projeto)
export const MAX_ATTEMPTS_PER_DAY = 3;

/** Início do dia (00:00 de Brasília) do instante `now`, em UTC. */
export function spDayStart(now: Date) {
  const local = new Date(now.getTime() - SP_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + SP_OFFSET_MS);
}

export function backupDue(o: { now: Date; hour: number; succeededToday: boolean; failuresToday: number }) {
  const spHour = new Date(o.now.getTime() - SP_OFFSET_MS).getUTCHours();
  return !o.succeededToday && o.failuresToday < MAX_ATTEMPTS_PER_DAY && spHour >= o.hour;
}

export async function todayBackupStatus(now = new Date()) {
  const since = spDayStart(now);
  const [ok, failed] = await Promise.all([
    db.auditLog.count({ where: { action: "backup.offsite.succeeded", createdAt: { gte: since } } }),
    db.auditLog.count({ where: { action: "backup.offsite.failed", createdAt: { gte: since } } }),
  ]);
  return { succeededToday: ok > 0, failuresToday: failed };
}
