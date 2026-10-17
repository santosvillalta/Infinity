/**
 * RESTAURAÇÃO do backup fora do PC (R-04; docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.3). Ordem, do lado seguro:
 *  1. recusas ANTES de tudo: banco alvo = produção (`DATABASE_URL`), banco alvo com tabelas, pasta alvo com conteúdo;
 *  2. abre a chave privada com a senha; decifra o `.ibk` inteiro numa pasta temporária (bloco adulterado/cortado → para aqui);
 *  3. extrai: dump para o temporário, arquivos para `<pasta>.parcial`; confere o SHA-256 de tudo contra o manifesto;
 *  4. restaura o banco no alvo (novo e vazio) e compara as contagens de TODAS as tabelas com as da foto do backup;
 *  5. tudo igual → renomeia `<pasta>.parcial` para a pasta alvo e grava `backup.restore.verified` na auditoria (banco de produção).
 */
import { createRequire } from "node:module";
import { mkdtemp, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { audit } from "@/modules/audit/audit.service";
import { ENTRY, readArchive } from "./archive";
import { BackupIntegrityError, decryptFile, unprotectPrivateKey } from "./crypto";
import type { BackupManifest } from "./backup.service";
import type { DbDumper } from "./ports/db-dumper";

type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };

export class RestoreRefusedError extends Error { override name = "RestoreRefusedError"; }

export type RestoreOptions = {
  file: string; privateKeyFile: string; passphrase: string;
  targetDatabaseUrl: string; productionDatabaseUrl: string; targetFilesDir: string;
  dumper: DbDumper; tmpDir?: string; record?: boolean;
};

/** Mesmo banco? (host, porta e nome — usuário e senha não importam). */
function sameDatabase(a: string, b: string) {
  const k = (u: string) => { const x = new URL(u.split("?")[0]!); return `${x.hostname.toLowerCase()}:${x.port || "5432"}/${decodeURIComponent(x.pathname.slice(1))}`; };
  try { return k(a) === k(b); } catch { return false; }
}
async function withClient<T>(url: string, fn: (c: PgClient) => Promise<T>) {
  const c = new pg.Client({ connectionString: url.split("?")[0]! }); await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
const nonEmpty = async (dir: string) => { try { return (await readdir(dir)).length > 0; } catch { return false; } };
const exists = async (p: string) => { try { await stat(p); return true; } catch { return false; } };

export async function restoreBackup(o: RestoreOptions) {
  // 1) recusas — antes de abrir a chave ou mexer em qualquer coisa
  if (sameDatabase(o.targetDatabaseUrl, o.productionDatabaseUrl))
    throw new RestoreRefusedError("Recusado: o banco alvo é o banco de produção (DATABASE_URL). Restaure num banco NOVO e vazio (TARGET_DATABASE_URL).");
  const partial = `${o.targetFilesDir}.parcial`;
  if (await nonEmpty(o.targetFilesDir) || await exists(partial))
    throw new RestoreRefusedError("Recusado: a pasta de destino dos arquivos já tem conteúdo (ou sobrou uma restauração parcial). Use uma pasta NOVA.");
  const tables = await withClient(o.targetDatabaseUrl, async (c) =>
    Number((await c.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`)).rows[0]!.n));
  if (tables > 0) throw new RestoreRefusedError(`Recusado: o banco alvo já tem ${tables} tabela(s). Restaure num banco NOVO e vazio.`);

  // 2) chave + decifrar tudo antes de restaurar qualquer coisa
  const { privateKey } = unprotectPrivateKey(await readFile(o.privateKeyFile, "utf8"), o.passphrase);
  const work = await mkdtemp(path.join(o.tmpDir ?? tmpdir(), "infinity-restore-"));
  try {
    const archive = path.join(work, "pacote"); const dumpPath = path.join(work, "db.dump");
    await decryptFile(o.file, archive, privateKey);

    // 3) extrair e conferir contra o manifesto (último item do pacote)
    let manifest: BackupManifest | null = null; let dbSha = ""; const got = new Map<string, { size: number; sha256: string }>();
    try {
      await readArchive(archive, async (e) => {
        if (manifest) throw new BackupIntegrityError("Pacote inválido: há entradas depois do manifesto.");
        if (e.type === ENTRY.DB) { if (dbSha) throw new BackupIntegrityError("Pacote inválido: dois dumps."); dbSha = (await e.copyTo(dumpPath)).sha256; }
        else if (e.type === ENTRY.FILE) { if (got.has(e.name)) throw new BackupIntegrityError("Pacote inválido: arquivo repetido."); got.set(e.name, { size: e.size, sha256: (await e.copyTo(path.join(partial, ...e.name.split("/")))).sha256 }); }
        else if (e.type === ENTRY.MANIFEST) manifest = JSON.parse((await e.read()).toString("utf8")) as BackupManifest;
      });
      const m = manifest as BackupManifest | null;
      if (!m || m.v !== 1) throw new BackupIntegrityError("Pacote sem manifesto (cortado) — nada foi restaurado.");
      if (!dbSha || dbSha !== m.db.sha256) throw new BackupIntegrityError("O dump do banco não confere com o manifesto — nada foi restaurado.");
      if (got.size !== m.files.entries.length) throw new BackupIntegrityError("A lista de arquivos não confere com o manifesto — nada foi restaurado.");
      for (const f of m.files.entries) {
        const g = got.get(f.name);
        if (!g || g.sha256 !== f.sha256 || g.size !== f.size) throw new BackupIntegrityError(`O arquivo ${f.name} não confere com o manifesto — nada foi restaurado.`);
      }
    } catch (e) { await rm(partial, { recursive: true, force: true }); throw e; }
    const m = manifest as unknown as BackupManifest;

    // 4) banco: restaura no alvo e confere TODAS as tabelas contra a foto do backup
    try {
      await o.dumper.restore(dumpPath, o.targetDatabaseUrl);
      const diffs = await withClient(o.targetDatabaseUrl, async (c) => {
        const out: string[] = [];
        for (const [t, n] of Object.entries(m.db.tables)) {
          const r = await c.query(`SELECT count(*)::bigint AS n FROM "${t.replace(/"/g, '""')}"`).then((x) => Number(x.rows[0]!.n), () => -1);
          if (r !== n) out.push(`${t}: backup ${n}, restaurado ${r < 0 ? "ausente" : r}`);
        }
        return out;
      });
      if (diffs.length) throw new BackupIntegrityError(`As contagens do banco restaurado não conferem (${diffs.slice(0, 5).join("; ")}). A pasta não foi liberada; confira antes de usar.`);
    } catch (e) { await rm(partial, { recursive: true, force: true }); throw e; }

    // 5) libera a pasta e registra a prova
    if (await exists(partial)) await rename(partial, o.targetFilesDir);
    const rows = Object.values(m.db.tables).reduce((s, n) => s + n, 0);
    if (o.record !== false)
      await audit({ actorType: "system", action: "backup.restore.verified", entityType: "backup", entityId: m.id,
        after: { backupId: m.id, backupCreatedAt: m.createdAt, lastMigration: m.lastMigration, tables: Object.keys(m.db.tables).length, rows, files: m.files.count, filesBytes: m.files.bytes } });
    return { backupId: m.id, backupCreatedAt: m.createdAt, tablesChecked: Object.keys(m.db.tables).length, rows, files: m.files.count };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
