/**
 * Configuração do backup fora do PC e as travas da prontidão (R-04; docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.4).
 * Lê o ambiente cru (como a prontidão): os segredos do destino ficam só no `.env.production` do servidor, nunca no repositório.
 */
import { db } from "@/lib/db";
import { isProductionRuntime } from "@/lib/runtime-env";
import { declarerProblem } from "@/lib/declarations";
import { publicKeyId, publicKeyProblem } from "./crypto";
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
/** Revisão M-2: a prova vale para um backup de no máximo 14 dias antes dela (testar um backup velho não prova os de hoje). */
export const PROOF_BACKUP_MAX_AGE_DAYS = 14;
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

/**
 * LGPD D-11 / G-18 (docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §4): nenhum backup passa de 12 meses — a política só promete o prazo com o teto
 * travado. Modo `app`: a configuração não pode guardar mais que isso (no Google Drive o apagado fica ~30 dias na lixeira: 11 meses).
 * Modo `provider`: a declaração do ciclo de vida do bucket (versões atuais E antigas). Nos dois: o backup mais velho VISTO no destino.
 */
export const BACKUP_MAX_RETENTION_MONTHS = 12;
const CEILING = { default: { daily: 365, weekly: 52, monthly: 12 }, gdrive: { daily: 335, weekly: 48, monthly: 11 } } as const;

export async function backupRetentionMaxCheck(env: Env = process.env, now = new Date()): Promise<BackupCheck> {
  const base = { id: "BACKUP_RETENTION_MAX", area: "legal", label: "Backups guardados no máximo 12 meses (LGPD)", ref: "R-08 D-11" };
  const problems: string[] = [];
  const target = backupTarget(env);
  if (!target) problems.push("sem destino de backup configurado (BACKUP_TARGET) — o teto só se confere com o destino");
  else {
    const r = retentionFromEnv(env, target);
    if (r.mode === "app") {
      const c = target === "gdrive" ? CEILING.gdrive : CEILING.default;
      const why = target === "gdrive" ? " (no Google Drive o apagado fica ~30 dias na lixeira)" : "";
      if (r.daily > c.daily) problems.push(`BACKUP_KEEP_DAILY=${r.daily} passa de ${c.daily}${why}`);
      if (r.weekly > c.weekly) problems.push(`BACKUP_KEEP_WEEKLY=${r.weekly} passa de ${c.weekly}${why}`);
      if (r.monthly > c.monthly) problems.push(`BACKUP_KEEP_MONTHLY=${r.monthly} passa de ${c.monthly}${why}`);
    } else {
      const at = val(env, "BACKUP_LIFECYCLE_DECLARED_AT"), by = val(env, "BACKUP_LIFECYCLE_DECLARED_BY");
      const p = at ? proofDateProblem(at, now.getTime(), false) : "ausente";
      const byProblem = declarerProblem(by);
      if (p || byProblem) problems.push(`BACKUP_LIFECYCLE_DECLARED_AT/BY ${p ?? `responsável ${byProblem}`} — declare (data AAAA-MM-DD e quem conferiu no painel do provedor) que o ciclo de vida do bucket expira as versões ATUAIS em 330 dias e as NÃO ATUAIS 30 dias depois de virarem antigas (nenhuma cópia passa de ${BACKUP_MAX_RETENTION_MONTHS} meses) e que o bloqueio de objeto é de exatamente 30 dias (${HOW} e Manual do dono, cap. do backup)`);
    }
  }
  // M-5 da revisão do #102: a prova é a ÚLTIMA observação do destino (`backup.retention.observed`, gravada depois de cada backup). Sem ela, com a
  // data nula ou com uma falha (`backup.retention.failed`) depois dela, o teto é DESCONHECIDO — nunca "pronto" (V-42)
  const last = (action: string) => db.auditLog.findFirst({ where: { action }, orderBy: { createdAt: "desc" }, select: { createdAt: true, after: true } }).catch(() => null);
  const [obs, failed] = await Promise.all([last("backup.retention.observed"), last("backup.retention.failed")]);
  const seen = Date.parse(String((obs?.after as { oldestBackupAt?: unknown } | null)?.oldestBackupAt ?? ""));
  const limit = new Date(now); limit.setUTCMonth(limit.getUTCMonth() - BACKUP_MAX_RETENTION_MONTHS);
  if (!Number.isNaN(seen) && seen < limit.getTime())
    problems.push(`o destino ainda tem um backup de ${new Date(seen).toISOString().slice(0, 10)} (mais de ${BACKUP_MAX_RETENTION_MONTHS} meses) — confira a retenção e apague os antigos`);
  const unknown = !obs || Number.isNaN(seen) ? "a idade dos backups no destino ainda não foi observada (nenhum backup listou o destino com sucesso)"
    : failed && failed.createdAt >= obs.createdAt ? `a última listagem/retenção do destino FALHOU (${String((failed.after as { reason?: unknown } | null)?.reason ?? "sem motivo").slice(0, 100)})` : null;
  if (problems.length) return { ...base, status: isProductionRuntime(env) ? "BLOCKED" : "WARNING", detail: [...problems, ...(unknown ? [unknown] : [])].join(" · ") };
  if (unknown) {
    // modo `app`: quem apaga é o próprio comando — sem ver o destino, ninguém garante o teto; `provider`: há a declaração do ciclo de vida
    const app = target && retentionFromEnv(env, target).mode === "app";
    return { ...base, status: app && isProductionRuntime(env) ? "BLOCKED" : "WARNING", detail: `${unknown} — a retenção de ${BACKUP_MAX_RETENTION_MONTHS} meses não está provada` };
  }
  return { ...base, status: "READY", detail: `no máximo ${BACKUP_MAX_RETENTION_MONTHS} meses; o mais velho visto no destino é de ${new Date(seen).toISOString().slice(0, 10)}` };
}

