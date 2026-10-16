/**
 * Reprodução do CI do PR #61 (run 38206193212): importar `src/jobs/runner.ts` num processo do vitest cujo caminho tem "runner"
 * numa PASTA (`/actions-runner/...`, o runner do CI) subia o worker inteiro dentro do teste. Arquivo separado do teste da trava
 * para falhar ANTES da correção pelo comportamento (não por falta de módulo). Ver runner-entrypoint.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const CI_VITEST = "/actions-runner/_work/Infinity/Infinity/node_modules/vitest/vitest.mjs";

describe("importar o runner no CI", () => {
  const saved = process.argv[1];
  afterEach(() => { process.argv[1] = saved; vi.restoreAllMocks(); });
  it("importar `src/jobs/runner.ts` num processo do vitest em /actions-runner NÃO sobe o worker", async () => {
    const out: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s: string | Uint8Array) => { out.push(String(s)); return true; });
    process.argv[1] = CI_VITEST;
    vi.resetModules();
    const { JOBS } = await import("../runner");
    await new Promise((r) => setTimeout(r, 50));
    expect(JOBS.length).toBeGreaterThan(0);
    expect(out.join("")).not.toContain('"event":"started"');
  });
});
