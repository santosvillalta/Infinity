/**
 * Nota fiscal emitida à mão — endurecimento da declaração (resíduos da revisão do #67; docs/07-lancamento/NF_EMITIDA_A_MAO.md §7),
 * escrito ANTES da correção:
 *  - a declaração no ambiente só vale com o REGISTRO na auditoria feito pelo comando (`pnpm ops:fiscal-declare`), com a mesma
 *    data e o mesmo responsável; revogada → BLOQUEADO;
 *  - B-1: "quem declarou" com letras de verdade (sem marcador, controle, invisível nem texto enorme) — fiscal e backup;
 *  - B-2: a data fiscal não é anterior à decisão do dono (2026-10-15); nenhuma data declarada antes de 2026;
 *  - B-3: dia inexistente, espaço, horário, vazia, só o responsável.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { runReadiness } from "@/modules/ops/readiness";

type Api = {
  declareManualInvoice?: (i: { by: string; now?: Date }) => Promise<{ declaredAt: string; by: string }>;
  revokeManualInvoice?: (i: { by: string; reason?: string; now?: Date }) => Promise<unknown>;
};
const api = async () => (await import("@/modules/fiscal/manual-invoice-declaration").catch(() => ({}))) as Api;
const PROD = { NODE_ENV: "production", APP_ENV: "", DATABASE_URL: "postgresql://x/y", NEXT_PUBLIC_SITE_URL: "https://loja.dominio-real.com.br",
  AUTH_URL: "https://loja.dominio-real.com.br", AUTH_SECRET: "Segredo-Forte-De-Teste-0123456789-abcdef", APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  CLIENT_IP_SOURCE: "x-real-ip" };
const fiscal = async (env: Record<string, string>) => (await runReadiness({ ...PROD, ...env } as never)).checks.find((c) => c.id === "FISCAL");
const NOW = new Date("2026-10-18T15:00:00Z");   // 12h em Brasília
const AT = "2026-10-18";

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); });
beforeEach(async () => { await db.auditLog.deleteMany({ where: { action: { startsWith: "fiscal." } } }); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("rastro da declaração (registro na auditoria)", () => {
  it("variável no ambiente SEM o registro do comando → BLOQUEADO, dizendo para rodar o comando", async () => {
    const c = await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" });
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).toMatch(/pnpm ops:fiscal-declare/);
  });
  it("com o registro (mesma data de Brasília e mesmo responsável) → PRONTO, com o texto de sempre", async () => {
    const { declareManualInvoice } = await api();
    expect(typeof declareManualInvoice).toBe("function");
    const r = await declareManualInvoice!({ by: "Eduardo (dono)", now: NOW });
    expect(r).toEqual({ declaredAt: AT, by: "Eduardo (dono)" });
    const c = await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" });
    expect(c?.status).toBe("READY");
    expect(c?.detail).toMatch(/nota emitida à mão, sob pedido e sempre para comprador CNPJ — declarado em 2026-10-18 por Eduardo \(dono\)/);
    expect(await db.auditLog.count({ where: { action: "fiscal.manual_invoice.declared" } })).toBe(1);
  });
  it("ambiente diferente do registro (outro responsável ou outra data) → BLOQUEADO", async () => {
    const { declareManualInvoice } = await api();
    await declareManualInvoice!({ by: "Eduardo (dono)", now: NOW });
    for (const env of [{ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Outra Pessoa" },
      { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-16", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }]) {
      const c = await fiscal(env);
      expect(c?.status, JSON.stringify(env)).toBe("BLOCKED");
      expect(c?.detail).toMatch(/não bate com o registro/);
    }
  });
  it("revogada (gatilho de reabertura) → BLOQUEADO na hora, mesmo com a variável; declarar de novo volta a valer", async () => {
    const { declareManualInvoice, revokeManualInvoice } = await api();
    await declareManualInvoice!({ by: "Eduardo (dono)", now: NOW });
    await revokeManualInvoice!({ by: "Eduardo (dono)", reason: "contador pediu NF-e automática", now: new Date(NOW.getTime() + 60_000) });
    const env = { FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" };
    expect((await fiscal(env))?.detail).toMatch(/revogad/);
    expect((await fiscal(env))?.status).toBe("BLOCKED");
    await declareManualInvoice!({ by: "Eduardo (dono)", now: new Date(NOW.getTime() + 120_000) });
    expect((await fiscal(env))?.status).toBe("READY");
  });
  it("o comando recusa responsável sem sentido e não grava nada", async () => {
    const { declareManualInvoice } = await api();
    await expect(declareManualInvoice!({ by: "TODO", now: NOW })).rejects.toThrow(/responsável|quem/i);
    expect(await db.auditLog.count({ where: { action: { startsWith: "fiscal." } } })).toBe(0);
  });
});

describe("B-1 — quem declarou tem de ser um nome", () => {
  it("FISCAL: marcador, controle, invisível, sem letras ou enorme → BLOQUEADO (antes ficavam PRONTO)", async () => {
    const { declareManualInvoice } = await api();
    if (declareManualInvoice) await declareManualInvoice({ by: "Eduardo (dono)", now: NOW });
    for (const by of ["TODO", "null", "undefined", "n/a", "...", "---", "000", "[CONFIGURAR_RESPONSAVEL]", "a\u0007bc", "​​​", "Edu\u001b[2Jardo", "x".repeat(81)]) {
      const c = await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: by });
      expect(c?.status, JSON.stringify(by)).toBe("BLOCKED");
      expect(c?.detail, JSON.stringify(by)).toMatch(/FISCAL_MANUAL_INVOICE_DECLARED_BY/);
    }
  });
  it("backup: BACKUP_PROTECTION_DECLARED_BY \"TODO\" → BLOQUEADO (mesma regra da classe de declarações)", async () => {
    const { generateBackupKeyPair } = await import("@/modules/backup/crypto");
    const S3 = { BACKUP_TARGET: "s3", BACKUP_PUBLIC_KEY: generateBackupKeyPair().publicKey, BACKUP_S3_ENDPOINT: "https://s3.exemplo-provedor.com",
      BACKUP_S3_BUCKET: "b", BACKUP_S3_ACCESS_KEY: "chave-de-teste", BACKUP_S3_SECRET_KEY: "segredo-de-teste",
      BACKUP_RESTORE_PROVEN_AT: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10), BACKUP_PROTECTION_DECLARED_AT: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10) };
    const c = (await runReadiness({ ...PROD, ...S3, BACKUP_PROTECTION_DECLARED_BY: "TODO" } as never)).checks.find((x) => x.id === "BACKUP_RESTORE");
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).toMatch(/BACKUP_PROTECTION_DECLARED/);
  });
});

describe("B-2/B-3 — datas declaradas", () => {
  it("FISCAL antes da decisão do dono (2026-10-14), dia inexistente, espaço, horário, vazia ou só o responsável → BLOQUEADO", async () => {
    for (const env of [{ FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-14", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" },
      { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-02-30", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" },
      { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-16 ", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" },
      { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-16T10:00", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" },
      { FISCAL_MANUAL_INVOICE_DECLARED_AT: "", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" },
      { FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }] as Record<string, string>[])
      expect((await fiscal(env))?.status, JSON.stringify(env)).toBe("BLOCKED");
    expect((await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-14", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }))?.detail).toMatch(/2026-10-15/);
  });
  it("nenhuma data declarada antes de 2026 (ALERTS 1900-01-01 → BLOQUEADO; antes ficava PRONTO)", async () => {
    const c = (await runReadiness({ ...PROD, ALERTS_CONFIGURED_AT: "1900-01-01" } as never)).checks.find((x) => x.id === "ALERTS");
    expect(c?.status).toBe("BLOCKED");
  });
});