/** Data declarada AAAA-MM-DD: ausente, inválida, no futuro ou velha demais → o problema; senão null. */
function proofDateProblem(v: string, now: number, checkAge = true): string | null {
  if (!v) return "ausente";
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) return "inválida (esperado AAAA-MM-DD)";
  if (t > now) return "no futuro";
  if (checkAge && now - t > (RESTORE_PROOF_MAX_DAYS + 1) * DAY) return `de mais de ${RESTORE_PROOF_MAX_DAYS} dias — refaça o teste de restauração (é trimestral)`;
  return null;
}

/**
 * BACKUP_RESTORE (sem banco): destino FORA do servidor configurado, chave PÚBLICA válida, a prova de restauração declarada há no
 * máximo 92 dias e — revisão A-1 — as travas do DESTINO declaradas (`BACKUP_PROTECTION_DECLARED_AT/BY`): no S3, versionamento +
 * bloqueio de objeto (modo compliance) e credencial que não apaga versões nem muda o bucket (gravar versão nova ela sempre consegue —
 * 2ª conferência N-1: por isso a restauração lista as versões); no Google Drive, que não tem bloqueio de objeto, o dono ciente — e
 * o resultado fica no máximo em AVISO. `dir` em produção é uma pasta do próprio servidor → bloqueado.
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
  if (keyProblem) return blocked(`BACKUP_PUBLIC_KEY ${keyProblem} — gere o par com pnpm ops:backup-keygen no computador do dono, fora da pasta do projeto`);
  const proof = val(env, "BACKUP_RESTORE_PROVEN_AT");
  const dateProblem = proofDateProblem(proof, now);
  if (dateProblem) return blocked(`BACKUP_RESTORE_PROVEN_AT ${dateProblem} — declare a data só depois de restaurar de verdade o banco E os arquivos (pnpm ops:backup-restore) e gravar a prova (pnpm ops:backup-proof)`);
  const until = new Date(Date.parse(`${proof}T00:00:00Z`) + RESTORE_PROOF_MAX_DAYS * DAY).toISOString().slice(0, 10);
  if (target !== "dir") {
    const what = target === "s3"
      ? "o bucket tem VERSIONAMENTO e BLOQUEIO DE OBJETO (retenção ≥ 30 dias, modo compliance) e a credencial do servidor não apaga versões nem muda a configuração do bucket"
      : "o dono sabe que o Google Drive não tem bloqueio de objeto (quem invadir o servidor pode apagar os backups)";
    const at = val(env, "BACKUP_PROTECTION_DECLARED_AT"), by = val(env, "BACKUP_PROTECTION_DECLARED_BY");
    const p = at ? proofDateProblem(at, now, false) : "ausente";
    const byProblem = declarerProblem(by);   // revisão do #67, B-1: um nome de verdade (não "TODO", "null", controle…)
    if (p || byProblem) return blocked(`BACKUP_PROTECTION_DECLARED_AT/BY ${p ?? `responsável ${byProblem}`} — declare (data AAAA-MM-DD e quem conferiu no painel do provedor) que ${what} (${HOW})`);
    if (target === "gdrive") return { ...base, status: "WARNING",
      detail: `destino gdrive: NÃO RESISTE a quem invadir o servidor (o Drive não tem bloqueio de objeto; risco aceito em ${at} por ${by}) — prefira S3-compatível com bloqueio de objeto; restauração provada em ${proof}, refazer até ${until}` };
    return { ...base, status: "READY", detail: `destino s3 (fora do servidor; versionamento + bloqueio de objeto declarados em ${at} por ${by}), chave pública ok; restauração provada em ${proof} — refazer até ${until}` };
  }
  return { ...base, status: "READY", detail: `destino dir (pasta local — vale só fora de produção), chave pública ok; restauração provada em ${proof} — refazer até ${until}` };
}

/**
 * BACKUP_OFFSITE (com banco, pela auditoria): backup bem-sucedido COM os arquivos há no máximo 36 h e restauração verificada há no
 * máximo 92 dias. Revisão M-2: tudo amarrado à MESMA chave — a impressão da `BACKUP_PUBLIC_KEY` do ambiente tem de ser a do último
 * backup e a da prova; a prova tem de ser de um banco não vazio e de um backup recente (até 14 dias antes da prova). Trocar a chave
 * pública bloqueia na hora até haver backup e prova novos. Revisão B-9: verde cita falha posterior; 0 arquivos = AVISO.
 */
