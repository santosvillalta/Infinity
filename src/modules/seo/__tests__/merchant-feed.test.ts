import { beforeEach, describe, expect, it, vi } from "vitest";

/** Feed do Google Merchant Center — sem banco: env, catálogo e leituras públicas são simulados. Desenho em docs/03-funcionalidades/GOOGLE_MERCHANT_FEED.md. */
const h = vi.hoisted(() => ({
  env: { NEXT_PUBLIC_SITE_URL: "https://infinityled.com.br", SEARCH_INDEXING: "on" } as { NEXT_PUBLIC_SITE_URL: string; SEARCH_INDEXING: string },
  slugs: [] as string[],
  pages: {} as Record<string, unknown>,
  gtins: {} as Record<string, string | null>,
  slugCalls: 0,
  pageCalls: 0,
  failOn: null as string | null,
  storeName: "Infinity Technology",
}));
vi.mock("@config/env", () => ({ env: h.env }));
vi.mock("@/modules/settings/settings.service", () => ({ getSetting: async (_k: string, fb: unknown) => fb }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => ({ name: h.storeName }) }));
vi.mock("../seo.public-repo", () => ({ sitemapProducts: async () => [], sitemapCategories: async () => [], sitemapPortfolio: async () => [], settingsUpdatedAt: async () => new Map() }));
vi.mock("../merchant-feed.public-repo", () => ({ publishedProductSlugs: async () => { h.slugCalls += 1; return h.slugs; }, publicPackageWeights: async () => new Map() }));   // R-216: sem pacote = unidade × pacote
vi.mock("@/modules/catalog/catalog.service", () => ({
  getPublicProductPage: async (slug: string) => { h.pageCalls += 1; if (h.failOn === slug) throw new Error("banco fora"); return h.pages[slug] ?? null; },
  publicGtin: async (slug: string) => h.gtins[slug] ?? null,
}));

import * as Feed from "../merchant-feed";
import * as Seo from "../seo.service";
import { jsonLdOffer } from "../google-offer";
import { merchantFeed, type MerchantFeedConfig } from "@config/seo-feed";
import { GET } from "@/app/feeds/google-merchant.xml/route";

const NONE: MerchantFeedConfig = { brandFallback: "none", maxItems: 300 };
const CTX = { brandFallback: "none" as "none" | "store", storeName: "Infinity Technology" };
const src = (over: Partial<Feed.FeedSource> = {}): Feed.FeedSource => ({
  slug: "pixel-p39", sku: "PIX-1", name: "Pixel LED P3.9", canonicalUrl: null, gtin: null, shortDescription: "Pixel para reposição em módulos P3.9.", seoDescription: null, descriptionHtml: null,
  brandName: null, categoryName: "Pixels", parentCategoryName: null, weightGrams: null, saleMode: "both",
  images: [{ url: "/uploads/a.webp", isPrimary: true, sortOrder: 0 }],
  offers: [{ id: "o1", label: "Unidade", packQty: 1, minQty: 1, isDefault: true, price: { unitPriceCents: 19795 }, availability: "in_stock" }], ...over,
});
const item = (over: Partial<Feed.FeedSource> = {}, ctx = CTX) => { const r = Feed.feedItem(src(over), ctx); if (!("item" in r)) throw new Error(`omitido: ${r.skip}`); return r.item; };
const skipOf = (over: Partial<Feed.FeedSource>) => { const r = Feed.feedItem(src(over), CTX); return "skip" in r ? r.skip : "incluído"; };

beforeEach(() => {
  h.env.NEXT_PUBLIC_SITE_URL = "https://infinityled.com.br"; h.env.SEARCH_INDEXING = "on";
  h.slugs = []; h.pages = {}; h.gtins = {}; h.slugCalls = 0; h.pageCalls = 0; h.failOn = null; h.storeName = "Infinity Technology";
  Feed.resetMerchantFeedCache();
});

