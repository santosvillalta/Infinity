import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Arq 42 (r238 B2): a ORDEM das seções da página inicial é parte do pedido do dono (no celular os produtos vêm primeiro; a Retirada expressa
 * desce para depois dos produtos). O E2E roda com a Retirada desligada, então a ordem dela é conferida aqui, na marcação da página (teste estático):
 * a ordem no código É a ordem no HTML e na leitura por teclado/leitor de tela (nada é reordenado por `order` de CSS).
 */
const src = readFileSync("src/app/(storefront)/page.tsx", "utf8");
const at = (marker: string) => { const i = src.indexOf(marker); expect(i, `marcador ausente: ${marker}`).toBeGreaterThan(-1); return i; };

describe("página inicial — ordem das seções na marcação", () => {
  it("Hero → Categorias → Produtos → Retirada expressa → Manutenção → Ajuda → Portfólio → Confiança", () => {
    const order = [at('<h1 '), at('id="categorias"'), at('aria-labelledby="produtos-titulo"'), at("<PickupHomeBlock"), at('id="manutencao"'), at('id="ajuda"'), at('id="portfolio"'), at('aria-labelledby="confianca-titulo"')];
    for (let i = 1; i < order.length; i++) expect(order[i], `item ${i} da ordem`).toBeGreaterThan(order[i - 1]);
  });
  it("a Retirada aparece UMA vez e a página não usa `order-` do Tailwind para reordenar (ordem de leitura = ordem visual)", () => {
    expect(src.match(/<PickupHomeBlock/g)?.length).toBe(1);
    expect(src).not.toMatch(/\border-(first|last|\d|\[)|\b(sm|md|lg):order-/);
  });
});
