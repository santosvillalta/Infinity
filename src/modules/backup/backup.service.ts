/**
 * BACKUP FORA DO PC (R-04; docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1). Uma execução:
 *  1. trava (`pg_try_advisory_lock`): outra execução em curso → pula, sem registrar falha;
 *  2. banco numa FOTO só: transação REPEATABLE READ, `pg_export_snapshot()`, `pg_dump --snapshot` e as contagens de cada tabela
 *     na mesma foto (a restauração confere contra elas);
 *  3. arquivos: anexos privados e, quando locais, as imagens públicas — com SHA-256 de cada um;
 *  4. pacote (`archive.ts`) com o manifesto no fim → cifrado com a chave PÚBLICA do dono (`crypto.ts`) → destino (porta), que
 *     confere o MD5 do que recebeu;
 *  5. auditoria `backup.offsite.succeeded`/`failed` (sem segredo, sem caminho do servidor, sem dado de cliente);
 *  6. retenção só no modo `app`, só depois do sucesso, nunca o mais recente.
 * Temporários sempre apagados no fim.
 */
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { audit } from "@/modules/audit/audit.service";
import { ArchiveWriter, ENTRY } from "./archive";
import { encryptFile, publicKeyProblem } from "./crypto";
import { backupObjectKey, planRetention, type RetentionPolicy } from "./retention";
import type { BackupDestination } from "./ports/backup-destination";
import type { DbDumper } from "./ports/db-dumper";

/** Chave da trava do backup no Postgres (faixa 22_1xx: fora das dos jobs do worker, 22_0xx). */
export const BACKUP_LOCK_KEY = 22_100;
export const MANIFEST_VERSION = 1;

type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };

export type BackupManifest = {
  v: 1; id: string; createdAt: string; lastMigration: string | null;
  db: { name: "db.dump"; bytes: number; sha256: string; tables: Record<string, number> };
  files: { roots: string[]; count: number; bytes: number; missing: number; entries: { name: string; size: number; sha256: string }[] };
};

export type BackupRunOptions = {
  destination: BackupDestination; dumper: DbDumper; publicKey: string; databaseUrl: string;
  /** `private` = anexos/documentos (obrigatório); `uploads` = imagens públicas LOCAIS (null quando ficam no S3/R2). */
  roots: { private: string; uploads?: string | null };
  retention: RetentionPolicy & { mode: "provider" | "app" };
  prefix?: string; now?: Date; tmpDir?: string;
};
export type BackupRunResult = { status: "succeeded" | "failed" | "skipped"; objectKey?: string; bytes?: number; files?: number; deleted?: number; reason?: string };

