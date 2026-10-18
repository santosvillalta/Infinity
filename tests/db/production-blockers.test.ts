/**
 * R-83 a R-86 — bloqueios de produção (revisão do sistema inteiro, 10/10; ordem autorizada pelo dono). Plano, impacto e
 * rollback: docs/07-lancamento/R-83_R-86_BLOQUEIOS_PRODUCAO.md.
 *  R-83: a prontidão não chega a PRONTO sem fiscal, backup com restore provado e alertas;
 *  R-84: identidade do runtime conferida; Checkout Pro não abre `homologation` em produção fora do servidor de homologação;
 *        scripts de demonstração/E2E só em banco `_test`;
 *  R-85: segredo fraco ou de exemplo não sobe em produção;
 *  R-86: cobrança direta religada é BLOQUEADA em produção.
 */
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { runReadiness, paymentPathCheck } from "@/modules/ops/readiness";
import { generateBackupKeyPair } from "@/modules/backup/crypto";
import { assertNotProduction } from "@/lib/runtime-guard";
import * as runtimeEnv from "@/lib/runtime-env";
import { register } from "@/instrumentation";
import { CheckoutProDisabledError, checkoutProOffered, openCheckoutSession, productionBlockers, setCheckoutProForTests } from "@/modules/payments/checkout-sessions.service";

const KEY = randomBytes(32).toString("base64");   // chave de verdade: bytes repetidos seriam "valor trivial"
const SECRET = "Segredo-Forte-De-Teste-0123456789-abcdef";
const PROD = { NODE_ENV: "production", APP_ENV: "", DATABASE_URL: "postgresql://x/y", NEXT_PUBLIC_SITE_URL: "https://loja.dominio-real.com.br",
  AUTH_URL: "https://loja.dominio-real.com.br", AUTH_SECRET: SECRET, APP_ENCRYPTION_KEY: KEY, CLIENT_IP_SOURCE: "x-real-ip", MP_HOMOLOGATED_AT: "2026-10-15" };
const check = async (env: Record<string, string>, id: string) => (await runReadiness(env as never)).checks.find((c) => c.id === id);
const fn = <T>(name: string) => (runtimeEnv as unknown as Record<string, T>)[name];

