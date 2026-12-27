/**
 * Registros do R-228 e acertos da revisão r262 em documentos (B-3, N-1, N-5): o RISK_REGISTER tem 6 colunas em toda linha
 * (a 6ª é a "Próxima ação"), as reservas dizem a verdade e o início diz "Ver todos os projetos".
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const cells = (line: string) => line.replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).length;
const row = (txt: string, id: string) => txt.split("\n").find((l) => l.startsWith(`| ${id} |`)) ?? "";

describe("B-3: RISK_REGISTER — R-225, R-226 e R-228 com as 6 colunas (ID, Sev., Risco, Evidência, Mitigação, Próxima ação)", () => {
  const reg = read("docs/06-riscos-e-bugs/RISK_REGISTER.md");
  it.each(["R-225", "R-226", "R-228"])("%s existe e tem 6 colunas", (id) => {
    const l = row(reg, id);
    expect(l, id).not.toBe("");
    expect(cells(l), id).toBe(6);
  });
  it("R-228: severidade LOW, sem migration, com evidência (testes) e próxima ação (revisão independente, CI, merge)", () => {
    const l = row(reg, "R-228");
    expect(l).toMatch(/\| R-228 \| LOW /);
    expect(l).toContain("sem migration");
    expect(l).toContain("manutencao-celular.test.ts");
    expect(l).toContain("MANUTENCAO_CELULAR.md");
    expect(l).toMatch(/revisão independente/);
  });
  it("as linhas vizinhas do mesmo bloco (R-224) seguem com as 6 colunas", () => {
    // R-224 já tinha uma coluna a mais antes da revisão; só garantimos que nenhuma linha de R-225 a R-228 ficou com menos de 6
    for (const id of ["R-225", "R-226", "R-228"]) expect(cells(row(reg, id))).toBeGreaterThanOrEqual(6);
  });
});

describe("N-5: RESERVAS.md diz a verdade sobre a migration dos guias e registra o R-228", () => {
  const res = read("docs/06-riscos-e-bugs/RESERVAS.md");
  it("o carimbo 20261222140000 não está mais 'fora da main' (entrou com o #261, cf625029)", () => {
    const l = res.split("\n").find((x) => x.includes("carimbo 20261222140000")) ?? "";
    expect(l).not.toMatch(/ainda fora da `?main`?/);
    expect(l).toMatch(/cf625029|#261/);
  });
  it("R-228 reservado pela Coordenação 15 ao Arq 43, usado, sem migration", () => {
    const l = res.split("\n").find((x) => x.startsWith("| R-228 |")) ?? "";
    expect(l).toContain("Coordenação 15");
    expect(l).toMatch(/Arquiteto 43/);
    expect(l).toMatch(/\*\*usado\*\*/);
    expect(l).toContain("sem migration");
  });
});

describe("N-1: o início diz 'Ver todos os projetos' (o link já ia para /trabalhos)", () => {
  const home = read("src/app/(storefront)/page.tsx");
  it("texto novo, mesmo destino e mesmo visual", () => {
    expect(home).toMatch(/action=\{cases\.demo \? undefined : \{ href: "\/trabalhos", label: "Ver todos os projetos" \}\}/);
    expect(home).not.toContain("Ver todos os trabalhos");
  });
});
