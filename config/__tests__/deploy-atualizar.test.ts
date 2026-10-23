/**
 * Implantação no VPS (IMPLANTACAO_SERVIDOR.md §9; revisões do #104) — `scripts/deploy/atualizar.sh` com um `docker` FALSO no
 * PATH (nunca o de verdade) e um repositório git temporário. Prova a trava de volta e o registro das falhas sem servidor:
 *  - lista de migrations ilegível ⇒ recusa, nada muda; migration que FALHOU ⇒ código 3; migration a mais ⇒ código 3 com os down.sql;
 *  - app em outro banco (DATABASE_URL ≠ db/POSTGRES_DB) ⇒ recusa; `--conferir` ⇒ sai antes do backup e do checkout;
 *  - falha no build ⇒ deploys.log com a etapa, aviso do §9 e marca de deploy incompleto; sucesso ⇒ em-producao e marca apagada.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(__dirname, "../../scripts/deploy/atualizar.sh");
const sh = (s: string) => s.replace(/\r\n/g, "\n");
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();

const FAKE_DOCKER = sh(`#!/usr/bin/env bash
# docker FALSO: responde ao que o atualizar.sh pede e anota cada chamada
echo "$*" >> "$FAKE_DIR/docker.calls"
args="$*"
case "$args" in
  *"ps --status running --quiet db"*) [ "\${FAKE_DB_UP:-1}" = 1 ] && echo abc123; exit 0;;
  *"exec -T db"*pg_dump*) echo "DUMP-FALSO"; exit 0;;
  *"exec -T db"*) cat >/dev/null; printf '%s' "$FAKE_MIG"; exit 0;;
  *" build"*) exit "\${FAKE_BUILD_RC:-0}";;
  *"run --rm migrate"*) exit "\${FAKE_MIGRATE_RC:-0}";;
  *"up -d"*) exit 0;;
esac
exit 0
`);

let dir: string, base: string, app: string, bin: string;
let c1 = "", c2 = "";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "deploy-atualizar-"));
  base = path.join(dir, "opt"); app = path.join(base, "app"); bin = path.join(dir, "bin");
  mkdirSync(bin, { recursive: true }); mkdirSync(base, { recursive: true });
  // "origem" com dois commits: c1 tem a migration m1; c2 tem m1 e m2 (+ o down.sql da m2)
  const origem = path.join(dir, "origem");
  mkdirSync(path.join(origem, "prisma/migrations/20260101000000_m1"), { recursive: true });
  git(dir, "init", "-q", "-b", "main", origem);
  writeFileSync(path.join(origem, "prisma/migrations/20260101000000_m1/migration.sql"), "select 1;\n");
  git(origem, "add", "."); git(origem, "commit", "-q", "-m", "c1"); c1 = git(origem, "rev-parse", "HEAD");
  mkdirSync(path.join(origem, "prisma/migrations/20260102000000_m2"), { recursive: true });
  mkdirSync(path.join(origem, "docs/rollback"), { recursive: true });
  writeFileSync(path.join(origem, "prisma/migrations/20260102000000_m2/migration.sql"), "select 2;\n");
  writeFileSync(path.join(origem, "docs/rollback/20260102000000_m2.down.sql"), "-- volta m2\n");
  git(origem, "add", "."); git(origem, "commit", "-q", "-m", "c2"); c2 = git(origem, "rev-parse", "HEAD");
  git(dir, "clone", "-q", origem, app);
  writeFileSync(path.join(app, ".env.production"),
    "POSTGRES_DB='infinity_store'\nDATABASE_URL='postgresql://infinity:segredo@db:5432/infinity_store'\n");
  writeFileSync(path.join(app, ".git/info/exclude"), ".env.production\n");
  for (const [name, body] of [["docker", FAKE_DOCKER], ["flock", "#!/usr/bin/env bash\nexit 0\n"],
    ["curl", "#!/usr/bin/env bash\nexit \"${FAKE_HEALTH_RC:-0}\"\n"]] as const) {
    writeFileSync(path.join(bin, name), body); chmodSync(path.join(bin, name), 0o755);
  }
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(args: string[], env: Record<string, string> = {}) {
  const r = spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8", timeout: 60_000,
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, INFINITY_HOME: base, APP_DIR: app,
      FAKE_DIR: dir, HEALTH_INTERVALO: "0", FAKE_MIG: "20260101000000_m1|OK\n20260102000000_m2|OK", ...env },
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
const head = () => git(app, "rev-parse", "HEAD");
const dumps = () => (existsSync(path.join(base, "backups")) ? readdirSync(path.join(base, "backups")) : []);
const log = () => (existsSync(path.join(base, "deploys.log")) ? readFileSync(path.join(base, "deploys.log"), "utf8") : "");
const incompleto = () => existsSync(path.join(base, "alertas/ALERTA-deploy-incompleto"));

describe("atualizar.sh — trava de volta (falha FECHADA) e registro das falhas", () => {
  it("lista de migrations que não é entendida ⇒ recusa, sem backup nem checkout", () => {
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|true\n20260102000000_m2|true" });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("não entendi a lista de migrations");
    expect(head()).toBe(c2); expect(dumps()).toEqual([]);
  });

  it("lista vazia ⇒ recusa", () => {
    const r = run([c2], { FAKE_MIG: "" });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("não consegui ler as migrations");
  });

  it("migration que FALHOU no banco ⇒ código 3", () => {
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK\n20260102000000_m2|FALHOU" });
    expect(r.code, r.out).toBe(3);
    expect(r.out).toContain("FALHOU no banco");
    expect(dumps()).toEqual([]);
  });

  it("voltar para um commit que não conhece uma migration aplicada ⇒ código 3 com o down.sql, nada muda", () => {
    const r = run([c1]);
    expect(r.code, r.out).toBe(3);
    expect(r.out).toContain("docs/rollback/20260102000000_m2.down.sql");
    expect(head()).toBe(c2); expect(dumps()).toEqual([]);
  });

  it("app apontando para outro banco (DATABASE_URL) ⇒ recusa", () => {
    writeFileSync(path.join(app, ".env.production"),
      "POSTGRES_DB='infinity_store'\nDATABASE_URL='postgresql://infinity:segredo@db:5432/infinity_restaurado'\n");
    const r = run([c2]);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("não usa o banco");
    expect(r.out).not.toContain("segredo");
  });

  it("banco fora do ar ⇒ recusa sem backup", () => {
    const r = run([c2], { FAKE_DB_UP: "0" });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("o banco não está no ar");
  });

  it("--conferir sai antes do backup e do checkout", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run(["--conferir", c2], { FAKE_MIG: "20260101000000_m1|OK" });
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("Nada mudou");
    expect(head()).toBe(c1); expect(dumps()).toEqual([]);
  });

  it("falha no build ⇒ deploys.log com a etapa, aviso do §9 e marca de deploy incompleto", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_BUILD_RC: "1" });
    expect(r.code, r.out).not.toBe(0);
    expect(log()).toMatch(/FALHOU na etapa build/);
    expect(r.out).toContain("a loja segue na imagem anterior");
    expect(incompleto()).toBe(true);
    expect(dumps().some((f) => f.startsWith(`de-${c1.slice(0, 7)}-para-${c2.slice(0, 7)}-`) && f.endsWith(".dump"))).toBe(true);
  });

  it("falha no migrate ⇒ log da etapa e aviso de não voltar o código", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_MIGRATE_RC: "1" });
    expect(r.code, r.out).not.toBe(0);
    expect(log()).toMatch(/FALHOU na etapa migrate/);
    expect(r.out).toContain("NÃO volte o código sem o §9");
    expect(log().match(/FALHOU/g)?.length).toBe(1);
  });

  it("sucesso ⇒ registra em-producao e apaga a marca de incompleto", () => {
    git(app, "checkout", "-q", "--detach", c1);
    mkdirSync(path.join(base, "alertas"), { recursive: true });
    writeFileSync(path.join(base, "alertas/ALERTA-deploy-incompleto"), "falha anterior\n");
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK" });
    expect(r.code, r.out).toBe(0);
    expect(readFileSync(path.join(base, "em-producao"), "utf8").trim()).toBe(c2);
    expect(incompleto()).toBe(false);
    expect(log()).toMatch(/ ok\n$/);
  });
});
