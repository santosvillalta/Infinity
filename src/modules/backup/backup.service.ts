/**
 * BACKUP FORA DO PC (R-04; docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.1 e §10). Uma execução:
 *  1. trava (`pg_try_advisory_lock`): outra execução em curso → pula, sem registrar falha; com a trava na mão, apaga sobras
 *     `infinity-backup-*` de execuções que morreram (revisão M-6) — só as com o formato e a marca do próprio processo (N-11);
 *  2. confere o espaço livre ANTES de gravar qualquer coisa: ~2× (banco + arquivos) + a folga mínima (revisão M-6);
 *  3. banco numa FOTO só: transação REPEATABLE READ, `pg_export_snapshot()`, `pg_dump --snapshot` e as contagens de cada tabela
 *     na mesma foto (a restauração confere contra elas);
 *  4. arquivos: anexos privados e, quando locais, as imagens públicas — com SHA-256 de cada um; nome fora do padrão é pulado e
 *     contado, sem derrubar o backup (revisão B-8);
 *  5. pacote com o manifesto no fim, cifrado EM FLUXO com a chave PÚBLICA do dono (o pacote nunca fica em claro no disco — revisão
 *     M-6; o DUMP do banco fica em claro no temporário até ser cifrado e sai antes do envio — N-3) → destino (porta), que confere a
 *     integridade e não deixa o app gravar por cima de um nome existente (revisão A-1); erro no meio → a cifra é abortada (N-8);
 *     o manifesto leva uma MARCA aleatória (N-2): só quem abre o backup com a chave a conhece — é ela que faz o recibo valer;
 *  6. auditoria `backup.offsite.succeeded` (com a impressão da chave, `keyId` — revisão M-2; o total de linhas e só o HASH da marca —
 *     N-2) ou `failed`: sem segredo, sem caminho do servidor, sem dado de cliente;
 *  7. retenção só no modo `app`, só depois do sucesso, nunca o mais recente.
 * Temporários sempre apagados no fim.
 */
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { readdir, rm, stat, statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { audit } from "@/modules/audit/audit.service";
import { ArchiveWriter, ENTRY, safeEntryName } from "./archive";
import { EncryptWriter, publicKeyId, publicKeyProblem } from "./crypto";
import { libpqUrl } from "./db-url";
import { backupObjectKey, parseBackupKey, planRetention, type RetentionPolicy } from "./retention";
import { makeTempDir, sweepTemp } from "./temp-guard";
import { DestinationFullError, type BackupDestination } from "./ports/backup-destination";
import type { DbDumper } from "./ports/db-dumper";

/** Chave da trava do backup no Postgres (faixa 22_1xx: fora das dos jobs do worker, 22_0xx). */
export const BACKUP_LOCK_KEY = 22_100;
export const MANIFEST_VERSION = 1;
const TMP_PREFIX = "infinity-backup-";
const STALE_BACKUP_MS = 12 * 3_600_000;

type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };

export type BackupManifest = {
  v: 1; id: string; createdAt: string; lastMigration: string | null;
  /** N-2: marca aleatória (hex de 32 bytes) que só existe aqui dentro, cifrada; a auditoria guarda só o SHA-256 dela. */
  proof?: string;
  db: { name: "db.dump"; bytes: number; sha256: string; tables: Record<string, number> };
  files: { roots: string[]; count: number; bytes: number; missing: number; skipped?: number; entries: { name: string; size: number; sha256: string }[] };
};

export type BackupRunOptions = {
  destination: BackupDestination; dumper: DbDumper; publicKey: string; databaseUrl: string;
  /** `private` = anexos/documentos (obrigatório); `uploads` = imagens públicas LOCAIS (null quando ficam no S3/R2). */
  roots: { private: string; uploads?: string | null };
  retention: RetentionPolicy & { mode: "provider" | "app" };
  prefix?: string; now?: Date; tmpDir?: string;
  /** Folga mínima que tem de SOBRAR no disco dos temporários depois do backup (revisão M-6). */
  minFreeBytes?: number;
  /** Espaço livre (bytes) na pasta dos temporários — `statfs` por padrão (os testes trocam). */
  freeSpace?: (dir: string) => Promise<number>;
};
export type BackupRunResult = { status: "succeeded" | "failed" | "skipped"; objectKey?: string; bytes?: number; files?: number; deleted?: number; reason?: string };

