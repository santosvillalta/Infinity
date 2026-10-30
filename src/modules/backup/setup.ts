/**
 * Monta o backup fora do PC a partir do ambiente do SERVIDOR (R-04): destino, chave pública, retenção, pastas. Só os comandos
 * (`pnpm ops:backup-offsite`, `ops:backup-restore --objeto`) usam isto — a prontidão só lê o ambiente (`config.ts`).
 */
import { privateRoot } from "@/integrations/storage/local/local-private-storage";
import { uploadRoot } from "@/integrations/storage/local/local-storage";
import { S3BackupDestination } from "@/integrations/backup/s3/s3-backup-destination";
import { GDriveBackupDestination } from "@/integrations/backup/gdrive/gdrive-backup-destination";
import { DirBackupDestination } from "@/integrations/backup/dir/dir-backup-destination";
import { PgCliDumper } from "@/integrations/backup/pg/pg-cli-dumper";
import { BACKUP_REQUIRED_VARS, backupTarget, retentionFromEnv } from "./config";
import { publicKeyProblem } from "./crypto";
import { isProductionRuntime } from "@/lib/runtime-env";
import type { BackupRunOptions } from "./backup.service";
import type { BackupDestination } from "./ports/backup-destination";

type Env = Record<string, string | undefined>;
const v = (env: Env, k: string) => (env[k] ?? "").trim();

export class BackupConfigError extends Error { override name = "BackupConfigError"; }

/** O destino configurado (s3, gdrive ou dir), com as variáveis conferidas. Faltando algo → BackupConfigError dizendo o quê. */
export function destinationFromEnv(env: Env = process.env): BackupDestination {
  const t = backupTarget(env);
  if (!t) throw new BackupConfigError("BACKUP_TARGET ausente ou inválido (use s3 ou gdrive; dir só para teste/cópia extra).");
  const missing = BACKUP_REQUIRED_VARS[t].filter((k) => !v(env, k));
  if (missing.length) throw new BackupConfigError(`destino ${t}: falta ${missing.join(", ")}.`);
  if (t === "s3") return new S3BackupDestination({ endpoint: v(env, "BACKUP_S3_ENDPOINT"), bucket: v(env, "BACKUP_S3_BUCKET"),
    accessKey: v(env, "BACKUP_S3_ACCESS_KEY"), secretKey: v(env, "BACKUP_S3_SECRET_KEY"), region: v(env, "BACKUP_S3_REGION") || undefined });
  if (t === "gdrive") return new GDriveBackupDestination({ clientId: v(env, "BACKUP_GDRIVE_CLIENT_ID"), clientSecret: v(env, "BACKUP_GDRIVE_CLIENT_SECRET"),
    refreshToken: v(env, "BACKUP_GDRIVE_REFRESH_TOKEN"), folderId: v(env, "BACKUP_GDRIVE_FOLDER_ID") });
  return new DirBackupDestination(v(env, "BACKUP_DIR_PATH"));
}

/**
 * `pg_dump`/`pg_restore` do PATH (imagem `tools`: cliente do PostgreSQL 16). Só em desenvolvimento/ensaio (nunca em produção):
 * `BACKUP_PG_DOCKER_CONTAINER` usa os binários do container do Postgres local (Windows sem o cliente instalado).
 */
export function dumperFromEnv(env: Env = process.env) {
  const container = v(env, "BACKUP_PG_DOCKER_CONTAINER");
  if (!container) return new PgCliDumper();
  if (isProductionRuntime(env)) throw new BackupConfigError("BACKUP_PG_DOCKER_CONTAINER é só para desenvolvimento/ensaio — em produção, use o cliente da imagem tools.");
  return new PgCliDumper({ dockerContainer: container, mapUrl: (u) => { const x = new URL(u); x.hostname = "localhost"; x.port = v(env, "BACKUP_PG_DOCKER_PORT") || "5432"; return x.href; } });
}

/** Imagens públicas ficam locais quando o S3/R2 de imagens não está completo (mesma regra de `getFileStorage`). */
const publicImagesLocal = (env: Env) => !["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY", "S3_PUBLIC_URL"].every((k) => v(env, k));

export function backupSetupFromEnv(env: Env = process.env): BackupRunOptions {
  const databaseUrl = v(env, "DATABASE_URL");
  if (!databaseUrl) throw new BackupConfigError("DATABASE_URL ausente.");
  const keyProblem = publicKeyProblem(env.BACKUP_PUBLIC_KEY);
  if (keyProblem) throw new BackupConfigError(`BACKUP_PUBLIC_KEY ${keyProblem}.`);
  const destination = destinationFromEnv(env);
  return { destination, dumper: dumperFromEnv(env), publicKey: v(env, "BACKUP_PUBLIC_KEY"), databaseUrl,
    roots: { private: privateRoot(), uploads: publicImagesLocal(env) ? uploadRoot() : null },
    retention: retentionFromEnv(env, destination.id), prefix: "infinity/", tmpDir: v(env, "BACKUP_TMP_DIR") || undefined,
    minFreeBytes: minFreeMb(env) * 1024 * 1024 };
}

/**
 * R-23 (ALERTAS_SEGURANCA_EMAIL.md §9; revisão do #161, ALTA-1): configuração do backup ERRADA com o destino já escolhido vira sinal de
 * operação (o serviço só escrevia no log). Sem `BACKUP_TARGET` o backup ainda não foi configurado: nada (senão alertaria toda hora).
 */
export async function signalBackupConfigInvalid(env: Env = process.env) {
  if (!v(env, "BACKUP_TARGET")) return false;
  const { recordOpsSignal } = await import("@/modules/ops/ops-signals");
  return recordOpsSignal("backup_config_invalid", { key: "backup" });
}

/** Folga mínima (MB) que tem de sobrar no disco dos temporários depois do backup (revisão M-6). Padrão 2048. */
export function minFreeMb(env: Env = process.env) {
  const n = Number.parseInt(v(env, "BACKUP_MIN_FREE_MB"), 10);
  return Number.isInteger(n) && n >= 0 && n <= 1_000_000 ? n : 2048;
}

/** Hora (0–23, horário de Brasília) a partir da qual o backup do dia roda. Padrão 3h. */
export function backupHour(env: Env = process.env) {
  const h = Number.parseInt(v(env, "BACKUP_HOUR"), 10);
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 3;
}
