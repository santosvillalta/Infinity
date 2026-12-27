/**
 * Acertos da revisão r262 em documentos (B-3, N-1, N-5), só pela ESTRUTURA — nunca pelo estado de uma linha (r264 B-4): trocar o estado do
 * R-228 para "no ar" ou arquivar a linha não pode derrubar um PR só de documentos. O RISK_REGISTER tem 6 colunas em toda linha desta família.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const cells = (line: string) => line.replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).length;
const row = (txt: string, id: string) => txt.split("\n").find((l) => l.startsWith(`| ${id} |`)) ?? "";

describe("B-3 (r262): RISK_REGISTER — as linhas R-225, R-226 e R-228 que existirem têm as 6 colunas (ID, Sev., Risco, Evidência, Mitigação, Próxima ação)", () => {
  const reg = read("docs/06-riscos-e-bugs/RISK_REGISTER.md");
  it.each(["R-225", "R-226", "R-228"])("%s (se estiver na tabela) tem 6 colunas", (id) => {
    const l = row(reg, id);
    if (l) expect(cells(l), id).toBe(6);
  });
  it("R-225 e R-226 continuam registrados (não foram arquivados por engano)", () => {
    expect(row(reg, "R-225")).not.toBe("");
    expect(row(reg, "R-226")).not.toBe("");
  });
});

describe("N-5 (r262): RESERVAS.md não diz que a migration dos guias está fora da main", () => {
  it("o carimbo 20261222140000 entrou com o #261", () => {
    const l = read("docs/06-riscos-e-bugs/RESERVAS.md").split("\n").find((x) => x.includes("carimbo 20261222140000")) ?? "";
    expect(l).not.toBe("");
    expect(l).not.toMatch(/ainda fora da `?main`?/);
  });
});

describe("N-1 (r262): o início diz 'Ver todos os projetos' (o link já ia para /trabalhos)", () => {
  const home = read("src/app/(storefront)/page.tsx");
  it("texto novo, mesmo destino e mesmo visual", () => {
    expect(home).toMatch(/action=\{cases\.demo \? undefined : \{ href: "\/trabalhos", label: "Ver todos os projetos" \}\}/);
    expect(home).not.toContain("Ver todos os trabalhos");
  });
});