describe("item do feed (a partir do que a página do produto mostra)", () => {
  it("produto comum: id, título, link canônico, foto absoluta, preço em BRL, estoque em faixa, condição nova", () => {
    expect(item()).toEqual({
      id: "PIX-1", title: "Pixel LED P3.9", description: "Pixel para reposição em módulos P3.9.", link: "https://infinityled.com.br/p/pixel-p39",
      imageLink: "https://infinityled.com.br/uploads/a.webp", additionalImageLinks: [], availability: "in_stock", price: "197.95 BRL", condition: "new",
      productType: "Pixels", identifierExists: false,
    });
  });
  it("preço sai em centavos exatos (sem erro de ponto flutuante)", () => {
    const preco = (cents: number) => item({ offers: [{ id: "o", label: "Unidade", packQty: 1, minQty: 1, isDefault: true, price: { unitPriceCents: cents }, availability: "in_stock" }] }).price;
    expect([preco(5), preco(100), preco(148790), preco(100000), preco(1999), preco(1)]).toEqual(["0.05 BRL", "1.00 BRL", "1487.90 BRL", "1000.00 BRL", "19.99 BRL", "0.01 BRL"]);
  });
  it("sem estoque continua listado (out_of_stock) com o mesmo preço", () => {
    const i = item({ offers: [{ id: "o", label: "Unidade", packQty: 1, minQty: 1, isDefault: true, price: { unitPriceCents: 19795 }, availability: "out_of_stock" }] });
    expect(i.availability).toBe("out_of_stock"); expect(i.price).toBe("197.95 BRL");
  });
  it("fica FORA, com o motivo: encomenda, só orçamento, sem preço, quantidade mínima ≠ 1, sem foto", () => {
    const o = (over: object) => [{ id: "o", label: "Unidade", packQty: 1, minQty: 1, isDefault: true, price: { unitPriceCents: 100 }, availability: "in_stock" as const, ...over }];
    expect(skipOf({ offers: o({ availability: "backorder" }) })).toBe("backorder");
    expect(skipOf({ offers: o({ availability: "quote_only" }) })).toBe("quote_only");
    expect(skipOf({ saleMode: "quote" })).toBe("quote_only");
    expect(skipOf({ offers: o({ price: null }) })).toBe("no_price");
    expect(skipOf({ offers: [] })).toBe("no_price");
    expect(skipOf({ offers: o({ minQty: 2 }) })).toBe("min_qty");
    expect(skipOf({ images: [] })).toBe("no_image");
    expect(skipOf({})).toBe("incluído");
  });
  it("escolhe a oferta como o painel de compra: padrão COM preço; senão a primeira com preço", () => {
    const base = { label: "Pacote", packQty: 1, minQty: 1, availability: "in_stock" as const };
    const a = { id: "a", isDefault: false, price: { unitPriceCents: 1000 }, ...base };
    const b = { id: "b", isDefault: true, price: { unitPriceCents: 2000 }, ...base };
    const c = { id: "c", isDefault: true, price: null, ...base };
    expect(item({ offers: [a, b] }).price).toBe("20.00 BRL");   // padrão com preço
    expect(item({ offers: [c, a] }).price).toBe("10.00 BRL");   // padrão sem preço → primeira com preço
  });
  it("GTIN só se cadastrado E válido (dígito verificador); senão `identifier_exists = no` e nada inventado", () => {
    const comGtin = item({ gtin: "4006381333931" });
    expect(comGtin.gtin).toBe("4006381333931"); expect(comGtin.identifierExists).toBeUndefined();
    for (const ruim of ["4006381333932", "123", "abc", "40063813339310", " "]) {
      const i = item({ gtin: ruim }); expect(i.gtin).toBeUndefined(); expect(i.identifierExists).toBe(false);
    }
    expect(Feed.gtinIsValid("7891000100103")).toBe(true);
    expect(Feed.gtinIsValid("78910001001031")).toBe(false);
  });
  it("auditoria 18/11/2026: receivers NovaStar mandam `mpn` (modelo do nome) e deixam de mandar `identifier_exists = no`", () => {
    for (const [nome, mpn] of [["Receiver Card NovaStar DH7508-S 8 HUB75E", "DH7508-S"], ["Receiving Card Novastar Dh7512-S Placa Receptora", "DH7512-S"],
      ["Receiving card NovaStar MRV208-N", "MRV208-N"], ["Receiving Card MRV412 NovaStar", "MRV412"]] as const) {
      const i = item({ name: nome, brandName: "Novastar" });
      expect(i.mpn, nome).toBe(mpn); expect(i.identifierExists, nome).toBeUndefined();
      expect(Feed.renderMerchantFeed("Loja", [i], [])).toContain(`<g:mpn>${mpn}</g:mpn>`);
      expect(Feed.renderMerchantFeed("Loja", [i], [])).not.toContain("identifier_exists");
    }
  });
  it("mpn só para NovaStar com modelo no nome: outra marca, sem marca ou nome sem modelo seguem com `identifier_exists = no`", () => {
    for (const s of [{ name: "Receiver Card DH7508-S", brandName: "Infinity LED" }, { name: "Receiver Card DH7508-S", brandName: null }, { name: "Receiving card NovaStar genérico", brandName: "NovaStar" },
      { name: "Fonte XDH75081", brandName: "NovaStar" },
      // revisão Opus (#236): kit/pacote, produto que só cita o modelo e modelo MAIOR que o padrão não ganham mpn
      { name: "Kit 10 receiving cards DH7508-S", brandName: "NovaStar" }, { name: "Cabo compatível com DH7508-S", brandName: "NovaStar" },
      { name: "Receiving card DH7508-SX", brandName: "NovaStar" }, { name: "Receiving card DH7508-S2", brandName: "NovaStar" },
      // r236 M-1: várias peças sem a palavra "kit" — pacote, combo, lote, conjunto, par, "2x", "+", "N unidades/placas"
      ...["Pacote 10 receiving cards DH7508-S", "Receiving card DH7508-S combo com fonte", "Lote receiving card DH7508-S", "Conjunto receiving card DH7508-S", "Par de receiving cards DH7508-S",
        "2x Receiving card MRV208-N", "Receiving card MRV208-N x2", "Receiving card DH7508-S + fonte", "Receiving card DH7508-S 10 unidades", "Receiving card DH7508-S 20 placas"].map((name) => ({ name, brandName: "NovaStar" }))]) {
      const i = item(s); expect(i.mpn, s.name).toBeUndefined(); expect(i.identifierExists, s.name).toBe(false);
    }
    // o TIPO do produto e o pacote da oferta valem mais que o nome: kit cadastrado como `bundle` e oferta de pacote ficam sem mpn mesmo com nome "limpo"
    expect(item({ name: "Receiving card NovaStar DH7508-S", brandName: "NovaStar", kind: "bundle" }).mpn).toBeUndefined();
    const pacote = { id: "p10", label: "10 unidades", packQty: 10, minQty: 1, isDefault: true, price: { unitPriceCents: 1000 }, availability: "in_stock" as const };
    expect(item({ name: "Receiving card NovaStar DH7508-S", brandName: "NovaStar", offers: [pacote] }).mpn).toBeUndefined();
    expect(item({ name: "Receiving card NovaStar DH7508-S", brandName: "NovaStar", kind: "simple" }).mpn).toBe("DH7508-S");
    expect(Feed.novastarMpn("Receiver DH7508-S", "NovaStar")).toBe("DH7508-S");
    expect(Feed.novastarMpn("Receiver DH7508-S", "NOVASTAR")).toBe("DH7508-S");
  });
  it("decisão do dono (01/11/2026): o padrão de produção usa o nome da loja como marca dos produtos SEM marca; a marca real nunca é trocada", () => {
    expect(merchantFeed.brandFallback).toBe("store");
    const ctx = { brandFallback: merchantFeed.brandFallback, storeName: "Infinity Technology" };
    expect(item({}, ctx).brand).toBe("Infinity Technology");
    expect(item({ brandName: "[CONFIRMAR_MARCA_DH]" }, ctx).brand).toBe("Infinity Technology");   // placeholder = sem marca
    expect(item({ brandName: "NovaStar" }, ctx).brand).toBe("NovaStar");
  });
  it("B3 (r204): o nome da loja só vira marca se for texto real e é cortado em 70 caracteres", () => {
    expect(item({}, { brandFallback: "store", storeName: "[CONFIGURAR_LOJA]" }).brand).toBeUndefined();
    expect(item({}, { brandFallback: "store", storeName: "   " }).brand).toBeUndefined();
    const longa = item({}, { brandFallback: "store", storeName: "L".repeat(120) }).brand!;
    expect(longa.length).toBeLessThanOrEqual(70);
    expect(item({ brandName: "NovaStar" }, { brandFallback: "store", storeName: "[CONFIGURAR_LOJA]" }).brand).toBe("NovaStar");
  });
  it("marca: a do cadastro entra; placeholder não; sem marca depende de brandFallback (o teste usa 'none' para provar as duas formas)", () => {
    expect(item({ brandName: "NovaStar" }).brand).toBe("NovaStar");
    expect(item({ brandName: "[CONFIRMAR_MARCA_DH]" }).brand).toBeUndefined();
    expect(item({}).brand).toBeUndefined();
    expect(item({}, { ...CTX, brandFallback: "store" }).brand).toBe("Infinity Technology");
    expect(item({ brandName: "NovaStar" }, { ...CTX, brandFallback: "store" }).brand).toBe("NovaStar");   // o fallback nunca sobrescreve a marca real
  });
  it("descrição: a do cadastro (sem HTML); sem nada, frase com fatos do cadastro; título até 150; descrição até 5000", () => {
    expect(item({ shortDescription: null, descriptionHtml: "<p>Texto <b>real</b></p>" }).description).toBe("Texto real");
    expect(item({ shortDescription: null, brandName: "NovaStar" }).description).toBe("Pixel LED P3.9, marca NovaStar. Peças para painéis de LED na Infinity Technology.");
    expect(item({ shortDescription: null }).description).toBe("Pixel LED P3.9. Peças para painéis de LED na Infinity Technology.");
    expect(item({ name: "N".repeat(400) }).title.length).toBeLessThanOrEqual(150);
    expect(item({ shortDescription: "d ".repeat(4000) }).description.length).toBeLessThanOrEqual(5000);
  });
  it("link: canônico do produto (canonical próprio só se https e do mesmo host); fotos extras em ordem, sem repetir a principal, até 10", () => {
    expect(item({ canonicalUrl: "https://infinityled.com.br/p/pixel-p39" }).link).toBe("https://infinityled.com.br/p/pixel-p39");
    expect(item({ canonicalUrl: "https://concorrente.com/p/x" }).link).toBe("https://infinityled.com.br/p/pixel-p39");
    // BAIXA-4: canonical do painel apontando para a página de OUTRO produto levaria o item a outro preço → vale a página do próprio produto
    expect(item({ canonicalUrl: "https://infinityled.com.br/p/outro" }).link).toBe("https://infinityled.com.br/p/pixel-p39");
    const imgs = Array.from({ length: 14 }, (_, n) => ({ url: `/uploads/${n}.webp`, isPrimary: n === 3, sortOrder: n }));
    const i = item({ images: imgs });
    expect(i.imageLink).toBe("https://infinityled.com.br/uploads/3.webp");
    expect(i.additionalImageLinks).toHaveLength(10);
    expect(i.additionalImageLinks).not.toContain(i.imageLink);
    expect(i.additionalImageLinks[0]).toBe("https://infinityled.com.br/uploads/0.webp");
  });
  it("ALTA-2: oferta que é PACOTE — título com o rótulo, id próprio, multipack, peso do pacote inteiro, sem o GTIN da unidade", () => {
    const pacote = [{ id: "p100", label: "100 unidades", packQty: 100, minQty: 1, isDefault: true, price: { unitPriceCents: 4975 }, availability: "in_stock" }];
    const i = item({ offers: pacote, weightGrams: 2, gtin: "4006381333931" });
    expect(i.title).toBe("Pixel LED P3.9 — 100 unidades");
    expect(i.id).toBe("PIX-1-100");
    expect(i.multipack).toBe(100);
    expect(i.shippingWeight).toBe("200 g");
    expect(i.gtin).toBeUndefined(); expect(i.identifierExists).toBe(false);
    expect(i.price).toBe("49.75 BRL");
    // oferta de 1 unidade: nada disso aparece
    const um = item({ weightGrams: 2 });
    expect(um.multipack).toBeUndefined(); expect(um.id).toBe("PIX-1"); expect(um.title).toBe("Pixel LED P3.9"); expect(um.shippingWeight).toBe("2 g");
  });
  it("categoria vira product_type (com a pai, se houver); peso só se cadastrado", () => {
    expect(item({ categoryName: "Placas receptoras", parentCategoryName: "Controle" }).productType).toBe("Controle > Placas receptoras");
    expect(item({ weightGrams: 250 }).shippingWeight).toBe("250 g");
    expect(item({ weightGrams: null }).shippingWeight).toBeUndefined();
  });
});

