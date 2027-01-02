import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { photoSrcSet, photoVariantUrl } from "../photo-srcset";
import { ProductTile } from "../product-tile";
import type { TileItem } from "../tile-model";

const URL_OK = "/uploads/products/0b6f2c1e-2a7e-4c8f-9a52-1f2f3a4b5c6d/a02b2b5a-ff62-48ca-93b8-5fd5c926fc49.png";

describe("fotos leves — endereço da variante a partir do original", () => {
  it("monta /fotos/<largura>/products/<pasta>/<arquivo> só para largura da lista", () => {
    expect(photoVariantUrl(URL_OK, 480)).toBe("/fotos/v1/480/products/0b6f2c1e-2a7e-4c8f-9a52-1f2f3a4b5c6d/a02b2b5a-ff62-48ca-93b8-5fd5c926fc49.png");
    expect(photoVariantUrl(URL_OK, 500)).toBeUndefined();
  });
  it("não mexe em URL que não é do armazenamento local de produto (S3/R2, absoluta, outra pasta, travessia, extensão falsa)", () => {
    for (const u of ["https://cdn.exemplo.com/products/p/a.png", "//evil.com/uploads/products/p/a.png", "/uploads/portfolio/p/a.png", "/uploads/products/p/a.svg", "/uploads/products/../x/a.png",
      "/uploads/products/p/a.png?x=1", "/uploads/_variantes/480/products/p/a.png.webp", "/imagens/a.png", "", null, undefined]) expect(photoVariantUrl(u, 480), String(u)).toBeUndefined();
  });
  it("srcset com as larguras entre mín e máx, em ordem", () => {
    expect(photoSrcSet(URL_OK, 640)).toBe(["320", "480", "640"].map((w) => `/fotos/v1/${w}/products/0b6f2c1e-2a7e-4c8f-9a52-1f2f3a4b5c6d/a02b2b5a-ff62-48ca-93b8-5fd5c926fc49.png ${w}w`).join(", "));
    expect(photoSrcSet(URL_OK, 1280, 1280)).toMatch(/^\/fotos\/v1\/1280\/.* 1280w$/);
    expect(photoSrcSet(URL_OK, 100)).toBeUndefined();
    expect(photoSrcSet("https://cdn/x.png", 640)).toBeUndefined();
  });
});

describe("cartão de produto com foto leve", () => {
  const item: TileItem = { key: "k", href: "/p/x", name: "Produto", categoryName: null, application: null, priceCents: 1000, regularCents: 1000, onSale: false,
    availabilityLabel: "Disponível", purchasable: true, imageUrl: URL_OK, imageAlt: "Foto", art: "pixel", summary: null };
  it("src continua sendo o ORIGINAL (plano B), srcset aponta para as variantes e sizes descreve a coluna", () => {
    const html = renderToStaticMarkup(createElement(ProductTile, { item }));
    expect(html).toContain(`src="${URL_OK}"`);
    expect(html).toMatch(/srcSet="\/fotos\/v1\/320\/[^"]* 320w, \/fotos\/v1\/480\/[^"]* 480w, \/fotos\/v1\/640\/[^"]* 640w"/);
    expect(html).toContain('sizes="(min-width: 1024px) 300px, 50vw"');
  });
  it("catálogo/busca (layout sidebar, 3 colunas a partir de md): sizes próprio (r239 B5)", () => {
    const html = renderToStaticMarkup(createElement(ProductTile, { item, layout: "sidebar" }));
    expect(html).toContain('sizes="(min-width: 1024px) 300px, (min-width: 768px) 33vw, 50vw"');
  });
  it("sem foto no formato local (ex.: URL de CDN), o cartão é o de sempre, sem srcset e sem sizes", () => {
    const html = renderToStaticMarkup(createElement(ProductTile, { item: { ...item, imageUrl: "https://cdn.exemplo.com/p/a.png" } }));
    expect(html).not.toContain("srcSet");
    expect(html).not.toContain("sizes=");
    expect(html).toContain('src="https://cdn.exemplo.com/p/a.png"');
  });
});

