/**
 * Revisão r262 (27/12/2026), somada ao R-228: B-1 (menu do topo na página de um REPARO) e N-3 (trilha do reparo).
 * O cabeçalho é de cliente e só vê o endereço; a página do trabalho (que sabe o tipo) manda a dica `NavSectionHint`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { navItemActive, NAV_ITEMS } from "../nav-match";
import { getNavSectionHint, setNavSectionHint, subscribeNavSection } from "../nav-section";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const active = (path: string, hint: "manutencao" | "projetos" | null) => NAV_ITEMS.filter((n) => navItemActive(n.href, path, hint)).map((n) => n.label);

describe("B-1: o menu do topo marca a seção certa", () => {
  it("páginas fixas: Manutenção, Projetos, Produtos e Orçamento como sempre", () => {
    expect(active("/manutencao", null)).toEqual(["Manutenção"]);
    expect(active("/trabalhos", null)).toEqual(["Projetos"]);
    expect(active("/trabalhos?tipo=instalacao", null)).toEqual(["Projetos"]);
    expect(active("/projetos", null)).toEqual(["Projetos"]);
    expect(active("/c/paineis", null)).toEqual(["Produtos"]);
    expect(active("/p/algum", null)).toEqual(["Produtos"]);
    expect(active("/orcamento", null)).toEqual(["Orçamento"]);
    expect(active("/", null)).toEqual([]);
  });
  it("página de um trabalho de REPARO (dica 'manutencao') marca Manutenção, nunca Projetos", () => {
    expect(active("/manutencao/trabalhos/painel-p39", "manutencao")).toEqual(["Manutenção"]);
  });
  it("página de um trabalho que NÃO é manutenção (dica 'projetos') segue em Projetos", () => {
    expect(active("/manutencao/trabalhos/instalacao-fachada", "projetos")).toEqual(["Projetos"]);
  });
  it("sem a dica (HTML do servidor, antes de carregar o JavaScript) a página do trabalho não destaca o item errado", () => {
    expect(active("/manutencao/trabalhos/painel-p39", null)).toEqual([]);
  });
  it("a dica de uma página não vaza para outra: fora de /manutencao/trabalhos/ ela é ignorada", () => {
    expect(active("/manutencao", "projetos")).toEqual(["Manutenção"]);
    expect(active("/trabalhos", "manutencao")).toEqual(["Projetos"]);
  });
  it("o cabeçalho usa a mesma regra (nav-match) e lê a dica pelo armazém externo, com servidor neutro", () => {
    const h = read("src/components/store/site-header.tsx");
    expect(h).toMatch(/from "\.\/nav-match"/);
    expect(h).toMatch(/useSyncExternalStore\(subscribeNavSection, getNavSectionHint, \(\) => null\)/);
    expect(h).not.toMatch(/p\.startsWith\("\/manutencao\/trabalhos"\)/);                     // a regra antiga (sempre Projetos) saiu
  });
  it("armazém da dica: define, avisa quem assinou e limpa ao sair da página", () => {
    const visto: Array<string | null> = [];
    const off = subscribeNavSection(() => visto.push(getNavSectionHint()));
    setNavSectionHint("manutencao"); setNavSectionHint("manutencao"); setNavSectionHint(null);
    off(); setNavSectionHint("projetos");
    expect(visto).toEqual(["manutencao", null]);                                           // mesmo valor não avisa de novo; depois de sair, ninguém é avisado
    setNavSectionHint(null);
    expect(getNavSectionHint()).toBeNull();
  });
});

describe("N-3: trilha do reparo (Início › Manutenção › Trabalho) e do projeto (Início › Projetos › Projeto)", () => {
  const p = read("src/app/(storefront)/manutencao/trabalhos/[slug]/page.tsx");
  it("a seção, o endereço da trilha e os 'outros' seguem o tipo do trabalho", () => {
    expect(p).toMatch(/c\.kind\.maintenance \? \{ name: "Manutenção", path: "\/manutencao", others: "Outros trabalhos de manutenção" \} : \{ name: "Projetos", path: "\/trabalhos", others: "Outros projetos" \}/);
    expect(p).toMatch(/breadcrumbJsonLd\(\[\{ name: "Início", path: "\/" \}, \{ name: section\.name, path: section\.path \}, \{ name: c\.panelType, path \}\]\)/);
    expect(p).toMatch(/href=\{section\.path\}[^>]*>\{section\.name\}/);
    expect(p).toMatch(/aria-current="page"[^>]*>\{c\.kind\.maintenance \? "Trabalho" : "Projeto"\}/);
    expect(p).toMatch(/listPublishedCases\(4, \{ maintenance: c\.kind\.maintenance \}\)/);
  });
  it("a página manda a dica do menu conforme o tipo (reparo → Manutenção; o resto → Projetos)", () => {
    expect(p).toMatch(/<NavSectionHint section=\{c\.kind\.maintenance \? "manutencao" : "projetos"\} \/>/);
  });
});
