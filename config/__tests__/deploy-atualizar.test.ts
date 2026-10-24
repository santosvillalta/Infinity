/**
 * Implantação no VPS (IMPLANTACAO_SERVIDOR.md §9; revisões do #104) — `scripts/deploy/atualizar.sh` com um `docker` FALSO no
 * PATH (nunca o de verdade) e um repositório git temporário. Prova a trava de volta e o registro das falhas sem servidor:
 *  - lista de migrations ilegível ⇒ recusa, nada muda; migration que FALHOU ⇒ código 3; migration a mais ⇒ código 3 com os down.sql;
 *  - banco tirado do próprio DATABASE_URL (formas fora do padrão e PG* ⇒ recusa); `--conferir` ⇒ sai antes do backup e do checkout;
 *  - falha no build ⇒ deploys.log com a etapa, aviso do §9 e marca de deploy incompleto; sucesso ⇒ em-producao e marca apagada.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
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
  *"ps --status running --quiet db"*) [ "\${FAKE_PS_RC:-0}" = 0 ] || exit "$FAKE_PS_RC"; [ "\${FAKE_DB_UP:-1}" = 1 ] && echo abc123; exit 0;;
  *"exec -T db pg_dump"*) echo "$args" > "$FAKE_DIR/pg_dump.args"; [ "\${FAKE_PGDUMP_RC:-0}" = 0 ] || exit "$FAKE_PGDUMP_RC"; echo "DUMP-FALSO"; exit 0;;
  *"exec -T db psql"*) cat >/dev/null; echo "$args" > "$FAKE_DIR/psql.args"; [ "\${FAKE_PSQL_RC:-0}" = 0 ] || exit "$FAKE_PSQL_RC"
    echo x >> "$FAKE_DIR/psql.count"
    # 2ª leitura (a que o script faz DEPOIS do pg_dump) pode devolver outra lista: simula um migrate rodado no meio
    if [ -n "\${FAKE_MIG_DEPOIS:-}" ] && [ "$(wc -l < "$FAKE_DIR/psql.count")" -ge 2 ]; then printf '%s' "$FAKE_MIG_DEPOIS"; else printf '%s' "$FAKE_MIG"; fi
    exit 0;;
  *"logs --no-log-prefix --since"*worker*) printf '%s\n' "\${FAKE_WORKER_LOG-{\\"event\\":\\"job.ok\\",\\"job\\":\\"expire-reservations\\"}}"; exit 0;;
  *"ops:readiness"*) echo "$args" > "$FAKE_DIR/readiness.args"; printf '%s\n' "\${FAKE_READY-✔ READY   Conexão com o banco — ok
Resultado: BLOCKED FOR PRODUCTION
{\\"status\\":\\"BLOCKED\\",\\"checks\\":[{\\"id\\":\\"DATABASE_CONNECTION\\",\\"status\\":\\"READY\\"},{\\"id\\":\\"FISCAL\\",\\"status\\":\\"BLOCKED\\"}]}}"; exit 1;;
  *" build"*) [ -n "\${FAKE_BUILD_SLEEP:-}" ] && sleep "$FAKE_BUILD_SLEEP"; exit "\${FAKE_BUILD_RC:-0}";;
  *"run --rm migrate"*) exit "\${FAKE_MIGRATE_RC:-0}";;
  *"up -d"*) exit "\${FAKE_UP_RC:-0}";;
esac
exit 0
`);
const HAS_FLOCK = spawnSync("bash", ["-c", "command -v flock"]).status === 0;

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
  // flock de verdade quando existe (Linux/CI: a trava é exercida); no Git Bash do Windows, um falso que sempre deixa passar
  const fakes: [string, string][] = [["docker", FAKE_DOCKER], ["curl", "#!/usr/bin/env bash\nexit \"${FAKE_HEALTH_RC:-0}\"\n"]];
  if (!HAS_FLOCK) fakes.push(["flock", "#!/usr/bin/env bash\nexit 0\n"]);
  for (const [name, body] of fakes) { writeFileSync(path.join(bin, name), body); chmodSync(path.join(bin, name), 0o755); }
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const envFor = (env: Record<string, string>) => ({ ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`,
  INFINITY_HOME: base, APP_DIR: app, INFINITY_ALERTAS_ROOT: path.join(dir, "etc-infinity"), FAKE_DIR: dir, HEALTH_INTERVALO: "0", WORKER_INTERVALO: "0", WORKER_TENTATIVAS: "2",
  FAKE_MIG: "20260101000000_m1|OK\n20260102000000_m2|OK", ...env });
function run(args: string[], env: Record<string, string> = {}) {
  const r = spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", timeout: 60_000, env: envFor(env) });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
const setUrl = (linhas: string) => writeFileSync(path.join(app, ".env.production"), `POSTGRES_DB='infinity_store'\n${linhas}\n`);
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

  it("o psql e o pg_dump usam o banco e o usuário do PRÓPRIO DATABASE_URL", () => {
    git(app, "checkout", "-q", "--detach", c1);
    setUrl("DATABASE_URL='postgresql://loja:segredo@db:5432/infinity_restaurado'");
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK" });
    expect(r.code, r.out).toBe(0);
    expect(readFileSync(path.join(dir, "psql.args"), "utf8")).toContain("psql -h /var/run/postgresql -U loja -d infinity_restaurado -tA");
    expect(readFileSync(path.join(dir, "pg_dump.args"), "utf8")).toContain("pg_dump -h /var/run/postgresql -U loja -d infinity_restaurado -Fc");
  });

  for (const [caso, linhas] of [
    ["host diferente de db", "DATABASE_URL='postgresql://infinity:segredo@outro:5432/infinity_store'"],
    ["parâmetros na URL (?schema=)", "DATABASE_URL='postgresql://infinity:segredo@db:5432/infinity_store?schema=x'"],
    ["duas linhas DATABASE_URL", "DATABASE_URL='postgresql://infinity:segredo@db:5432/infinity_store'\nexport DATABASE_URL=postgresql://x:y@db/outro"],
    ["sem aspas simples", "DATABASE_URL=\"postgresql://infinity:segredo@db:5432/infinity_store\""],
    ["sem DATABASE_URL", "OUTRA='1'"],
    // o leitor de .env do compose aceita `chave: valor` e vale a ÚLTIMA repetida: o app usaria `outro`
    ["repetida na forma YAML", "DATABASE_URL='postgresql://infinity:segredo@db:5432/infinity_store'\nDATABASE_URL: 'postgresql://infinity:segredo@db:5432/outro'"],
    ["linha só com a chave (herda do ambiente)", "DATABASE_URL='postgresql://infinity:segredo@db:5432/infinity_store'\nDATABASE_URL"],
  ] as const) {
    it(`DATABASE_URL fora do formato (${caso}) ⇒ recusa sem mostrar a senha`, () => {
      setUrl(linhas);
      const r = run([c2]);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("DATABASE_URL do .env.production não está no formato esperado");
      expect(r.out).not.toContain("segredo");
      expect(existsSync(path.join(dir, "psql.args"))).toBe(false);
    });
  }

  it("variável PG* no .env.production (PGHOST) ⇒ recusa", () => {
    setUrl("DATABASE_URL='postgresql://infinity:segredo@db:5432/infinity_store'\nPGHOST='outro'");
    const r = run([c2]);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("variável PG*");
    expect(existsSync(path.join(dir, "psql.args"))).toBe(false);
  });

  it("erro do pg_dump ⇒ recusa, sem dump nem checkout", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_PGDUMP_RC: "1" });
    expect(r.code, r.out).not.toBe(0);
    expect(log()).toMatch(/FALHOU na etapa backup/);
    expect(dumps()).toEqual([]);
    expect(head()).toBe(c1);
  });

  it("migrations mudaram durante o backup ⇒ recusa e apaga o dump", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_MIG_DEPOIS: "20260101000000_m1|OK\n20260102000000_m2|OK" });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("MUDARAM durante o backup");
    expect(dumps()).toEqual([]);
    expect(head()).toBe(c1);
  });

  it("commit-alvo inexistente ⇒ falha sem mudar nada", () => {
    const r = run(["0000000000000000000000000000000000000000"]);
    expect(r.code, r.out).not.toBe(0);
    expect(dumps()).toEqual([]);
  });

  it("em-producao com lixo ⇒ usa o HEAD como commit de onde se sai", () => {
    git(app, "checkout", "-q", "--detach", c1);
    writeFileSync(path.join(base, "em-producao"), "lixo\n");
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK" });
    expect(r.code, r.out).toBe(0);
    expect(dumps().some((f) => f.startsWith(`de-${c1.slice(0, 7)}-`))).toBe(true);
  });

  it("erro do psql ⇒ recusa (falha fechada), sem backup", () => {
    const r = run([c2], { FAKE_PSQL_RC: "2" });
    expect(r.code, r.out).not.toBe(0);
    expect(r.out).toContain("Nada mudou");
    expect(dumps()).toEqual([]);
  });

  it("erro do docker compose ps ⇒ recusa", () => {
    const r = run([c2], { FAKE_PS_RC: "1" });
    expect(r.code, r.out).not.toBe(0);
    expect(dumps()).toEqual([]);
  });

  it("commit-alvo sem prisma/migrations ⇒ recusa com código 3", () => {
    const origem = path.join(dir, "origem");
    git(origem, "rm", "-q", "-r", "prisma"); git(origem, "commit", "-q", "-m", "sem migrations");
    const c3 = git(origem, "rev-parse", "HEAD");
    const r = run([c3]);
    expect(r.code, r.out).toBe(3);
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

  it("falha na subida ⇒ log da etapa e aviso de que o banco já está no schema novo", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_UP_RC: "1" });
    expect(r.code, r.out).not.toBe(0);
    expect(log()).toMatch(/FALHOU na etapa subida/);
    expect(r.out).toContain("o banco JÁ está no schema");
    expect(incompleto()).toBe(true);
  });

  it("sem /api/health ⇒ log da etapa health, marca fica, em-producao não muda", () => {
    git(app, "checkout", "-q", "--detach", c1);
    writeFileSync(path.join(base, "em-producao"), `${c1}\n`);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_HEALTH_RC: "7" });
    expect(r.code, r.out).toBe(1);
    expect(log()).toMatch(/FALHOU na etapa health/);
    expect(incompleto()).toBe(true);
    expect(readFileSync(path.join(base, "em-producao"), "utf8").trim()).toBe(c1);
  });

  it("o dump grava ao lado a LISTA de migrations do banco, e o nome usa o commit em produção (não o HEAD)", () => {
    // HEAD ficou no commit novo depois de uma falha; em-producao continua c1
    writeFileSync(path.join(base, "em-producao"), `${c1}\n`);
    const r = run([c2]);
    expect(r.code, r.out).toBe(0);
    const dump = dumps().find((f) => f.endsWith(".dump"))!;
    expect(dump).toMatch(new RegExp(`^de-${c1.slice(0, 7)}-para-${c2.slice(0, 7)}-`));
    expect(readFileSync(path.join(base, "backups", `${dump}.migrations`), "utf8").trim().split("\n"))
      .toEqual(["20260101000000_m1", "20260102000000_m2"]);
  });

  it("--conferir-dump recusa voltar o código para um commit que não conhece uma migration do dump (§9, caminho 2)", () => {
    mkdirSync(path.join(base, "backups"), { recursive: true });
    const d = path.join(base, "backups", "de-x-para-y.dump");
    writeFileSync(d, "DUMP"); writeFileSync(`${d}.migrations`, "20260101000000_m1\n20260102000000_m2\n");
    const recusa = run(["--conferir-dump", d, c1]);
    expect(recusa.code, recusa.out).toBe(3);
    expect(recusa.out).toContain("20260102000000_m2.down.sql");
    const ok = run(["--conferir-dump", d, c2]);
    expect(ok.code, ok.out).toBe(0);
    // caminho relativo, lista com lixo, lista vazia, sem .migrations e sem o .dump ⇒ nunca "conferido"
    expect(run(["--conferir-dump", "de-x-para-y.dump", c2]).code).toBe(2);
    writeFileSync(`${d}.migrations`, "20260101000000_m1\nlixo\n");
    expect(run(["--conferir-dump", d, c2]).code).toBe(1);
    writeFileSync(`${d}.migrations`, "\n");
    expect(run(["--conferir-dump", d, c2]).code).toBe(1);
    rmSync(`${d}.migrations`);
    expect(run(["--conferir-dump", d, c2]).code).toBe(1);
    writeFileSync(`${d}.migrations`, "20260101000000_m1\n"); rmSync(d);
    const semDump = run(["--conferir-dump", d, c2]);
    expect(semDump.code, semDump.out).toBe(1);
    expect(semDump.out).toContain("não existe ou está vazio");
  });

  it.skipIf(!HAS_FLOCK)("trava: com outra atualização rodando, recusa sem tocar em nada", () => {
    const lock = path.join(base, ".atualizar.lock");
    // outro processo segura a trava (como uma atualização em andamento) enquanto o script roda
    const segura = spawnSync("bash", ["-c",
      `flock "${lock}" sleep 20 & s=$!; sleep 1; bash "${SCRIPT}" "${c2}"; rc=$?; kill $s; exit $rc`],
      { encoding: "utf8", timeout: 60_000, env: envFor({}) });
    expect(segura.status).toBe(1);
    expect(`${segura.stdout}${segura.stderr}`).toContain("já há uma atualização");
    expect(dumps()).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("Ctrl+C (SIGINT) no build ⇒ log da etapa e saída 130", async () => {
    git(app, "checkout", "-q", "--detach", c1);
    const p = spawn("bash", [SCRIPT, c2], { env: envFor({ FAKE_MIG: "20260101000000_m1|OK", FAKE_BUILD_SLEEP: "20" }) });
    let out = ""; p.stdout.on("data", (b) => (out += b)); p.stderr.on("data", (b) => (out += b));
    await new Promise<void>((ok) => { const t = setInterval(() => { if (out.includes("backup do banco")) { clearInterval(t); ok(); } }, 100); });
    await new Promise((r) => setTimeout(r, 500));
    p.kill("SIGINT");
    const code = await new Promise<number | null>((ok) => p.on("close", ok));
    expect(code, out).toBe(130);
    expect(log()).toMatch(/FALHOU na etapa build/);
  }, 60_000);

  it("V-58: site saudável mas worker sem job.ok ⇒ falha na etapa worker, marca fica, em-producao não muda", () => {
    git(app, "checkout", "-q", "--detach", c1);
    writeFileSync(path.join(base, "em-producao"), `${c1}\n`);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_WORKER_LOG: "" });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("nenhum job.ok depois da subida");
    expect(r.out).toContain("o WORKER não rodou os jobs");
    expect(log()).toMatch(/FALHOU na etapa worker/);
    expect(incompleto()).toBe(true);
    expect(readFileSync(path.join(base, "em-producao"), "utf8").trim()).toBe(c1);
  });

  it("V-58: erro de inicialização do Prisma no worker (o caso R-141) ⇒ falha mesmo com algum job.ok", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK",
      FAKE_WORKER_LOG: '{"event":"job.ok","job":"x"}\n{"event":"job.error","job":"y","error":"PrismaClientInitializationError: could not locate the Query Engine"}' });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("erro de inicialização");
    expect(log()).toMatch(/FALHOU na etapa worker/);
  });

  it("V-58: job.error comum (provedor fora) com job.ok ⇒ conclui com AVISO", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK",
      FAKE_WORKER_LOG: '{"event":"job.ok","job":"x"}\n{"event":"job.error","job":"poll-payments","error":"timeout"}' });
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("AVISO: o worker rodou, mas houve job.error");
    expect(incompleto()).toBe(false);
  });

  it("V-58: prontidão sem conexão com o banco ⇒ falha na etapa prontidao", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_READY: "✖ BLOCKED Conexão com o banco — não foi possível conectar" });
    expect(r.code, r.out).toBe(1);
    expect(log()).toMatch(/FALHOU na etapa prontidao/);
    expect(incompleto()).toBe(true);
  });

  it("V-58: prontidão lida pelo --json (não pelo texto)", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK" });
    expect(r.code, r.out).toBe(0);
    expect(readFileSync(path.join(dir, "readiness.args"), "utf8")).toContain("ops:readiness --json");
  });

  it("V-58: READY no texto mas DATABASE_CONNECTION BLOCKED no JSON (o catch empilha outro) ⇒ falha", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_READY: [
      "✔ READY   Conexão com o banco — ok", "✖ BLOCKED Conexão com o banco — não foi possível conectar",
      '{"status":"BLOCKED","checks":[{"id":"DATABASE_CONNECTION","status":"READY"},{"id":"DATABASE_CONNECTION","status":"BLOCKED"}]}'].join("\n") });
    expect(r.code, r.out).toBe(1);
    expect(log()).toMatch(/FALHOU na etapa prontidao/);
  });

  it("V-58: prontidão sem a linha JSON (texto só) ⇒ falha fechada", () => {
    git(app, "checkout", "-q", "--detach", c1);
    const r = run([c2], { FAKE_MIG: "20260101000000_m1|OK", FAKE_READY: "✔ READY   Conexão com o banco — ok\nResultado: BLOCKED FOR PRODUCTION" });
    expect(r.code, r.out).toBe(1);
    expect(log()).toMatch(/FALHOU na etapa prontidao/);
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
