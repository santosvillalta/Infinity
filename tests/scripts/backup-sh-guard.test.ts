/**
 * B-2 da 2ª passada da revisão final: `scripts/ops/backup.sh` (dump SEM cifra) é só de desenvolvimento — recusa produção,
 * homologação e banco fora da máquina ANTES de qualquer `pg_dump`. Roda o script REAL com `pg_dump`/`pg_restore` trocados por
 * stubs que só registram a chamada (nenhum banco é tocado). Precisa de `bash` (Linux/CI; Git Bash no Windows).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "backup-sh-"));
const calls = path.join(dir, "calls.txt");
for (const bin of ["pg_dump", "pg_restore"]) {
  // stub: registra a chamada; o pg_dump cria o arquivo pedido em --file=
  writeFileSync(path.join(dir, bin), `#!/usr/bin/env bash\necho "${bin}" >> "${calls.replace(/\\/g, "/")}"\nfor a in "$@"; do case "$a" in --file=*) : > "\${a#--file=}";; esac; done\nexit 0\n`, { mode: 0o755 });
}
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(env: Record<string, string | undefined>) {
  rmSync(calls, { force: true });
  const out = path.join(dir, "out").replace(/\\/g, "/");
  // no Git Bash do Windows o caminho "C:/…" quebra o PATH (os dois-pontos): cygpath converte; no Linux não existe e fica igual
  const stubs = dir.replace(/\\/g, "/");
  const r = spawnSync("bash", ["-c", `export PATH="$(cygpath -u '${stubs}' 2>/dev/null || echo '${stubs}'):$PATH"; bash scripts/ops/backup.sh`], {
    encoding: "utf8", timeout: 60_000,
    env: { ...process.env, APP_ENV: "", NODE_ENV: "development", BACKUP_DIR: out, RETENTION_DAYS: "7", ...env },
  });
  return { status: r.status, text: `${r.stdout}${r.stderr}`, dumped: existsSync(calls) && readFileSync(calls, "utf8").includes("pg_dump") };
}
const LOCAL = "postgresql://u:SENHA@localhost:5432/infinity_store";

describe("backup.sh — só desenvolvimento", () => {
  it("produção ou homologação (APP_ENV ou NODE_ENV) → recusa, nenhum pg_dump, senha não aparece", () => {
    for (const env of [{ APP_ENV: "production" }, { NODE_ENV: "production" }, { APP_ENV: "homologation" }]) {
      const r = run({ DATABASE_URL: LOCAL, ...env });
      expect(r.status, JSON.stringify(env)).not.toBe(0);
      expect(r.dumped).toBe(false);
      expect(r.text).toMatch(/ops:backup-offsite/);
      expect(r.text).not.toContain("SENHA");
    }
  });
  it("banco fora da máquina (ex.: o serviço `db` do servidor) → recusa — inclusive disfarçado (autorrevisão, B-2)", () => {
    for (const env of [
      { DATABASE_URL: "postgresql://u:SENHA@db:5432/infinity_store" },
      { DATABASE_URL: "postgresql://db/infinity_store?a=@localhost" },              // "@" na query não vira usuário
      { DATABASE_URL: "postgresql://u@localhost:5432,db:5432/infinity_store" },      // vários hosts
      { DATABASE_URL: "postgresql:///infinity_store", PGHOST: "db" },                // socket vazio + PGHOST de fora
    ]) {
      const r = run(env);
      expect(r.status, JSON.stringify(env)).not.toBe(0); expect(r.dumped).toBe(false);
    }
  });
  it("desenvolvimento local → segue (pg_dump chamado) e grava só para o dono (umask 077)", () => {
    for (const url of [LOCAL, "postgresql://u:s%40nha@LOCALHOST/infinity_store", "postgres://u@[::1]:5432/x", "postgresql:///infinity_store"]) {
      const r = run({ DATABASE_URL: url });
      expect(r.status, `${url}: ${r.text}`).toBe(0); expect(r.dumped).toBe(true);
    }
    expect(readFileSync(path.join("scripts", "ops", "backup.sh"), "utf8")).toContain("umask 077");
    if (process.platform !== "win32") {                                              // no Windows o NTFS não guarda esses bits
      const dump = readdirSync(path.join(dir, "out")).find((f) => f.endsWith(".dump"))!;
      expect(statSync(path.join(dir, "out", dump)).mode & 0o077).toBe(0);
    }
  });
});