/** Mensagem curta para a auditoria/log: sem caminho do servidor, sem URL com senha. */
export function shortReason(e: unknown) {
  return String((e as Error)?.message ?? e).replace(/postgres(?:ql)?:\/\/\S+/gi, "<banco>").replace(/(?:[A-Za-z]:)?[\\/](?:[^\s'"\\/]+[\\/])+[^\s'"]*/g, "<caminho>").slice(0, 300);
}

/** Todos os arquivos regulares sob `root` (sem seguir links), em ordem estável. Pasta inexistente → null. */
async function listFiles(root: string): Promise<string[] | null> {
  try { if (!(await stat(root)).isDirectory()) return null; } catch { return null; }
  const out: string[] = [];
  const walk = async (dir: string, rel: string) => {
    for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(path.join(dir, e.name), r); else if (e.isFile()) out.push(r);
    }
  };
  await walk(root, "");
  return out;
}

export async function runOffsiteBackup(o: BackupRunOptions): Promise<BackupRunResult> {
  const now = o.now ?? new Date();
  const fail = async (reason: string, stage: string) => {
    await audit({ actorType: "system", action: "backup.offsite.failed", entityType: "backup", after: { destination: o.destination.id, stage, reason } }).catch(() => undefined);
    return { status: "failed" as const, reason };
  };
  const keyProblem = publicKeyProblem(o.publicKey);
  if (keyProblem) return fail(`chave pública do backup ${keyProblem}`, "config");

  const client = new pg.Client({ connectionString: o.databaseUrl.split("?")[0]! });
  await client.connect();
  let locked = false; let work = "";
  try {
    locked = Boolean((await client.query("SELECT pg_try_advisory_lock($1) AS ok", [BACKUP_LOCK_KEY])).rows[0]?.ok);
    if (!locked) return { status: "skipped", reason: "outro backup em curso" };
    work = await mkdtemp(path.join(o.tmpDir ?? tmpdir(), "infinity-backup-"));
    const id = `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z-${randomBytes(4).toString("hex")}`;
    let stage = "banco";
    try {
      // 2) banco + contagens na mesma foto
      const dumpPath = path.join(work, "db.dump");
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      let tables: Record<string, number> = {}; let lastMigration: string | null = null;
      try {
        const snapshot = String((await client.query("SELECT pg_export_snapshot() AS s")).rows[0]!.s);
        const names = (await client.query(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`)).rows.map((r) => String(r.t));
        for (const t of names) tables[t] = Number((await client.query(`SELECT count(*)::bigint AS n FROM "${t.replace(/"/g, '""')}"`)).rows[0]!.n);
        lastMigration = names.includes("_prisma_migrations")
          ? ((await client.query(`SELECT migration_name AS m FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY finished_at DESC, migration_name DESC LIMIT 1`)).rows[0]?.m as string | undefined) ?? null : null;
        await o.dumper.dump(o.databaseUrl, snapshot, dumpPath);
      } finally { await client.query("COMMIT").catch(() => undefined); }
      tables = Object.fromEntries(Object.entries(tables).sort(([a], [b]) => (a < b ? -1 : 1)));
      await o.dumper.validate(dumpPath);

      // 3) e 4) pacote: dump, arquivos e o manifesto no fim
      stage = "arquivos";
      const archivePath = path.join(work, "pacote");
      const w = await ArchiveWriter.open(archivePath);
      const dbEntry = await w.addFile(ENTRY.DB, "db.dump", dumpPath);
      const roots: [string, string][] = [["private", o.roots.private], ...(o.roots.uploads ? [["uploads", o.roots.uploads] as [string, string]] : [])];
      const entries: BackupManifest["files"]["entries"] = []; let missing = 0; let includesFiles = true;
      for (const [label, root] of roots) {
        const list = await listFiles(root);
        if (list === null) { if (label === "private") includesFiles = false; continue; }   // pasta dos anexos ausente: o backup sai, mas a prontidão bloqueia
        for (const rel of list) {
          const full = path.join(root, ...rel.split("/")); const name = `${label}/${rel}`;
          try { await stat(full); } catch { missing++; continue; }   // apagado entre a listagem e a cópia
          const r = await w.addFile(ENTRY.FILE, name, full); entries.push({ name, size: r.size, sha256: r.sha256 });
        }
      }
      const manifest: BackupManifest = { v: MANIFEST_VERSION, id, createdAt: now.toISOString(), lastMigration,
        db: { name: "db.dump", bytes: dbEntry.size, sha256: dbEntry.sha256, tables },
        files: { roots: roots.map(([l]) => l), count: entries.length, bytes: entries.reduce((s, e) => s + e.size, 0), missing, entries } };
      await w.addBuffer(ENTRY.MANIFEST, "manifest.json", Buffer.from(JSON.stringify(manifest)));
      await w.close();

      stage = "cifrar";
      const ibk = path.join(work, "backup.ibk");
      const enc = await encryptFile(archivePath, ibk, o.publicKey);
      stage = "enviar";
      const objectKey = backupObjectKey(now, id.slice(-8), o.prefix ?? "infinity/");
      await o.destination.put(objectKey, ibk, { bytes: enc.bytes, md5: enc.md5 });
      await audit({ actorType: "system", action: "backup.offsite.succeeded", entityType: "backup", entityId: objectKey,
        after: { destination: o.destination.id, objectKey, bytes: enc.bytes, sha256: enc.sha256, includesFiles, files: entries.length, filesBytes: manifest.files.bytes,
          missing, tables: Object.keys(tables).length, lastMigration } });

      // 6) retenção — só no modo `app`, só agora (depois do sucesso), nunca o recém-enviado
      let deleted = 0;
      if (o.retention.mode === "app") {
        try {
          const plan = planRetention(await o.destination.list(o.prefix ?? "infinity/"), o.retention);
          for (const k of plan.delete) if (k !== objectKey) { await o.destination.delete(k); deleted++; }
        } catch (e) {
          await audit({ actorType: "system", action: "backup.retention.failed", entityType: "backup", after: { destination: o.destination.id, reason: shortReason(e) } }).catch(() => undefined);
        }
      }
      return { status: "succeeded", objectKey, bytes: enc.bytes, files: entries.length, deleted };
    } catch (e) {
      return fail(shortReason(e), stage);
    }
  } finally {
    if (work) await rm(work, { recursive: true, force: true }).catch(() => undefined);
    if (locked) await client.query("SELECT pg_advisory_unlock($1)", [BACKUP_LOCK_KEY]).catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}
