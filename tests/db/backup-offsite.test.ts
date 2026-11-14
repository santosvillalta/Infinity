/**
 * R-04 — backup fora do PC, ponta a ponta (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §7), escrito ANTES do código:
 *  - backup do banco (numa foto só) + anexos privados + imagens locais → pacote cifrado com a chave PÚBLICA → destino (`dir` aqui);
 *  - restauração num banco `_test` NOVO e numa pasta NOVA, com a chave privada + senha: contagens por tabela e bytes dos arquivos
 *    iguais aos do backup → `backup.restore.verified` na auditoria;
 *  - backup adulterado → recusa ANTES de mexer no banco ou na pasta; banco alvo com tabelas, o próprio banco de produção ou pasta
 *    com conteúdo → recusa; destino que falha → `backup.offsite.failed` e nenhuma retenção; outro backup em curso → pula.
 * `pg_dump`/`pg_restore` de verdade: no CI estão no PATH (postgresql-client 16); no Windows, `BACKUP_TEST_DOCKER_PG=<container>`
 * usa os do container do Postgres local (`docker exec`). Sem nenhum dos dois, o teste FALHA (nunca pula em silêncio).
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { generateBackupKeyPair, protectPrivateKey } from "@/modules/backup/crypto";
import { BACKUP_LOCK_KEY, runOffsiteBackup } from "@/modules/backup/backup.service";
import { restoreBackup } from "@/modules/backup/restore.service";
import { DestinationFullError, type BackupDestination } from "@/modules/backup/ports/backup-destination";
import { DirBackupDestination } from "@/integrations/backup/dir/dir-backup-destination";
import { PgCliDumper } from "@/integrations/backup/pg/pg-cli-dumper";

type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };

const SOURCE = process.env.DATABASE_URL!;
const base = new URL(SOURCE);
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const tmpDb = (tag: string) => `${base.pathname.slice(1)}_bk${tag}${process.pid}_test`;
// M-1 (revisão): a restauração recusa alvo SUPERUSUÁRIO — os bancos de destino são de um papel comum, dono só do banco novo
const ROLE = `infbk_e2e_${process.pid}`, ROLE_PASS = "senha-de-teste-do-papel";
const urlOf = (name: string) => Object.assign(new URL(base.href), { pathname: `/${name}`, username: ROLE, password: ROLE_PASS }).href;

function makeDumper() {
  if (spawnSync("pg_dump", ["--version"]).status === 0) return new PgCliDumper();
  const container = process.env.BACKUP_TEST_DOCKER_PG;
  if (container) return new PgCliDumper({ dockerContainer: container,
    mapUrl: (u) => { const x = new URL(u); x.hostname = "localhost"; x.port = "5432"; return x.href; } });
  throw new Error("sem pg_dump: instale o cliente do PostgreSQL 16 ou defina BACKUP_TEST_DOCKER_PG (container do Postgres local)");
}

const PASS = "senha-de-teste-bem-comprida";
let work = ""; let priv = ""; let up = ""; let dest = ""; let keyFile = ""; let pub = "";
const dumper = makeDumper();
const created: string[] = [];
async function admin<T>(fn: (c: PgClient) => Promise<T>) { const c = new pg.Client({ connectionString: adminUrl }); await c.connect(); try { return await fn(c); } finally { await c.end(); } }
async function newDb(tag: string) { const n = tmpDb(tag); await admin(async (c) => { await c.query(`DROP DATABASE IF EXISTS "${n}"`); await c.query(`CREATE DATABASE "${n}" OWNER "${ROLE}"`); }); created.push(n); return urlOf(n); }
async function tableCount(url: string) { const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return Number((await c.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)).rows[0]!.n); } finally { await c.end(); } }
async function rows(url: string, table: string) { const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return Number((await c.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0]!.n); } finally { await c.end(); } }
const opts = (over: Partial<Parameters<typeof runOffsiteBackup>[0]> = {}) => ({
  destination: new DirBackupDestination(dest) as BackupDestination, dumper, publicKey: pub, databaseUrl: SOURCE,
  roots: { private: priv, uploads: up }, retention: { mode: "provider" as const, daily: 14, weekly: 8, monthly: 12 }, tmpDir: work, ...over });
const ibkFiles = () => (function walk(d: string): string[] { return readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ibk") ? [p] : []; }); })(dest);

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed();
  work = mkdtempSync(path.join(tmpdir(), "infbk-")); priv = path.join(work, "private"); up = path.join(work, "uploads"); dest = path.join(work, "destino");
  for (const [root, rel, body] of [[priv, "maintenance/a1/f1.jpg", "foto de manutenção (teste)"], [priv, "orders/o1/nota.pdf", "%PDF documento de teste"],
    [up, "products/p1/img.webp", "imagem de produto (teste)"]] as const) { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), body); }
  mkdirSync(dest, { recursive: true });
  const k = generateBackupKeyPair(); pub = k.publicKey;
  await admin(async (c) => { await c.query(`DROP ROLE IF EXISTS "${ROLE}"`).catch(() => undefined); await c.query(`CREATE ROLE "${ROLE}" LOGIN PASSWORD '${ROLE_PASS}'`); });
  keyFile = path.join(work, "chave-privada.chave-backup"); writeFileSync(keyFile, protectPrivateKey(k.privateKeyRaw, PASS, k.publicKey));
}, 120_000);
afterAll(async () => {
  await admin(async (c) => { for (const n of created) await c.query(`DROP DATABASE IF EXISTS "${n}"`); await c.query(`DROP ROLE IF EXISTS "${ROLE}"`); }).catch(() => undefined);
  rmSync(work, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});

describe("backup → restauração (banco e arquivos)", () => {
  let ibk = "";
  it("o backup sai cifrado para o destino, com os arquivos, e fica na auditoria (sem caminho do servidor)", async () => {
    const r = await runOffsiteBackup(opts());
    expect(r.status).toBe("succeeded");
    const files = ibkFiles(); expect(files).toHaveLength(1); ibk = files[0]!;
    const raw = readFileSync(ibk);
    expect(raw.subarray(0, 7).toString()).toBe("INFBK1\n");
    // cifrado de verdade: nada do conteúdo dos arquivos nem nomes de tabela aparecem em claro
    for (const s of ["foto de manutenção", "documento de teste", "products", "CREATE TABLE"]) expect(raw.includes(Buffer.from(s)), s).toBe(false);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "backup.offsite.succeeded" }, orderBy: { createdAt: "desc" } });
    const after = a.after as Record<string, unknown>;
    expect(after).toMatchObject({ destination: "dir", includesFiles: true, files: 3 });
    expect(JSON.stringify(after)).not.toContain(work);   // nenhum caminho do servidor na auditoria
  });

  it("restaura num banco NOVO e numa pasta NOVA: contagens por tabela e arquivos iguais; o RECIBO, levado ao servidor, registra a verificação", async () => {
    const target = await newDb("ok"); const outDir = path.join(work, "restaurado");
    const r = await restoreBackup({ file: ibk, privateKeyFile: keyFile, passphrase: PASS, targetDatabaseUrl: target, productionDatabaseUrl: SOURCE,
      targetFilesDir: outDir, dumper, tmpDir: work, confirm: async () => true } as never) as unknown as { tables: number; rows: number; files: number };
    expect(r.tables).toBeGreaterThan(20);
    expect(r.files).toBe(3);
    // (a auditoria do próprio backup e da verificação entrou DEPOIS da foto: fica de fora desta comparação direta; a restauração
    // já conferiu TODAS as tabelas contra as contagens da foto, no manifesto)
    for (const t of ["products", "users", "categories", "settings", "_prisma_migrations"]) expect(await rows(target, t), t).toBe(await rows(SOURCE, t));
    expect(readFileSync(path.join(outDir, "private/maintenance/a1/f1.jpg"), "utf8")).toBe("foto de manutenção (teste)");
    expect(readFileSync(path.join(outDir, "private/orders/o1/nota.pdf"), "utf8")).toBe("%PDF documento de teste");
    expect(readFileSync(path.join(outDir, "uploads/products/p1/img.webp"), "utf8")).toBe("imagem de produto (teste)");
    expect(existsSync(`${outDir}.parcial`)).toBe(false);
    // M-5 (revisão): a restauração (no computador do dono) não grava na produção; o recibo, no servidor, grava a prova
    expect(await db.auditLog.count({ where: { action: "backup.restore.verified" } })).toBe(0);
    const { recordRestoreProof } = await import("@/modules/backup/proof.service");
    await recordRestoreProof(r as never);
    const v = await db.auditLog.findFirst({ where: { action: "backup.restore.verified" } });
    expect(v?.after).toMatchObject({ files: 3 });
  });

  it("backup ADULTERADO (1 byte trocado) → recusa antes de mexer no banco ou na pasta", async () => {
    const bad = path.join(work, "adulterado.ibk"); const raw = Buffer.from(readFileSync(ibk)); raw[Math.floor(raw.length / 2)] ^= 0x01; writeFileSync(bad, raw);
    const target = await newDb("bad"); const outDir = path.join(work, "restaurado-bad");
    await expect(restoreBackup({ file: bad, privateKeyFile: keyFile, passphrase: PASS, targetDatabaseUrl: target, productionDatabaseUrl: SOURCE,
      targetFilesDir: outDir, dumper, tmpDir: work })).rejects.toThrow(/adulterad|íntegr/i);
    expect(await tableCount(target)).toBe(0);
    expect(existsSync(outDir) || existsSync(`${outDir}.parcial`)).toBe(false);
  });

  it("backup CORTADO (faltando o fim) e senha errada → recusa", async () => {
    const cut = path.join(work, "cortado.ibk"); const raw = readFileSync(ibk); writeFileSync(cut, raw.subarray(0, raw.length - 40));
    const target = await newDb("cut");
    await expect(restoreBackup({ file: cut, privateKeyFile: keyFile, passphrase: PASS, targetDatabaseUrl: target, productionDatabaseUrl: SOURCE,
      targetFilesDir: path.join(work, "r-cut"), dumper, tmpDir: work })).rejects.toThrow(/adulterad|íntegr|cortad|incomplet/i);
    await expect(restoreBackup({ file: ibk, privateKeyFile: keyFile, passphrase: "senha-errada-qualquer", targetDatabaseUrl: target, productionDatabaseUrl: SOURCE,
      targetFilesDir: path.join(work, "r-senha"), dumper, tmpDir: work })).rejects.toThrow(/senha/i);
    expect(await tableCount(target)).toBe(0);
  });

  it("recusa restaurar por cima: o banco de produção, um banco com tabelas e uma pasta com conteúdo", async () => {
    const base = { file: ibk, privateKeyFile: keyFile, passphrase: PASS, productionDatabaseUrl: SOURCE, dumper, tmpDir: work };
    await expect(restoreBackup({ ...base, targetDatabaseUrl: SOURCE, targetFilesDir: path.join(work, "r-prod") })).rejects.toThrow(/produção/i);
    const cheio = urlOf(tmpDb("ok"));   // o do 1º teste já tem as tabelas
    await expect(restoreBackup({ ...base, targetDatabaseUrl: cheio, targetFilesDir: path.join(work, "r-cheio") })).rejects.toThrow(/tabela/i);
    const target = await newDb("dir"); const outDir = path.join(work, "pasta-com-coisa"); mkdirSync(outDir); writeFileSync(path.join(outDir, "x.txt"), "x");
    await expect(restoreBackup({ ...base, targetDatabaseUrl: target, targetFilesDir: outDir })).rejects.toThrow(/pasta/i);
    expect(await tableCount(target)).toBe(0);
  });
});

describe("falhas do backup", () => {
  it("destino fora do ar → `backup.offsite.failed`, nada de retenção, temporários apagados", async () => {
    let deleted = 0;
    const broken: BackupDestination = { id: "dir", put: async () => { throw new Error("rede caiu (teste)"); }, list: async () => [], get: async () => undefined,
      delete: async () => { deleted++; } };
    const before = readdirSync(work).length;
    const r = await runOffsiteBackup(opts({ destination: broken, retention: { mode: "app", daily: 1, weekly: 0, monthly: 0 } }));
    expect(r.status).toBe("failed");
    expect(deleted).toBe(0);
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "backup.offsite.failed" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(a.after)).toMatch(/rede caiu/);
    expect(readdirSync(work).length).toBe(before);   // nenhum temporário sobrou
  });
  it("destino SEM ESPAÇO (Drive cheio) → falha com `cause: destination_full`, a frase em português e nenhuma retenção/apagamento", async () => {
    let deleted = 0;
    const full: BackupDestination = { id: "gdrive", put: async () => { throw new DestinationFullError("gdrive"); }, list: async () => [], get: async () => undefined,
      delete: async () => { deleted++; } };
    const before = readdirSync(work).length;
    const r = await runOffsiteBackup(opts({ destination: full, retention: { mode: "app", daily: 1, weekly: 0, monthly: 0 } }));
    expect(r.status).toBe("failed");
    expect(r.reason).toMatch(/Google Drive das cópias está sem espaço — libere espaço ou amplie o plano/);
    expect(deleted).toBe(0);   // sem espaço: NUNCA apagar cópia antiga para "abrir lugar" — quem decide é o dono
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "backup.offsite.failed" }, orderBy: { createdAt: "desc" } });
    expect(a.after).toMatchObject({ destination: "gdrive", stage: "enviar", cause: "destination_full" });
    expect(readdirSync(work).length).toBe(before);
    // um erro comum de rede continua SEM causa tipada
    const net: BackupDestination = { ...full, id: "dir", put: async () => { throw new Error("rede caiu (teste)"); } };
    await runOffsiteBackup(opts({ destination: net }));
    const b = await db.auditLog.findFirstOrThrow({ where: { action: "backup.offsite.failed" }, orderBy: { createdAt: "desc" } });
    expect((b.after as Record<string, unknown>).cause).toBeUndefined();
  });
  it("chave pública inválida → recusa ANTES do dump (nada enviado)", async () => {
    const n = ibkFiles().length;
    const r = await runOffsiteBackup(opts({ publicKey: "infbk1pub:invalida" }));
    expect(r.status).toBe("failed");
    expect(ibkFiles()).toHaveLength(n);
  });
  it("outro backup em curso (trava do Postgres ocupada) → este pula, sem registrar falha", async () => {
    const c = new pg.Client({ connectionString: SOURCE }); await c.connect();
    try {
      await c.query(`SELECT pg_advisory_lock($1)`, [BACKUP_LOCK_KEY]);
      const fails = await db.auditLog.count({ where: { action: "backup.offsite.failed" } });
      const r = await runOffsiteBackup(opts());
      expect(r.status).toBe("skipped");
      expect(await db.auditLog.count({ where: { action: "backup.offsite.failed" } })).toBe(fails);
    } finally { await c.query(`SELECT pg_advisory_unlock_all()`); await c.end(); }
  });
  it("retenção no modo `app`: apaga os antigos fora da janela, nunca o mais recente", async () => {
    const d = new DirBackupDestination(path.join(work, "destino-ret"));
    const r1 = await runOffsiteBackup(opts({ destination: d, retention: { mode: "app", daily: 1, weekly: 0, monthly: 0 }, now: new Date("2026-10-10T06:00:00Z") }));
    expect(r1.status).toBe("succeeded");
    const r2 = await runOffsiteBackup(opts({ destination: d, retention: { mode: "app", daily: 1, weekly: 0, monthly: 0 }, now: new Date("2026-10-12T06:00:00Z") }));
    expect(r2.status).toBe("succeeded");
    const left = await d.list("");
    expect(left.map((o) => o.key)).toEqual([r2.objectKey]);
  });
});
