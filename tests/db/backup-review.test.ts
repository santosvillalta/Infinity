/**
 * R-04 — revisão independente de f4502d3 (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §10), no banco, escrito ANTES da correção:
 *  - A-1: S3 só conta com versionamento + bloqueio de objeto DECLARADOS; Google Drive no máximo AVISO;
 *  - M-2: a prova é amarrada à chave (keyId do ambiente = do último backup = da prova), com linhas > 0 e backup recente;
 *  - M-5: a prova só é gravada no servidor por um RECIBO que bate com um backup que a própria loja registrou;
 *  - M-1: restauração recusa alvo superusuário; mostra SHA/keyId antes e pode ser cancelada sem tocar em nada;
 *  - M-6: sem espaço livre → falha ANTES do dump; sobras de execuções mortas são apagadas;
 *  - B-8: arquivo com nome fora do padrão é pulado e contado; B-9: verde cita falha recente, 0 arquivos = AVISO.
 */
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { runReadiness } from "@/modules/ops/readiness";
import { generateBackupKeyPair, protectPrivateKey } from "@/modules/backup/crypto";
import { runOffsiteBackup } from "@/modules/backup/backup.service";
import { restoreBackup } from "@/modules/backup/restore.service";
import { DirBackupDestination } from "@/integrations/backup/dir/dir-backup-destination";
import { PgCliDumper } from "@/integrations/backup/pg/pg-cli-dumper";

