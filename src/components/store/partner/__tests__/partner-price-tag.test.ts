/** Arq 49, PR 3 (LINK_PARCEIRO.md §17): preço cortado e selo. Sem o parceiro, o cartão é igual ao de sempre; leitor de tela ouve "de X por Y". */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { formatBRL } from "@/lib/money";
import { partnerPrice } from "@/modules/partners/partner-price";
import { orderPartnerLines } from "@/modules/partners/partner-rules";
import { TEXT_SPECS, hasTypedPercent } from "@/modules/partners/partner-text";
import { partnerLook } from "@/modules/partners/partner-look";
import { storedDisplay } from "@/modules/partners/partner-display";
import type { TileItem } from "../../tile-model";
import { ProductTile } from "../../product-tile";
import { PartnerPriceTag, PartnershipSeal } from "../partner-price-tag";

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
const logo = { src: "/uploads/partners/x/y.png", srcSet: null, plate: "escura" as const };
const item = { id: "1", name: "Pixel LED", href: "/p/x", image: null, priceCents: 28_069, regularCents: 31_188, onSale: true, badges: [], packLabel: null } as unknown as TileItem;
const partner = { name: "RGBTech", percent: 10, text: TEXT_SPECS.cartoes.def, seal: true, logo };
const tile = (p: typeof partner | null | undefined, over: Partial<TileItem> = {}) => renderToStaticMarkup(createElement(ProductTile, { item: { ...item, ...over }, partner: p }));

describe("preço cortado", () => {
  it("leitor de tela: 'de R$ X por R$ Y'; um riscado só", () => {
    const html = renderToStaticMarkup(createElement(PartnerPriceTag, { price: partnerPrice(28_069, 10)! }));
    expect(text(html)).toBe("de R$ 280,69 por R$ 252,62");
    expect(html.match(/<s /g)).toHaveLength(1);
  });
});

describe("cartão de produto", () => {
  it("com o link: risca o preço que se pagaria (o promocional), um riscado só, e o selo com o símbolo + a logo do cadastro", () => {
    const html = tile(partner);
    expect(text(html)).toContain("de R$ 280,69 por R$ 252,62");
    expect(html).not.toContain(formatBRL(31_188));        // nunca dois riscados
    expect(html.match(/<s[ >]/g)).toHaveLength(1);
    expect(html).toContain('data-testid="selo-parceria"');
    expect(html).toContain(logo.src);
    expect(text(html)).toContain("com a parceria RGBTech");
  });
  it("sem o link: exatamente o cartão de hoje (parceiro ausente = null)", () => {
    expect(tile(null)).toBe(tile(undefined));
    expect(tile(null)).not.toMatch(/parceria|252,62/);
    expect(tile(null)).toContain(formatBRL(31_188));      // o "de" da promoção continua
  });
  it("sob consulta e demonstração: nada de desconto; selo desmarcado: só o preço", () => {
    expect(tile(partner, { priceCents: null })).not.toMatch(/preco-parceria/);
    expect(tile({ ...partner, seal: false })).not.toContain("selo-parceria");
    expect(tile({ ...partner, seal: false })).toContain("preco-parceria");
  });
});

describe("selo", () => {
  it("sem logo mostra o nome; com logo, a imagem com o nome como texto alternativo; decorativo some do leitor de tela", () => {
    const sem = renderToStaticMarkup(createElement(PartnershipSeal, { name: "RGBTech", logo: null }));
    expect(text(sem)).toMatch(/em parceria com ?RGBTech/);
    expect(renderToStaticMarkup(createElement(PartnershipSeal, { name: "RGBTech", logo }))).toContain('alt="RGBTech"');
    expect(renderToStaticMarkup(createElement(PartnershipSeal, { name: "RGBTech", logo, decorative: true }))).toMatch(/^<span[^>]*aria-hidden="true"/);
  });
});

describe("pedido gravado", () => {
  const o = { partnerDiscount: true, partnerName: "RGBTech", discountCents: 995, partner: { display: {} } };
  it("reparte o desconto GRAVADO (não o % de hoje); a soma das linhas é o total dos produtos", () => {
    expect(orderPartnerLines(o, [4_975, 4_975]).map((l) => l?.finalCents)).toEqual([4_477, 4_478]);
  });
  it("cupom comum, pedido sem parceiro ou posição desligada → preço normal", () => {
    const none = [null, null];
    expect(orderPartnerLines({ ...o, partnerDiscount: false }, [4_975, 4_975])).toEqual(none);
    expect(orderPartnerLines({ ...o, partnerName: null }, [4_975, 4_975])).toEqual(none);
    expect(orderPartnerLines({ ...o, partner: { display: { positions: { topo: true, cartoes: true, produto: true, carrinho: true, checkout: true, email: true, pedido: false } } } }, [4_975, 4_975])).toEqual(none);
  });
});

describe("textos que não contradizem a tela", () => {
  it("cartões ou produto desligados → a faixa padrão não diz que os preços já aparecem com o desconto", () => {
    const d = storedDisplay({});
    expect(partnerLook(d, "x").texts.topo).toMatch(/já aparecem/);
    for (const off of ["cartoes", "produto"] as const) expect(partnerLook({ ...d, positions: { ...d.positions, [off]: false } }, "x").texts.topo).not.toMatch(/já aparecem/);
  });
  it("percentual escrito à mão é reconhecido (r251 N-1); a variável não", () => {
    expect(hasTypedPercent("Você tem 10% de desconto")).toBe(true);
    expect(hasTypedPercent("Você tem 10 % de desconto")).toBe(true);
    expect(hasTypedPercent("Você tem {desconto} de desconto")).toBe(false);
  });
});

describe("o desconto nunca entra em leitura compartilhada", () => {
  it("catálogo, busca, SEO, feed e mapa do site não conhecem o parceiro", () => {
    for (const f of ["src/modules/products/products.public-repo.ts", "src/app/(storefront)/c/load-catalog.ts", "src/modules/seo/seo.service.ts", "src/modules/seo/merchant-feed.public-repo.ts", "src/app/feeds/google-merchant.xml/route.ts", "src/app/sitemap.ts"])
      expect(readFileSync(f, "utf8"), f).not.toMatch(/partner/i);
  });
  it("a única porta é o cookie desta visita, com o cache do React (vive só dentro do pedido), nunca unstable_cache", () => {
    const src = readFileSync("src/components/store/partner/current-partner.ts", "utf8");
    expect(src).toMatch(/import \{ cache \} from "react"/);
    expect(src).not.toMatch(/unstable_cache|revalidate|"use cache"/);
  });
});