/** Mensagem curta para a auditoria/log: sem caminho do servidor, sem URL com senha. */
export function shortReason(e: unknown) {
  return String((e as Error)?.message ?? e).replace(/postgres(?:ql)?:\/\/\S+/gi, "<banco>").replace(/(?:[A-Za-z]:)?[\\/](?:[^\s'"\\/]+[\\/])+[^\s'"]*/g, "<caminho>").slice(0, 300);
}

const defaultFreeSpace = async (dir: string) => { const s = await statfs(dir); return Number(s.bavail) * Number(s.bsize); };

/** Todos os arquivos regulares sob `root` (sem seguir links), em ordem estável, com tamanho. Pasta inexistente → null. */
async function listFiles(root: string): Promise<{ rel: string; size: number }[] | null> {
  try { if (!(await stat(root)).isDirectory()) return null; } catch { return null; }
  const out: { rel: string; size: number }[] = [];
  const walk = async (dir: string, rel: string) => {
    for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name; const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, r);
      else if (e.isFile()) out.push({ rel: r, size: (await stat(full).catch(() => ({ size: 0 }))).size });
    }
  };
  await walk(root, "");
  return out;
}

class SpaceError extends Error {}

export async function runOffsiteBackup(o: BackupRunOptions): Promise<BackupRunResult> {
  const now = o.now ?? new Date();
  const fail = async (reason: string, stage: string, cause?: "destination_full") => {
    // `cause`: lista FECHADA (hoje só o destino sem espaço) — o alerta de operação a traduz; nunca texto livre do provedor
    await audit({ actorType: "system", action: "backup.offsite.failed", entityType: "backup", after: { destination: o.destination.id, stage, reason, ...(cause ? { cause } : {}) } }).catch(() => undefined);
    return { status: "failed" as const, reason };
  };
  const keyProblem = publicKeyProblem(o.publicKey);
  if (keyProblem) return fail(`chave pública do backup ${keyProblem}`, "config");
  const keyId = publicKeyId(o.publicKey);
  const tmpRoot = o.tmpDir ?? tmpdir();

  const client = new pg.Client({ connectionString: libpqUrl(o.databaseUrl) });
  await client.connect();
  let locked = false; let work = "";
  try {
    locked = Boolean((await client.query("SELECT pg_try_advisory_lock($1) AS ok", [BACKUP_LOCK_KEY])).rows[0]?.ok);
    if (!locked) return { status: "skipped", reason: "outro backup em curso" };
    // 1) com a trava na mão, nenhuma outra execução está viva: o que sobrou com o prefixo é de execução que morreu
    // N-11: só o formato e a marca do próprio processo; N3-5: só com mais de 12 h (outra execução com a mesma pasta — outro ambiente —
    // nunca perde a pasta dela; a sobra de uma execução que morreu sai no backup do dia seguinte)
    await sweepTemp(tmpRoot, TMP_PREFIX, { olderThanMs: STALE_BACKUP_MS });
    const id = `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z-${randomBytes(4).toString("hex")}`;
    let stage = "espaço";
    try {
      // 2) espaço livre antes de qualquer gravação
      const roots: [string, string][] = [["private", o.roots.private], ...(o.roots.uploads ? [["uploads", o.roots.uploads] as [string, string]] : [])];
      const lists = new Map<string, { rel: string; size: number }[] | null>();
      for (const [label, root] of roots) lists.set(label, await listFiles(root));
      const filesBytes = [...lists.values()].reduce((s, l) => s + (l ?? []).reduce((a, f) => a + f.size, 0), 0);
      const dbBytes = Number((await client.query("SELECT pg_database_size(current_database()) AS n")).rows[0]!.n);
      const need = 2 * (dbBytes + filesBytes) + (o.minFreeBytes ?? 0);
      const free = await (o.freeSpace ?? defaultFreeSpace)(tmpRoot);
      if (free < need) throw new SpaceError(`espaço livre insuficiente para o backup: ${Math.floor(free / 2 ** 20)} MB livres, precisa de ~${Math.ceil(need / 2 ** 20)} MB (banco + arquivos ×2 + folga) — nada foi gravado`);
      work = await makeTempDir(tmpRoot, TMP_PREFIX);

      // 3) banco + contagens na mesma foto
      stage = "banco";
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

      // 4) e 5) pacote cifrado em fluxo: dump, arquivos e o manifesto no fim
      stage = "pacote";
      const ibk = path.join(work, "backup.ibk");
      const enc = await EncryptWriter.open(ibk, o.publicKey);
      let encInfo: { bytes: number; sha256: string; md5: Buffer } | null = null;
      const proof = randomBytes(32);   // N-2: a marca do recibo — só dentro do manifesto cifrado
      const entries: BackupManifest["files"]["entries"] = []; let missing = 0; let skipped = 0; let includesFiles = true;
      let manifest: BackupManifest;
      try {
        const w = await ArchiveWriter.toSink({ write: (b) => enc.write(b), close: async () => { encInfo = await enc.close(); } });
        const dbEntry = await w.addFile(ENTRY.DB, "db.dump", dumpPath);
        for (const [label, root] of roots) {
          const list = lists.get(label);
          if (!list) { if (label === "private") includesFiles = false; continue; }   // pasta dos anexos ausente: o backup sai, mas a prontidão bloqueia
          for (const { rel } of list) {
            const name = `${label}/${rel}`;
            if (!safeEntryName(name)) { skipped++; continue; }   // nome fora do padrão: pulado e contado (B-8)
            const full = path.join(root, ...rel.split("/"));
            try { await stat(full); } catch { missing++; continue; }   // apagado entre a listagem e a cópia
            const r = await w.addFile(ENTRY.FILE, name, full); entries.push({ name, size: r.size, sha256: r.sha256 });
          }
        }
        manifest = { v: MANIFEST_VERSION, id, createdAt: now.toISOString(), lastMigration, proof: proof.toString("hex"),
          db: { name: "db.dump", bytes: dbEntry.size, sha256: dbEntry.sha256, tables },
          files: { roots: roots.map(([l]) => l), count: entries.length, bytes: entries.reduce((s, e) => s + e.size, 0), missing, skipped, entries } };
        await w.addBuffer(ENTRY.MANIFEST, "manifest.json", Buffer.from(JSON.stringify(manifest)));
        await w.close();
      } catch (e) { if (!encInfo) await enc.abort(); throw e; }   // N-8: fecha o descritor e apaga o parcial antes de limpar o temporário
      const info = encInfo as { bytes: number; sha256: string; md5: Buffer } | null;
      if (!info) throw new Error("a cifra do pacote não terminou");
      await rm(dumpPath, { force: true });   // o dump em claro sai do disco antes do envio

      stage = "enviar";
      const objectKey = backupObjectKey(now, id.slice(-8), o.prefix ?? "infinity/");
      await o.destination.put(objectKey, ibk, { bytes: info.bytes, md5: info.md5 });
      await audit({ actorType: "system", action: "backup.offsite.succeeded", entityType: "backup", entityId: objectKey,
        after: { destination: o.destination.id, objectKey, bytes: info.bytes, sha256: info.sha256, keyId, includesFiles, files: entries.length,
          filesBytes: manifest.files.bytes, missing, skipped, tables: Object.keys(tables).length, lastMigration,
          rows: Object.values(tables).reduce((s, n) => s + n, 0), proofHash: createHash("sha256").update(proof).digest("hex") } });

      // 7) retenção — só no modo `app`, só agora (depois do sucesso), nunca o recém-enviado. LGPD D-11 (R-08_L4 §4 e M-5 da revisão do #102):
      // nos DOIS modos, o backup mais velho que ainda está no destino (o que o sistema VIU — V-42) vai para `backup.retention.observed`; sem
      // conseguir listar ou apagar, `backup.retention.failed`. A prontidão (`BACKUP_RETENTION_MAX`) nunca trata "não observado" como pronto.
      let deleted = 0;
      try {
        const listed = await o.destination.list(o.prefix ?? "infinity/");
        let kept = listed.map((x) => x.key);
        if (o.retention.mode === "app") {
          const plan = planRetention(listed, o.retention, now);
          for (const k of plan.delete) if (k !== objectKey) { await o.destination.delete(k); deleted++; }
          kept = plan.keep;
        }
        const dates = kept.map(parseBackupKey).filter((d): d is Date => !!d && d.getTime() <= now.getTime() + 3_600_000);
        const oldestBackupAt = dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))).toISOString() : null;
        await audit({ actorType: "system", action: "backup.retention.observed", entityType: "backup", entityId: objectKey,
          after: { destination: o.destination.id, mode: o.retention.mode, oldestBackupAt, deleted } }).catch(() => undefined);
      } catch (e) {
        await audit({ actorType: "system", action: "backup.retention.failed", entityType: "backup", after: { destination: o.destination.id, mode: o.retention.mode, reason: shortReason(e) } }).catch(() => undefined);
      }
      return { status: "succeeded", objectKey, bytes: info.bytes, files: entries.length, deleted };
    } catch (e) {
      return fail(shortReason(e), stage, e instanceof DestinationFullError ? e.code : undefined);
    }
  } finally {
    if (work) await rm(work, { recursive: true, force: true }).catch(() => undefined);
    if (locked) await client.query("SELECT pg_advisory_unlock($1)", [BACKUP_LOCK_KEY]).catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}
