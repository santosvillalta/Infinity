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
  it("dois runners no mesmo PC não colidem: porta do Postgres escolhida pelo Docker, porta do E2E sorteada livre", () => {
    expect(CI).not.toMatch(/ports: \["\d+:5432"\]/);
    expect(CI.match(/ports: \["5432"\]/g)).toHaveLength(2);
    for (const id of ["verify-db", "verify-e2e"]) expect(job(id), id).toMatch(/localhost:\$\{\{ job\.services\.postgres\.ports\['5432'\] \}\}\/infinity_store_test/);
    expect(job("verify-e2e")).toMatch(/echo "E2E_PORT=\$p"; echo "NEXT_PUBLIC_SITE_URL=http:\/\/localhost:\$p"/);
    expect(CI).not.toMatch(/E2E_PORT: 3200|localhost:55432/);
  });
  it("menor privilégio: só leitura, nenhum segredo do repositório, checkout sem guardar a credencial", () => {
    expect(CI).toMatch(/^permissions:\n {2}contents: read/m);
    expect(CI).not.toMatch(/secrets\./);
    const checkouts = CI.match(/uses: actions\/checkout@v4\n\s+with: \{ persist-credentials: false \}/g) ?? [];
    expect(checkouts).toHaveLength((CI.match(/actions\/checkout@/g) ?? []).length);
    expect(read(".github/actions/setup/action.yml")).toMatch(/pnpm install --frozen-lockfile/);
  });
});
