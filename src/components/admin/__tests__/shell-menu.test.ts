/**
 * Casca do painel — o menu em grupos (docs/03-funcionalidades/UIUX_MENU_E_LINKS.md §2): lê o código (como os outros testes de tela).
 * Cada grupo é uma LISTA NOMEADA (leitor de tela anuncia "Vendas, lista, 4 itens"), o nome do grupo existe também no menu
 * recolhido (só para leitor de tela), os ids não se repetem entre a lateral e a gaveta, e nada essencial depende de hover.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const shell = readFileSync("src/components/admin/shell.tsx", "utf8");

describe("menu do painel — grupos como listas nomeadas", () => {
  it("cada grupo é uma <ul> ligada ao nome do grupo por aria-labelledby", () => {
    expect(shell).toMatch(/<ul aria-labelledby=\{[^}]+\}/);
    expect(shell).toMatch(/<p id=\{[^}]+\}/);   // o nome do grupo, com id
  });
  it("o nome do grupo continua no DOM com o menu recolhido (só para leitor de tela), e o divisor visual separa os grupos", () => {
    expect(shell).toMatch(/compact \? "sr-only"/);
    expect(shell).toMatch(/aria-hidden="true" className="mx-3 mb-2 border-t border-ad-line first:hidden"/);
  });
  it("a lateral e a gaveta não repetem ids: o prefixo vem de quem desenha (lateral / gaveta)", () => {
    expect(shell).toMatch(/navList\(collapsed, "lateral"\)/);
    expect(shell).toMatch(/navList\(false, "gaveta"\)/);
    expect(shell).toMatch(/const navList = \(compact: boolean, place: string\)/);
  });
  it("o item ativo mantém aria-current, o nome do item existe recolhido e a descrição é só informação extra (title)", () => {
    expect(shell).toMatch(/aria-current=\{active \? "page" : undefined\}/);
    expect(shell).toMatch(/compact && "sr-only"/);
    expect(shell).toMatch(/title=\{tip \|\| undefined\}/);
  });
  it("os atalhos do celular (início, pedidos, conversas, produtos, estoque) e a gaveta continuam como estavam", () => {
    for (const href of ["/admin", "/admin/pedidos", "/admin/atendimento", "/admin/produtos", "/admin/estoque"]) expect(shell).toContain(`href: "${href}"`);
    expect(shell).toMatch(/aria-label="Seções do painel"/);
    expect(shell).toMatch(/aria-label="Atalhos do painel"/);
  });
});