describe("feed do Google e tela continuam no ORIGINAL (regra do dono até o Merchant sair da análise); o OG do produto usa só share-image (Arq 50); a foto quadrada (Arq 43, 01/01/2027) só no JSON-LD e no mapa do site", () => {
  for (const f of ["src/modules/seo/merchant-feed.ts", "src/app/feeds/google-merchant.xml/route.ts", "src/components/store/json-ld.tsx"]) {
    it(`${f} não usa as variantes`, () => {
      const src = readFileSync(f, "utf8");
      expect(src).not.toContain("photo-srcset");
      expect(src).not.toContain("photo-variants");
      expect(src).not.toContain("/fotos/");
    });
  }
  // Arq 50: o Open Graph/Twitter do produto (prévia do WhatsApp) usa o módulo `share-image`. Arq 43 (01/01/2027, aprovado pelo dono): o JSON-LD do produto e as imagens do mapa do site levam a foto
  // quadrada pelo módulo `square-image`, em primeiro. Mais nada: og:image, feed e telas seguem como estavam.
  it("seo.service.ts só usa `photo-variants/share-image` e `photo-variants/square-image` (nada de photo-srcset nem de /fotos/ escrito à mão); share só em productMetadata, square só no JSON-LD e no mapa", () => {
    const src = readFileSync("src/modules/seo/seo.service.ts", "utf8");
    expect(src).not.toContain("photo-srcset");
    expect(src).not.toContain("/fotos/");
    expect(src.match(/photo-variants[^"']*/g)).toEqual(["photo-variants/share-image", "photo-variants/square-image"]);
    expect(src.match(/shareImageUrl\(/g)?.length).toBe(1);
    expect(src.match(/squareImageUrl\(/g)?.length).toBe(2);
    const meta = src.slice(src.indexOf("export async function productMetadata"), src.indexOf("export async function categoryMetadata"));
    expect(meta).toContain("shareImageUrl(");
    expect(meta).not.toContain("squareImageUrl");
    const jsonLd = src.slice(src.indexOf("export function productJsonLd"));
    expect(jsonLd).not.toContain("shareImageUrl");
    expect(jsonLd).toContain("squareImageUrl(");
    expect(src.slice(src.indexOf("export function sitemapImageUrl"))).toContain("squareImageUrl(");
  });
  it("a foto quadrada só é pedida (esquentada) pelas duas páginas que o robô lê antes das imagens: produto e mapa do site", () => {
    const usa = (f: string) => readFileSync(f, "utf8").includes("square-warm");
    expect(usa("src/app/sitemap.ts")).toBe(true);
    expect(usa("src/app/(storefront)/p/[slug]/page.tsx")).toBe(true);
    for (const f of ["src/modules/seo/merchant-feed.ts", "src/app/feeds/google-merchant.xml/route.ts", "src/components/store/json-ld.tsx", "src/components/store/photo-srcset.ts"]) expect(usa(f), f).toBe(false);
  });
});

describe("photo-srcset roda no NAVEGADOR (photo-viewer, galeria e busca são client components)", () => {
  it("photo-srcset.ts e o que ele importa (photo-url.ts) não trazem nada do Node — senão o build do cliente quebra", () => {
    for (const f of ["src/components/store/photo-srcset.ts", "src/modules/photo-variants/photo-url.ts", "config/photo-variants.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/from ["'](node:|fs|path|sharp)/);
      expect(src, f).not.toMatch(/from ["'][.]{1,2}[/]paths["']|photo-variants[/](paths|service)["']/);
    }
  });
});

describe("ampliar (photo-viewer): aproximado = original (r239 M2)", () => {
  it("a variante só vale enquanto a foto NÃO está aproximada; com zoom o src original é o único candidato", () => {
    const src = readFileSync("src/components/store/product/photo-viewer.tsx", "utf8");
    expect(src).toContain("srcSet={zoomed ? undefined : photoSrcSet(photo.url, 1280, 1280)}");
    expect(src).toContain('sizes={zoomed ? undefined : "100vw"}');
  });
});