export async function backupOffsiteCheck(env: Env = process.env, now = new Date()): Promise<BackupCheck> {
  const base = { id: "BACKUP_OFFSITE", area: "operação", label: "Backup do dia fora do servidor (banco + arquivos)", ref: "R-04" };
  const last = (action: string) => db.auditLog.findFirst({ where: { action }, orderBy: { createdAt: "desc" }, select: { createdAt: true, after: true } });
  const [ok, failed, verified] = await Promise.all([last("backup.offsite.succeeded"), last("backup.offsite.failed"), last("backup.restore.verified")]);
  const hours = (d: Date) => Math.floor((now.getTime() - d.getTime()) / 3_600_000);
  const failNote = failed && (!ok || failed.createdAt > ok.createdAt)
    ? `; a última tentativa falhou há ${hours(failed.createdAt)} h: ${String((failed.after as { reason?: string } | null)?.reason ?? "sem motivo").slice(0, 120)}` : "";
  const blocked = (detail: string) => ({ ...base, status: "BLOCKED" as const, detail: detail + failNote });
  if (!ok) return blocked("nenhum backup fora do servidor registrado — ligue o serviço de backup (pnpm ops:backup-offsite)");
  const h = hours(ok.createdAt);
  if (h > OFFSITE_MAX_HOURS) return blocked(`último backup fora do servidor há ${h} h (mais de ${OFFSITE_MAX_HOURS} h)`);
  const a = (ok.after ?? {}) as { includesFiles?: boolean; files?: number; keyId?: string };
  if (a.includesFiles !== true) return blocked("o último backup não incluiu os arquivos (anexos e documentos) — confira os volumes do serviço de backup");
  const envKey = publicKeyProblem(env.BACKUP_PUBLIC_KEY) ? null : publicKeyId(String(env.BACKUP_PUBLIC_KEY));
  if (!envKey || a.keyId !== envKey)
    return blocked("a chave pública do servidor (BACKUP_PUBLIC_KEY) não é a do último backup — se ela foi trocada, rode um backup e refaça o teste de restauração com a chave nova; se ninguém trocou, trate como incidente");
  const v = (verified?.after ?? {}) as { keyId?: string; rows?: number; backupCreatedAt?: string };
  if (!verified || now.getTime() - verified.createdAt.getTime() > RESTORE_PROOF_MAX_DAYS * DAY)
    return blocked(`sem restauração verificada nos últimos ${RESTORE_PROOF_MAX_DAYS} dias — faça o teste (pnpm ops:backup-restore e pnpm ops:backup-proof)`);
  if (v.keyId !== envKey) return blocked("a última restauração verificada foi feita com OUTRA chave — refaça o teste de restauração com a chave atual");
  if (!(Number(v.rows) > 0)) return blocked("a última restauração verificada foi de um banco vazio — refaça o teste com o backup da loja");
  const backupAt = Date.parse(String(v.backupCreatedAt ?? ""));
  if (Number.isNaN(backupAt) || verified.createdAt.getTime() - backupAt > PROOF_BACKUP_MAX_AGE_DAYS * DAY)
    return blocked(`a última restauração verificada foi de um backup com mais de ${PROOF_BACKUP_MAX_AGE_DAYS} dias — refaça o teste com um backup recente`);
  const detail = `último backup há ${h} h, com ${a.files ?? 0} arquivo(s); restauração verificada em ${verified.createdAt.toISOString().slice(0, 10)} com a chave atual${failNote}`;
  if ((a.files ?? 0) === 0) return { ...base, status: "WARNING", detail: `${detail} — 0 arquivos: confira se a pasta dos anexos está montada no serviço de backup` };
  return { ...base, status: "READY", detail };
}
