/**
 * R-04 — backup fora do PC (docs/07-lancamento/R-04_BACKUP_FORA_DO_PC.md §2.4), escrito ANTES do código. Hoje uma DATA declarada
 * basta para a prontidão dizer que existe backup com restauração provada. Passa a exigir:
 *  - BACKUP_RESTORE (sem banco): destino FORA do servidor (`s3` ou `gdrive`, com as variáveis dele), a chave PÚBLICA do dono e a
 *    prova de restauração declarada há no máximo 92 dias (o teste é trimestral); `dir` em produção não é "fora do servidor";
 *  - BACKUP_OFFSITE (com banco, pela auditoria): backup bem-sucedido COM os arquivos há no máximo 36 h e restauração verificada
 *    há no máximo 92 dias.
 */
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { runReadiness } from "@/modules/ops/readiness";

const KEY = randomBytes(32).toString("base64");
const SECRET = "Segredo-Forte-De-Teste-0123456789-abcdef";
const PROD = { NODE_ENV: "production", APP_ENV: "", DATABASE_URL: "postgresql://x/y", NEXT_PUBLIC_SITE_URL: "https://loja.dominio-real.com.br",
  AUTH_URL: "https://loja.dominio-real.com.br", AUTH_SECRET: SECRET, APP_ENCRYPTION_KEY: KEY, CLIENT_IP_SOURCE: "x-real-ip", MP_HOMOLOGATED_AT: "2026-10-15" };
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const hoursAgo = (n: number) => new Date(Date.now() - n * 3_600_000);
/** Chave pública X25519 no formato do backup (`infbk1pub:` + base64url dos 32 bytes). */
const PUB = `infbk1pub:${generateKeyPairSync("x25519").publicKey.export({ format: "jwk" }).x}`;
/** Revisão (A-1): o destino só conta com as travas do provedor DECLARADAS; M-2: tudo amarrado à impressão da chave pública. */
const PROT = { BACKUP_PROTECTION_DECLARED_AT: daysAgo(5), BACKUP_PROTECTION_DECLARED_BY: "Eduardo (dono)" };
const KEYID = createHash("sha256").update(Buffer.from(PUB.slice("infbk1pub:".length), "base64url")).digest("hex").slice(0, 16);
const S3 = { ...PROT, BACKUP_TARGET: "s3", BACKUP_PUBLIC_KEY: PUB, BACKUP_S3_ENDPOINT: "https://s3.exemplo-provedor.com", BACKUP_S3_BUCKET: "infinity-backup",
  BACKUP_S3_ACCESS_KEY: "chave-de-teste", BACKUP_S3_SECRET_KEY: "segredo-de-teste" };
const GDRIVE = { ...PROT, BACKUP_TARGET: "gdrive", BACKUP_PUBLIC_KEY: PUB, BACKUP_GDRIVE_CLIENT_ID: "cliente-de-teste", BACKUP_GDRIVE_CLIENT_SECRET: "segredo-de-teste",
  BACKUP_GDRIVE_REFRESH_TOKEN: "token-de-teste", BACKUP_GDRIVE_FOLDER_ID: "pasta-de-teste" };
const check = async (env: Record<string, string>, id: string) => (await runReadiness(env as never)).checks.find((c) => c.id === id);

