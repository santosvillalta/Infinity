import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { getPublicProductPage } from "@/modules/catalog/catalog.service";
import * as Seo from "@/modules/seo/seo.service";
import { categoryBrandNames, publishedProductTitleSources, resetTitleSourcesCache } from "@/modules/seo/seo.public-repo";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000e", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let pix = ""; let off100 = ""; let inativo = "";

/** Igual ao que a página faz: pega o produto público e a melhor oferta com preço. */
async function seoData(slug: string) {
  const p = await getPublicProductPage(slug);
  if (!p) return null;
  const best = p.offers.map((o) => o.price).filter((x): x is NonNullable<typeof x> => x !== null).sort((a, b) => a.unitPriceCents - b.unitPriceCents)[0] ?? null;
  return { p: p as unknown as Seo.PublicProductForSeo, best, availability: p.availability };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false, shortDescription: "Pixel para reposição em painéis P3.9 outdoor.", seoKeywords: "pixel p3.9, led outdoor" } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/uploads/pixel.jpg", alt: "Pixel P3.9" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 5000 });
  await setProductStatus(admin, pix, "active");
  // um produto que será desativado para os testes de não indexação
  const pcb = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } });
  inativo = pcb.id;
  await db.product.update({ where: { id: inativo }, data: { needsReview: false } });
  const pcbOffer = await db.productOffer.findFirstOrThrow({ where: { productId: inativo } });
  await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer.id, regularPriceCents: 35000 });
  await addImage(admin, inativo, { url: "/uploads/pcb.jpg" });
  await updateProduct(admin, inativo, { weightGrams: 500, heightMm: 50, widthMm: 200, lengthMm: 350 });
  await recordMovement(admin, { productId: inativo, type: "in_", quantity: 10 });
  await setProductStatus(admin, inativo, "active");
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

// Loja ABERTA aos buscadores (domínio real + SEARCH_INDEXING=on) para provar o que as páginas emitem; a porta fechada tem teste próprio.
const original = { url: env.NEXT_PUBLIC_SITE_URL, indexing: env.SEARCH_INDEXING };
beforeEach(() => { env.NEXT_PUBLIC_SITE_URL = "https://loja.exemplo.com.br"; env.SEARCH_INDEXING = "on"; });
afterEach(() => { env.NEXT_PUBLIC_SITE_URL = original.url; env.SEARCH_INDEXING = original.indexing; });