beforeAll(async () => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-83 — fiscal, backup e alertas entram na prontidão", () => {
  // decisão do dono (15/10/2026, "NF sim, é uma decisão minha"): nota emitida à mão, sob pedido e sempre para comprador CNPJ —
  // docs/07-lancamento/NF_EMITIDA_A_MAO.md. A trava aceita a declaração (data + responsável), no formato de BACKUP/ALERTS.
  it("FISCAL: sem a declaração da nota emitida à mão → BLOQUEADO (diz como declarar)", async () => {
    const c = await check(PROD, "FISCAL");
    expect(c).toMatchObject({ status: "BLOCKED", ref: "R-39" });
    expect(c?.detail).toMatch(/FISCAL_MANUAL_INVOICE_DECLARED_AT/);
  });
  it("FISCAL: data válida + responsável → PRONTO, com o texto da decisão (à mão, sob pedido, CNPJ, Etapa 27 pós-lançamento, limite do MEI)", async () => {
    // NF_EMITIDA_A_MAO.md §7: a declaração do ambiente só vale com o registro do comando (`pnpm ops:fiscal-declare`), mesma data e responsável
    const { declareManualInvoice } = await import("@/modules/fiscal/manual-invoice-declaration");
    await declareManualInvoice({ by: "Eduardo (dono)", via: "terminal", now: new Date("2026-10-15T15:00:00Z") });
    const c = await check({ ...PROD, FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-15", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo (dono)" }, "FISCAL");
    expect(c).toMatchObject({ status: "READY", ref: "R-39" });
    for (const t of ["à mão", "sob pedido", "CNPJ", "2026-10-15", "Eduardo (dono)", "Etapa 27", "MEI"]) expect(c?.detail, t).toContain(t);
  });
  it("FISCAL: data inválida, no futuro, ou sem responsável (ou responsável curto demais) → BLOQUEADO", async () => {
    for (const env of [{ FISCAL_MANUAL_INVOICE_DECLARED_AT: "ontem", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo" },
      { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2999-01-01", FISCAL_MANUAL_INVOICE_DECLARED_BY: "Eduardo" },
      { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-15" }, { FISCAL_MANUAL_INVOICE_DECLARED_AT: "2026-10-15", FISCAL_MANUAL_INVOICE_DECLARED_BY: " x " }] as Record<string, string>[])
      expect((await check({ ...PROD, ...env }, "FISCAL"))?.status, JSON.stringify(env)).toBe("BLOCKED");
  });
  it("BACKUP_RESTORE e ALERTS: sem data → BLOQUEADO; data válida → PRONTO; data inválida ou no futuro → BLOQUEADO", async () => {
    // R-04 (backup fora do PC): a data do BACKUP_RESTORE só vale com o destino fora do servidor e a chave pública, e por 92 dias
    // (o resto das regras novas está em tests/db/backup-readiness.test.ts)
    const recente = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
    const BACKUP = { BACKUP_PROTECTION_DECLARED_AT: recente, BACKUP_PROTECTION_DECLARED_BY: "Eduardo (dono)", BACKUP_TARGET: "s3", BACKUP_PUBLIC_KEY: generateBackupKeyPair().publicKey, BACKUP_S3_ENDPOINT: "https://s3.exemplo-provedor.com",
      BACKUP_S3_BUCKET: "infinity-backup", BACKUP_S3_ACCESS_KEY: "chave-de-teste", BACKUP_S3_SECRET_KEY: "segredo-de-teste" };
    for (const [id, key, extra] of [["BACKUP_RESTORE", "BACKUP_RESTORE_PROVEN_AT", BACKUP], ["ALERTS", "ALERTS_CONFIGURED_AT", {}]] as const) {
      expect((await check({ ...PROD, ...extra }, id))?.status, `${id} sem data`).toBe("BLOCKED");
      expect((await check({ ...PROD, ...extra, [key]: recente }, id))?.status, `${id} com data`).toBe("READY");
      expect((await check({ ...PROD, ...extra, [key]: "ontem" }, id))?.status, `${id} inválida`).toBe("BLOCKED");
      expect((await check({ ...PROD, ...extra, [key]: "2999-01-01" }, id))?.status, `${id} futura`).toBe("BLOCKED");
    }
  });
});

describe("R-84 — identidade do runtime", () => {
  it("RUNTIME: PRONTO só com NODE_ENV=production e APP_ENV vazio ou `production`", async () => {
    expect((await check(PROD, "RUNTIME"))?.status).toBe("READY");
    expect((await check({ ...PROD, APP_ENV: "production" }, "RUNTIME"))?.status).toBe("READY");
    for (const env of [{ APP_ENV: "staging-demo" }, { APP_ENV: "e2e" }, { APP_ENV: "homologation" }, { NODE_ENV: "development" }])
      expect((await check({ ...PROD, ...env }, "RUNTIME"))?.status, JSON.stringify(env)).toBe("BLOCKED");
  });

  it("Checkout Pro: `homologation` em produção só no servidor que se declara `APP_ENV=homologation`", () => {
    const blockers = productionBlockers as unknown as (e: string, c?: unknown, o?: unknown, runtime?: Record<string, string>) => string[];
    expect(blockers("homologation", undefined, undefined, { NODE_ENV: "production", APP_ENV: "" })).toEqual(["homologation_outside_homologation_server"]);
    expect(blockers("homologation", undefined, undefined, { NODE_ENV: "production", APP_ENV: "homologation" })).toEqual([]);
    expect(blockers("homologation", undefined, undefined, { NODE_ENV: "production", APP_ENV: "staging-demo" })).toEqual([]);   // demonstração local
    expect(blockers("homologation", undefined, undefined, { NODE_ENV: "test" })).toEqual([]);
  });

  it("Checkout Pro: a recusa vem antes de qualquer gravação ou chamada ao gateway (nenhuma sessão, gateway sem chamadas)", async () => {
    const calls: string[] = [];
    const gateway = new Proxy({}, { get: (_t, k) => (...a: unknown[]) => { calls.push(String(k)); void a; throw new Error("não devia chamar"); } });
    setCheckoutProForTests({ gateway: gateway as never, env: { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation", MP_EXPECTED_ACCOUNT_ID: "123456" } });
    const saved = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV };
    const antes = await db.checkoutSession.count();
    try {
      Object.assign(process.env, { NODE_ENV: "production", APP_ENV: "" });
      expect(checkoutProOffered()).toBe(false);
      await expect(openCheckoutSession(crypto.randomUUID())).rejects.toBeInstanceOf(CheckoutProDisabledError);
      // o motivo fica no erro (`reason`), não na mensagem que o cliente vê
      await expect(openCheckoutSession(crypto.randomUUID())).rejects.toMatchObject({ reason: "production_blocked:homologation_outside_homologation_server" });
    } finally {
      Object.assign(process.env, saved);
      setCheckoutProForTests({ gateway: null, env: null });
    }
    expect(calls).toEqual([]);
    expect(await db.checkoutSession.count()).toBe(antes);
  });

  it("scripts de demonstração/E2E: só em banco `_test` (além de runtime fora de produção)", () => {
    expect(() => assertNotProduction("x", { NODE_ENV: "development", DATABASE_URL: "postgresql://u:p@localhost:5432/infinity_store" })).toThrow(/_test/);
    expect(() => assertNotProduction("x", { NODE_ENV: "development", DATABASE_URL: "postgresql://u:p@db:5432/loja?schema=public" })).toThrow(/_test/);
    expect(() => assertNotProduction("x", { NODE_ENV: "development" })).toThrow(/_test/);
    expect(() => assertNotProduction("x", { NODE_ENV: "development", DATABASE_URL: "postgresql://u:p@localhost:5432/infinity_demo_test" })).not.toThrow();
    expect(() => assertNotProduction("x", { NODE_ENV: "test", DATABASE_URL: "postgresql://u:p@localhost:5432/infinity_store_test?schema=public" })).not.toThrow();
    expect(() => assertNotProduction("x", { NODE_ENV: "production", DATABASE_URL: "postgresql://u:p@localhost:5432/x_test" })).toThrow(/produção/);
  });
});

describe("R-85 — segredos na subida", () => {
  it("segredo curto, de exemplo ou chave inválida → mensagem que diz a variável, sem o valor; fora de produção nada muda", () => {
    const err = fn<(e: Record<string, string>) => string | null>("productionSecretsError");
    expect(typeof err).toBe("function");
    expect(err(PROD)).toBeNull();
    for (const [env, name] of [
      [{ AUTH_SECRET: "curto" }, "AUTH_SECRET"],
      [{ AUTH_SECRET: "change-me-with-a-random-secret-padded-xx" }, "AUTH_SECRET"],
      [{ APP_ENCRYPTION_KEY: "x" }, "APP_ENCRYPTION_KEY"],
      [{ APP_ENCRYPTION_KEY: Buffer.alloc(16, 1).toString("base64") }, "APP_ENCRYPTION_KEY"],
    ] as const) {
      const msg = err({ ...PROD, ...env });
      expect(msg, JSON.stringify(env)).toContain(name);
      expect(msg).toContain("openssl rand -base64 32");
      for (const v of Object.values(env)) expect(msg).not.toContain(v);
    }
    expect(err({ ...PROD, NODE_ENV: "development", AUTH_SECRET: "curto" })).toBeNull();
    expect(err({ ...PROD, APP_ENV: "staging-demo", AUTH_SECRET: "curto" })).toBeNull();
  });

  it("revisão do PR #33: valor trivial é recusado", () => {
    const err = fn<(e: Record<string, string>) => string | null>("productionSecretsError");
    for (const [env, name] of [
      [{ AUTH_SECRET: "a".repeat(32) }, "AUTH_SECRET"],
      [{ AUTH_SECRET: "ab".repeat(20) }, "AUTH_SECRET"],
      [{ APP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") }, "APP_ENCRYPTION_KEY"],
    ] as const) {
      const msg = err({ ...PROD, ...env });
      expect(msg, JSON.stringify(env)).toContain(name);
      expect(msg).toContain("valor trivial");
      for (const v of Object.values(env)) expect(msg).not.toContain(v);
    }
  });
  it("revisão do PR #33: espaço ou quebra de linha nas pontas NÃO recusa (o `config/env.ts` usa o valor aparado)", () => {
    const err = fn<(e: Record<string, string>) => string | null>("productionSecretsError");
    // recusar a chave com "\n" no fim levaria a trocar a chave e perder os tokens cifrados
    expect(err({ ...PROD, APP_ENCRYPTION_KEY: `${KEY}\n`, AUTH_SECRET: ` ${SECRET}\n` })).toBeNull();
  });
  it("revisão do PR #33: 200 chaves e segredos como os do `openssl rand -base64 32` passam", () => {
    const err = fn<(e: Record<string, string>) => string | null>("productionSecretsError");
    for (let i = 0; i < 200; i++) expect(err({ ...PROD, AUTH_SECRET: randomBytes(32).toString("base64"), APP_ENCRYPTION_KEY: randomBytes(32).toString("base64") })).toBeNull();
  });

  describe("register()", () => {
    const saved = { ...process.env };
    afterEach(() => { process.env = { ...saved }; vi.restoreAllMocks(); });
    it("produção com política de IP válida mas segredo fraco → encerra com código 1 sem escrever o segredo", async () => {
      process.env = { ...saved, ...PROD, NEXT_RUNTIME: "nodejs", AUTH_SECRET: "fraco-mas-unico-777" } as NodeJS.ProcessEnv;
      const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await register();
      expect(exit).toHaveBeenCalledWith(1);
      const out = error.mock.calls.map((c) => String(c[0])).join("\n");
      expect(out).toContain("AUTH_SECRET");
      expect(out).not.toContain("fraco-mas-unico-777");
    });
    it("produção com tudo certo → não encerra", async () => {
      process.env = { ...saved, ...PROD, NEXT_RUNTIME: "nodejs" } as NodeJS.ProcessEnv;
      const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
      await register();
      expect(exit).not.toHaveBeenCalled();
    });
  });
});

describe("R-86 — cobrança direta", () => {
  it("religada em produção → BLOQUEADO; fora de produção continua AVISO", () => {
    expect(paymentPathCheck({ ...PROD, PAYMENT_DIRECT_CHARGE_ENABLED: "true" } as never).status).toBe("BLOCKED");
    expect(paymentPathCheck({ ...PROD, NODE_ENV: "development", PAYMENT_DIRECT_CHARGE_ENABLED: "true" } as never).status).toBe("WARNING");
  });
});
