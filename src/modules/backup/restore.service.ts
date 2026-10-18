/**
 * RESTAURAÇÃO do backup fora do PC (R-04; docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.3, §10 e §11). Roda no COMPUTADOR do dono ou
 * do técnico (a chave privada nunca vai ao servidor — revisão M-5). Ordem, do lado seguro:
 *  0. apaga sobras de restaurações interrompidas (formato + marca da ferramenta + mais de 6 h — 2ª conferência N-4);
 *  1. recusas ANTES de abrir a chave: banco alvo = produção (URL ou mesma identidade do servidor/banco — B-1), banco alvo com
 *     qualquer objeto, papel do alvo SUPERUSUÁRIO ou MEMBRO de superusuário / de papel que executa comando ou mexe em arquivo do
 *     servidor, ou com CREATEROLE (um backup forjado faria isso — M-1, N-7, N3-2), pasta alvo com conteúdo ou ilegível (B-10);
 *  2. abre a chave privada com a senha; decifra o `.ibk` inteiro numa pasta temporária (bloco adulterado/cortado → para aqui);
 *     daqui até o fim, Ctrl+C ou sinal ao processo apaga o temporário e o `.parcial` antes de sair (N-4);
 *  3. extrai: dump para o temporário, arquivos para `<pasta>.parcial`; confere o SHA-256 de tudo contra o manifesto;
 *  4. MOSTRA o que vai restaurar (SHA-256 do `.ibk`, impressão da chave, data do backup, contagens) e só segue com a confirmação
 *     (revisão M-1) — um backup que abre não prova que veio da loja;
 *  5. restaura o banco no alvo (novo, vazio, papel comum; tudo numa transação) e compara as contagens de TODAS as tabelas;
 *  6. renomeia `<pasta>.parcial` e devolve o RECIBO — no servidor, `ops:backup-proof` grava a prova só se o recibo bater com um
 *     backup que a loja registrou, inclusive a MARCA de dentro do manifesto (`proof.service.ts`, N-2).
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { createRequire } from "node:module";
import { readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ENTRY, readArchive } from "./archive";
import { BackupIntegrityError, decryptFile, privateKeyId, unprotectPrivateKey } from "./crypto";
import { libpqUrl } from "./db-url";
import { cleanupOnSignal, makeTempDir, sweepTemp } from "./temp-guard";
import type { BackupManifest } from "./backup.service";
import type { DbDumper } from "./ports/db-dumper";

type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };
const MAX_MANIFEST = 64 * 1024 * 1024;   // B-3: manifesto absurdo não derruba a restauração na hora do desastre
const TMP_PREFIX = "infinity-restore-";
const STALE_RESTORE_MS = 6 * 3_600_000;
/**
 * Papéis cujo membro executa comando ou lê/grava arquivo no servidor do banco (2ª conferência N-7). Membro de um papel SUPERUSUÁRIO
 * também é recusado: ele pode `SET ROLE` para ele.
 */
const DANGEROUS_ROLES = ["pg_execute_server_program", "pg_write_server_files", "pg_read_server_files"];

export class RestoreRefusedError extends Error { override name = "RestoreRefusedError"; }

/** O que a restauração mostra ANTES de restaurar (e o que vai no recibo). */
export type RestorePreview = { backupId: string; backupCreatedAt: string; lastMigration: string | null; ibkSha256: string; keyId: string; tables: number; rows: number; files: number };
/**
 * Recibo da restauração conferida; o servidor grava a prova com ele (`ops:backup-proof`). Não abre nenhum backup: leva a MARCA que só
 * existe dentro do manifesto cifrado (2ª conferência N-2) — prova que alguém com a chave abriu este backup. Sem marca = backup antigo.
 */
export type RestoreReceipt = RestorePreview & { v: 1; kind: "infinity-backup-restore-receipt"; verifiedAt: string; proof: string | null };

export type RestoreOptions = {
  file: string; privateKeyFile: string; passphrase: string;
  targetDatabaseUrl: string; targetFilesDir: string;
  /** O banco de produção, quando conhecido (no servidor): o alvo nunca pode ser ele. No PC do dono pode faltar. */
  productionDatabaseUrl?: string;
  dumper: DbDumper; tmpDir?: string;
  /** Mostra o que vai ser restaurado e decide; sem ela, a restauração não segue (fail-closed). */
  confirm?: (info: RestorePreview) => Promise<boolean>;
};