describe("ALTA-1: feed e JSON-LD da página declaram a MESMA oferta (preço e disponibilidade)", () => {
  const off = (id: string, over: object) => ({ id, label: id, packQty: 1, minQty: 1, isDefault: false, price: { unitPriceCents: 1000 }, availability: "in_stock", ...over });
  const cents = (p: string) => Math.round(Number(p.replace(" BRL", "")) * 100);
  const casos: [string, ReturnType<typeof off>[], string][] = [
    ["padrão 1.000 un. (R$ 400, esgotado) e pacote de 100 a R$ 49,75 (o caso do pixel P3.9)", [off("p1000", { isDefault: true, packQty: 1000, price: { unitPriceCents: 40000 }, availability: "out_of_stock" }), off("p100", { packQty: 100, price: { unitPriceCents: 4975 } })], "out_of_stock"],   // a tela abre no padrão: feed e JSON-LD dizem o mesmo que ela
    ["padrão mais barato", [off("a", { isDefault: true, price: { unitPriceCents: 500 } }), off("b", { price: { unitPriceCents: 900 } })], "in_stock"],
    ["padrão sem preço → primeira com preço", [off("a", { isDefault: true, price: null }), off("b", { price: { unitPriceCents: 900 } })], "in_stock"],
    ["só a oferta padrão esgotada", [off("a", { isDefault: true, availability: "out_of_stock", price: { unitPriceCents: 700 } })], "out_of_stock"],
  ];
  for (const [nome, offers, esperado] of casos) {
    it(nome, () => {
      const r = Feed.feedItem(src({ offers }), CTX);
      const ld = jsonLdOffer({ offers, availability: "in_stock" });
      if (!("item" in r) || !ld) throw new Error("os dois deveriam ter oferta");
      expect(cents(r.item.price)).toBe(ld.priceCents);                // mesmo preço
      expect(r.item.availability).toBe(esperado);
      expect(ld.availability === "in_stock" || ld.availability === "low_stock" ? "in_stock" : ld.availability).toBe(esperado);   // mesma disponibilidade
    });
  }
  it("poucas unidades (low_stock) no selo do produto: JSON-LD diz LimitedAvailability e o feed in_stock (o Google trata como em estoque)", () => {
    const offers = [off("a", { isDefault: true })];
    expect(jsonLdOffer({ offers, availability: "low_stock" })?.availability).toBe("low_stock");
    expect(Feed.feedItem(src({ offers }), CTX)).toMatchObject({ item: { availability: "in_stock" } });
  });
  it("sem oferta com preço: nem feed nem JSON-LD declaram preço", () => {
    const offers = [off("a", { isDefault: true, price: null })];
    expect(jsonLdOffer({ offers, availability: "in_stock" })).toBeNull();
    expect(skipOf({ offers })).toBe("no_price");
  });
});

