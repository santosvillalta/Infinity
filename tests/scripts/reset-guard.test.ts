/**
 * Camada 1 da proteção de banco de teste: `scripts/e2e/reset.sh` (+ `db-guard.sh`) recusa qualquer banco cujo nome
 * não termine em `_test` ANTES de qualquer comando destrutivo. Roda o script REAL com `psql`/`pnpm` substituídos por
 * stubs que só registram a chamada — nenhum banco é tocado em nenhum caso. (Camada 2: `truncateAll` em tests/db/setup.ts.)
 * Precisa de `bash` (Linux/CI; no Windows, o do WSL — que descarta/reinterpreta argumentos de `-c`: por isso a lógica fica num arquivo e a URL vai pela entrada padrão).
 */
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const SECRET = "SENHA-SECRETA-123";
const url = (db: string, extra = "") => `postgresql://infinity:${SECRET}@localhost:5432/${db}${extra}`;

/** Executa o reset.sh real com stubs (via tests/scripts/reset-harness.sh); devolve código, saída e as chamadas que TERIAM ido a psql/pnpm. */
function harness(mode: "reset" | "guard", databaseUrl: string) {
  return execFileSync("bash", ["tests/scripts/reset-harness.sh"], { encoding: "utf8", input: `${mode}\n${databaseUrl}\n`, timeout: 60_000 });
}
function runReset(databaseUrl: string) {
  const out = harness("reset", databaseUrl);
  const exit = Number(/EXIT=(\d+)/.exec(out)?.[1]);
  const output = out.split("---OUT")[1].split("---CALLS")[0].trim();
  const calls = out.split("---CALLS")[1].trim().split("\n").filter(Boolean);
  return { exit, output, calls };
}
/** Só a política de nome, sem executar o reset. */
function guardName(databaseUrl: string): string | null {
  const out = harness("guard", databaseUrl).trim();
  return out.startsWith("OK:") ? out.slice(3) : null;
}
describe("reset E2E — só banco *_test", () => {
  it("A) infinity_store_test → permitido; o DROP vai para ESSE banco (URL sem query do Prisma)", () => {
    const r = runReset(url("infinity_store_test", "?schema=public"));
    expect(r.exit).toBe(0);
    expect(r.calls[0]).toMatch(/^psql postgresql:\/\/infinity:[^@]+@localhost:5432\/infinity_store_test -q .*DROP SCHEMA public CASCADE/);
    expect(r.calls[0]).not.toContain("?schema");
    expect(r.calls.every((c) => !/\binfinity_store(?!_test)\b/.test(c))).toBe(true);   // nenhum outro banco aparece
  });

  it("B) infinity_store (desenvolvimento) → recusado ANTES de qualquer psql/pnpm, sem vazar a URL", () => {
    const r = runReset(url("infinity_store"));
    expect(r.exit).not.toBe(0);
    expect(r.output).toBe("E2E reset recusado: banco não é um banco de teste.");
    expect(r.calls).toEqual([]);                                                            // nada destrutivo foi chamado
    expect(r.output).not.toContain(SECRET);
  });

  it("C) DATABASE_URL vazia ou malformada → recusado sem chamar nada", () => {
    for (const bad of ["", "nao-e-url", "host=localhost dbname=infinity_store_test", "mysql://h/x_test", "postgresql://localhost", "postgresql://localhost/"]) {
      const r = runReset(bad);
      expect(r.exit, bad).not.toBe(0);
      expect(r.output, bad).toMatch(/^E2E reset recusado: /);
      expect(r.calls, bad).toEqual([]);
    }
  });

  it("D) política exata: termina em `_test` — nomes parecidos, maiúsculas, caminho extra e codificação são recusados", () => {
    expect(guardName(url("infinity_store_test"))).toBe("infinity_store_test");
    expect(guardName(url("infinity_store_preview_test", "#x"))).toBe("infinity_store_preview_test");
    for (const db of ["infinity_store", "infinity_store_testing", "infinity_store_TEST", "infinity_store_test_old", "test", "_test_x", "a/b_test", "infinity%5Fstore_test", "x_test;DROP", "x_test extra"]) {
      expect(guardName(url(db)), db).toBeNull();
    }
    const r = runReset(url("infinity_store_testing"));
    expect(r.calls).toEqual([]);
  });

  it("não sobrou fallback fixo para outro banco no script", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("scripts/e2e/reset.sh", "utf8");
    expect(src).not.toMatch(/-d\s+infinity_store\b|\/infinity_store(\s|"|$)|\|\|\s*psql/);
    expect(src.indexOf("require_test_database")).toBeLessThan(src.indexOf("DROP SCHEMA"));
  });
});
