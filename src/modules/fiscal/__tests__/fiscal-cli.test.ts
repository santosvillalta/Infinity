/**
 * Revisão do #88 (NF_EMITIDA_A_MAO.md §8), escrito ANTES da correção:
 *  - S-2: opções do `pnpm ops:fiscal-declare` numa lista fechada — nada de opção desconhecida caindo em DECLARAR (`--revoke`),
 *    nem `--por --motivo` virando responsável "--motivo";
 *  - S-2/S-7: uma palavra por ação (DECLARO / REVOGAR): "SIM" não confirma; sem terminal, só a variável DESTE comando com a palavra
 *    certa, e nunca em produção.
 */
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";

type Parsed = { action: "declare" | "revoke"; by: string; reason?: string } | { error: string };
const cli = async () => (await import("../../../../scripts/ops/fiscal-declare-cli").catch(() => ({}))) as {
  parseFiscalArgs?: (argv: string[]) => Parsed; isTestDatabaseName?: (n: string) => boolean;
};
const tty = async () => (await import("../../../../scripts/ops/backup-tty")) as unknown as {
  confirmWord?: (q: string, word: string, io?: unknown) => Promise<boolean>;
};
const fakeTty = () => {
  const input = Object.assign(new PassThrough(), { isTTY: true }); const output = Object.assign(new PassThrough(), { isTTY: true });
  output.resume(); return { input, output, interactive: true };
};
const withEnv = async (env: Record<string, string | undefined>, fn: () => Promise<void>) => {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { await fn(); } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};

describe("S-2 — opções do comando numa lista fechada", () => {
  it("declarar e revogar, com e sem motivo", async () => {
    const { parseFiscalArgs } = await cli();
    expect(typeof parseFiscalArgs).toBe("function");
    expect(parseFiscalArgs!(["--por", "Eduardo (dono)"])).toEqual({ action: "declare", by: "Eduardo (dono)" });
    expect(parseFiscalArgs!(["--revogar", "--por", "Eduardo (dono)"])).toEqual({ action: "revoke", by: "Eduardo (dono)" });
    expect(parseFiscalArgs!(["--por", "Eduardo (dono)", "--revogar", "--motivo", "contador pediu NF-e"]))
      .toEqual({ action: "revoke", by: "Eduardo (dono)", reason: "contador pediu NF-e" });
  });
  it("recusa (nunca cai em DECLARAR) opção desconhecida, opção=valor, repetida, valor que começa com '-', argumento solto e sem --por", async () => {
    const { parseFiscalArgs } = await cli();
    const bad: string[][] = [
      ["--revoke", "--por", "Eduardo"], ["--revogar=sim", "--por", "Eduardo"], ["-revogar", "--por", "Eduardo"], ["--por=Eduardo"],
      ["--por", "--motivo", "x"], ["--por", "--revogar"], ["--por", "Eduardo", "--por", "Outro"], ["--revogar", "--revogar", "--por", "Eduardo"],
      ["--por", "Eduardo", "extra"], ["--por"], [], ["--motivo", "x", "--por", "Eduardo"], ["--revogar", "--por", "Eduardo", "--motivo"],
    ];
    for (const argv of bad) expect(parseFiscalArgs!(argv), JSON.stringify(argv)).toHaveProperty("error");
  });
  it("o nome do banco de teste termina em _test (mesma regra das travas destrutivas)", async () => {
    const { isTestDatabaseName } = await cli();
    expect(isTestDatabaseName!("infinity_store_test")).toBe(true);
    for (const n of ["infinity_store", "infinity_test_store", "_testx", "", "loja_TEST "]) expect(isTestDatabaseName!(n), n).toBe(false);
  });
});

describe("S-2/S-7 — palavra de confirmação por ação", () => {
  it("no terminal: a palavra certa confirma; SIM ou outra palavra não", async () => {
    const { confirmWord } = await tty();
    expect(typeof confirmWord).toBe("function");
    for (const [typed, ok] of [["DECLARO", true], ["SIM", false], ["declaro", false], ["REVOGAR", false]] as const) {
      const io = fakeTty(); const p = confirmWord!("Digite DECLARO: ", "DECLARO", io);
      setTimeout(() => io.input.write(`${typed}\r`), 30);
      await expect(p, typed).resolves.toBe(ok);
    }
  }, 5000);
  it("sem terminal: só a variável deste comando com a palavra certa; em produção, nunca", async () => {
    const { confirmWord } = await tty();
    const io = { interactive: false, envVar: "FISCAL_DECLARE_CONFIRM" };
    await withEnv({ NODE_ENV: "test", APP_ENV: "test", FISCAL_DECLARE_CONFIRM: "SIM", BACKUP_RESTORE_CONFIRM: undefined },
      async () => { await expect(confirmWord!("x", "DECLARO", io)).resolves.toBe(false); });
    await withEnv({ NODE_ENV: "test", APP_ENV: "test", FISCAL_DECLARE_CONFIRM: undefined, BACKUP_RESTORE_CONFIRM: "DECLARO" },
      async () => { await expect(confirmWord!("x", "DECLARO", io)).resolves.toBe(false); });
    await withEnv({ NODE_ENV: "test", APP_ENV: "test", FISCAL_DECLARE_CONFIRM: "DECLARO" },
      async () => { await expect(confirmWord!("x", "DECLARO", io)).resolves.toBe(true); });
    await withEnv({ NODE_ENV: "production", APP_ENV: "", FISCAL_DECLARE_CONFIRM: "DECLARO" },
      async () => { await expect(confirmWord!("x", "DECLARO", io)).resolves.toBe(false); });
  });
});
