/**
 * Revisão r262 B-2 (27/12/2026): depois de "Ver mais projetos" (e "Ver mais consertos", testado em manutencao-celular.test.ts) o foco
 * vai ao 1º cartão NOVO. Antes, na última página o botão sumia e o foco caía no <body> (teclado e leitor de tela perdiam o lugar).
 * Só depois do clique: abrir `/trabalhos?pagina=3` direto não rouba o foco.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { setPendingFocus, takePendingFocus } from "../load-more";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("B-2: foco no 1º cartão novo depois de 'Ver mais projetos'", () => {
  const page = read("src/app/(storefront)/trabalhos/page.tsx");
  const lm = read("src/components/store/load-more.tsx");
  it("o 'Ver mais projetos' é o LoadMoreLink e a página monta o FocusAfterLoadMore; o link continua um <Link> comum (funciona sem JavaScript)", () => {
    expect(page).toMatch(/<LoadMoreLink href=\{moreHref\} targetId=\{`projeto-\$\{shown \+ 1\}`\}/);
    expect(page).toMatch(/<FocusAfterLoadMore shown=\{shown\} \/>/);
    expect(page).toContain("Ver mais projetos");
    expect(lm).toMatch(/^"use client";/);
    expect(lm).toMatch(/<Link\b/);
    expect(lm).toMatch(/scroll=\{false\}/);
  });
  it("só age depois do clique (pendência marcada no clique) e limpa a pendência ao usar", () => {
    expect(takePendingFocus()).toBeNull();                      // carga direta: nada pendente
    setPendingFocus("projeto-9");
    expect(takePendingFocus()).toBe("projeto-9");
    expect(takePendingFocus()).toBeNull();                      // uma vez só
  });
  it("foca o link do cartão novo (ou o próprio item, sem link) sem rolar de novo e depois de a lista nova estar na tela", () => {
    expect(lm).toMatch(/useEffect\(/);
    expect(lm).toMatch(/\[shown\]/);
    expect(lm).toMatch(/querySelector<HTMLElement>\(`#\$\{id\} a`\)/);
    expect(lm).toMatch(/tabIndex = -1/);
    expect(lm).toMatch(/focus\(\{ preventScroll: true \}\)/);
  });
  it("o item da lista continua com o id projeto-N e a margem do cabeçalho (âncora do próprio link)", () => {
    expect(page).toMatch(/id=\{`projeto-\$\{i \+ 1\}`\} className="scroll-mt-40"/);
    expect(page).toMatch(/#projeto-\$\{shown \+ 1\}/);
  });
});
