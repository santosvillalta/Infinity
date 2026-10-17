/**
 * R-04 — 2ª conferência de e584b78 (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §11), no banco, escrito ANTES da correção:
 *  - N-2: a prova usa a data, as tabelas e as linhas DA AUDITORIA; o recibo só vale com a MARCA aleatória que existe dentro do
 *    manifesto cifrado (a auditoria guarda só o hash dela) — recibo montado com o que está na auditoria é recusado;
 *  - N-7: restauração recusa papel membro de superusuário ou de pg_execute_server_program / pg_*_server_files;
 *  - N-8: erro no meio do pacote → a cifra é abortada (nada fica aberto nem sobra);
 *  - N-11: a varredura do backup só apaga o que o próprio processo criou (formato + marca);
 *  - N-4: a restauração apaga ao começar as sobras velhas dela mesma (formato + marca + mais de 6 h), e só elas.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { EncryptWriter, generateBackupKeyPair, protectPrivateKey } from "@/modules/backup/crypto";
import { runOffsiteBackup } from "@/modules/backup/backup.service";
import { restoreBackup } from "@/modules/backup/restore.service";
import { recordRestoreProof } from "@/modules/backup/proof.service";
import { DirBackupDestination } from "@/integrations/backup/dir/dir-backup-destination";
import { PgCliDumper } from "@/integrations/backup/pg/pg-cli-dumper";
import type { DbDumper } from "@/modules/backup/ports/db-dumper";

type PgClient = { connect(): Promise<void>; end(): Promise<void>; query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
const pg = createRequire(import.meta.url)("pg") as { Client: new (o: { connectionString: string }) => PgClient };
const SOURCE = process.env.DATABASE_URL!;
const base = new URL(SOURCE);
const adminUrl = Object.assign(new URL(base.href), { pathname: "/postgres" }).href;
const P = process.pid;
const ROLE = `infbk_r2_${P}`, ROLE_X = `infbk_r2x_${P}`, ROLE_S = `infbk_r2s_${P}`, SU = `infbk_r2su_${P}`, ROLE_C = `infbk_r2c_${P}`, ROLE_PASS = "senha-de-teste-do-papel";
const created: string[] = [];
const dbName = (tag: string) => `${base.pathname.slice(1)}_bkr2${tag}${P}_test`;
const urlAs = (name: string, role?: string) => { const u = Object.assign(new URL(base.href), { pathname: `/${name}` }); if (role) { u.username = role; u.password = ROLE_PASS; } return u.href; };
async function admin<T>(fn: (c: PgClient) => Promise<T>) { const c = new pg.Client({ connectionString: adminUrl }); await c.connect(); try { return await fn(c); } finally { await c.end(); } }
async function newDb(tag: string, owner?: string) { const n = dbName(tag); await admin(async (c) => { await c.query(`DROP DATABASE IF EXISTS "${n}"`); await c.query(`CREATE DATABASE "${n}"${owner ? ` OWNER "${owner}"` : ""}`); }); created.push(n); return n; }
function makeDumper() {
  if (spawnSync("pg_dump", ["--version"]).status === 0) return new PgCliDumper();
  const container = process.env.BACKUP_TEST_DOCKER_PG;
  if (container) return new PgCliDumper({ dockerContainer: container, mapUrl: (u) => { const x = new URL(u); x.hostname = "localhost"; x.port = "5432"; return x.href; } });
  throw new Error("sem pg_dump: instale o cliente do PostgreSQL 16 ou defina BACKUP_TEST_DOCKER_PG");
}
const dumper = makeDumper();
const PASS = "senha-de-teste-bem-comprida";
const MARKER = ".infinity-tmp";
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

let work = ""; let priv = ""; let up = ""; let dest = ""; let keyFile = ""; let pub = "";
beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed();
  work = mkdtempSync(path.join(tmpdir(), "infbkr2-")); priv = path.join(work, "private"); up = path.join(work, "uploads"); dest = path.join(work, "destino");
  mkdirSync(path.join(priv, "orders", "o1"), { recursive: true }); writeFileSync(path.join(priv, "orders", "o1", "nota.pdf"), "%PDF teste");
  mkdirSync(path.join(up, "products"), { recursive: true }); writeFileSync(path.join(up, "products", "img.webp"), "imagem");
  mkdirSync(dest, { recursive: true });
  const k = generateBackupKeyPair(); pub = k.publicKey;
  keyFile = path.join(work, "chave.chave-backup"); writeFileSync(keyFile, protectPrivateKey(k.privateKeyRaw, PASS, k.publicKey));
  await admin(async (c) => {
    for (const r of [ROLE, ROLE_X, ROLE_S, ROLE_C, SU]) await c.query(`DROP ROLE IF EXISTS "${r}"`).catch(() => undefined);
    for (const r of [ROLE, ROLE_X, ROLE_S]) await c.query(`CREATE ROLE "${r}" LOGIN PASSWORD '${ROLE_PASS}'`);
    await c.query(`GRANT pg_execute_server_program TO "${ROLE_X}"`);
    await c.query(`CREATE ROLE "${ROLE_C}" LOGIN CREATEROLE PASSWORD '${ROLE_PASS}'`);
    await c.query(`CREATE ROLE "${SU}" SUPERUSER NOLOGIN`); await c.query(`GRANT "${SU}" TO "${ROLE_S}"`);
  });
}, 120_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await admin(async (c) => { for (const n of created) await c.query(`DROP DATABASE IF EXISTS "${n}"`); for (const r of [ROLE, ROLE_X, ROLE_S, ROLE_C, SU]) await c.query(`DROP ROLE IF EXISTS "${r}"`); }).catch(() => undefined);
  rmSync(work, { recursive: true, force: true }); await truncateAll(); await db.$disconnect();
});
const opts = (over: Record<string, unknown> = {}) => ({ destination: new DirBackupDestination(dest), dumper, publicKey: pub, databaseUrl: SOURCE,
  roots: { private: priv, uploads: up }, retention: { mode: "provider" as const, daily: 14, weekly: 8, monthly: 12 }, tmpDir: work, ...over }) as Parameters<typeof runOffsiteBackup>[0];
const ibkFiles = () => (function walk(d: string): string[] { return readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ibk") ? [p] : []; }); })(dest);
const restoreOpts = (target: string, files: string, over: Record<string, unknown> = {}) => ({ file: ibkFiles().sort().pop()!, privateKeyFile: keyFile, passphrase: PASS,
  targetDatabaseUrl: target, productionDatabaseUrl: SOURCE, targetFilesDir: path.join(work, files), dumper, tmpDir: work, confirm: async () => true, ...over }) as never;

describe("N-2 — a prova vem da auditoria e da marca dentro do backup cifrado", () => {
  let receipt: Record<string, unknown> = {}; let success: { createdAt: Date; after: Record<string, unknown> } | null = null;
  it("o sucesso grava o total de linhas e SÓ o hash da marca (proofHash)", async () => {
    expect((await runOffsiteBackup(opts())).status).toBe("succeeded");
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "backup.offsite.succeeded" }, orderBy: { createdAt: "desc" } });
    success = { createdAt: a.createdAt, after: a.after as Record<string, unknown> };
    expect(Number(success.after.rows)).toBeGreaterThan(0);
    expect(String(success.after.proofHash ?? "")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("o recibo da restauração traz a marca (o hash dela é o da auditoria); a auditoria não tem a marca", async () => {
    const n = await newDb("ok", ROLE);
    receipt = await restoreBackup(restoreOpts(urlAs(n, ROLE), "r-ok")) as unknown as Record<string, unknown>;
    expect(String(receipt.proof ?? "")).toMatch(/^[0-9a-f]{64}$/);
    expect(sha(Buffer.from(String(receipt.proof), "hex"))).toBe(success!.after.proofHash);
    expect(JSON.stringify(success!.after)).not.toContain(String(receipt.proof));
  });
  it("recibo MONTADO com o que está na auditoria (sem a marca ou com marca errada) → recusado", async () => {
    const { proof: _p, ...semMarca } = receipt; void _p;
    await expect(recordRestoreProof(semMarca as never)).rejects.toThrow(/marca/i);
    await expect(recordRestoreProof({ ...receipt, proof: "0".repeat(64) } as never)).rejects.toThrow(/marca/i);
    expect(await db.auditLog.count({ where: { action: "backup.restore.verified" } })).toBe(0);
  });
  it("tabelas ou linhas diferentes das da auditoria → recusado; data do backup inventada → vale a da auditoria", async () => {
    await expect(recordRestoreProof({ ...receipt, rows: Number(receipt.rows) + 1 } as never)).rejects.toThrow(/não confere|contagens/i);
    await expect(recordRestoreProof({ ...receipt, tables: Number(receipt.tables) - 1 } as never)).rejects.toThrow(/não confere|contagens/i);
    await recordRestoreProof({ ...receipt, backupCreatedAt: "2020-01-01T00:00:00.000Z" } as never);
    const v = await db.auditLog.findFirstOrThrow({ where: { action: "backup.restore.verified" }, orderBy: { createdAt: "desc" } });
    const after = v.after as Record<string, unknown>;
    expect(after.backupCreatedAt).toBe(success!.createdAt.toISOString());
    expect(after).toMatchObject({ rows: success!.after.rows, tables: success!.after.tables });
    expect(JSON.stringify(after)).not.toContain(String(receipt.proof));
  });
});

describe("N-7 — papéis perigosos no banco alvo", () => {
  it("papel comum MEMBRO de pg_execute_server_program → recusado antes de abrir a chave", async () => {
    const n = await newDb("x", ROLE_X);
    await expect(restoreBackup(restoreOpts(urlAs(n, ROLE_X), "r-x"))).rejects.toThrow(/pg_execute_server_program/);
  });
  it("papel comum MEMBRO de um papel superusuário (poderia SET ROLE) → recusado", async () => {
    const n = await newDb("s", ROLE_S);
    await expect(restoreBackup(restoreOpts(urlAs(n, ROLE_S), "r-s"))).rejects.toThrow(/superusu/i);
  });
});

describe("N-8 / N-11 — temporários do backup", () => {
  it("erro no meio do pacote → a cifra é abortada e nenhuma pasta infinity-backup-* sobra", async () => {
    const t = mkdtempSync(path.join(work, "t8-"));
    const abort = vi.spyOn(EncryptWriter.prototype, "abort");
    const broken: DbDumper = { dump: (u, s, o) => dumper.dump(u, s, o), restore: (d, u) => dumper.restore(d, u),
      validate: async (p) => { await dumper.validate(p); rmSync(p); } };   // o dump some entre a validação e o pacote
    const r = await runOffsiteBackup(opts({ dumper: broken, tmpDir: t }));
    expect(r.status).toBe("failed");
    expect(abort).toHaveBeenCalled();
    expect(readdirSync(t).filter((n) => n.startsWith("infinity-backup-"))).toEqual([]);
    abort.mockRestore();
  });
  it("a varredura só apaga a sobra com o formato e a marca do próprio processo; a pasta infinity-backup-notas do técnico fica", async () => {
    const t = mkdtempSync(path.join(work, "t11-"));
    const notes = path.join(t, "infinity-backup-notas"); mkdirSync(notes); writeFileSync(path.join(notes, "importante.txt"), "do técnico");
    const dead = path.join(t, "infinity-backup-Ab12Cd"); mkdirSync(dead); writeFileSync(path.join(dead, MARKER), ""); writeFileSync(path.join(dead, "db.dump"), "sobra");
    const aged = new Date(Date.now() - 13 * 3_600_000); utimesSync(dead, aged, aged);   // 3ª conferência N3-5: só sobras com mais de 12 h
    expect((await runOffsiteBackup(opts({ tmpDir: t }))).status).toBe("succeeded");
    expect(existsSync(notes)).toBe(true);
    expect(existsSync(dead)).toBe(false);
  });
});

describe("N-4 — sobras da restauração", () => {
  it("ao começar (mesmo se for recusada depois), apaga as sobras infinity-restore-* com a marca e mais de 6 h; o resto fica", async () => {
    const t = mkdtempSync(path.join(work, "t4-"));
    const mk = (n: string, withMarker: boolean, hoursOld: number) => {
      const p = path.join(t, n); mkdirSync(p); writeFileSync(path.join(p, "pacote"), "em claro");
      if (withMarker) writeFileSync(path.join(p, MARKER), "");
      const when = new Date(Date.now() - hoursOld * 3_600_000); utimesSync(p, when, when); return p;
    };
    const old = mk("infinity-restore-Ab12Cd", true, 7), fresh = mk("infinity-restore-Qq11Ww", true, 1), notes = mk("infinity-restore-notas", false, 9);
    const n = await newDb("su4");
    await expect(restoreBackup(restoreOpts(urlAs(n), "r-su4", { tmpDir: t }))).rejects.toThrow(/superusu/i);
    expect([existsSync(old), existsSync(fresh), existsSync(notes)]).toEqual([false, true, true]);
  });
});

describe("3ª conferência (§12) — N3-2 e N3-5", () => {
  it("N3-2: papel comum com CREATEROLE (em PG ≤ 15 pode se dar pg_execute_server_program) → recusado antes de abrir a chave", async () => {
    const n = await newDb("c", ROLE_C);
    await expect(restoreBackup(restoreOpts(urlAs(n, ROLE_C), "r-c"))).rejects.toThrow(/CREATEROLE/);
  });
  it("N3-5: no servidor, a varredura só apaga sobra com mais de 12 h — a de outra execução recente (outro ambiente) fica", async () => {
    const t = mkdtempSync(path.join(work, "t35-"));
    const mk = (n: string, hoursOld: number) => {
      const p = path.join(t, n); mkdirSync(p); writeFileSync(path.join(p, MARKER), ""); writeFileSync(path.join(p, "db.dump"), "sobra");
      const when = new Date(Date.now() - hoursOld * 3_600_000); utimesSync(p, when, when); return p;
    };
    const recent = mk("infinity-backup-Rc3nt1", 1), old = mk("infinity-backup-0ld123", 13);
    expect((await runOffsiteBackup(opts({ tmpDir: t }))).status).toBe("succeeded");
    expect([existsSync(recent), existsSync(old)]).toEqual([true, false]);
  });
});