function sameUrl(a: string, b: string) {
  const k = (u: string) => { const x = new URL(libpqUrl(u)); return `${x.hostname.toLowerCase()}:${x.port || "5432"}/${decodeURIComponent(x.pathname.slice(1))}`; };
  try { return k(a) === k(b); } catch { return false; }
}
async function withClient<T>(url: string, fn: (c: PgClient) => Promise<T>) {
  const c = new pg.Client({ connectionString: libpqUrl(url) }); await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
/** Identidade do banco pelo próprio servidor (não pelo texto do URL — B-1). */
const identity = (c: PgClient) => c.query(`SELECT current_database() AS d, coalesce(host(inet_server_addr()), 'socket') AS h, coalesce(inet_server_port(), 0) AS p`)
  .then((r) => `${r.rows[0]!.h}:${r.rows[0]!.p}/${r.rows[0]!.d}`);
/** Pasta com conteúdo, ou que não dá para ler (≠ "não existe") → recusa (B-10). */
async function dirProblem(dir: string) {
  try { return (await readdir(dir)).length > 0 ? "tem conteúdo" : null; }
  catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : "não pôde ser lida"; }
}
const exists = async (p: string) => { try { await stat(p); return true; } catch { return false; } };
async function sha256Of(file: string) { const h = createHash("sha256"); for await (const b of createReadStream(file)) h.update(b as Buffer); return h.digest("hex"); }
const ROLE_ADVICE = "Use um papel comum, sem esses vínculos, dono só do banco novo (Manual, capítulo 10), no TARGET_DATABASE_URL.";

