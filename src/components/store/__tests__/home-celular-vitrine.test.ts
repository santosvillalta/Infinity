import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { storefrontHome } from "@config/storefront";
import { tileVisibilityClass, type TileItem } from "../tile-model";
import { ProductTile, TileGrid } from "../product-tile";

/** Arq 42 (19/11/2026): vitrine do celular — 12 produtos no celular/tablet, 8 no computador, botão visível no cartão. */
const item = (n: number, over: Partial<TileItem> = {}): TileItem => ({
  key: `k${n}`, href: `/p/prod-${n}`, name: `Produto ${n}`, categoryName: "Pixels / Lâmpadas LED", application: null,
  priceCents: 4975, regularCents: 4975, onSale: false, availabilityLabel: "Disponível", purchasable: true,
  imageUrl: null, imageAlt: null, art: "pixel", summary: null, ...over,
});

describe("vitrine da página inicial — quantos produtos em cada tela", () => {
  it("decisão do dono (19/11): 12 no celular, 8 no computador", () => {
    expect(storefrontHome.productsMobile).toBe(12);
    expect(storefrontHome.products).toBe(8);
  });
  it("tileVisibilityClass: dentro dos dois limites aparece; entre eles some só onde o limite é menor; fora dos dois some sempre", () => {
    expect(tileVisibilityClass(0, 12, 8)).toBeUndefined();
    expect(tileVisibilityClass(7, 12, 8)).toBeUndefined();
    expect(tileVisibilityClass(8, 12, 8)).toBe("lg:hidden");        // 9º ao 12º: só no celular/tablet
    expect(tileVisibilityClass(11, 12, 8)).toBe("lg:hidden");
    expect(tileVisibilityClass(12, 12, 8)).toBe("hidden");          // 13º em diante: em nenhuma tela
    expect(tileVisibilityClass(3, 4)).toBeUndefined();               // dentro do limite só de celular
    expect(tileVisibilityClass(4, 4)).toBe("hidden lg:block");       // limite só de celular = comportamento antigo (grade do catálogo/relacionados não passam limite)
    expect(tileVisibilityClass(99)).toBeUndefined();
  });
  it("a grade manda TODOS os cartões no HTML (mesmo HTML para qualquer aparelho) e esconde só por estilo", () => {
    const html = renderToStaticMarkup(createElement(TileGrid, { items: Array.from({ length: 14 }, (_, n) => item(n)), mobileLimit: 12, desktopLimit: 8 }));
    expect((html.match(/<li/g) ?? []).length).toBe(14);
    expect((html.match(/<li class="lg:hidden"/g) ?? []).length).toBe(4);
    expect((html.match(/<li class="hidden"/g) ?? []).length).toBe(2);
  });
});

describe("cartão de produto no celular", () => {
  const html = renderToStaticMarkup(createElement(ProductTile, { item: item(1) }));
  it("tem botão 'Ver produto' visível abaixo de lg, sem depender de hover, fora do nome acessível do link", () => {
    expect(html).toContain('data-testid="tile-cta"');
    expect(html).toMatch(/<span aria-hidden="true" data-testid="tile-cta"[^>]*class="[^"]*min-h-11[^"]*lg:hidden[^"]*"/);
  });
  it("o nome vai a 3 linhas no celular e a 2 no computador; o cartão inteiro continua sendo UM link (sem botão dentro de link)", () => {
    expect(html).toContain("line-clamp-3");
    expect(html).toContain("lg:line-clamp-2");
    expect(html.match(/<a /g)?.length).toBe(1);
    expect(html).not.toContain("<button");
  });
  it("demonstração continua marcada e sem preço inventado", () => {
    const demo = renderToStaticMarkup(createElement(ProductTile, { item: item(2, { demo: true, priceCents: null }) }));
    expect(demo).toContain("Exemplo");
    expect(demo).toContain("Preço a definir");
  });
});

describe("foto prioritária da 1ª tela (r238 M1)", () => {
  const withImg = (n: number) => item(n, { imageUrl: `/uploads/products/x/${n}.jpg`, imageAlt: `Foto ${n}` });
  const html = renderToStaticMarkup(createElement(TileGrid, { items: Array.from({ length: 4 }, (_, n) => withImg(n)), priorityCount: 2 }));
  const imgs = html.match(/<img [^>]*>/g) ?? [];
  it("só os 2 primeiros cartões carregam a foto já (eager + fetchpriority alta); os outros continuam lazy", () => {
    expect(imgs).toHaveLength(4);
    imgs.forEach((tag, n) => {
      if (n < 2) { expect(tag).toContain('fetchPriority="high"'); expect(tag).toContain('loading="eager"'); }
      else { expect(tag).toContain('loading="lazy"'); expect(tag).not.toContain("fetchPriority"); }
    });
  });
  it("sem priorityCount (catálogo, relacionados) tudo continua lazy, como antes", () => {
    const h = renderToStaticMarkup(createElement(TileGrid, { items: [withImg(1), withImg(2)] }));
    expect(h).not.toContain("fetchPriority");
    expect((h.match(/loading="lazy"/g) ?? []).length).toBe(2);
  });
  it("a vitrine pede prioridade para 2 cartões", () => { expect(storefrontHome.productsPriority).toBe(2); });
});
