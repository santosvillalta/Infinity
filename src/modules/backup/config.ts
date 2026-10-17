/**
 * Configuração do backup fora do PC e as travas da prontidão (R-04; docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.4).
 * Lê o ambiente cru (como a prontidão): os segredos do destino ficam só no `.env.production` do servidor, nunca no repositório.
 */
import { db } from "@/lib/db";
import { isProductionRuntime } from "@/lib/runtime-env";
import { publicKeyProblem } from "./crypto";
import type { RetentionPolicy } from "./retention";

type Env = Record<string, string | undefined>;
type Status = "READY" | "WARNING" | "BLOCKED";
export type BackupCheck = { id: string; area: string; label: string; status: Status; detail: string; ref?: string };

export const BACKUP_TARGETS = ["s3", "gdrive", "dir"] as const;
export type BackupTarget = (typeof BACKUP_TARGETS)[number];
export const BACKUP_REQUIRED_VARS: Record<BackupTarget, readonly string[]> = {
  s3: ["BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY", "BACKUP_S3_SECRET_KEY"],
  gdrive: ["BACKUP_GDRIVE_CLIENT_ID", "BACKUP_GDRIVE_CLIENT_SECRET", "BACKUP_GDRIVE_REFRESH_TOKEN", "BACKUP_GDRIVE_FOLDER_ID"],
  dir: ["BACKUP_DIR_PATH"],
};
/** Prova de restauração vale por 92 dias (o teste é trimestral); backup fora do servidor, no máximo 36 h atrás. */
export const RESTORE_PROOF_MAX_DAYS = 92;
export const OFFSITE_MAX_HOURS = 36;
const DAY = 86_400_000;
const HOW = "docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md";

const val = (env: Env, k: string) => (env[k] ?? "").trim();
export function backupTarget(env: Env): BackupTarget | null {
  const t = val(env, "BACKUP_TARGET").toLowerCase();
  return (BACKUP_TARGETS as readonly string[]).includes(t) ? (t as BackupTarget) : null;
}

/** Retenção: modo `provider` (padrão no S3: o bucket apaga; a credencial nem pode) ou `app` (o comando apaga — padrão no Drive). */
export function retentionFromEnv(env: Env, target: BackupTarget): RetentionPolicy & { mode: "provider" | "app" } {
  const n = (k: string, d: number) => { const x = Number.parseInt(val(env, k), 10); return Number.isFinite(x) && x >= 0 && x <= 1000 ? x : d; };
  const m = val(env, "BACKUP_RETENTION").toLowerCase();
  const mode = m === "app" || m === "provider" ? m : target === "s3" ? "provider" : "app";
  return { mode, daily: n("BACKUP_KEEP_DAILY", 14), weekly: n("BACKUP_KEEP_WEEKLY", 8), monthly: n("BACKUP_KEEP_MONTHLY", 12) };
}

/** Data declarada AAAA-MM-DD: ausente, inválida, no futuro ou velha demais → o problema; senão null. */
function proofDateProblem(v: string, now: number): string | null {
  if (!v) return "ausente";
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) return "inválida (esperado AAAA-MM-DD)";
  if (t > now) return "no futuro";
  if (now - t > (RESTORE_PROOF_MAX_DAYS + 1) * DAY) return `de mais de ${RESTORE_PROOF_MAX_DAYS} dias — refaça o teste de restauração (é trimestral)`;
  return null;
}

/**
 * BACKUP_RESTORE (sem banco): destino FORA do servidor configurado, chave PÚBLICA válida e a prova de restauração declarada há no
 * máximo 92 dias. `dir` em produção é uma pasta do próprio servidor → bloqueado.
 */