export async function restoreBackup(o: RestoreOptions): Promise<RestoreReceipt> {
  const tmpRoot = o.tmpDir ?? tmpdir();
  await sweepTemp(tmpRoot, TMP_PREFIX, { olderThanMs: STALE_RESTORE_MS });   // 0) N-4: sobras de uma restauração interrompida
  // 1) recusas — antes de abrir a chave ou mexer em qualquer coisa
  if (o.productionDatabaseUrl && sameUrl(o.targetDatabaseUrl, o.productionDatabaseUrl))
    throw new RestoreRefusedError("Recusado: o banco alvo é o banco de produção (DATABASE_URL). Restaure num banco NOVO e vazio (TARGET_DATABASE_URL).");
  const partial = `${o.targetFilesDir}.parcial`;
  const dp = await dirProblem(o.targetFilesDir);
  if (dp || await exists(partial)) throw new RestoreRefusedError(`Recusado: a pasta de destino dos arquivos ${dp ?? "tem uma restauração parcial ao lado (.parcial)"}. Use uma pasta NOVA.`);
  const target = await withClient(o.targetDatabaseUrl, async (c) => ({
    ...(await c.query(`SELECT rolsuper AS s, rolcreaterole AS r FROM pg_roles WHERE rolname = current_user`)
      .then((x) => ({ superuser: Boolean(x.rows[0]?.s), createRole: Boolean(x.rows[0]?.r) }))),
    // N-7: membro (direto ou indireto) de um superusuário ou de um papel que executa comando / mexe em arquivo do servidor
    memberOf: (await c.query(`SELECT r.rolname AS n, r.rolsuper AS s FROM pg_roles r WHERE r.rolname <> current_user
      AND (r.rolsuper OR r.rolname = ANY($1::text[])) AND pg_has_role(current_user, r.oid, 'MEMBER') ORDER BY 1`, [DANGEROUS_ROLES])).rows
      .map((r) => ({ name: String(r.n), superuser: Boolean(r.s) })),
    objects: Number((await c.query(`SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' AND c.relkind IN ('r','p','v','m','S','f')`)).rows[0]!.n),
    id: await identity(c) }));
  if (target.superuser) throw new RestoreRefusedError("Recusado: o papel do banco alvo é SUPERUSUÁRIO — um backup forjado poderia executar comandos no servidor do banco. Crie um papel comum, dono só do banco novo (Manual, capítulo 10), e use-o no TARGET_DATABASE_URL.");
  const su = target.memberOf.find((r) => r.superuser);
  if (su) throw new RestoreRefusedError(`Recusado: o papel do banco alvo é membro de um papel SUPERUSUÁRIO (${su.name}) e pode agir como ele — um backup forjado poderia executar comandos no servidor do banco. ${ROLE_ADVICE}`);
  // 3ª conferência N3-2: CREATEROLE (em PostgreSQL ≤ 15 ele pode se dar pg_execute_server_program)
  if (target.createRole) throw new RestoreRefusedError(`Recusado: o papel do banco alvo tem CREATEROLE — no PostgreSQL até a versão 15 ele pode se dar o poder de executar comandos no servidor do banco, e um backup forjado faria isso. Crie o papel com NOCREATEROLE. ${ROLE_ADVICE}`);
  if (target.memberOf.length) throw new RestoreRefusedError(`Recusado: o papel do banco alvo é membro de ${target.memberOf.map((r) => r.name).join(", ")} — um backup forjado poderia executar comandos ou mexer em arquivos no servidor do banco. ${ROLE_ADVICE}`);
  if (target.objects > 0) throw new RestoreRefusedError(`Recusado: o banco alvo já tem ${target.objects} tabela(s) ou objeto(s). Restaure num banco NOVO e vazio.`);
  if (o.productionDatabaseUrl) {
    const prod = await withClient(o.productionDatabaseUrl, identity).catch(() => null);
    if (prod && prod === target.id) throw new RestoreRefusedError("Recusado: o banco alvo é o MESMO banco da produção (outro endereço, mesmo banco). Restaure num banco NOVO.");
  }

  // 2) chave + decifrar tudo antes de restaurar qualquer coisa
  const { privateKey } = unprotectPrivateKey(await readFile(o.privateKeyFile, "utf8"), o.passphrase);
  const keyId = privateKeyId(privateKey);
  const ibkSha256 = await sha256Of(o.file);
  const work = await makeTempDir(tmpRoot, TMP_PREFIX);
  let guarded = [work, partial];
  const offSignal = cleanupOnSignal(() => guarded);   // N-4: Ctrl+C / sinal → nada em claro fica para trás
  try {
    const archive = path.join(work, "pacote"); const dumpPath = path.join(work, "db.dump");
    await decryptFile(o.file, archive, privateKey);

    // 3) extrair e conferir contra o manifesto (último item do pacote)
    let manifest: BackupManifest | null = null; let dbSha = ""; const got = new Map<string, { size: number; sha256: string }>();
    let preview: RestorePreview;
    try {
      await readArchive(archive, async (e) => {
        if (manifest) throw new BackupIntegrityError("Pacote inválido: há entradas depois do manifesto.");
        if (e.type === ENTRY.DB) { if (dbSha) throw new BackupIntegrityError("Pacote inválido: dois dumps."); dbSha = (await e.copyTo(dumpPath)).sha256; }
        else if (e.type === ENTRY.FILE) { if (got.has(e.name)) throw new BackupIntegrityError("Pacote inválido: arquivo repetido."); got.set(e.name, { size: e.size, sha256: (await e.copyTo(path.join(partial, ...e.name.split("/")))).sha256 }); }
        else if (e.type === ENTRY.MANIFEST) {
          if (e.size > MAX_MANIFEST) throw new BackupIntegrityError("Pacote inválido: manifesto grande demais.");
          manifest = JSON.parse((await e.read()).toString("utf8")) as BackupManifest;
        }
      });
      const m = manifest as BackupManifest | null;
      if (!m || m.v !== 1) throw new BackupIntegrityError("Pacote sem manifesto (cortado) — nada foi restaurado.");
      if (!dbSha || dbSha !== m.db.sha256) throw new BackupIntegrityError("O dump do banco não confere com o manifesto — nada foi restaurado.");
      if (got.size !== m.files.entries.length) throw new BackupIntegrityError("A lista de arquivos não confere com o manifesto — nada foi restaurado.");
      for (const f of m.files.entries) {
        const g = got.get(f.name);
        if (!g || g.sha256 !== f.sha256 || g.size !== f.size) throw new BackupIntegrityError(`O arquivo ${f.name} não confere com o manifesto — nada foi restaurado.`);
      }
      preview = { backupId: m.id, backupCreatedAt: m.createdAt, lastMigration: m.lastMigration, ibkSha256, keyId,
        tables: Object.keys(m.db.tables).length, rows: Object.values(m.db.tables).reduce((s, n) => s + n, 0), files: m.files.count };
      // 4) mostrar e confirmar ANTES de tocar no banco
      if (!o.confirm || !(await o.confirm(preview))) throw new RestoreRefusedError("Restauração cancelada antes de começar — nada foi restaurado.");
    } catch (e) { await rm(partial, { recursive: true, force: true }); throw e; }
    const m = manifest as unknown as BackupManifest;

    // 5) banco: restaura no alvo (tudo numa transação) e confere TODAS as tabelas contra a foto do backup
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

    // 6) libera a pasta e devolve o recibo
    guarded = [work];   // daqui em diante a pasta restaurada é do técnico (conferida); o temporário continua guardado
    if (await exists(partial)) {
      try { await rename(partial, o.targetFilesDir); }
      catch { throw new Error(`O banco foi restaurado e conferido, mas a pasta não pôde ser renomeada: os arquivos conferidos estão em "${partial}" — renomeie-a para "${o.targetFilesDir}".`); }
    }
    const proof = typeof m.proof === "string" && /^[0-9a-f]{64}$/.test(m.proof) ? m.proof : null;
    return { v: 1, kind: "infinity-backup-restore-receipt", ...preview, verifiedAt: new Date().toISOString(), proof };
  } finally {
    offSignal();
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
