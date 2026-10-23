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
import { PassThrough } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { runReadiness } from "@/modules/ops/readiness";

type Via = "terminal" | "ensaio";
type Api = {
  declareManualInvoice?: (i: { by: string; via: Via; now?: Date }) => Promise<{ declaredAt: string; by: string }>;
  revokeManualInvoice?: (i: { by: string; reason?: string; via: Via; now?: Date }) => Promise<unknown>;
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
    const r = await declareManualInvoice!({ by: "Eduardo (dono)", via: "terminal", now: NOW });
    expect(r).toMatchObject({ declaredAt: AT, by: "Eduardo (dono)", registro: expect.any(String) });   // devolve também o id gravado (o aviso ao dono aponta para ele)
    const c = await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" });
    expect(c?.status).toBe("READY");
    expect(c?.detail).toMatch(/nota emitida à mão, sob pedido e sempre para comprador CNPJ — declarado em 2026-10-18 por Eduardo \(dono\)/);
    expect(await db.auditLog.count({ where: { action: "fiscal.manual_invoice.declared" } })).toBe(1);
  });
  it("ambiente diferente do registro (outro responsável ou outra data) → BLOQUEADO", async () => {
    const { declareManualInvoice } = await api();
    await declareManualInvoice!({ by: "Eduardo (dono)", via: "terminal", now: NOW });
    for (const env of [{ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Outra Pessoa" },
      { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-16", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }]) {
      const c = await fiscal(env);
      expect(c?.status, JSON.stringify(env)).toBe("BLOCKED");
      expect(c?.detail).toMatch(/não bate com o registro/);
    }
  });
  it("revogada (gatilho de reabertura) → BLOQUEADO na hora, mesmo com a variável; declarar de novo volta a valer", async () => {
    const { declareManualInvoice, revokeManualInvoice } = await api();
    await declareManualInvoice!({ by: "Eduardo (dono)", via: "terminal", now: NOW });
    await revokeManualInvoice!({ by: "Eduardo (dono)", reason: "contador pediu NF-e automática", via: "terminal", now: new Date(NOW.getTime() + 60_000) });
    const env = { FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" };
    expect((await fiscal(env))?.detail).toMatch(/revogad/);
    expect((await fiscal(env))?.status).toBe("BLOCKED");
    await declareManualInvoice!({ by: "Eduardo (dono)", via: "terminal", now: new Date(NOW.getTime() + 120_000) });
    expect((await fiscal(env))?.status).toBe("READY");
  });
  it("o comando recusa responsável sem sentido e não grava nada", async () => {
    const { declareManualInvoice } = await api();
    await expect(declareManualInvoice!({ by: "TODO", via: "terminal", now: NOW })).rejects.toThrow(/responsável|quem/i);
    expect(await db.auditLog.count({ where: { action: { startsWith: "fiscal." } } })).toBe(0);
  });
});

describe("B-1 — quem declarou tem de ser um nome", () => {
  it("FISCAL: marcador, controle, invisível, sem letras ou enorme → BLOQUEADO (antes ficavam PRONTO)", async () => {
    const { declareManualInvoice } = await api();
    if (declareManualInvoice) await declareManualInvoice({ by: "Eduardo (dono)", via: "terminal", now: NOW });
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

// ---------------------------------------------------------------- 2ª rodada: revisão do #88 (NF_EMITIDA_A_MAO.md §8)
type Io = { input: PassThrough & { isTTY: boolean }; output: PassThrough & { isTTY: boolean }; interactive: boolean };
type Deps = { databaseName?: () => Promise<string>; out?: (s: string) => void; err?: (s: string) => void };
type Cli = { runFiscalDeclare?: (argv: string[], io?: Partial<Io>, deps?: Deps) => Promise<number> };
const cli = async () => (await import("../../scripts/ops/fiscal-declare-cli").catch(() => ({}))) as Cli;
const fakeTty = (typed?: string): Io => {
  const input = Object.assign(new PassThrough(), { isTTY: true }); const output = Object.assign(new PassThrough(), { isTTY: true });
  output.resume(); if (typed !== undefined) setTimeout(() => input.write(`${typed}\r`), 40);
  return { input, output, interactive: true };
};
const withEnv = async <T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> => {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};
const TEST_ENV = { NODE_ENV: "test", APP_ENV: "test", FISCAL_DECLARE_CONFIRM: undefined };
const fiscalRows = () => db.auditLog.findMany({ where: { action: { startsWith: "fiscal." } }, orderBy: { createdAt: "asc" } });
const run = async (argv: string[], io?: Partial<Io>, deps: Deps = {}) => {
  const { runFiscalDeclare } = await cli();
  expect(typeof runFiscalDeclare).toBe("function");
  const out: string[] = []; const err: string[] = [];
  const code = await runFiscalDeclare!(argv, io ?? { interactive: false }, { out: (s) => out.push(s), err: (s) => err.push(s), ...deps });
  return { code, out: out.join("\n"), err: err.join("\n") };
};
const declaredAt = (out: string) => /FISCAL_MANUAL_INVOICE_DECLARED_AT=(\d{4}-\d{2}-\d{2})/.exec(out)?.[1] ?? "?";

describe("S-1 — só vale o registro confirmado num terminal", () => {
  it("terminal + DECLARO → registra via terminal, mostra as linhas; a prontidão fica PRONTA com elas", async () => {
    const r = await withEnv(TEST_ENV, () => run(["--por", "Eduardo (dono)"], fakeTty("DECLARO")));
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/FISCAL_MANUAL_INVOICE_DECLARED_BY="Eduardo \(dono\)"/);
    const rows = await fiscalRows();
    expect(rows).toHaveLength(1);
    const after = rows[0]!.after as { via?: string; origem?: Record<string, unknown> };
    expect(after.via).toBe("terminal");
    expect(after.origem && Object.keys(after.origem).sort()).toEqual(["appEnv", "maquina", "nodeEnv", "terminal", "usuarioSistema"]);
    expect((await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: declaredAt(r.out), FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }))?.status).toBe("READY");
  }, 10_000);
  it("terminal + SIM (palavra antiga) → nada registrado", async () => {
    const r = await withEnv(TEST_ENV, () => run(["--por", "Eduardo (dono)"], fakeTty("SIM")));
    expect(r.code).not.toBe(0);
    expect(await fiscalRows()).toHaveLength(0);
  }, 10_000);
  it("sem terminal em PRODUÇÃO, mesmo com a variável e a palavra certa → recusado, nada registrado", async () => {
    const r = await withEnv({ NODE_ENV: "production", APP_ENV: "", FISCAL_DECLARE_CONFIRM: "DECLARO" }, () => run(["--por", "Eduardo (dono)"]));
    expect(r.code).not.toBe(0);
    expect(await fiscalRows()).toHaveLength(0);
  });
  it("sem terminal com APP_ENV=test mas banco que NÃO é _test (o atalho da revisão) → recusado, nada registrado", async () => {
    const r = await withEnv({ ...TEST_ENV, FISCAL_DECLARE_CONFIRM: "DECLARO" },
      () => run(["--por", "Eduardo (dono)"], { interactive: false }, { databaseName: async () => "infinity_store" }));
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/_test/);
    expect(await fiscalRows()).toHaveLength(0);
  });
  it("ensaio sem terminal num banco _test → registra via ENSAIO, que NÃO libera a trava", async () => {
    const r = await withEnv({ ...TEST_ENV, FISCAL_DECLARE_CONFIRM: "DECLARO" }, () => run(["--por", "Eduardo (dono)"]));
    expect(r.code).toBe(0);
    expect(((await fiscalRows())[0]!.after as { via?: string }).via).toBe("ensaio");
    const c = await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: declaredAt(r.out), FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" });
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).toMatch(/ensaio/i);
  });
  it("registro da 1ª rodada (sem `via`) não vale", async () => {
    await db.auditLog.create({ data: { actorType: "system", action: "fiscal.manual_invoice.declared", entityType: "fiscal", entityId: "manual_invoice",
      after: { declaredAt: AT, by: "Eduardo (dono)" } } });
    expect((await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }))?.status).toBe("BLOCKED");
  });
});