export function backupRestoreCheck(env: Env, now = Date.now()): BackupCheck {
  const base = { id: "BACKUP_RESTORE", area: "operação", label: "Backup fora do servidor com restauração provada", ref: "R-04" };
  const blocked = (detail: string) => ({ ...base, status: "BLOCKED" as const, detail });
  const target = backupTarget(env);
  if (!target) return blocked(`BACKUP_TARGET ${val(env, "BACKUP_TARGET") ? "inválido" : "ausente"} — configure o destino FORA do servidor (s3 ou gdrive), a chave pública (BACKUP_PUBLIC_KEY), faça o teste de restauração (pnpm ops:backup-restore) e declare BACKUP_RESTORE_PROVEN_AT (${HOW})`);
  if (target === "dir" && isProductionRuntime(env)) return blocked("BACKUP_TARGET=dir é uma pasta do próprio servidor — não é fora do servidor; use s3 ou gdrive");
  const missing = BACKUP_REQUIRED_VARS[target].filter((k) => !val(env, k));
  if (missing.length) return blocked(`destino ${target}: falta ${missing.join(", ")}`);
  const keyProblem = publicKeyProblem(env.BACKUP_PUBLIC_KEY);
  if (keyProblem) return blocked(`BACKUP_PUBLIC_KEY ${keyProblem} — gere o par com pnpm ops:backup-keygen no computador do dono`);
  const proof = val(env, "BACKUP_RESTORE_PROVEN_AT");
  const dateProblem = proofDateProblem(proof, now);
  if (dateProblem) return blocked(`BACKUP_RESTORE_PROVEN_AT ${dateProblem} — declare a data só depois de restaurar de verdade o banco E os arquivos (pnpm ops:backup-restore)`);
  const until = new Date(Date.parse(`${proof}T00:00:00Z`) + RESTORE_PROOF_MAX_DAYS * DAY).toISOString().slice(0, 10);
  const where = target === "dir" ? "pasta local — vale só fora de produção" : "fora do servidor";
  return { ...base, status: "READY", detail: `destino ${target} (${where}), chave pública ok; restauração provada em ${proof} — refazer até ${until}` };
}

/**
 * BACKUP_OFFSITE (com banco, pela auditoria): backup bem-sucedido COM os arquivos há no máximo 36 h e restauração verificada há
 * no máximo 92 dias. Não confia em declaração: só no que o próprio comando registrou.
 */
export async function backupOffsiteCheck(now = new Date()): Promise<BackupCheck> {
  const base = { id: "BACKUP_OFFSITE", area: "operação", label: "Backup do dia fora do servidor (banco + arquivos)", ref: "R-04" };
  const last = (action: string) => db.auditLog.findFirst({ where: { action }, orderBy: { createdAt: "desc" }, select: { createdAt: true, after: true } });
  const [ok, failed, verified] = await Promise.all([last("backup.offsite.succeeded"), last("backup.offsite.failed"), last("backup.restore.verified")]);
  const hours = (d: Date) => Math.floor((now.getTime() - d.getTime()) / 3_600_000);
  const failNote = failed && (!ok || failed.createdAt > ok.createdAt)
    ? `; a última tentativa falhou há ${hours(failed.createdAt)} h: ${String((failed.after as { reason?: string } | null)?.reason ?? "sem motivo").slice(0, 120)}` : "";
  const blocked = (detail: string) => ({ ...base, status: "BLOCKED" as const, detail: detail + failNote });
  if (!ok) return blocked("nenhum backup fora do servidor registrado — ligue o serviço `backup` (pnpm ops:backup-offsite)");
  const h = hours(ok.createdAt);
  if (h > OFFSITE_MAX_HOURS) return blocked(`último backup fora do servidor há ${h} h (mais de ${OFFSITE_MAX_HOURS} h)`);
  const a = (ok.after ?? {}) as { includesFiles?: boolean; files?: number };
  if (a.includesFiles !== true) return blocked("o último backup não incluiu os arquivos (anexos e documentos) — confira os volumes do serviço `backup`");
  if (!verified || now.getTime() - verified.createdAt.getTime() > RESTORE_PROOF_MAX_DAYS * DAY)
    return blocked(`sem restauração verificada nos últimos ${RESTORE_PROOF_MAX_DAYS} dias — faça o teste (pnpm ops:backup-restore)`);
  return { ...base, status: "READY", detail: `último backup há ${h} h, com ${a.files ?? 0} arquivo(s); restauração verificada em ${verified.createdAt.toISOString().slice(0, 10)}` };
}