async function evidence(o: { backupAt?: Date; includesFiles?: boolean; restoreAt?: Date | null; failedAt?: Date }) {
  await db.auditLog.deleteMany({ where: { action: { startsWith: "backup." } } });
  if (o.backupAt) await db.auditLog.create({ data: { actorType: "system", action: "backup.offsite.succeeded", entityType: "backup", entityId: "infinity-teste.ibk",
    after: { destination: "s3", objectKey: "infinity-teste.ibk", bytes: 1234, includesFiles: o.includesFiles ?? true, files: 3, keyId: KEYID, sha256: "a".repeat(64) }, createdAt: o.backupAt } });
  if (o.failedAt) await db.auditLog.create({ data: { actorType: "system", action: "backup.offsite.failed", entityType: "backup", after: { destination: "s3", reason: "rede" }, createdAt: o.failedAt } });
  if (o.restoreAt) await db.auditLog.create({ data: { actorType: "system", action: "backup.restore.verified", entityType: "backup", entityId: "infinity-teste.ibk",
    after: { objectKey: "infinity-teste.ibk", tables: 40, rows: 500, files: 3, keyId: KEYID, ibkSha256: "a".repeat(64),
      backupCreatedAt: new Date(o.restoreAt.getTime() - 86_400_000).toISOString() }, createdAt: o.restoreAt } });
}

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("BACKUP_RESTORE — destino fora do servidor, chave pública e prova trimestral", () => {
  it("o problema do R-04: só a data declarada (sem destino nem chave) NÃO basta → BLOQUEADO, dizendo o que falta", async () => {
    const c = await check({ ...PROD, BACKUP_RESTORE_PROVEN_AT: daysAgo(3) }, "BACKUP_RESTORE");
    expect(c).toMatchObject({ status: "BLOCKED", ref: "R-04" });
    expect(c?.detail).toMatch(/BACKUP_TARGET/);
  });
  it("S3-compatível completo + chave pública + prova recente → PRONTO; Google Drive completo também", async () => {
    expect(await check({ ...PROD, ...S3, BACKUP_RESTORE_PROVEN_AT: daysAgo(10) }, "BACKUP_RESTORE")).toMatchObject({ status: "READY" });
    // Google Drive: no máximo AVISO — não resiste a quem invadir o servidor (A-1 da revisão)
    expect(await check({ ...PROD, ...GDRIVE, BACKUP_RESTORE_PROVEN_AT: daysAgo(10) }, "BACKUP_RESTORE")).toMatchObject({ status: "WARNING" });
  });
  it("pasta local (`dir`) em produção não é fora do servidor → BLOQUEADO", async () => {
    const c = await check({ ...PROD, BACKUP_TARGET: "dir", BACKUP_DIR_PATH: "/mnt/backup", BACKUP_PUBLIC_KEY: PUB, BACKUP_RESTORE_PROVEN_AT: daysAgo(10) }, "BACKUP_RESTORE");
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).toMatch(/fora do servidor/);
  });
  it("chave pública ausente ou inválida (inclusive uma chave PRIVADA colada por engano) → BLOQUEADO", async () => {
    for (const k of ["", "infbk1pub:curta", "nao-e-chave", '{"kind":"infinity-backup-private-key"}']) {
      const c = await check({ ...PROD, ...S3, BACKUP_PUBLIC_KEY: k, BACKUP_RESTORE_PROVEN_AT: daysAgo(10) }, "BACKUP_RESTORE");
      expect(c?.status, k).toBe("BLOCKED");
      expect(c?.detail, k).toMatch(/BACKUP_PUBLIC_KEY/);
    }
  });
  it("variável do destino faltando → BLOQUEADO, citando a variável", async () => {
    const c = await check({ ...PROD, ...S3, BACKUP_S3_SECRET_KEY: "", BACKUP_RESTORE_PROVEN_AT: daysAgo(10) }, "BACKUP_RESTORE");
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).toMatch(/BACKUP_S3_SECRET_KEY/);
    const g = await check({ ...PROD, ...GDRIVE, BACKUP_GDRIVE_FOLDER_ID: "", BACKUP_RESTORE_PROVEN_AT: daysAgo(10) }, "BACKUP_RESTORE");
    expect(g?.detail).toMatch(/BACKUP_GDRIVE_FOLDER_ID/);
  });
  it("prova de restauração com mais de 92 dias, ausente, inválida ou no futuro → BLOQUEADO", async () => {
    for (const d of [daysAgo(93), "", "ontem", "2999-01-01"]) {
      const c = await check({ ...PROD, ...S3, BACKUP_RESTORE_PROVEN_AT: d }, "BACKUP_RESTORE");
      expect(c?.status, d).toBe("BLOCKED");
      expect(c?.detail, d).toMatch(/BACKUP_RESTORE_PROVEN_AT/);
    }
    expect((await check({ ...PROD, ...S3, BACKUP_RESTORE_PROVEN_AT: daysAgo(92) }, "BACKUP_RESTORE"))?.status).toBe("READY");
  });
});

describe("BACKUP_OFFSITE — o backup do dia saiu, com os arquivos, e a restauração foi verificada (auditoria)", () => {
  const ENV = { ...PROD, ...S3, BACKUP_RESTORE_PROVEN_AT: daysAgo(10) };
  beforeEach(async () => { await db.auditLog.deleteMany({ where: { action: { startsWith: "backup." } } }); });

  it("sem nenhum backup registrado → BLOQUEADO", async () => {
    const c = await check(ENV, "BACKUP_OFFSITE");
    expect(c).toMatchObject({ status: "BLOCKED", ref: "R-04" });
  });
  it("backup com arquivos há 2 h e restauração verificada há 10 dias → PRONTO", async () => {
    await evidence({ backupAt: hoursAgo(2), restoreAt: hoursAgo(240) });
    expect(await check(ENV, "BACKUP_OFFSITE")).toMatchObject({ status: "READY" });
  });
  it("último backup há mais de 36 h → BLOQUEADO (e cita a falha mais recente, se houver)", async () => {
    await evidence({ backupAt: hoursAgo(40), restoreAt: hoursAgo(240), failedAt: hoursAgo(1) });
    const c = await check(ENV, "BACKUP_OFFSITE");
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).toMatch(/36 h/);
    expect(c?.detail).toMatch(/falh/);
  });
  it("backup SEM os arquivos → BLOQUEADO", async () => {
    await evidence({ backupAt: hoursAgo(2), includesFiles: false, restoreAt: hoursAgo(240) });
    expect((await check(ENV, "BACKUP_OFFSITE"))?.status).toBe("BLOCKED");
  });
  it("sem restauração verificada, ou verificada há mais de 92 dias → BLOQUEADO", async () => {
    await evidence({ backupAt: hoursAgo(2), restoreAt: null });
    expect((await check(ENV, "BACKUP_OFFSITE"))?.status).toBe("BLOCKED");
    await evidence({ backupAt: hoursAgo(2), restoreAt: new Date(Date.now() - 100 * DAY) });
    const c = await check(ENV, "BACKUP_OFFSITE");
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).toMatch(/restaura/);
  });
});