describe("S-2 — opção errada nunca declara; revogar pede REVOGAR", () => {
  it("--revoke / --revogar=sim / --por --motivo depois de uma declaração → recusado, nada novo", async () => {
    await withEnv(TEST_ENV, () => run(["--por", "Eduardo (dono)"], fakeTty("DECLARO")));
    for (const argv of [["--revoke", "--por", "Eduardo (dono)"], ["--revogar=sim", "--por", "Eduardo (dono)"], ["--por", "--motivo", "x"]]) {
      const r = await withEnv(TEST_ENV, () => run(argv, fakeTty("DECLARO")));
      expect(r.code, JSON.stringify(argv)).toBe(2);
    }
    expect(await fiscalRows()).toHaveLength(1);
  }, 15_000);
  it("revogar no terminal com REVOGAR → BLOQUEADO; com DECLARO → nada", async () => {
    const d = await withEnv(TEST_ENV, () => run(["--por", "Eduardo (dono)"], fakeTty("DECLARO")));
    const env = { FISCAL_MANUAL_INVOICE_DECLARED_AT: declaredAt(d.out), FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" };
    expect((await withEnv(TEST_ENV, () => run(["--revogar", "--por", "Eduardo (dono)"], fakeTty("DECLARO")))).code).not.toBe(0);
    expect((await fiscal(env))?.status).toBe("READY");
    expect((await withEnv(TEST_ENV, () => run(["--revogar", "--por", "Eduardo (dono)", "--motivo", "ensaio"], fakeTty("REVOGAR")))).code).toBe(0);
    expect((await fiscal(env))?.status).toBe("BLOCKED");
  }, 15_000);
});

describe("S-4/S-9/S-6/banco fora/S-3", () => {
  it("S-4: declarar e revogar no MESMO instante → conta como revogada", async () => {
    const at = new Date("2026-10-18T15:00:00Z");
    const base = { actorType: "system" as const, entityType: "fiscal", entityId: "manual_invoice", createdAt: at };
    await db.auditLog.create({ data: { ...base, action: "fiscal.manual_invoice.revoked", after: { revokedAt: AT, by: "Eduardo (dono)", via: "terminal" } } });
    await db.auditLog.create({ data: { ...base, action: "fiscal.manual_invoice.declared", after: { declaredAt: AT, by: "Eduardo (dono)", via: "terminal" } } });
    expect((await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }))?.status).toBe("BLOCKED");
    // três no mesmo instante (declara, revoga, declara): a revogação não some por ler só os dois últimos
    await db.auditLog.create({ data: { ...base, action: "fiscal.manual_invoice.declared", after: { declaredAt: AT, by: "Eduardo (dono)", via: "terminal" } } });
    expect((await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }))?.status).toBe("BLOCKED");
  });
  it("S-4: duas declarações no mesmo instante (sem revogação) → BLOQUEADO, pede declarar de novo", async () => {
    const base = { actorType: "system" as const, entityType: "fiscal", entityId: "manual_invoice", createdAt: new Date("2026-10-18T15:00:00Z") };
    await db.auditLog.create({ data: { ...base, action: "fiscal.manual_invoice.declared", after: { declaredAt: AT, by: "Eduardo (dono)", via: "terminal" } } });
    await db.auditLog.create({ data: { ...base, action: "fiscal.manual_invoice.declared", after: { declaredAt: AT, by: "Outra Pessoa", via: "terminal" } } });
    const c = await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" });
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).toMatch(/mesmo instante/);
  });
  it("S-9: o que vem do registro sai sem caractere de controle (um registro forjado com ESC não reescreve o terminal)", async () => {
    await db.auditLog.create({ data: { actorType: "system", action: "fiscal.manual_invoice.declared", entityType: "fiscal", entityId: "manual_invoice",
      after: { declaredAt: "2026-10-18\u001b[2J", by: "Edu\u001b[2Jardo\r\nPRONTO", via: "terminal" } } });
    const c = await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" });
    expect(c?.status).toBe("BLOCKED");
    expect(c?.detail).not.toMatch(/[\u0000-\u001f\u007f]/);
  });
  it("S-6: NFC e espaço especial no ambiente não tornam diferente o mesmo nome", async () => {
    const { declareManualInvoice } = await api();
    await declareManualInvoice!({ by: "José da Silva", via: "terminal", now: NOW });
    for (const by of ["José da Silva", "José da Silva"])
      expect((await fiscal({ FISCAL_MANUAL_INVOICE_DECLARED_AT: AT, FISCAL_MANUAL_INVOICE_DECLARED_BY: by }))?.status, JSON.stringify(by)).toBe("READY");
  });
  it("banco fora do ar → FISCAL BLOQUEADO, mesmo com a declaração certa", async () => {
    const { requireFiscalRecord } = (await import("@/modules/ops/readiness")) as unknown as { requireFiscalRecord?: (c: unknown[], e: unknown, down?: boolean) => Promise<void> };
    expect(typeof requireFiscalRecord).toBe("function");
    const checks = [{ id: "FISCAL", area: "fiscal", label: "Nota fiscal", status: "READY", detail: "ok" }];
    await requireFiscalRecord!(checks, {}, true);
    expect(checks[0]).toMatchObject({ status: "BLOCKED", detail: expect.stringMatching(/banco fora do ar/) });
  });
  it("S-3: a declaração aparece no relatório de segurança, com como foi confirmada", async () => {
    await withEnv(TEST_ENV, () => run(["--por", "Eduardo (dono)"], fakeTty("DECLARO")));
    const { securityAuditSummary } = await import("@/modules/ops/security-audit");
    const s = await securityAuditSummary({ since: new Date(Date.now() - 3_600_000) });
    expect(s.groups.find((g) => g.items.some((i) => i.action === "fiscal.manual_invoice.declared"))?.title).toBe("Loja e integrações");
    const line = s.recent.find((r) => r.action === "fiscal.manual_invoice.declared");
    expect(line?.actor).toMatch(/Eduardo \(dono\)/);
    expect(line?.detail).toMatch(/via: terminal/);
  }, 10_000);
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
