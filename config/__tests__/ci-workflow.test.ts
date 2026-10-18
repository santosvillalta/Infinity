/**
 * CI em partes paralelas (decisão do dono, 18/10/2026; docs/00-comece-aqui/CI_LOCAL.md): lê o `.github/workflows/ci.yml` como
 * texto. O check obrigatório do merge continua sendo UM nome ("verify"), que só fica verde com as três partes verdes; dois
 * runners no mesmo PC não disputam porta; o checkout não guarda a credencial; os testes do Vitest são divididos sem sobra.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(path.resolve(__dirname, "../..", f), "utf8").replace(/\r\n/g, "\n");
const CI = read(".github/workflows/ci.yml");
const job = (id: string) => new RegExp(`^  ${id}:\\n([\\s\\S]*?)(?=^  [a-z][\\w-]*:\\n|(?![\\s\\S]))`, "m").exec(CI)?.[1] ?? "";

describe("CI em partes paralelas", () => {
  it("três partes e o check único 'verify', que roda sempre e só passa com as três verdes", () => {
    for (const id of ["verify-static", "verify-db", "verify-e2e"]) expect(job(id), id).toMatch(/runs-on: \$\{\{ vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
    const v = job("verify");
    expect(v).toMatch(/needs: \[verify-static, verify-db, verify-e2e\]/);
    expect(v).toMatch(/if: \$\{\{ always\(\) \}\}/);   // nunca "pulado" (pulado contaria como verde na proteção do branch)
    for (const k of ["STATIC", "DB", "E2E"]) expect(v).toMatch(new RegExp(`\\[ "\\$${k}" = success \\]`));
  });
  it("o Vitest é dividido em src/ + config/ (sem banco) e tests/ (com banco)", () => {
    expect(job("verify-static")).toMatch(/vitest run src\/ config\//);
    expect(job("verify-static")).toMatch(/DATABASE_URL: postgresql:\/\/nobody:nobody@127\.0\.0\.1:1\/none/);
    expect(job("verify-db")).toMatch(/vitest run tests\//);
    expect(job("verify-db")).toMatch(/pnpm db:migrate/);
    expect(job("verify-e2e")).toMatch(/pnpm build/);
    expect(job("verify-e2e")).toMatch(/pnpm test:e2e/);
  });
  it("dois runners no mesmo PC não colidem: Postgres do job na rede do host, porta livre da faixa própria; E2E sorteado livre", () => {
    // run 39098671985 do #84: o runner é um contêiner `--network host` no Docker Desktop e NÃO alcança a porta que o Docker
    // sorteia para um serviço (`ports: ["5432"]` → P1001 em localhost:63147). Nada de serviço com porta publicada.
    expect(CI).not.toMatch(/^\s+services:/m);
    expect(CI).not.toMatch(/ports: \[/);
    for (const id of ["verify-db", "verify-e2e"]) {
      const j = job(id);
      expect(j, id).toMatch(/run: bash scripts\/ci\/job-postgres\.sh up\n/);
      // removido sempre, mesmo com o job falho ou cancelado (o contêiner do runner persiste entre jobs)
      expect(j, id).toMatch(/if: \$\{\{ always\(\) \}\}\n\s+run: bash scripts\/ci\/job-postgres\.sh down/);
      expect(j.indexOf("job-postgres.sh up"), id).toBeLessThan(j.indexOf("uses: ./.github/actions/setup"));
    }
    const sh = read("scripts/ci/job-postgres.sh");
    expect(sh).toMatch(/--network host/);
    expect(sh).toMatch(/listen_addresses=127\.0\.0\.1/);              // só a rede do host do Docker; nada exposto ao Windows/rede
    expect(sh).toMatch(/PG_PORT_MIN=30000\b/); expect(sh).toMatch(/PG_PORT_MAX=31999\b/);   // fora da faixa do E2E e da do Docker
    expect(sh).toMatch(/DATABASE_URL=postgresql:\/\/infinity:infinity@127\.0\.0\.1:\$p\/infinity_store_test/);
    expect(sh).toMatch(/--rm/);
    // ensaio: com a porta tomada por OUTRO Postgres entre a sondagem e o início, o "pronto" respondia pelo banco do outro job.
    // Só vale se quem responde em 127.0.0.1:porta é o servidor do PRÓPRIO contêiner (mesmo system_identifier pelo socket local)
    expect(sh).toMatch(/-h \/var\/run\/postgresql/);
    expect(sh).toMatch(/system_identifier from pg_control_system\(\)/);
    expect(sh).not.toMatch(/pg_isready -q -h 127\.0\.0\.1/);
    expect(job("verify-e2e")).toMatch(/echo "E2E_PORT=\$p"; echo "NEXT_PUBLIC_SITE_URL=http:\/\/localhost:\$p"/);
    expect(job("verify-e2e")).toMatch(/p=\$\(\(20000 \+ RANDOM % 10000\)\)/);
    expect(CI).not.toMatch(/E2E_PORT: 3200|localhost:55432|job\.services/);
  });
  it("menor privilégio: só leitura, nenhum segredo do repositório, checkout sem guardar a credencial", () => {
    expect(CI).toMatch(/^permissions:\n {2}contents: read/m);
    expect(CI).not.toMatch(/secrets\./);
    const checkouts = CI.match(/uses: actions\/checkout@v4\n\s+with: \{ persist-credentials: false \}/g) ?? [];
    expect(checkouts).toHaveLength((CI.match(/actions\/checkout@/g) ?? []).length);
    expect(read(".github/actions/setup/action.yml")).toMatch(/pnpm install --frozen-lockfile/);
  });
});