describe("XML do feed", () => {
  const xml = (items: Feed.FeedItem[], skipped: Feed.FeedSkip[] = []) => Feed.renderMerchantFeed("Infinity Technology", items, skipped);
  it("RSS 2.0 com o espaço g:, um <item> por produto, texto escapado e sem caractere de controle", () => {
    const out = xml([item({ name: `Fonte "5V" & 40A 'x'\u0001\u0007`, shortDescription: "A & B < C" })]);
    expect(out.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(out).toContain('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">');
    expect(out).toContain("<g:title>Fonte &quot;5V&quot; &amp; 40A &apos;x&apos;</g:title>");
    expect(out).toContain("<g:description>A &amp; B &lt; C</g:description>");
    expect(out).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect((out.match(/<item>/g) ?? []).length).toBe(1);
    expect(out).toContain("<g:price>197.95 BRL</g:price>");
  });
  it("MÉDIA-1: slug com hífens seguidos não quebra o XML (`--` é proibido dentro de comentário)", () => {
    const out = xml([], [{ slug: "a--b---c-", reason: "no_image" }, { slug: "-x", reason: "quote_only" }]);
    const comentario = /<!--([\s\S]*?)-->/.exec(out)![1];
    expect(comentario).not.toContain("--");
    expect(comentario.trim().endsWith("-")).toBe(false);
    expect(comentario).toContain("a-b-c (no_image), x (quote_only)");
    expect(out.match(/<!--/g)).toHaveLength(1);
  });
  it("BAIXA-2: entidades do HTML da descrição são decodificadas uma vez (não saem `&amp;amp;`)", () => {
    const i = item({ shortDescription: null, descriptionHtml: "<p>Fonte 5V &amp; 40A&nbsp;&quot;chaveada&quot;</p>" });
    expect(i.description).toBe('Fonte 5V & 40A "chaveada"');
    const out = xml([i]);
    expect(out).toContain("<g:description>Fonte 5V &amp; 40A &quot;chaveada&quot;</g:description>");
    expect(out).not.toContain("&amp;amp;");
  });
  it("BAIXA-1: o nome da loja do fallback vem do contexto (o do painel), não de um valor fixo", () => {
    expect(item({ shortDescription: null }, { ...CTX, storeName: "Loja do Painel" }).description).toBe("Pixel LED P3.9. Peças para painéis de LED na Loja do Painel.");
    expect(item({}, { brandFallback: "store", storeName: "Loja do Painel" }).brand).toBe("Loja do Painel");
  });
  it("sem itens: cabeçalho válido, nenhum <item>", () => {
    const out = xml([]);
    expect(out).toContain("<channel>"); expect(out).not.toContain("<item>"); expect(out.trim().endsWith("</rss>")).toBe(true);
  });
  it("só campos permitidos: nada de custo, margem, estoque, reserva ou campo interno, mesmo que o produto de origem os tenha", () => {
    const sujo = { ...src(), costCents: 12345, stockOnHand: 77, stockReservedCached: 3, marginPct: 40, supplier: "Fornecedor X", needsReview: true } as unknown as Feed.FeedSource;
    const r = Feed.feedItem(sujo, CTX);
    const out = xml("item" in r ? [r.item] : []);
    for (const proibido of ["12345", "costCents", "stockOnHand", "stockReserved", "77", "margin", "Fornecedor X", "needsReview", "supplier"]) expect(out).not.toContain(proibido);
    const tags = new Set([...out.matchAll(/<(g:[a-z_]+)>/g)].map((m) => m[1]));
    const permitidas = ["g:id", "g:title", "g:description", "g:link", "g:image_link", "g:additional_image_link", "g:availability", "g:price", "g:condition", "g:brand", "g:gtin", "g:identifier_exists", "g:multipack", "g:product_type", "g:shipping_weight"];
    for (const t of tags) expect(permitidas).toContain(t);
  });
  it("itens omitidos aparecem num comentário curto (slug e motivo), nunca dado interno", () => {
    const out = xml([], [{ slug: "so-orcamento", reason: "quote_only" }, { slug: "sem-foto", reason: "no_image" }]);
    expect(out).toContain("<!-- omitidos: so-orcamento (quote_only), sem-foto (no_image) -->");
    expect(out).not.toContain("--->");
  });
});

describe("montagem a partir do catálogo", () => {
  const page = (slug: string, over: object = {}) => ({
    slug, sku: `SKU-${slug}`, name: `Produto ${slug}`, canonicalUrl: null, shortDescription: "Descrição.", seoDescription: null, descriptionHtml: null,
    brand: { name: "NovaStar" }, category: { name: "Placas", parent: null }, weightGrams: null, saleMode: "both",
    images: [{ url: `/uploads/${slug}.webp`, isPrimary: true, sortOrder: 0 }],
    offers: [{ id: `o-${slug}`, label: "Unidade", packQty: 1, minQty: 1, isDefault: true, price: { unitPriceCents: 5000, regularPriceCents: 5000, onSale: false }, availability: "in_stock" }], ...over,
  });
  it("lê só produtos publicados (a lista de slugs) pela MESMA função da página e junta o GTIN público", async () => {
    h.slugs = ["a", "b"]; h.pages = { a: page("a"), b: page("b") }; h.gtins = { a: "4006381333931" };
    const { items, skipped } = await Feed.loadMerchantFeed();
    expect(items.map((i) => i.id)).toEqual(["SKU-a", "SKU-b"]);
    expect(items[0].gtin).toBe("4006381333931"); expect(items[1].gtin).toBeUndefined();
    expect(skipped).toEqual([]);
  });
  it("produto que deixou de ser público durante a montagem (página nula) simplesmente sai", async () => {
    h.slugs = ["a", "sumiu"]; h.pages = { a: page("a") };
    const { items, skipped } = await Feed.loadMerchantFeed();
    expect(items.map((i) => i.id)).toEqual(["SKU-a"]); expect(skipped).toEqual([]);
  });
  it("registra o motivo dos omitidos", async () => {
    h.slugs = ["a", "orc"]; h.pages = { a: page("a"), orc: page("orc", { saleMode: "quote" }) };
    expect((await Feed.loadMerchantFeed()).skipped).toEqual([{ slug: "orc", reason: "quote_only" }]);
  });
  it("teto de itens: nunca passa de maxItems", async () => {
    h.slugs = ["a", "b", "c"]; h.pages = { a: page("a"), b: page("b"), c: page("c") };
    expect((await Feed.loadMerchantFeed({ ...NONE, maxItems: 2 })).items).toHaveLength(2);
  });
  it("falha ao ler QUALQUER produto derruba a montagem (nunca um arquivo parcial)", async () => {
    h.slugs = ["a", "b"]; h.pages = { a: page("a"), b: page("b") }; h.failOn = "b";
    await expect(Feed.loadMerchantFeed()).rejects.toThrow("banco fora");
  });
});

describe("marca da loja no arquivo, ponta a ponta (config padrão de produção)", () => {
  const semMarca = (slug: string) => ({
    slug, sku: `SKU-${slug}`, name: `Produto ${slug}`, canonicalUrl: null, shortDescription: "D.", seoDescription: null, descriptionHtml: null,
    brand: null, category: null, weightGrams: null, saleMode: "both",
    images: [{ url: `/uploads/${slug}.webp`, isPrimary: true, sortOrder: 0 }],
    offers: [{ id: `o-${slug}`, label: "Unidade", packQty: 1, minQty: 1, isDefault: true, price: { unitPriceCents: 5000, regularPriceCents: 5000, onSale: false }, availability: "in_stock" }],
  });
  it("loadMerchantFeed/getMerchantFeedXml com a config padrão: produto sem marca sai com <g:brand> = nome da loja do painel; com marca real, a real", async () => {
    h.slugs = ["a", "b"]; h.pages = { a: semMarca("a"), b: { ...semMarca("b"), brand: { name: "NovaStar" } } }; h.storeName = "Loja do Painel";
    const { items } = await Feed.loadMerchantFeed();   // sem argumento = config de produção
    expect(items.find((i) => i.id === "SKU-a")!.brand).toBe("Loja do Painel");
    expect(items.find((i) => i.id === "SKU-b")!.brand).toBe("NovaStar");
    const xml = await Feed.getMerchantFeedXml();
    expect(xml).toContain("<g:brand>Loja do Painel</g:brand>");
    expect(xml).toContain("<g:brand>NovaStar</g:brand>");
  });
  it("escape: nome da loja com &, aspas e < na marca não quebra o XML (tags HTML completas são tiradas)", async () => {
    h.slugs = ["a"]; h.pages = { a: semMarca("a") }; h.storeName = "A&B \"Loja\" <3";
    const xml = await Feed.getMerchantFeedXml();
    expect(xml).toContain("<g:brand>A&amp;B &quot;Loja&quot; &lt;3</g:brand>");
    expect(xml).not.toContain("<g:brand>A&B");
  });
  it("o JSON-LD da página só leva brand quando o cadastro tem marca (a marca da loja existe só no arquivo)", () => {
    const base = { name: "Pixel", slug: "pixel", sku: "P-1", seoTitle: null, seoDescription: null, seoKeywords: null, canonicalUrl: null, shortDescription: null, descriptionHtml: null,
      updatedAt: new Date(), category: null, images: [], offers: [] };
    expect(Seo.productJsonLd({ ...base, brand: null }, null, null)).not.toHaveProperty("brand");
    expect(Seo.productJsonLd({ ...base, brand: { name: "NovaStar" } }, null, null)).toMatchObject({ brand: { "@type": "Brand", name: "NovaStar" } });
  });
});

describe("arquivo servido", () => {
  const page = { slug: "a", sku: "SKU-a", name: "Produto a", canonicalUrl: null, shortDescription: "D.", seoDescription: null, descriptionHtml: null, brand: null, category: null, weightGrams: null, saleMode: "both",
    images: [{ url: "/uploads/a.webp", isPrimary: true, sortOrder: 0 }], offers: [{ id: "o", label: "Unidade", packQty: 1, minQty: 1, isDefault: true, price: { unitPriceCents: 5000, regularPriceCents: 5000, onSale: false }, availability: "in_stock" }] };
  it("loja FECHADA ao Google (chave off, localhost ou http): arquivo vazio, sem consultar o banco", async () => {
    h.slugs = ["a"]; h.pages = { a: page };
    expect(await Feed.getMerchantFeedXml()).toContain("<item>");   // controle: aberta tem item
    for (const fechar of [() => { h.env.SEARCH_INDEXING = "off"; }, () => { h.env.SEARCH_INDEXING = "on"; h.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000"; }, () => { h.env.NEXT_PUBLIC_SITE_URL = "http://infinityled.com.br"; }]) {
      Feed.resetMerchantFeedCache(); h.slugCalls = 0; fechar();
      expect(await Feed.getMerchantFeedXml()).not.toContain("<item>");
      expect(h.slugCalls).toBe(0);
    }
  });
  it("cache de 60 s: leituras seguidas montam UMA vez; depois do prazo monta de novo e enxerga a mudança", async () => {
    h.slugs = ["a"]; h.pages = { a: page };
    const t0 = 5_000_000;
    const um = await Feed.getMerchantFeedXml(t0);
    await Feed.getMerchantFeedXml(t0 + 30_000); await Feed.getMerchantFeedXml(t0 + Feed.FEED_TTL_MS - 1);
    expect(h.slugCalls).toBe(1);
    h.pages = { a: { ...page, offers: [{ ...page.offers[0], price: { unitPriceCents: 6000, regularPriceCents: 6000, onSale: false } }] } };
    const dois = await Feed.getMerchantFeedXml(t0 + Feed.FEED_TTL_MS);
    expect(h.slugCalls).toBe(2);
    expect(um).toContain("50.00 BRL"); expect(dois).toContain("60.00 BRL");
  });
  it("erro não fica guardado e nunca vira arquivo vazio", async () => {
    h.slugs = ["a"]; h.pages = { a: page }; h.failOn = "a";
    await expect(Feed.getMerchantFeedXml(1)).rejects.toThrow();
    h.failOn = null;
    expect(await Feed.getMerchantFeedXml(2)).toContain("<item>");
  });
  it("BAIXA-3: montagem falhou — serve o último arquivo bom por até 15 min; depois, erro (nunca preço velho por horas)", async () => {
    h.slugs = ["a"]; h.pages = { a: page };
    const t0 = 9_000_000;
    const bom = await Feed.getMerchantFeedXml(t0);
    h.failOn = "a";
    expect(await Feed.getMerchantFeedXml(t0 + Feed.FEED_TTL_MS + 1)).toBe(bom);                       // cache vencido, banco falhando → último bom
    expect(await Feed.getMerchantFeedXml(t0 + Feed.FEED_STALE_MAX_MS - 1)).toBe(bom);                 // ainda dentro de 15 min
    await expect(Feed.getMerchantFeedXml(t0 + Feed.FEED_STALE_MAX_MS)).rejects.toThrow("banco fora"); // passou de 15 min → 503 na rota
    h.failOn = null;
    expect(await Feed.getMerchantFeedXml(t0 + Feed.FEED_STALE_MAX_MS + 1)).toContain("<item>");        // voltou: monta de novo
  });
  it("o nome da loja do arquivo vem do painel (storeContact)", async () => {
    h.slugs = ["a"]; h.pages = { a: page }; h.storeName = "Loja do Painel";
    const xml = await Feed.getMerchantFeedXml();
    expect(xml).toContain("<channel>\n<title>Loja do Painel</title>");
  });
  it("teto padrão: 300 itens por arquivo", async () => {
    const { merchantFeed } = await import("@config/seo-feed");
    expect(merchantFeed.maxItems).toBe(300);
  });
  it("rota: XML, sem cache de navegador/CDN, fora do índice; erro = 503 em texto (o Merchant Center guarda o último arquivo bom)", async () => {
    h.slugs = ["a"]; h.pages = { a: page };
    const ok = await GET();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(ok.headers.get("x-robots-tag")).toBe("noindex");
    expect(await ok.text()).toContain("<g:id>SKU-a</g:id>");
    Feed.resetMerchantFeedCache(); h.failOn = "a";
    const erro = await GET();
    expect(erro.status).toBe(503);
    expect(erro.headers.get("content-type")).toContain("text/plain");
    expect(await erro.text()).not.toContain("<item>");
  });
});