type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };
const SOURCE = process.env.DATABASE_URL!;
const base = new URL(SOURCE);
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const ROLE = `infbk_rst_${process.pid}`, ROLE_PASS = "senha-de-teste-do-papel";
const created: string[] = [];
const dbName = (tag: string) => `${base.pathname.slice(1)}_bkr${tag}${process.pid}_test`;
const urlAs = (name: string, role?: boolean) => { const u = Object.assign(new URL(base.href), { pathname: `/${name}` }); if (role) { u.username = ROLE; u.password = ROLE_PASS; } return u.href; };
async function admin<T>(fn: (c: PgClient) => Promise<T>) { const c = new pg.Client({ connectionString: adminUrl }); await c.connect(); try { return await fn(c); } finally { await c.end(); } }
async function newDb(tag: string, owner?: string) { const n = dbName(tag); await admin(async (c) => { await c.query(`DROP DATABASE IF EXISTS "${n}"`); await c.query(`CREATE DATABASE "${n}"${owner ? ` OWNER "${owner}"` : ""}`); }); created.push(n); return n; }
async function tableCount(url: string) { const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return Number((await c.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`)).rows[0]!.n); } finally { await c.end(); } }
function makeDumper() {
  if (spawnSync("pg_dump", ["--version"]).status === 0) return new PgCliDumper();
  const container = process.env.BACKUP_TEST_DOCKER_PG;
  if (container) return new PgCliDumper({ dockerContainer: container, mapUrl: (u) => { const x = new URL(u); x.hostname = "localhost"; x.port = "5432"; return x.href; } });
  throw new Error("sem pg_dump: instale o cliente do PostgreSQL 16 ou defina BACKUP_TEST_DOCKER_PG");
}
const dumper = makeDumper();
const PASS = "senha-de-teste-bem-comprida";
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const keyIdOf = (pub: string) => createHash("sha256").update(Buffer.from(pub.slice("infbk1pub:".length), "base64url")).digest("hex").slice(0, 16);

let work = ""; let priv = ""; let up = ""; let dest = ""; let keyFile = ""; let pub = "";
const api = async () => ({ ...(await import("@/modules/backup/restore.service")) as Record<string, unknown>,
  ...(await import("@/modules/backup/proof.service").catch(() => ({}))) as Record<string, unknown> });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed();
  work = mkdtempSync(path.join(tmpdir(), "infbkr-")); priv = path.join(work, "private"); up = path.join(work, "uploads"); dest = path.join(work, "destino");
  mkdirSync(path.join(priv, "orders", "o1"), { recursive: true }); writeFileSync(path.join(priv, "orders", "o1", "nota.pdf"), "%PDF teste");
  mkdirSync(path.join(up, "products"), { recursive: true }); writeFileSync(path.join(up, "products", "img.webp"), "imagem");
  writeFileSync(path.join(up, "products", "nome com espaço.webp"), "nome fora do padrão");   // B-8
  mkdirSync(dest, { recursive: true });
  const k = generateBackupKeyPair(); pub = k.publicKey;
  keyFile = path.join(work, "chave.chave-backup"); writeFileSync(keyFile, protectPrivateKey(k.privateKeyRaw, PASS, k.publicKey));
  await admin(async (c) => { await c.query(`DROP ROLE IF EXISTS "${ROLE}"`).catch(() => undefined); await c.query(`CREATE ROLE "${ROLE}" LOGIN PASSWORD '${ROLE_PASS}'`); });
}, 120_000);
afterAll(async () => {
  await admin(async (c) => { for (const n of created) await c.query(`DROP DATABASE IF EXISTS "${n}"`); await c.query(`DROP ROLE IF EXISTS "${ROLE}"`); }).catch(() => undefined);
  rmSync(work, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});
const opts = (over: Record<string, unknown> = {}) => ({ destination: new DirBackupDestination(dest), dumper, publicKey: pub, databaseUrl: SOURCE,
  roots: { private: priv, uploads: up }, retention: { mode: "provider" as const, daily: 14, weekly: 8, monthly: 12 }, tmpDir: work, ...over }) as Parameters<typeof runOffsiteBackup>[0];
const ibkFiles = () => (function walk(d: string): string[] { return readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ibk") ? [p] : []; }); })(dest);

describe("backup: keyId, nomes fora do padrão, espaço e sobras", () => {
  it("o sucesso grava a keyId; o arquivo com nome fora do padrão é pulado e contado (B-8)", async () => {
    const r = await runOffsiteBackup(opts());
    expect(r.status).toBe("succeeded");
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "backup.offsite.succeeded" }, orderBy: { createdAt: "desc" } });
    expect(a.after).toMatchObject({ keyId: keyIdOf(pub), files: 2, skipped: 1 });
  });
  it("M-6: espaço livre insuficiente → falha ANTES do dump (nada enviado); sobras `infinity-backup-*` são apagadas ao começar", async () => {
    const before = ibkFiles().length;
    const r = await runOffsiteBackup(opts({ freeSpace: async () => 1024 }));
    expect(r.status).toBe("failed");
    expect(r.reason).toMatch(/espaço livre insuficiente/i);   // 2ª conferência N-9: não casar com o nome do arquivo de teste
    expect(ibkFiles()).toHaveLength(before);
    // sobra de uma execução morta: o formato e a marca que o próprio processo cria (2ª conferência N-11)
    const dead = path.join(work, "infinity-backup-Mort01"); mkdirSync(dead, { recursive: true });
    writeFileSync(path.join(dead, ".infinity-tmp"), ""); writeFileSync(path.join(dead, "db.dump"), "sobra");
    const aged = new Date(Date.now() - 13 * 3_600_000); utimesSync(dead, aged, aged);   // 3ª conferência N3-5: só sobras com mais de 12 h
    expect((await runOffsiteBackup(opts())).status).toBe("succeeded");
    expect(existsSync(dead)).toBe(false);
  });
});

describe("restauração (M-1) e recibo (M-5)", () => {
  let receipt: Record<string, unknown> = {};
  const ibk = () => ibkFiles().sort().pop()!;
  it("alvo SUPERUSUÁRIO → recusa antes de abrir a chave (um backup forjado executaria comandos no servidor do banco)", async () => {
    const n = await newDb("su");
    await expect(restoreBackup({ file: ibk(), privateKeyFile: keyFile, passphrase: PASS, targetDatabaseUrl: urlAs(n), productionDatabaseUrl: SOURCE,
      targetFilesDir: path.join(work, "r-su"), dumper, tmpDir: work } as never)).rejects.toThrow(/superusu/i);
    expect(await tableCount(urlAs(n))).toBe(0);
  });
  it("mostra SHA-256, keyId e data ANTES de restaurar; cancelar não toca em nada", async () => {
    const n = await newDb("cancel", ROLE); let seen: Record<string, unknown> | null = null;
    await expect(restoreBackup({ file: ibk(), privateKeyFile: keyFile, passphrase: PASS, targetDatabaseUrl: urlAs(n, true), productionDatabaseUrl: SOURCE,
      targetFilesDir: path.join(work, "r-cancel"), dumper, tmpDir: work, confirm: async (info: Record<string, unknown>) => { seen = info; return false; } } as never)).rejects.toThrow(/cancel/i);
    expect(seen).toMatchObject({ keyId: keyIdOf(pub), ibkSha256: expect.stringMatching(/^[0-9a-f]{64}$/), backupCreatedAt: expect.any(String) });
    expect(await tableCount(urlAs(n, true))).toBe(0);
    expect(existsSync(path.join(work, "r-cancel")) || existsSync(path.join(work, "r-cancel.parcial"))).toBe(false);
  });
  it("papel dono só do banco novo: restaura (tudo numa transação) e devolve um RECIBO sem segredo", async () => {
    const n = await newDb("ok", ROLE);
    const r = await restoreBackup({ file: ibk(), privateKeyFile: keyFile, passphrase: PASS, targetDatabaseUrl: urlAs(n, true), productionDatabaseUrl: SOURCE,
      targetFilesDir: path.join(work, "r-ok"), dumper, tmpDir: work, confirm: async () => true } as never) as unknown as Record<string, unknown>;
    expect(r).toMatchObject({ keyId: keyIdOf(pub), ibkSha256: createHash("sha256").update(readFileSync(ibk())).digest("hex") });
    expect(Number(r.rows)).toBeGreaterThan(0);
    expect(JSON.stringify(r)).not.toMatch(/senha|PRIVATE|chave-backup/i);
    expect(await db.auditLog.count({ where: { action: "backup.restore.verified" } })).toBe(0);   // a restauração (no PC) não grava na produção
    receipt = r;
  });
  it("recibo que não bate com um backup da loja (SHA, keyId, linhas 0, velho) → recusado; o certo grava a prova com keyId e SHA", async () => {
    const { recordRestoreProof } = await api() as { recordRestoreProof: (r: unknown, now?: Date) => Promise<unknown> };
    expect(typeof recordRestoreProof).toBe("function");
    await expect(recordRestoreProof({ ...receipt, ibkSha256: "0".repeat(64) })).rejects.toThrow(/não corresponde/i);
    await expect(recordRestoreProof({ ...receipt, keyId: "f".repeat(16) })).rejects.toThrow(/não corresponde|chave/i);
    await expect(recordRestoreProof({ ...receipt, rows: 0 })).rejects.toThrow(/vazi|linhas/i);
    await expect(recordRestoreProof({ ...receipt, verifiedAt: new Date(Date.now() - 10 * DAY).toISOString() })).rejects.toThrow(/recibo|antig/i);
    await recordRestoreProof(receipt);
    const v = await db.auditLog.findFirstOrThrow({ where: { action: "backup.restore.verified" }, orderBy: { createdAt: "desc" } });
    expect(v.after).toMatchObject({ keyId: keyIdOf(pub), ibkSha256: receipt.ibkSha256 });
  });
});

describe("prontidão (A-1, M-2, B-9)", () => {
  const PROD = { NODE_ENV: "production", APP_ENV: "", DATABASE_URL: "postgresql://x/y", NEXT_PUBLIC_SITE_URL: "https://loja.dominio-real.com.br",
    AUTH_URL: "https://loja.dominio-real.com.br", AUTH_SECRET: "Segredo-Forte-De-Teste-0123456789-abcdef", APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"), CLIENT_IP_SOURCE: "x-real-ip" };
  const S3 = () => ({ BACKUP_TARGET: "s3", BACKUP_PUBLIC_KEY: pub, BACKUP_S3_ENDPOINT: "https://s3.exemplo-provedor.com", BACKUP_S3_BUCKET: "infinity-backup",
    BACKUP_S3_ACCESS_KEY: "chave-de-teste", BACKUP_S3_SECRET_KEY: "segredo-de-teste", BACKUP_RESTORE_PROVEN_AT: daysAgo(5) });
  const PROT = { BACKUP_PROTECTION_DECLARED_AT: daysAgo(5), BACKUP_PROTECTION_DECLARED_BY: "Eduardo (dono)" };
  const check = async (env: Record<string, string>, id: string) => (await runReadiness(env as never)).checks.find((c) => c.id === id);
  async function evidence(o: { keyId?: string; proofKeyId?: string; rows?: number; files?: number; backupDaysBeforeProof?: number; failedAfter?: boolean }) {
    await db.auditLog.deleteMany({ where: { action: { startsWith: "backup." } } });
    const now = Date.now();
    await db.auditLog.create({ data: { actorType: "system", action: "backup.offsite.succeeded", entityType: "backup", entityId: "k.ibk", createdAt: new Date(now - 3_600_000),
      after: { keyId: o.keyId ?? keyIdOf(pub), includesFiles: true, files: o.files ?? 2, sha256: "a".repeat(64) } } });
    await db.auditLog.create({ data: { actorType: "system", action: "backup.restore.verified", entityType: "backup", createdAt: new Date(now - 2 * DAY),
      after: { keyId: o.proofKeyId ?? keyIdOf(pub), rows: o.rows ?? 100, tables: 80, files: 2, ibkSha256: "a".repeat(64),
        backupCreatedAt: new Date(now - (2 + (o.backupDaysBeforeProof ?? 1)) * DAY).toISOString() } } });
    if (o.failedAfter) await db.auditLog.create({ data: { actorType: "system", action: "backup.offsite.failed", entityType: "backup", createdAt: new Date(now - 60_000), after: { reason: "rede caiu" } } });
  }
  beforeEach(async () => { await db.auditLog.deleteMany({ where: { action: { startsWith: "backup." } } }); });

  it("A-1: S3 sem a declaração de versionamento + bloqueio de objeto → BLOQUEADO; com → PRONTO", async () => {
    const c = await check({ ...PROD, ...S3() }, "BACKUP_RESTORE");
    expect(c?.status).toBe("BLOCKED"); expect(c?.detail).toMatch(/BACKUP_PROTECTION_DECLARED_AT/);
    expect((await check({ ...PROD, ...S3(), ...PROT }, "BACKUP_RESTORE"))?.status).toBe("READY");
  });
  it("A-1: Google Drive → no máximo AVISO (não resiste a quem invadir o servidor), e só com a declaração", async () => {
    const G = { BACKUP_TARGET: "gdrive", BACKUP_PUBLIC_KEY: pub, BACKUP_GDRIVE_CLIENT_ID: "c", BACKUP_GDRIVE_CLIENT_SECRET: "s", BACKUP_GDRIVE_REFRESH_TOKEN: "t",
      BACKUP_GDRIVE_FOLDER_ID: "pasta_de_teste_123", BACKUP_RESTORE_PROVEN_AT: daysAgo(5) };
    expect((await check({ ...PROD, ...G }, "BACKUP_RESTORE"))?.status).toBe("BLOCKED");
    const c = await check({ ...PROD, ...G, ...PROT }, "BACKUP_RESTORE");
    expect(c?.status).toBe("WARNING"); expect(c?.detail).toMatch(/não resiste/i);
  });
  it("M-2: tudo amarrado à mesma chave → PRONTO", async () => {
    await evidence({});
    expect(await check({ ...PROD, ...S3(), ...PROT }, "BACKUP_OFFSITE")).toMatchObject({ status: "READY" });
  });
  it("M-2: a chave pública do servidor mudou (≠ do último backup) → BLOQUEADO na hora", async () => {
    await evidence({ keyId: "1".repeat(16), proofKeyId: "1".repeat(16) });
    const c = await check({ ...PROD, ...S3(), ...PROT }, "BACKUP_OFFSITE");
    expect(c?.status).toBe("BLOCKED"); expect(c?.detail).toMatch(/chave/i);
  });
  it("M-2: prova feita com OUTRA chave, prova de banco vazio, ou de backup velho demais → BLOQUEADO", async () => {
    for (const o of [{ proofKeyId: "2".repeat(16) }, { rows: 0 }, { backupDaysBeforeProof: 30 }]) {
      await evidence(o);
      expect((await check({ ...PROD, ...S3(), ...PROT }, "BACKUP_OFFSITE"))?.status, JSON.stringify(o)).toBe("BLOCKED");
    }
  });
  it("B-9: verde, mas com falha depois do último sucesso → o texto cita a falha; 0 arquivos → AVISO", async () => {
    await evidence({ failedAfter: true });
    const c = await check({ ...PROD, ...S3(), ...PROT }, "BACKUP_OFFSITE");
    expect(c?.status).toBe("READY"); expect(c?.detail).toMatch(/falh/i);
    await evidence({ files: 0 });
    expect((await check({ ...PROD, ...S3(), ...PROT }, "BACKUP_OFFSITE"))?.status).toBe("WARNING");
  });
});
