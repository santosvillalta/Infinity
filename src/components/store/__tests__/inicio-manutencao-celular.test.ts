import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * R-226 (desenho "opção B", aprovado pelo dono em 27/12/2026): no celular a página inicial mostra "Comprar peças" e "Consertar painel" sob a
 * frase de abertura, e a ficha "Manutenção de painéis" é a 2ª da fileira. Computador igual. O visual é conferido no E2E (home-celular-vitrine).
 */
const src = readFileSync("src/app/(storefront)/page.tsx", "utf8").replace(/\r\n/g, "\n");
const at = (marker: string) => { const i = src.indexOf(marker); expect(i, `marcador ausente: ${marker}`).toBeGreaterThan(-1); return i; };

describe("manutenção fácil de achar no celular", () => {
  it("os dois botões existem só abaixo de md, depois da frase de abertura e antes das categorias", () => {
    const block = /<div data-testid="hero-celular" className="[^"]*md:hidden[^"]*">([\s\S]*?)<\/div>/.exec(src);
    expect(block, "bloco dos botões do celular").not.toBeNull();
    expect(block![1]).toMatch(/<Link href="\/c"[^>]*>Comprar peças<\/Link>/);
    expect(block![1]).toMatch(/<Link href="\/manutencao"[^>]*>[\s\S]*Consertar painel<\/Link>/);
    expect(at('data-testid="hero-celular"')).toBeGreaterThan(at("Pixels, módulos, receiver cards, controladoras"));
    expect(at('data-testid="hero-celular"')).toBeLessThan(at('id="categorias"'));
  });
  it("a ficha de manutenção vem logo depois de \"Todos os produtos\", antes das categorias, e uma vez só", () => {
    const chip = at("Manutenção de painéis</Link></li>\n        {categories.items");
    expect(at("Todos os produtos</Link></li>")).toBeLessThan(chip);
    expect(src.match(/st-chip border-dashed/g)).toHaveLength(1);
  });
});