describe("Etapa 19 — SEO", () => {
  it("metadata de produto ativo: título, descrição do catálogo, canonical e Open Graph", async () => {
    const d = (await seoData("pixel-led-p3-9-outdoor"))!;
    const m = await Seo.productMetadata(d.p);
    expect(m.title).toBe("Pixel/lâmpada LED P3.9 outdoor");                  // nome do catálogo, sem adjetivo inventado
    expect(m.description).toBe("Pixel para reposição em painéis P3.9 outdoor. Infinity Technology: peças e manutenção para painéis de LED.");   // descrição curta do cadastro + frase fixa da loja
    expect(m.keywords).toBe("pixel p3.9, led outdoor");
    expect(m.alternates?.canonical).toBe(Seo.absoluteUrl("/p/pixel-led-p3-9-outdoor"));
    expect(m.openGraph).toMatchObject({ type: "website", locale: "pt_BR", url: Seo.absoluteUrl("/p/pixel-led-p3-9-outdoor") });
    expect((m.openGraph as { images?: { url: string }[] }).images?.[0].url).toBe(Seo.absoluteUrl("/uploads/pixel.jpg"));
    expect(m.twitter).toMatchObject({ card: "summary_large_image" });
    expect(m.robots).toMatchObject({ index: true });
  });

  it("sem descrição e sem imagem: a descrição usa só fatos do cadastro e a imagem é a da MARCA (nunca uma foto inventada)", async () => {
    await db.product.update({ where: { id: inativo }, data: { shortDescription: null, seoDescription: null, descriptionHtml: null } });
    await db.productImage.deleteMany({ where: { productId: inativo } });
    const d = (await seoData("pcb-modulo-led-p3-9"))!;
    const m = await Seo.productMetadata(d.p);
    expect(m.description).toContain("Peças para painéis de LED");   // frase montada com nome/categoria/preço reais, sem adjetivo inventado
    expect(m.description).not.toMatch(/melhor|qualidade|garantid|líder/i);
    expect((m.openGraph as { images?: { url: string; alt?: string }[] }).images).toEqual([{ url: Seo.absoluteUrl("/brand/og-infinity.png"), alt: "Infinity Technology" }]);   // sem foto própria: imagem padrão da marca
    expect(m.twitter).toMatchObject({ card: "summary_large_image", images: [Seo.absoluteUrl("/brand/og-infinity.png")] });
    expect(m.keywords).toBeUndefined();
  });

  it("metadata de categoria e canonical da categoria", async () => {
    const c = await db.category.findUniqueOrThrow({ where: { slug: "pixels-lampadas" } });
    const m = await Seo.categoryMetadata({ name: c.name, slug: c.slug, description: c.description, seoTitle: c.seoTitle, seoDescription: c.seoDescription });
    expect(m.title).toBe("Pixels / Lâmpadas LED");
    expect(m.alternates?.canonical).toBe(Seo.absoluteUrl("/c/pixels-lampadas"));
    expect(m.robots).toMatchObject({ index: true });
    expect(m.description).toBe("Pixels / Lâmpadas LED: produtos para painéis de LED na Infinity Technology.");   // sem descrição: só o nome real da categoria
  });

  it("categoria sem texto: a descrição cita só marcas REAIS de produtos publicados; marca em revisão e produto inativo ficam fora", async () => {
    const nova = await db.brand.findUniqueOrThrow({ where: { slug: "novastar" } });
    const pendente = await db.brand.findUniqueOrThrow({ where: { slug: "marca-dh-pendente" } });
    const antes = (await db.product.findUniqueOrThrow({ where: { id: pix }, select: { brandId: true } })).brandId;
    try {
      await db.product.update({ where: { id: pix }, data: { brandId: pendente.id } });
      expect(await categoryBrandNames("pixels-lampadas")).toEqual([]);   // marca placeholder (needsReview) nunca vai ao Google
      await db.product.update({ where: { id: pix }, data: { brandId: nova.id } });
      expect(await categoryBrandNames("pixels-lampadas")).toEqual(["Novastar"]);
      const c = await db.category.findUniqueOrThrow({ where: { slug: "pixels-lampadas" } });
      const m = await Seo.categoryMetadata({ name: c.name, slug: c.slug, description: c.description, seoTitle: c.seoTitle, seoDescription: c.seoDescription });
      expect(m.description).toBe("Pixels / Lâmpadas LED para painéis de LED (Novastar): veja modelos e disponibilidade na Infinity Technology.");
      await db.product.update({ where: { id: pix }, data: { status: "inactive" } });
      expect(await categoryBrandNames("pixels-lampadas")).toEqual([]);   // produto fora da loja não conta
    } finally { await db.product.update({ where: { id: pix }, data: { brandId: antes, status: "active" } }); }
  });

  it("A-1: as fontes de título são só de produto publicado e dois nomes iguais viram dois títulos diferentes (SKU)", async () => {
    resetTitleSourcesCache();   // a lista vale 60 s na memória; o teste muda o catálogo e precisa ver na hora
    const fontes = await publishedProductTitleSources();
    expect(fontes.map((f) => f.slug)).toContain("pixel-led-p3-9-outdoor");
    expect(Object.keys(fontes[0]).sort()).toEqual(["brand", "name", "seoTitle", "slug", "sku"].sort());   // nada de custo/estoque/preço
    const antes = (await db.product.findUniqueOrThrow({ where: { id: inativo }, select: { status: true } })).status;
    try {
      await db.product.update({ where: { id: inativo }, data: { status: "inactive" } });
      resetTitleSourcesCache();
      expect((await publishedProductTitleSources()).map((f) => f.slug)).not.toContain("pcb-modulo-led-p3-9");   // fora da loja não disputa título
      await db.product.update({ where: { id: inativo }, data: { status: "active" } });
      const nome = "Fonte chaveada profissional estabilizada de alta eficiência para uso interno e externo";
      await db.product.update({ where: { id: pix }, data: { name: `${nome} Alfa` } });
      await db.product.update({ where: { id: inativo }, data: { name: `${nome} Beta` } });
      resetTitleSourcesCache();
      const a = (await Seo.productMetadata((await seoData("pixel-led-p3-9-outdoor"))!.p)).title as { absolute: string };
      const b = (await Seo.productMetadata((await seoData("pcb-modulo-led-p3-9"))!.p)).title as { absolute: string };
      expect(a.absolute).not.toBe(b.absolute);
      expect(a.absolute).toContain("PIX-P39-OUT"); expect(b.absolute).toContain("PCB-P39");
      expect(a.absolute.length).toBeLessThanOrEqual(60);
    } finally {
      await db.product.update({ where: { id: pix }, data: { name: "Pixel/lâmpada LED P3.9 outdoor" } });
      await db.product.update({ where: { id: inativo }, data: { status: antes, name: "PCB/módulo LED P3.9 indoor/outdoor" } });
      resetTitleSourcesCache();
    }
  });

  it("sitemap: o produto leva as fotos com URL absoluta; categoria e páginas não levam imagens", async () => {
    const mapa = await Seo.buildSitemap();
    const prod = mapa.find((e) => e.url === Seo.absoluteUrl("/p/pixel-led-p3-9-outdoor"))!;
    expect(prod.images).toEqual([Seo.absoluteUrl("/uploads/pixel.jpg")]);
    expect(mapa.filter((e) => !e.url.includes("/p/")).every((e) => !("images" in e))).toBe(true);
  });

  it("canonical do produto respeita canonical_url quando o administrador define", async () => {
    await db.product.update({ where: { id: pix }, data: { canonicalUrl: "https://loja.exemplo.com.br/p/pixel-p39" } });
    const d = (await seoData("pixel-led-p3-9-outdoor"))!;
    const m = await Seo.productMetadata(d.p);
    expect(m.alternates?.canonical).toBe("https://loja.exemplo.com.br/p/pixel-p39");
    await db.product.update({ where: { id: pix }, data: { canonicalUrl: null } });
  });

  it("produto inexistente e produto inativo/arquivado não têm página pública indexável", async () => {
    expect(await getPublicProductPage("nao-existe")).toBeNull();
    await setProductStatus(admin, inativo, "inactive");
    expect(await getPublicProductPage("pcb-modulo-led-p3-9")).toBeNull();
    await setProductStatus(admin, inativo, "archived");
    expect(await getPublicProductPage("pcb-modulo-led-p3-9")).toBeNull();
    const mapa = await Seo.buildSitemap();
    expect(mapa.map((e) => e.url)).not.toContain(Seo.absoluteUrl("/p/pcb-modulo-led-p3-9"));
  });

  it("sitemap contém só páginas públicas e exclui áreas privadas", async () => {
    const mapa = await Seo.buildSitemap();
    const urls = mapa.map((e) => e.url);
    expect(urls).toContain(Seo.absoluteUrl("/"));
    expect(urls).toContain(Seo.absoluteUrl("/c"));
    expect(urls).toContain(Seo.absoluteUrl("/c/pixels-lampadas"));
    expect(urls).toContain(Seo.absoluteUrl("/p/pixel-led-p3-9-outdoor"));
    expect(urls).toContain(Seo.absoluteUrl("/institucional/contato"));
    expect(urls).not.toContain(Seo.absoluteUrl("/institucional/privacidade"));   // texto ainda é placeholder → fora do sitemap
    try {
      await updateSetting(admin, "policies.privacy_html", "Texto real da política de privacidade.");
      expect((await Seo.buildSitemap()).map((e) => e.url)).toContain(Seo.absoluteUrl("/institucional/privacidade"));
    } finally { await updateSetting(admin, "policies.privacy_html", "[CONFIGURAR_POLITICA_PRIVACIDADE]"); }
    for (const privada of ["/admin", "/admin/pedidos", "/carrinho", "/checkout", "/meus-pedidos", "/buscar", "/orcamento", "/api/webhooks/mercadopago", "/pedido/abc"]) {
      expect(urls.some((u) => u.includes(privada))).toBe(false);
    }
    // nenhuma URL com parâmetro de filtro
    expect(urls.every((u) => !u.includes("?"))).toBe(true);
    // categoria sem produto ativo não entra
    expect(urls).not.toContain(Seo.absoluteUrl("/c/fontes"));
    // produtos em draft não entram
    expect(urls).not.toContain(Seo.absoluteUrl("/c/kits-manutencao"));
    expect(mapa.find((e) => e.url.endsWith("/p/pixel-led-p3-9-outdoor"))!.lastModified).toBeInstanceOf(Date);
  });

  it("robots: com domínio placeholder bloqueia tudo; com domínio real protege só as áreas privadas", async () => {
    env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
    expect(Seo.siteUrl().isPlaceholder).toBe(true);
    const bloqueado = Seo.buildRobots();
    expect(bloqueado.rules[0]).toMatchObject({ userAgent: "*", disallow: "/" });
    expect(bloqueado.sitemap).toBeUndefined();

    // domínio real SEM a chave de abertura: continua fechado (loja fechada em produção)
    env.NEXT_PUBLIC_SITE_URL = "https://loja.exemplo.com.br"; env.SEARCH_INDEXING = "off";
    expect(Seo.buildRobots().rules[0]).toMatchObject({ userAgent: "*", disallow: "/" });
    env.SEARCH_INDEXING = "on";
    expect(Seo.buildRobots().rules[0]).toMatchObject({ userAgent: "*", allow: "/" });

    // com domínio real, as áreas privadas entram no disallow e o catálogo continua liberado
    expect(Seo.PRIVATE_PATHS).toEqual(expect.arrayContaining(["/admin", "/api", "/carrinho", "/checkout", "/pedido", "/meus-pedidos", "/buscar", "/orcamento"]));
    expect(Seo.PRIVATE_PATHS).not.toContain("/c");
    expect(Seo.PRIVATE_PATHS).not.toContain("/p");
    expect(Seo.PRIVATE_PATHS).not.toContain("/institucional");
  });

  it("listagens com filtro não são indexadas e apontam canonical para a versão limpa", async () => {
    const semFiltro = Seo.filteredListingMetadata("/c", false);
    expect(semFiltro.robots).toMatchObject({ index: true });
    expect(semFiltro.alternates?.canonical).toBe(Seo.absoluteUrl("/c"));
    const comFiltro = Seo.filteredListingMetadata("/c/pixels-lampadas", true);
    expect(comFiltro.robots).toMatchObject({ index: false, follow: true });
    expect(comFiltro.alternates?.canonical).toBe(Seo.absoluteUrl("/c/pixels-lampadas")); // sem query
  });

  it("JSON-LD do produto usa só dados reais: preço público, disponibilidade em faixa, sem avaliações", async () => {
    const d = (await seoData("pixel-led-p3-9-outdoor"))!;
    const ld = Seo.productJsonLd(d.p, { priceCents: d.best!.unitPriceCents, availability: d.availability }, null) as Record<string, unknown>;
    expect(ld).toMatchObject({ "@type": "Product", name: "Pixel/lâmpada LED P3.9 outdoor", sku: "PIX-P39-OUT" });
    expect(ld.offers).toMatchObject({ "@type": "Offer", priceCurrency: "BRL", price: "49.75", availability: "https://schema.org/InStock" });
    expect(ld).not.toHaveProperty("aggregateRating");
    expect(ld).not.toHaveProperty("review");
    expect(ld).not.toHaveProperty("gtin");          // produto sem GTIN: campo omitido
    expect(ld).not.toHaveProperty("brand");         // sem marca cadastrada: omitido
    const json = JSON.stringify(ld);
    for (const k of ["unitCost", "costCents", "margin", "profit", "stockOnHand", "stockReserved", "marketplaceFee", "gatewayFee"]) expect(json).not.toContain(k);
    expect(json).not.toMatch(/"(quantity|available|onHand)":/); // disponibilidade em faixa, nunca número
  });

  it("JSON-LD sem preço público não declara oferta nem disponibilidade", async () => {
    const d = (await seoData("pixel-led-p3-9-outdoor"))!;
    const semOferta = Seo.productJsonLd(d.p, null, null) as Record<string, unknown>;
    expect(semOferta).not.toHaveProperty("offers");
    const sobConsulta = Seo.productJsonLd(d.p, { priceCents: 0, availability: "quote_only" }, null) as Record<string, unknown>;
    expect(sobConsulta).not.toHaveProperty("offers");
    const semEstoque = Seo.productJsonLd(d.p, { priceCents: 4975, availability: "out_of_stock" }, null) as Record<string, unknown>;
    expect((semEstoque.offers as Record<string, unknown>).availability).toBe("https://schema.org/OutOfStock");
  });

  it("breadcrumb e Organization/WebSite usam só dados existentes", async () => {
    const bc = Seo.breadcrumbJsonLd([{ name: "Produtos", path: "/c" }, { name: "Pixels", path: "/c/pixels-lampadas" }]) as { itemListElement: { position: number; item: string }[] };
    expect(bc.itemListElement).toHaveLength(2);
    expect(bc.itemListElement[1]).toMatchObject({ position: 2, item: Seo.absoluteUrl("/c/pixels-lampadas") });

    const org = await Seo.organizationJsonLd() as Record<string, unknown>;
    expect(org).toMatchObject({ "@type": "Organization", name: "Infinity Technology" });
    expect(org).not.toHaveProperty("taxID");        // CNPJ ainda é [CONFIGURAR_EMPRESA]
    expect(org).not.toHaveProperty("legalName");
    expect(org).not.toHaveProperty("telephone");    // WhatsApp ainda é placeholder
    await updateSetting(admin, "store.whatsapp_number", "+55 11 91234-5678");
    expect(await Seo.organizationJsonLd()).toHaveProperty("telephone", "+5511912345678");
    await updateSetting(admin, "store.whatsapp_number", "[CONFIGURAR_WHATSAPP]");
    expect(Seo.websiteJsonLd("Infinity Technology")).toMatchObject({ "@type": "WebSite", inLanguage: "pt-BR" });
  });

  it("nenhum dado interno entra na metadata nem no JSON-LD", async () => {
    const d = (await seoData("pixel-led-p3-9-outdoor"))!;
    const payload = JSON.stringify([await Seo.productMetadata(d.p), Seo.productJsonLd(d.p, { priceCents: d.best!.unitPriceCents, availability: d.availability }, null), await Seo.organizationJsonLd()]);
    for (const k of ["unitCost", "costCents", "margin", "profit", "stockOnHand", "stockReserved", "gatewayFee", "marketplaceFee", "needsReview", "externalPriceCents", "idempotency"]) {
      expect(payload).not.toContain(k);
    }
    expect(payload).not.toContain('"10"'); // custo do pixel (R$ 0,10) não aparece em lugar nenhum
  });
});
