import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** SEO técnico — sem banco: env, configurações e leituras públicas são simulados. */
const h = vi.hoisted(() => ({
  env: { NEXT_PUBLIC_SITE_URL: "https://infinityled.com.br", SEARCH_INDEXING: "on" } as { NEXT_PUBLIC_SITE_URL: string; SEARCH_INDEXING: string },
  settings: {} as Record<string, string>,
  contact: { name: "Infinity Technology", whatsappDigits: null, whatsappUrl: null, email: null, legalName: null, cnpj: null, address: null } as Record<string, string | null>,
  products: [] as { slug: string; updatedAt: Date; images?: { url: string }[] }[],
  categories: [] as { slug: string; updatedAt: Date }[],
  brands: [] as string[],
  others: [] as { slug: string; sku: string; name: string; seoTitle: string | null; brand: { name: string } | null }[],
}));
vi.mock("@config/env", () => ({ env: h.env }));
// config de negócio NEUTRA e com rua publicável para os testes antigos do Organization (comportamento por settings); a config REAL é testada abaixo
vi.mock("@config/seo-business", () => ({ seoBusiness: { publishStreetAddress: true, locality: null, region: null, areasServed: [], sameAs: [] } }));
vi.mock("@/modules/settings/settings.service", () => ({ getSetting: async (k: string, fb: unknown) => (k in h.settings ? h.settings[k] : fb) }));
vi.mock("@/modules/settings/store-contact", () => ({ storeContact: async () => h.contact }));
vi.mock("../seo.public-repo", () => ({
  sitemapProducts: async () => h.products, sitemapCategories: async () => h.categories, categoryBrandNames: async () => h.brands, publishedProductTitleSources: async () => h.others, sitemapPortfolio: async () => [], sitemapGuides: async () => [],
  settingsUpdatedAt: async (keys: string[]) => new Map(keys.filter((k) => k in h.settings).map((k) => [k, new Date("2026-10-01T00:00:00Z")])),
}));

import * as Seo from "../seo.service";
import { MAINTENANCE_PROOF, MAINTENANCE_SEO, MAINTENANCE_STEPS, MAINTENANCE_SYMPTOMS, WARRANTY_TEXT } from "@config/maintenance-page";

const product = (over: Partial<Seo.PublicProductForSeo> = {}): Seo.PublicProductForSeo => ({
  name: "Pixel LED P3.9", slug: "pixel-p39", sku: "PIX-1", seoTitle: null, seoDescription: null, seoKeywords: null, canonicalUrl: null,
  shortDescription: null, descriptionHtml: null, updatedAt: new Date("2026-10-02T00:00:00Z"), brand: null, category: null, images: [], offers: [], ...over,
});

beforeEach(() => {
  h.env.NEXT_PUBLIC_SITE_URL = "https://infinityled.com.br"; h.env.SEARCH_INDEXING = "on";
  h.settings = {}; h.contact = { name: "Infinity Technology", whatsappDigits: null, whatsappUrl: null, email: null, legalName: null, cnpj: null, address: null };
  h.products = []; h.categories = []; h.brands = []; h.others = [];
});

describe("porta de abertura aos buscadores", () => {
  it("fechada por padrão: domínio real SEM SEARCH_INDEXING=on continua noindex, nofollow e robots bloqueia tudo", () => {
    h.env.SEARCH_INDEXING = "off";
    expect(Seo.searchIndexingOpen()).toBe(false);
    expect(Seo.robotsMeta(true)).toEqual({ index: false, follow: false });
    expect(Seo.buildRobots()).toEqual({ rules: [{ userAgent: "*", disallow: "/" }], sitemap: undefined, host: undefined });
  });
  it("domínio provisório (localhost) fecha mesmo com SEARCH_INDEXING=on", () => {
    h.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
    expect(Seo.searchIndexingOpen()).toBe(false);
    expect(Seo.robotsMeta(true)).toEqual({ index: false, follow: false });
    expect(Seo.buildRobots().rules).toEqual([{ userAgent: "*", disallow: "/" }]);
  });
  it("exige https: endereço http (IP, nome interno) nunca abre", () => {
    h.env.NEXT_PUBLIC_SITE_URL = "http://app:3000";
    expect(Seo.searchIndexingOpen()).toBe(false);
    h.env.NEXT_PUBLIC_SITE_URL = "http://203.0.113.9";
    expect(Seo.robotsMeta(true)).toEqual({ index: false, follow: false });
  });
  it("valor desconhecido na chave nunca abre", () => {
    h.env.SEARCH_INDEXING = "ON ";
    expect(Seo.searchIndexingOpen()).toBe(false);
  });
  it("aberta: página indexável sai index/follow; página só-noindex continua noindex", () => {
    expect(Seo.robotsMeta(true)).toEqual({ index: true, follow: true });
    expect(Seo.robotsMeta(false)).toEqual({ index: false, follow: true });
  });
  it("fechada: TODAS as metadata de página saem noindex (o robots da página não sobrescreve a porta)", async () => {
    h.env.SEARCH_INDEXING = "off";
    const metas = [
      await Seo.productMetadata(product()),
      await Seo.categoryMetadata({ name: "Fontes", slug: "fontes", description: null, seoTitle: null, seoDescription: null }),
      await Seo.pageMetadata({ title: "Início", path: "/", index: true }),
      await Seo.institutionalMetadata("contato"),
      Seo.filteredListingMetadata("/c", false),
    ];
    for (const m of metas) expect(m.robots).toEqual({ index: false, follow: false });
  });
  it("layout raiz nasce noindex: página que esquecer de optar nunca é indexável, e não há canonical global", () => {
    const src = readFileSync("src/app/layout.tsx", "utf8");
    expect(src).toMatch(/robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
    expect(src).not.toMatch(/alternates/);
    expect(src).toMatch(/lang="pt-BR"/);
  });
});

/** Todo page.tsx/layout.tsx/route de src/app, caminho relativo com "/" */
function appFiles(dir = "src/app"): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? appFiles(p) : [relative("src/app", p).split(sep).join("/")]; });
}

describe("só as páginas públicas previstas podem ser indexadas", () => {
  const BUILDERS = /(pageMetadata|productMetadata|categoryMetadata|institutionalMetadata|filteredListingMetadata|robotsMeta)/;
  it("exatamente estas páginas pedem indexação; qualquer outra herda o noindex do layout raiz", () => {
    const optIn = appFiles().filter((f) => /(^|[/])page[.]tsx$/.test(f) && BUILDERS.test(readFileSync(join("src/app", f), "utf8"))).sort();
    expect(optIn).toEqual(["(storefront)/c/[slug]/page.tsx", "(storefront)/c/page.tsx", "(storefront)/guias/[slug]/page.tsx", "(storefront)/guias/page.tsx" /* guias publicados (GUIAS.md) */, "(storefront)/institucional/[slug]/page.tsx", "(storefront)/manutencao/page.tsx",
      "(storefront)/manutencao/trabalhos/[slug]/page.tsx", /* página de cada Trabalho publicado (D-4, TRABALHOS_E_MANUTENCAO.md §5.4) */ "(storefront)/p/[slug]/page.tsx", "(storefront)/page.tsx",
      "(storefront)/trabalhos/page.tsx" /* todos os Trabalhos, com filtro por tipo (TRABALHOS_E_MANUTENCAO.md §12) */]);
  });
  it("nenhuma página/layout declara `robots: { index: true }` à mão (a porta SEARCH_INDEXING seria contornada)", () => {
    for (const f of appFiles().filter((x) => /[.]tsx?$/.test(x))) expect(readFileSync(join("src/app", f), "utf8"), f).not.toMatch(/robots:[ ]*[{][^}]*index:[ ]*true/);
  });
  it("páginas privadas e transacionais declaram noindex explícito (defesa em profundidade)", () => {
    for (const f of ["carrinho", "checkout", "buscar", "orcamento", "entrar", "criar-conta", "minha-conta", "meus-pedidos", "esqueci-minha-senha", "redefinir-senha", "confirmar-email"]) {
      const p = join("src/app/(storefront)", f, "page.tsx");
      expect(readFileSync(p, "utf8"), f).toMatch(/robots:[ ]*[{][ ]*index:[ ]*false/);
    }
  });
  it("robots.ts e sitemap.ts leem do serviço (e rodam sob demanda: a chave vale sem novo build)", () => {
    expect(readFileSync("src/app/robots.ts", "utf8")).toMatch(/force-dynamic/);
    expect(readFileSync("src/app/sitemap.ts", "utf8")).toMatch(/force-dynamic/);
  });
});

describe("robots.txt aberto", () => {
  it("bloqueia admin, api, conta, carrinho, checkout, pedido, busca, dev e parâmetros; libera catálogo, produto e imagens", () => {
    const r = Seo.buildRobots();
    const rule = r.rules[0] as { allow?: string; disallow: string[] };
    for (const p of ["/admin", "/api", "/carrinho", "/checkout", "/pedido", "/meus-pedidos", "/minha-conta", "/entrar", "/criar-conta", "/buscar", "/dev", "/*?*"]) expect(rule.disallow).toContain(p);
    for (const p of ["/c", "/p", "/institucional", "/uploads", "/manutencao", "/_next"]) expect(rule.disallow.some((d) => d === p || d === `${p}/`)).toBe(false);
    expect(r.sitemap).toBe("https://infinityled.com.br/sitemap.xml");
  });
});

describe("metadata de página", () => {
  it("título, descrição, canonical, Open Graph e Twitter; campo sem dado é omitido", async () => {
    const m = await Seo.pageMetadata({ title: "Manutenção de painéis de LED", path: "/manutencao", index: true, description: "  Conte o que <b>está</b> acontecendo.  " });
    expect(m.title).toBe("Manutenção de painéis de LED");
    expect(m.description).toBe("Conte o que está acontecendo.");
    expect(m.alternates?.canonical).toBe("https://infinityled.com.br/manutencao");
    expect(m.openGraph).toMatchObject({ type: "website", locale: "pt_BR", siteName: "Infinity Technology", title: "Manutenção de painéis de LED | Infinity Technology", url: "https://infinityled.com.br/manutencao" });
    expect(m.twitter).toMatchObject({ card: "summary_large_image", images: ["https://infinityled.com.br/brand/og-infinity.png"] });
    const sem = await Seo.pageMetadata({ title: "X", path: "/x", index: true });
    expect(sem).not.toHaveProperty("description");
    // sem foto própria, a página compartilha com a imagem da marca (logo oficial 1200×630), nunca sem imagem
    expect(sem.openGraph).toMatchObject({ images: [{ url: "https://infinityled.com.br/brand/og-infinity.png", alt: "Infinity LED" }] });   // nome decidido pelo dono (10/11)
  });
  it("título absoluto ignora o modelo e a imagem vira summary_large_image com URL absoluta", async () => {
    const m = await Seo.pageMetadata({ title: "Infinity | Peças", absoluteTitle: true, path: "/", index: true, images: [{ url: "/uploads/a.jpg", alt: "A" }] });
    expect(m.title).toEqual({ absolute: "Infinity | Peças" });
    expect((m.openGraph as { title: string }).title).toBe("Infinity | Peças");
    expect(m.twitter).toMatchObject({ card: "summary_large_image", images: ["https://infinityled.com.br/uploads/a.jpg"] });
  });
  it("descrição passa de 160 caracteres → cortada", async () => {
    const m = await Seo.pageMetadata({ title: "X", path: "/x", index: true, description: "a".repeat(400) });
    expect((m.description as string).length).toBe(160);
  });
  it("listagem filtrada: canonical na versão limpa e fora do índice", async () => {
    const m = await Seo.pageMetadata({ title: "Catálogo", path: "/c", index: false });
    expect(m.alternates?.canonical).toBe("https://infinityled.com.br/c");
    expect(m.robots).toEqual({ index: false, follow: true });
  });
  it("página privada pede sem canonical", async () => {
    const m = await Seo.pageMetadata({ title: "Carrinho", path: "/carrinho", index: false, canonical: false });
    expect(m).not.toHaveProperty("alternates");
  });
});

describe("metadata de produto e categoria", () => {
  it("sem descrição cadastrada, monta uma frase só com fatos estáveis do cadastro (nome, marca, categoria) — preço NUNCA entra", async () => {
    const m = await Seo.productMetadata(product({ brand: { name: "DH" }, category: { name: "Pixels", slug: "pixels", parent: null } }));
    expect(m.description).toBe("Pixel LED P3.9, marca DH · categoria Pixels. Peças para painéis de LED na Infinity Technology.");
  });
  it("sem marca, categoria nem preço: só o nome (nada inventado)", async () => {
    const m = await Seo.productMetadata(product());
    expect(m.description).toBe("Pixel LED P3.9. Peças para painéis de LED na Infinity Technology.");
    expect(m.description).not.toMatch(/marca|categoria/);
  });
  it("descrição do cadastro tem prioridade; imagem principal vira OG com alt", async () => {
    const m = await Seo.productMetadata(product({ seoDescription: "Descrição própria.", images: [{ url: "/uploads/p.jpg", alt: null, isPrimary: true }] }));
    expect(m.description).toBe("Descrição própria.");
    expect(m.openGraph).toMatchObject({ images: [{ url: "https://infinityled.com.br/uploads/p.jpg", alt: "Pixel LED P3.9" }] });
    expect(m.twitter).toMatchObject({ card: "summary_large_image" });
  });
  it("prévia do WhatsApp (Arq 50): foto principal local vira JPEG leve 1200×630 (URL absoluta /fotos/v1/og, tipo e dimensões nas metas) — OG e Twitter iguais", async () => {
    const m = await Seo.productMetadata(product({ images: [
      { url: "/uploads/products/p9/outra.png", alt: null, isPrimary: false },
      { url: "/uploads/products/p9/8d4ef20f-0001.png", alt: "Foto do kit", isPrimary: true }] }));
    const leve = "https://infinityled.com.br/fotos/v1/og/products/p9/8d4ef20f-0001.png";
    expect(m.openGraph).toMatchObject({ images: [{ url: leve, alt: "Foto do kit", width: 1200, height: 630, type: "image/jpeg" }] });
    expect(m.twitter).toMatchObject({ card: "summary_large_image", images: [leve] });
  });
  it("sem foto marcada como principal usa a 1ª; foto fora do armazenamento local (CDN) e produto sem foto seguem como antes", async () => {
    const primeira = await Seo.productMetadata(product({ images: [{ url: "/uploads/products/p9/a.jpg", alt: null, isPrimary: false }] }));
    expect(primeira.openGraph).toMatchObject({ images: [{ url: "https://infinityled.com.br/fotos/v1/og/products/p9/a.jpg", width: 1200, height: 630, type: "image/jpeg" }] });
    const cdn = await Seo.productMetadata(product({ images: [{ url: "https://cdn.exemplo.com/p/a.png", alt: null, isPrimary: true }] }));
    expect(cdn.openGraph).toMatchObject({ images: [{ url: "https://cdn.exemplo.com/p/a.png" }] });
    expect((cdn.openGraph as { images: object[] }).images[0]).not.toHaveProperty("width");
    const sem = await Seo.productMetadata(product());
    expect(sem.openGraph).toMatchObject({ images: [{ url: "https://infinityled.com.br/brand/og-infinity.png" }] });
    expect(sem.twitter).toMatchObject({ images: ["https://infinityled.com.br/brand/og-infinity.png"] });
  });
  const O1 = "/uploads/products/p9/8d4ef20f-0001.png", O2 = "/uploads/products/p9/8d4ef20f-0002.png";
  const Q1 = "https://infinityled.com.br/fotos/v1/sq/products/p9/8d4ef20f-0001.png";
  const sem = (ld: unknown) => JSON.stringify(Object.fromEntries(Object.entries(ld as Record<string, unknown>).filter(([k]) => k !== "image")));
  const comOferta = { priceCents: 4975, availability: "in_stock" as const };
  it("JSON-LD do produto: a foto QUADRADA vem em primeiro e as originais depois, na mesma ordem de antes (foto quadrada para o Google)", () => {
    const p = product({ images: [{ url: O1, alt: null, isPrimary: true }, { url: O2, alt: null, isPrimary: false }] });
    const ld = Seo.productJsonLd(p, null, null) as { image?: string[] };
    expect(ld.image).toEqual([Q1, "https://infinityled.com.br" + O1, "https://infinityled.com.br" + O2]);
  });
  it("a quadrada é a da foto PRINCIPAL, mesmo quando a principal não é a primeira da lista", () => {
    const p = product({ images: [{ url: O2, alt: null, isPrimary: false }, { url: O1, alt: null, isPrimary: true }] });
    const ld = Seo.productJsonLd(p, null, null) as { image?: string[] };
    expect(ld.image).toEqual([Q1, "https://infinityled.com.br" + O2, "https://infinityled.com.br" + O1]);
  });
  it("nada mais do JSON-LD muda: sem o campo image, o texto é idêntico byte a byte ao de antes (nome, preço, oferta, marca, avaliação)", () => {
    const p = product({ images: [{ url: O1, alt: null, isPrimary: true }], brand: { name: "NovaStar" }, category: { name: "Placas", slug: "placas" } as never, shortDescription: "Texto." });
    const rev = { average: 4.5, count: 2, textCount: 1, reviews: [{ rating: 5, body: "Bom", author: "Ana", date: new Date("2026-10-01T00:00:00Z") }] };
    const depois = Seo.productJsonLd(p, comOferta, "7891234567895", rev);
    const antes = Seo.productJsonLd(product({ ...p, images: [{ url: "https://cdn.exemplo.com/a.png", alt: null, isPrimary: true }] }), comOferta, "7891234567895", rev);   // foto fora do armazenamento local = sem quadrada = o caminho de antes
    expect(sem(depois)).toBe(sem(antes));
    expect(Object.keys(depois as object)).toEqual(Object.keys(antes as object));
  });
  it("foto fora do armazenamento local (CDN/S3) ou produto sem foto: só as originais, como antes", () => {
    const cdn = Seo.productJsonLd(product({ images: [{ url: "https://cdn.exemplo.com/p/a.png", alt: null, isPrimary: true }] }), null, null) as { image?: string[] };
    expect(cdn.image).toEqual(["https://cdn.exemplo.com/p/a.png"]);
    expect(Seo.productJsonLd(product(), null, null)).not.toHaveProperty("image");
  });
  it("a prévia do WhatsApp (og:image) e o sitemap de imagens seguem cada um o seu desenho: og continua /fotos/v1/og, sem a quadrada", async () => {
    const m = await Seo.productMetadata(product({ images: [{ url: O1, alt: null, isPrimary: true }] }));
    expect(JSON.stringify(m.openGraph)).toContain("/fotos/v1/og/products/p9/8d4ef20f-0001.png");
    expect(JSON.stringify(m.openGraph)).not.toContain("/fotos/v1/sq/");
    expect(JSON.stringify(m.twitter)).not.toContain("/fotos/v1/sq/");
  });
  it("mapa do site: a quadrada entra PRIMEIRO, as fotos que já estavam ficam depois na mesma ordem (só produtos com foto do armazenamento local)", async () => {
    h.products = [{ slug: "pixel-p39", updatedAt: new Date("2026-10-02T00:00:00Z"), images: [{ url: O1 }, { url: O2 }] },
      { slug: "na-cdn", updatedAt: new Date("2026-10-02T00:00:00Z"), images: [{ url: "https://cdn.exemplo.com/p/a.png" }] },
      { slug: "sem-foto", updatedAt: new Date("2026-10-02T00:00:00Z"), images: [] }];
    const map = await Seo.buildSitemap();
    expect(map.find((u) => u.url.endsWith("/p/pixel-p39"))!.images).toEqual([Q1, "https://infinityled.com.br" + O1, "https://infinityled.com.br" + O2]);
    expect(map.find((u) => u.url.endsWith("/p/na-cdn"))!.images).toEqual(["https://cdn.exemplo.com/p/a.png"]);
    expect(map.find((u) => u.url.endsWith("/p/sem-foto"))).not.toHaveProperty("images");   // só leva imagens quem já levava
  });
  it("categoria sem descrição ganha frase com o nome real", async () => {
    const m = await Seo.categoryMetadata({ name: "Fontes", slug: "fontes", description: null, seoTitle: null, seoDescription: null });
    expect(m.description).toBe("Fontes: produtos para painéis de LED na Infinity Technology.");
    expect(m.alternates?.canonical).toBe("https://infinityled.com.br/c/fontes");
    expect(m.openGraph).toMatchObject({ images: [{ url: "https://infinityled.com.br/brand/og-infinity.png" }] });
  });
  it("categoria sem descrição e com marcas REAIS publicadas: a frase cita as marcas (placeholder fica fora)", async () => {
    h.brands = ["NovaStar", "[CONFIRMAR_MARCA_X]", "Colorlight"];
    const m = await Seo.categoryMetadata({ name: "Placas receptoras", slug: "placas-receptoras", description: null, seoTitle: null, seoDescription: null });
    expect(m.description).toBe("Placas receptoras para painéis de LED (NovaStar, Colorlight): veja modelos e disponibilidade na Infinity Technology.");
    expect(m.description).not.toMatch(/CONFIRMAR|R\$/);
  });
  it("categoria com descrição ou seoDescription do painel: as marcas NÃO sobrescrevem o texto do dono", async () => {
    h.brands = ["NovaStar"];
    expect((await Seo.categoryMetadata({ name: "Fontes", slug: "fontes", description: "Texto do dono.", seoTitle: null, seoDescription: null })).description).toBe("Texto do dono.");
    expect((await Seo.categoryMetadata({ name: "Fontes", slug: "fontes", description: "x", seoTitle: null, seoDescription: "SEO do dono." })).description).toBe("SEO do dono.");
  });
  it("produto sem foto compartilha com a imagem da marca", async () => {
    const m = await Seo.productMetadata(product());
    expect(m.openGraph).toMatchObject({ images: [{ url: "https://infinityled.com.br/brand/og-infinity.png", alt: "Infinity LED" }] });
    expect(m.twitter).toMatchObject({ card: "summary_large_image", images: ["https://infinityled.com.br/brand/og-infinity.png"] });
  });
});

describe("título do produto (até 60 caracteres, nada inventado)", () => {
  const LONGO = "Kit 1.000 Pixels Led P3.9 Indoor Smd #2121 Rgb Reposição Módulo Painel Led";   // 76 caracteres, nome real do catálogo
  const absoluto = async (name: string) => ((await Seo.productMetadata(product({ name }))).title as { absolute: string }).absolute;
  it("nome curto que cabe com o nome da loja: título normal (o layout acrescenta o sufixo)", async () => {
    const m = await Seo.productMetadata(product({ name: "Kit 10 receiving cards DH7508-S" }));
    expect(m.title).toBe("Kit 10 receiving cards DH7508-S");
  });
  it("nome longo: título absoluto de até 60 caracteres, cortado em palavra inteira, sem reticências e sem o sufixo", async () => {
    const m = await Seo.productMetadata(product({ name: LONGO }));
    const t = (m.title as { absolute: string }).absolute;
    expect(t).toBe("Kit 1.000 Pixels Led P3.9 Indoor Smd #2121 Rgb Reposição");
    expect(t.length).toBeLessThanOrEqual(60);
    expect(LONGO.startsWith(t)).toBe(true);
    expect(t).not.toMatch(/…|\.\.\./);
    expect((m.openGraph as { title: string }).title).toBe(t);
    expect((m.twitter as { title: string }).title).toBe(t);
  });
  it("o corte não deixa sobra solta no fim: '+', 'de', 'e', hífen, parêntese aberto", async () => {
    // parêntese aberto sai; o resto (41) agora cabe com " | Infinity LED" (+15), então volta como título normal e o layout põe o sufixo
    expect((await Seo.productMetadata(product({ name: "Placa receptora NovaStar MRV412 12 HUB75E (compatível com muitos painéis)" }))).title).toBe("Placa receptora NovaStar MRV412 12 HUB75E");
    expect(await absoluto("Placa receptora NovaStar MRV412 12 HUB75E Gigabit (compatível com muitos painéis)")).toBe("Placa receptora NovaStar MRV412 12 HUB75E Gigabit");
    for (const n of [LONGO, "Fonte 5V 40A para painel de LED indoor e outdoor com proteção contra curto-circuito", "Cabo flat reforçado de ligação para módulos de painel de LED com conector e proteção extra"]) {
      const t = await absoluto(n);
      expect(t.length).toBeLessThanOrEqual(60);
      expect(t).not.toMatch(/[\s+\-–—,;:/&(]$|\s(de|do|da|e|com|para|em)$/i);
    }
  });
  it("A-1: nomes que só diferem no fim mantêm o modelo e o ambiente e NUNCA saem com o mesmo título", async () => {
    const kits = [
      "Kit Manutenção Led P3.9 Circuit Paper Pcb + 1.000 Pixel Smd 1921 Outdoor",
      "Kit Manutenção Led P3.9 Circuit Paper Pcb + 1.000 Pixel Smd 1921 Indoor",
      "Kit Manutenção Led P3.9 Circuit Paper Pcb + 1.000 Pixel Smd 2121 Indoor",
      "Kit Manutenção Led P3.9 Circuit Paper Pcb + 100 Pixel Smd 1921 Outdoor",
    ];
    const cards = [
      "Receiving Card Novastar Mrv412 Placa Receptora Painel Led - 12 Hub75e",
      "Receiving Card Novastar Mrv412 Placa Receptora Painel Led - 16 Hub75e",
    ];
    const placas = [
      "Placa de Controle Colorlight 5A-75B Receiving Card Para Painel De Led Full Color Outdoor",
      "Placa de Controle Colorlight 5A-75B Receiving Card Para Painel De Led Full Color Indoor",
    ];
    for (const familia of [kits, cards, placas]) {
      h.others = familia.map((name, i) => ({ slug: `s${i}`, sku: `SKU-${i}`, name, seoTitle: null, brand: null }));
      const titulos = await Promise.all(familia.map(async (name, i) => ((await Seo.productMetadata(product({ name, slug: `s${i}`, sku: `SKU-${i}` }))).title as { absolute: string }).absolute));
      expect(new Set(titulos.map((t) => t.toLowerCase())).size).toBe(familia.length);   // todos diferentes
      titulos.forEach((t) => expect(t.length).toBeLessThanOrEqual(60));
      // o que muda de um para o outro (número, ambiente) aparece no título
      familia.forEach((name, i) => {
        const dif = name.split(" ").filter((w) => !familia.every((o) => o.split(" ").includes(w)));
        for (const w of dif) expect(titulos[i].split(" ")).toContain(w);
      });
    }
    expect(await absoluto(kits[0])).toMatch(/Kit.*P3\.9.*1\.000.*1921 Outdoor$/);
  });
  it("A-1: a marca do cadastro não sai do título comprimido", async () => {
    const t = ((await Seo.productMetadata(product({ name: "Receiving Card Novastar Mrv412 Placa Receptora Painel Led Completa Profissional - 12 Hub75e", brand: { name: "Novastar" } }))).title as { absolute: string }).absolute;
    expect(t).toMatch(/Novastar/);
    expect(t).toMatch(/Hub75e$/);
    expect(t.length).toBeLessThanOrEqual(60);
  });
  it("A-1: se mesmo assim o título de dois produtos for igual, cada um ganha o próprio SKU entre parênteses (único)", async () => {
    const a = "Fonte chaveada profissional estabilizada de alta eficiência para uso interno e externo Alfa";
    const b = "Fonte chaveada profissional estabilizada de alta eficiência para uso interno e externo Beta";
    h.others = [{ slug: "a", sku: "FON-A", name: a, seoTitle: null, brand: null }, { slug: "b", sku: "FON-B", name: b, seoTitle: null, brand: null }];
    const ta = ((await Seo.productMetadata(product({ name: a, slug: "a", sku: "FON-A" }))).title as { absolute: string }).absolute;
    const tb = ((await Seo.productMetadata(product({ name: b, slug: "b", sku: "FON-B" }))).title as { absolute: string }).absolute;
    expect(ta).toMatch(/\(FON-A\)$/); expect(tb).toMatch(/\(FON-B\)$/);
    expect(ta).not.toBe(tb);
    expect(ta.length).toBeLessThanOrEqual(60); expect(tb.length).toBeLessThanOrEqual(60);
  });
  it("produto sozinho com título cortado: não ganha SKU (só quando há colisão)", async () => {
    h.others = [{ slug: "pixel-p39", sku: "PIX-1", name: "Kit 1.000 Pixels Led P3.9 Indoor Smd #2121 Rgb Reposição Módulo Painel Led", seoTitle: null, brand: null }];
    const t = ((await Seo.productMetadata(product({ name: "Kit 1.000 Pixels Led P3.9 Indoor Smd #2121 Rgb Reposição Módulo Painel Led" }))).title as { absolute: string }).absolute;
    expect(t).not.toContain("PIX-1");
  });
  it("M1: o sufixo é calculado com o nome do modelo de título do layout, não com o nome editado no painel", async () => {
    h.contact.name = "Loja do painel com um nome muito mais comprido que o da marca";
    expect((await Seo.productMetadata(product({ name: "Kit 10 receiving cards DH7508-S" }))).title).toBe("Kit 10 receiving cards DH7508-S");   // 31 + 3 + 19 ≤ 60
  });
  it("sem espaço para cortar em palavra (um código enorme): corta em 60 mesmo assim, nunca passa disso", async () => {
    expect(await absoluto("A".repeat(90))).toHaveLength(60);
  });
  it("título do painel (seoTitle) é do dono: nunca é cortado; só perde o sufixo se não couber", async () => {
    const proprio = "Placa Receptora NovaStar MRV412 (Receiving Card) – 12 HUB75E";
    expect((await Seo.productMetadata(product({ seoTitle: proprio }))).title).toEqual({ absolute: proprio });
    expect((await Seo.productMetadata(product({ seoTitle: "Pixel LED P3.9 Indoor" }))).title).toBe("Pixel LED P3.9 Indoor");
    const enorme = "T ".repeat(40).trim();
    expect((await Seo.productMetadata(product({ seoTitle: enorme }))).title).toEqual({ absolute: enorme });
  });
  it("o nome inteiro continua no JSON-LD (só o <title> é encurtado)", () => {
    expect((Seo.productJsonLd(product({ name: LONGO }), null, null) as { name: string }).name).toBe(LONGO);
  });
});

describe("página de Manutenção — metadados gerados (PR-M2)", () => {
  const meta = () => Seo.pageMetadata({ ...MAINTENANCE_SEO, path: "/manutencao", index: true });
  it("o gerador devolve título, descrição ≤ 155, canonical, Open Graph e indexação", async () => {
    const m = await meta();
    expect(m.title).toEqual({ absolute: MAINTENANCE_SEO.title });
    expect(String(m.description).length).toBeLessThanOrEqual(155);
    expect(m.description).toBe(MAINTENANCE_SEO.description);
    expect(m.alternates?.canonical).toBe("https://infinityled.com.br/manutencao");
    expect(m.openGraph).toMatchObject({ url: "https://infinityled.com.br/manutencao", description: MAINTENANCE_SEO.description });
    expect(m.robots).toMatchObject({ index: true });
  });
  it("B1: a descrição diz \"90 dias de garantia NO SERVIÇO\" e cada fato bate com o texto que a própria página mostra", async () => {
    const d = String((await meta()).description);
    expect(d).toContain("90 dias de garantia no serviço");
    expect(WARRANTY_TEXT.startsWith("90 dias de garantia no serviço")).toBe(true);               // a página diz o mesmo
    expect(d).toContain("Relatório técnico");
    expect(MAINTENANCE_STEPS.some((s) => /relatório técnico/i.test(s.text))).toBe(true);          // e o passo a passo também
    expect(d).not.toMatch(/diagnóstico rápido|garantia.$/i);                                      // o prazo confirmado é "poucas horas DEPOIS que o painel chega" — fica na página, não vira "rápido" solto
    // sintomas citados na descrição existem na página
    for (const s of ["pontos apagados", "cores erradas", "linhas"]) expect(d).toContain(s);
    expect(MAINTENANCE_SYMPTOMS.map((x) => x.title.toLowerCase()).join("|")).toMatch(/pontos ou partes apagadas.*cores desbotadas ou erradas.*linhas/);
    expect(MAINTENANCE_PROOF.some((p) => p.text === "Atendemos todas as cidades, conforme a agenda")).toBe(true);   // a cobertura segue na página
  });
  it("SEO 17 e 29/11/2026: o título e a descrição levam os termos buscados (conserto, telão de LED, São Paulo) sem a marca duplicada", async () => {
    expect(MAINTENANCE_SEO.title).toBe("Manutenção e conserto de painel de LED em São Paulo");
    expect(MAINTENANCE_SEO.description).toBe("Conserto de painel e telão de LED em São Paulo: pontos apagados, linhas, cores erradas. Relatório técnico e 90 dias de garantia no serviço.");
    expect(MAINTENANCE_SEO.title).not.toMatch(/Infinity/);   // r240: sem a marca para caber em 60 (o Google mostra o nome do site à parte)
  });
  it("o título e a descrição do Google não citam visita (o conserto no local é só na cidade de São Paulo e fica na página), prazo de reparo, preço, \"7 dias\" nem certificado", async () => {
    const m = await meta();
    expect(JSON.stringify([m.title, m.description])).not.toMatch(/no local|presencial|visita|R\$|\d+ dias de (devolu|troca)|certificad|gr[aá]tis|24 ?h|emerg/i);
  });
  it("D-10: o prazo do diagnóstico (\"depois que o painel chega\") continua dito na página e no JSON-LD, já que saiu do título", () => {
    expect(MAINTENANCE_STEPS.some((s) => s.text.includes("depois que o painel chega"))).toBe(true);
    expect(JSON.stringify(Seo.maintenanceServiceJsonLd("Infinity Technology", []))).toContain("depois que o painel chega");
  });
  it("A1 (r204): o título RENDERIZADO tem até 60 caracteres — absoluto, sem o sufixo da loja que o modelo do layout acrescentaria", async () => {
    const m = await meta();
    expect(m.title).toEqual({ absolute: "Manutenção e conserto de painel de LED em São Paulo" });
    const rendered = (m.title as { absolute: string }).absolute;
    expect(rendered.length).toBeLessThanOrEqual(60);       // r240: voltou ao TITLE_MAX da loja (eram 66 desde 17/11; 88 antes do #204)
    expect((m.openGraph as { title: string }).title).toBe(rendered);                     // o compartilhamento também sem sufixo
    expect((m.twitter as { title: string }).title).toBe(rendered);
    // sem o absoluteTitle o layout renderizaria "<título> | Infinity Technology" — foi exatamente o erro das 88 letras
    const semAbsoluto = await Seo.pageMetadata({ title: MAINTENANCE_SEO.title, path: "/manutencao", index: true });
    const layoutTemplate = readFileSync("src/app/layout.tsx", "utf8").match(/template: `%s \| \$\{storeDefaults\.name\}`/);
    expect(layoutTemplate).not.toBeNull();                                               // o modelo existe: título sem "absolute" ganha o sufixo
    expect(semAbsoluto.title).toBe(MAINTENANCE_SEO.title);
    expect(MAINTENANCE_SEO.title.length + " | Infinity Technology".length).toBeGreaterThan(Seo.TITLE_MAX);   // com o sufixo seria 87: por isso o título é absoluto e a marca já vem nele
  });
});

describe("descrição do produto (aproveita o espaço sem inventar)", () => {
  const CAUDA = "Infinity Technology: peças e manutenção para painéis de LED.";
  it("descrição curta do cadastro ganha uma frase fixa com o nome da loja", async () => {
    const m = await Seo.productMetadata(product({ shortDescription: "Kit com 1.000 pixels SMD 2121 RGB para reposição em módulos P3.9." }));
    expect(m.description).toBe(`Kit com 1.000 pixels SMD 2121 RGB para reposição em módulos P3.9. ${CAUDA}`);
    expect(String(m.description).length).toBeLessThanOrEqual(160);
  });
  it("descrição longa (110 ou mais) ou que estouraria 160 fica como está; nunca é cortada para caber a frase", async () => {
    const longa = "Placa receptora NovaStar MRV412 para painel de LED: até 512x512 px por placa, 12 portas HUB75E, 24 grupos RGB e porta Gigabit.";
    expect((await Seo.productMetadata(product({ shortDescription: longa }))).description).toBe(longa);
    const quase = `${"x".repeat(100)}.`;   // 101 + 1 + 60 > 160 → sem frase
    expect((await Seo.productMetadata(product({ shortDescription: quase }))).description).toBe(quase);
  });
  it("M2: descrição curta sem ponto final ganha o ponto antes da frase; com ?, ! ou … não duplica", async () => {
    expect((await Seo.productMetadata(product({ shortDescription: "Pixel LED P3.9 outdoor" }))).description).toBe(`Pixel LED P3.9 outdoor. ${CAUDA}`);
    expect((await Seo.productMetadata(product({ shortDescription: "Qual pixel usar?" }))).description).toBe(`Qual pixel usar? ${CAUDA}`);
    expect((await Seo.productMetadata(product({ descriptionHtml: "<p>Pixel LED SMD 2121</p>" }))).description).toBe(`Pixel LED SMD 2121. ${CAUDA}`);   // HTML curto também
  });
  it("B2: com a frase da loja o total fica em até 155 caracteres (descrição do dono entre 94 e 160 fica como está)", async () => {
    const meio = `${"x".repeat(95)}.`;   // 96 + 1 + 60 = 157 > 155 → sem frase
    expect((await Seo.productMetadata(product({ shortDescription: meio }))).description).toBe(meio);
    const cabe = `${"x".repeat(90)}.`;   // 91 + 1 + 60 = 152 ≤ 155
    expect(String((await Seo.productMetadata(product({ shortDescription: cabe }))).description).length).toBeLessThanOrEqual(155);
  });
  it("seoDescription escrita pelo dono nunca ganha frase", async () => {
    expect((await Seo.productMetadata(product({ seoDescription: "Curta." }))).description).toBe("Curta.");
  });
  it("sem descrição nenhuma: continua a frase montada de antes (nome, marca, categoria), sem preço", async () => {
    const m = await Seo.productMetadata(product({ brand: { name: "DH" }, category: { name: "Pixels", slug: "pixels", parent: null } }));
    expect(m.description).toBe("Pixel LED P3.9, marca DH · categoria Pixels. Peças para painéis de LED na Infinity Technology.");
    expect(m.description).not.toMatch(/R\$|\d+,\d{2}/);
  });
});

describe("JSON-LD", () => {
  it("Organization sem nenhum dado: só nome e URL", async () => {
    expect(await Seo.organizationJsonLd()).toEqual({ "@context": "https://schema.org", "@type": "Organization", "@id": "https://infinityled.com.br/#organization", name: "Infinity Technology", url: "https://infinityled.com.br/", logo: "https://infinityled.com.br/brand/icon-512.png" });
  });
  it("placeholders [CONFIGURAR_…] e valores vazios não saem", async () => {
    h.settings = { "seo.locality": "[CONFIGURAR_CIDADE]", "seo.same_as": "[CONFIGURAR_LINKS]", "seo.areas_served": "  ", "seo.logo_url": "" };
    const o = await Seo.organizationJsonLd();
    for (const k of ["address", "areaServed", "sameAs"]) expect(o).not.toHaveProperty(k);
    expect(o.logo).toBe("https://infinityled.com.br/brand/icon-512.png");      // chave vazia → ícone da marca
    expect(o["@type"]).toBe("Organization");
  });
  it("com endereço e cidade vira LocalBusiness; cidades atendidas e links oficiais saem limpos", async () => {
    h.contact = { ...h.contact, address: "Rua A, 10", legalName: "Fulano MEI", cnpj: "11.222.333/0001-81", email: "oi@infinityled.com.br", whatsappDigits: "11912345678" };
    h.settings = {
      "seo.locality": "Campinas", "seo.region": "SP", "seo.postal_code": "13000-000", "seo.logo_url": "/logo.png",
      "seo.areas_served": "Campinas, SP\nJundiaí\nSão Paulo\nJundiaí", "seo.same_as": "https://instagram.com/infinity\nhttp://inseguro.com\njavascript:alert(1)\nnão é link",
    };
    const o = await Seo.organizationJsonLd();
    expect(o).toMatchObject({
      "@type": "LocalBusiness", legalName: "Fulano MEI", taxID: "11.222.333/0001-81", email: "oi@infinityled.com.br", telephone: "+5511912345678",
      address: { "@type": "PostalAddress", streetAddress: "Rua A, 10", addressLocality: "Campinas", addressRegion: "SP", postalCode: "13000-000", addressCountry: "BR" },
      areaServed: ["Campinas, SP", "Jundiaí", "São Paulo"], sameAs: ["https://instagram.com/infinity"], logo: "https://infinityled.com.br/logo.png",
    });
  });
  it("só cidade, sem endereço de rua, continua Organization (nunca inventa loja física)", async () => {
    h.settings = { "seo.locality": "Campinas" };
    const o = await Seo.organizationJsonLd();
    expect(o["@type"]).toBe("Organization");
    expect(o.address).toEqual({ "@type": "PostalAddress", addressLocality: "Campinas", addressCountry: "BR" });
  });
  it("WebSite: nome e idioma, sem caixa de busca (recurso aposentado pelo Google)", () => {
    const w = Seo.websiteJsonLd("Infinity Technology");
    expect(w).toMatchObject({ "@type": "WebSite", inLanguage: "pt-BR" });
    expect(w).not.toHaveProperty("potentialAction");
  });
  it("telefone: WhatsApp sem o país ganha +55; com o país não duplica; logo só https ou caminho do site (senão, o ícone da marca)", async () => {
    h.contact = { ...h.contact, whatsappDigits: "11912345678" };
    expect((await Seo.organizationJsonLd()).telephone).toBe("+5511912345678");
    h.contact = { ...h.contact, whatsappDigits: "5511912345678" };
    expect((await Seo.organizationJsonLd()).telephone).toBe("+5511912345678");
    for (const ruim of ["http://x.com/l.png", "javascript:alert(1)", "//evil.com/l.png", "logo"]) {
      h.settings = { "seo.logo_url": ruim };
      expect((await Seo.organizationJsonLd()).logo, ruim).toBe("https://infinityled.com.br/brand/icon-512.png");   // inválido não sai: volta ao ícone da marca
    }
    h.settings = { "seo.logo_url": "https://cdn.exemplo.com/l.png" };
    expect((await Seo.organizationJsonLd()).logo).toBe("https://cdn.exemplo.com/l.png");
  });
  it("Product: preço, moeda, disponibilidade e marca vêm do cadastro; sem preço não há oferta; sob consulta não declara disponibilidade", () => {
    const p = product({ brand: { name: "DH" }, images: [{ url: "/uploads/p.jpg", alt: null, isPrimary: true }] });
    const ld = Seo.productJsonLd(p, { priceCents: 4975, availability: "in_stock" }, null) as Record<string, unknown>;
    expect(ld).toMatchObject({ "@type": "Product", brand: { "@type": "Brand", name: "DH" }, image: ["https://infinityled.com.br/uploads/p.jpg"], offers: { price: "49.75", priceCurrency: "BRL", availability: "https://schema.org/InStock" } });
    expect(Seo.productJsonLd(p, null, null)).not.toHaveProperty("offers");
    expect(Seo.productJsonLd(p, { priceCents: 0, availability: "quote_only" }, null)).not.toHaveProperty("offers");
  });
  it("BreadcrumbList numera a partir de 1 com URLs absolutas", () => {
    const b = Seo.breadcrumbJsonLd([{ name: "Início", path: "/" }, { name: "Produtos", path: "/c" }]) as { itemListElement: { position: number; item: string }[] };
    expect(b.itemListElement.map((i) => [i.position, i.item])).toEqual([[1, "https://infinityled.com.br/"], [2, "https://infinityled.com.br/c"]]);
  });
});

describe("dados da empresa no Google — config/seo-business.ts (decisões do dono, 01/11/2026)", () => {
  it("config REAL: endereço do painel público (decisão do dono), São Paulo/SP, atendimento no Brasil e os dois links oficiais → LocalBusiness", async () => {
    const { seoBusiness: real } = await vi.importActual<typeof import("@config/seo-business")>("@config/seo-business");
    h.contact = { ...h.contact, address: "Rua Exemplo, 100", legalName: "Fulano MEI", cnpj: "11.222.333/0001-81", email: "oi@infinityled.com.br", whatsappDigits: "11912345678" };
    const o = await Seo.organizationJsonLd(real);
    expect(o["@type"]).toBe("LocalBusiness");
    expect(o.address).toEqual({ "@type": "PostalAddress", streetAddress: "Rua Exemplo, 100", addressLocality: "São Paulo", addressRegion: "SP", addressCountry: "BR" });
    expect(o.areaServed).toEqual(["Brasil"]);
    expect(o.sameAs).toEqual(["https://www.instagram.com/led_infinity", "https://lista.mercadolivre.com.br/_CustId_2966784249"]);
    expect(JSON.stringify(o.sameAs)).not.toMatch(/utm_|cplk|[?]/);                   // sem parâmetros de rastreio
    expect(o.taxID).toBe("11.222.333/0001-81");                                       // o que já era público continua igual
  });
  it("config real: a rua só é publicada porque o dono aceitou (01/11/2026); desligar é uma linha", async () => {
    const { seoBusiness: real } = await vi.importActual<typeof import("@config/seo-business")>("@config/seo-business");
    expect(real.publishStreetAddress).toBe(true);
    h.contact = { ...h.contact, address: "Rua Exemplo, 100" };
    const sem = await Seo.organizationJsonLd({ ...real, publishStreetAddress: false });
    expect(sem["@type"]).toBe("Organization");                                        // desligado: a rua some e volta a ser loja virtual
    expect(JSON.stringify(sem)).not.toMatch(/Rua Exemplo|streetAddress/);
    expect(real.sameAs.every((u) => new URL(u).protocol === "https:")).toBe(true);
  });
  it("valores reais de `seo.*` no painel valem mais que a config; link inseguro na config não sai", async () => {
    h.settings = { "seo.locality": "Campinas", "seo.region": "SP", "seo.same_as": "https://instagram.com/outro" };
    const base = { publishStreetAddress: false, locality: "São Paulo", region: "SP", areasServed: ["Brasil"], sameAs: ["https://a.exemplo.com", "http://inseguro.exemplo.com", "javascript:alert(1)"] };
    const o = await Seo.organizationJsonLd(base);
    expect((o.address as { addressLocality: string }).addressLocality).toBe("Campinas");
    expect(o.sameAs).toEqual(["https://instagram.com/outro"]);
    h.settings = {};
    expect((await Seo.organizationJsonLd(base)).sameAs).toEqual(["https://a.exemplo.com"]);
  });
  it("B-2 (r207): link do painel sem rastreio, sem fragmento e sem usuário/senha; repetidos somem", async () => {
    h.settings = { "seo.same_as": "https://instagram.com/x?utm_source=qr&cplk=abc#topo\nhttps://user:senha@evil.exemplo.com/p\nhttps://ok.exemplo.com/a/\nhttps://ok.exemplo.com/a/?outro=1\nhttps://raiz.exemplo.com/" };
    const o = await Seo.organizationJsonLd({ publishStreetAddress: false, locality: null, region: null, areasServed: [], sameAs: [] });
    expect(o.sameAs).toEqual(["https://instagram.com/x", "https://ok.exemplo.com/a/", "https://raiz.exemplo.com"]);
    expect(JSON.stringify(o)).not.toMatch(/utm_|cplk|senha|evil|#topo/);
  });
  it("B-3 (r207): com publishStreetAddress=false o CEP do painel também não sai (rua e CEP andam juntos)", async () => {
    h.settings = { "seo.postal_code": "01000-000" };
    h.contact = { ...h.contact, address: "Rua Exemplo, 100" };
    const base = { locality: "São Paulo", region: "SP", areasServed: [], sameAs: [] };
    const fechado = await Seo.organizationJsonLd({ ...base, publishStreetAddress: false });
    expect(JSON.stringify(fechado)).not.toMatch(/01000|Rua Exemplo|postalCode|streetAddress/);
    const aberto = await Seo.organizationJsonLd({ ...base, publishStreetAddress: true });
    expect((aberto.address as { postalCode: string }).postalCode).toBe("01000-000");
  });
  it("B-8 (r207): Organization e o provider do Service de manutenção são a MESMA entidade (@id)", async () => {
    const o = await Seo.organizationJsonLd({ publishStreetAddress: false, locality: null, region: null, areasServed: [], sameAs: [] });
    expect(o["@id"]).toBe("https://infinityled.com.br/#organization");
    const s = Seo.maintenanceServiceJsonLd("Infinity Technology", []) as { provider: Record<string, unknown> };
    expect(s.provider["@id"]).toBe(o["@id"]);
  });
  it("com publishStreetAddress true e cidade, volta a ser LocalBusiness (empresa que tem loja aberta ao público)", async () => {
    h.contact = { ...h.contact, address: "Rua A, 10" };
    const o = await Seo.organizationJsonLd({ publishStreetAddress: true, locality: "Campinas", region: "SP", areasServed: [], sameAs: [] });
    expect(o["@type"]).toBe("LocalBusiness");
    expect((o.address as { streetAddress: string }).streetAddress).toBe("Rua A, 10");
  });
});

describe("páginas institucionais", () => {
  it("com texto real é indexável; placeholder, vazio e páginas sem fonte de texto não são", async () => {
    expect(await Seo.institutionalIndexable("contato")).toBe(true);
    expect(await Seo.institutionalIndexable("privacidade")).toBe(false);
    h.settings = { "policies.privacy_html": "[CONFIGURAR_POLITICA]", "policies.returns_html": "   " };
    expect(await Seo.institutionalIndexable("privacidade")).toBe(false);
    expect(await Seo.institutionalIndexable("trocas")).toBe(false);
    h.settings = { "policies.privacy_html": "Texto real da política." };
    expect(await Seo.institutionalIndexable("privacidade")).toBe(true);
    expect(await Seo.institutionalIndexable("sobre")).toBe(false);
    expect(await Seo.institutionalIndexable("termos")).toBe(false);
    expect(await Seo.institutionalIndexable("nao-existe")).toBe(false);
  });
  it("Termos de uso: lê `policies.terms_html` — placeholder fica fora; texto real entra (sai do noindex)", async () => {
    expect(Seo.INSTITUTIONAL_PAGES.termos.settingKey).toBe("policies.terms_html");
    h.settings = { "policies.terms_html": "[CONFIGURAR_TERMS_HTML]" };
    expect(await Seo.institutionalIndexable("termos")).toBe(false);
    h.settings = { "policies.terms_html": "Texto real dos termos." };
    expect(await Seo.institutionalIndexable("termos")).toBe(true);
    expect((await Seo.institutionalMetadata("termos")).robots).toEqual({ index: true, follow: true });
  });
  it("Sobre: lê `policies.about_html` — sem texto/placeholder fica noindex e fora do sitemap; texto real publicado entra", async () => {
    expect(Seo.INSTITUTIONAL_PAGES.sobre.settingKey).toBe("policies.about_html");
    h.settings = {};
    expect(await Seo.institutionalIndexable("sobre")).toBe(false);
    expect((await Seo.institutionalMetadata("sobre")).robots).toEqual({ index: false, follow: true });
    h.settings = { "policies.about_html": "[CONFIGURAR_POLITICA_SOBRE]" };
    expect(await Seo.institutionalIndexable("sobre")).toBe(false);
    h.settings = { "policies.about_html": "A Infinity Technology trabalha com painéis de LED." };
    expect(await Seo.institutionalIndexable("sobre")).toBe(true);
    expect((await Seo.institutionalMetadata("sobre")).robots).toEqual({ index: true, follow: true });
    expect((await Seo.buildSitemap()).map((e) => e.url)).toContain("https://infinityled.com.br/institucional/sobre");
  });
  it("metadata: título e descrição próprios; sem texto → noindex; slug inexistente → noindex", async () => {
    const sem = await Seo.institutionalMetadata("privacidade");
    expect(sem.robots).toEqual({ index: false, follow: true });
    expect(sem.title).toBe("Política de privacidade");
    h.settings = { "policies.privacy_html": "Texto real." };
    expect((await Seo.institutionalMetadata("privacidade")).robots).toEqual({ index: true, follow: true });
    expect((await Seo.institutionalMetadata("xyz")).robots).toEqual({ index: false, follow: false });
    const descricoes = Object.values(Seo.INSTITUTIONAL_PAGES).map((p) => p.description);
    expect(new Set(descricoes).size).toBe(descricoes.length);   // nenhuma descrição repetida
  });
});

describe("sitemap", () => {
  it("só páginas públicas e indexáveis; nunca áreas privadas; sem parâmetros; datas só quando conhecidas", async () => {
    h.products = [{ slug: "a", updatedAt: new Date("2026-10-02T00:00:00Z") }, { slug: "b", updatedAt: new Date("2026-10-05T00:00:00Z") }];
    h.categories = [{ slug: "pixels", updatedAt: new Date("2026-10-03T00:00:00Z") }];
    h.settings = { "policies.privacy_html": "Texto real." };
    const map = await Seo.buildSitemap();
    const urls = map.map((e) => e.url);
    expect(urls).toEqual([
      "https://infinityled.com.br/", "https://infinityled.com.br/c", "https://infinityled.com.br/manutencao", "https://infinityled.com.br/c/pixels",
      "https://infinityled.com.br/p/a", "https://infinityled.com.br/p/b", "https://infinityled.com.br/institucional/contato", "https://infinityled.com.br/institucional/privacidade",
    ]);
    for (const privada of Seo.PRIVATE_PATHS) expect(urls.some((u) => u.startsWith(`https://infinityled.com.br${privada}`))).toBe(false);
    expect(urls.every((u) => !u.includes("?"))).toBe(true);
    const by = (u: string) => map.find((e) => e.url === u)!;
    expect(by("https://infinityled.com.br/").lastModified).toEqual(new Date("2026-10-05T00:00:00Z"));
    expect(by("https://infinityled.com.br/p/a").lastModified).toEqual(new Date("2026-10-02T00:00:00Z"));
    expect(by("https://infinityled.com.br/c/pixels").lastModified).toEqual(new Date("2026-10-03T00:00:00Z"));
    expect(by("https://infinityled.com.br/institucional/privacidade").lastModified).toEqual(new Date("2026-10-01T00:00:00Z"));
    expect(by("https://infinityled.com.br/institucional/contato")).not.toHaveProperty("lastModified");   // desconhecida → omitida
    expect(by("https://infinityled.com.br/manutencao")).not.toHaveProperty("lastModified");
    expect(urls).not.toContain("https://infinityled.com.br/trabalhos");                      // nenhum trabalho publicado → fora do sitemap (r220 B-3)
  });
  it("/trabalhos leva a data do trabalho publicado mais recente (§12)", () => {
    const map = Seo.composeSitemap({ products: [], categories: [], institutional: [], portfolio: [
      { slug: "a", updatedAt: new Date("2026-11-01T00:00:00Z") }, { slug: "b", updatedAt: new Date("2026-11-04T00:00:00Z") }] });
    expect(map.find((e) => e.url === "https://infinityled.com.br/trabalhos")?.lastModified).toEqual(new Date("2026-11-04T00:00:00Z"));
  });
  it("imagens do produto entram no sitemap com URL absoluta; sem foto não há campo; foto do S3 passa inteira", async () => {
    h.products = [
      { slug: "com-foto", updatedAt: new Date("2026-10-02T00:00:00Z"), images: [{ url: "/uploads/a.webp" }, { url: "https://cdn.exemplo.com/b.webp" }, { url: "" }] },
      { slug: "sem-foto", updatedAt: new Date("2026-10-03T00:00:00Z"), images: [] },
      { slug: "sem-lista", updatedAt: new Date("2026-10-04T00:00:00Z") },
    ];
    const map = await Seo.buildSitemap();
    const by = (slug: string) => map.find((e) => e.url === `https://infinityled.com.br/p/${slug}`)!;
    expect(by("com-foto").images).toEqual(["https://infinityled.com.br/uploads/a.webp", "https://cdn.exemplo.com/b.webp"]);
    expect(by("sem-foto")).not.toHaveProperty("images");
    expect(by("sem-lista")).not.toHaveProperty("images");
    expect(map.filter((e) => !e.url.includes("/p/")).every((e) => !("images" in e))).toBe(true);   // só produto leva imagem
  });
  it("M3: URL da foto com espaço, acento ou & é codificada/escapada; http e lixo ficam fora (não quebra o XML)", async () => {
    expect(Seo.sitemapImageUrl("/uploads/foto com espaço.webp")).toBe("https://infinityled.com.br/uploads/foto%20com%20espa%C3%A7o.webp");
    expect(Seo.sitemapImageUrl("https://cdn.exemplo.com/a.webp?v=1&w=2")).toBe("https://cdn.exemplo.com/a.webp?v=1&amp;w=2");
    expect(Seo.sitemapImageUrl("https://cdn.exemplo.com/<x>\"'.webp")).not.toMatch(/[<>"']/);
    expect(Seo.sitemapImageUrl("http://cdn.exemplo.com/a.webp")).toBeNull();
    expect(Seo.sitemapImageUrl("")).toBeNull();
    h.products = [{ slug: "x", updatedAt: new Date("2026-10-02T00:00:00Z"), images: [{ url: "/uploads/a b&c.webp" }, { url: "http://inseguro.exemplo.com/a.webp" }] }];
    const e = (await Seo.buildSitemap()).find((u) => u.url.endsWith("/p/x"))!;
    expect(e.images).toEqual(["https://infinityled.com.br/uploads/a%20b&amp;c.webp"]);
  });
  it("catálogo vazio: Home e catálogo sem data inventada", () => {
    const map = Seo.composeSitemap({ products: [], categories: [], institutional: [] });
    expect(map.map((e) => e.url)).toEqual(["https://infinityled.com.br/", "https://infinityled.com.br/c", "https://infinityled.com.br/manutencao"]);
    expect(map[0]).not.toHaveProperty("lastModified");
  });
  it("institucionais com placeholder ficam fora", async () => {
    const urls = (await Seo.buildSitemap()).map((e) => e.url);
    expect(urls).toContain("https://infinityled.com.br/institucional/contato");
    expect(urls.some((u) => /privacidade|trocas|envio|garantia|sobre|termos/.test(u))).toBe(false);
  });
  it("loja FECHADA: o sitemap responde vazio (chave off, localhost ou http), mesmo com catálogo publicado", async () => {
    h.products = [{ slug: "a", updatedAt: new Date("2026-10-02T00:00:00Z") }];
    h.categories = [{ slug: "pixels", updatedAt: new Date("2026-10-03T00:00:00Z") }];
    expect((await Seo.buildSitemap()).length).toBeGreaterThan(0);   // controle: aberta tem conteúdo
    h.env.SEARCH_INDEXING = "off";
    expect(await Seo.buildSitemap()).toEqual([]);
    h.env.SEARCH_INDEXING = "on"; h.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
    expect(await Seo.buildSitemap()).toEqual([]);
    h.env.NEXT_PUBLIC_SITE_URL = "http://infinityled.com.br";
    expect(await Seo.buildSitemap()).toEqual([]);
  });
});

describe("URLs absolutas e canonical do produto", () => {
  it("absoluteUrl não prefixa URL que já é absoluta (foto no S3/CDN)", () => {
    expect(Seo.absoluteUrl("https://s3.exemplo.com/bucket/p.jpg")).toBe("https://s3.exemplo.com/bucket/p.jpg");
    expect(Seo.absoluteUrl("HTTP://cdn.exemplo.com/p.jpg")).toBe("HTTP://cdn.exemplo.com/p.jpg");
    expect(Seo.absoluteUrl("/uploads/p.jpg")).toBe("https://infinityled.com.br/uploads/p.jpg");
    expect(Seo.absoluteUrl("uploads/p.jpg")).toBe("https://infinityled.com.br/uploads/p.jpg");
  });
  it("imagem do produto no S3 sai inteira em og:image, twitter e JSON-LD", async () => {
    const p = product({ images: [{ url: "https://s3.exemplo.com/bucket/p.jpg", alt: "Foto", isPrimary: true }] });
    const m = await Seo.productMetadata(p);
    expect(m.openGraph).toMatchObject({ images: [{ url: "https://s3.exemplo.com/bucket/p.jpg" }] });
    expect(m.twitter).toMatchObject({ images: ["https://s3.exemplo.com/bucket/p.jpg"] });
    expect(Seo.productJsonLd(p, null, null).image).toEqual(["https://s3.exemplo.com/bucket/p.jpg"]);
  });
  it("canonicalUrl do cadastro só vale se for https e do mesmo host da loja; senão cai no canonical padrão", async () => {
    const padrao = "https://infinityled.com.br/p/pixel-p39";
    const tenta = async (canonicalUrl: string | null) => {
      const p = product({ canonicalUrl });
      const m = await Seo.productMetadata(p);
      expect(m.alternates?.canonical, String(canonicalUrl)).toBe(Seo.productCanonical(p));
      expect((m.openGraph as { url: string }).url).toBe(Seo.productCanonical(p));
      expect(Seo.productJsonLd(p, null, null).url).toBe(Seo.productCanonical(p));
      return Seo.productCanonical(p);
    };
    expect(await tenta(null)).toBe(padrao);
    expect(await tenta("https://infinityled.com.br/p/outro-endereco")).toBe("https://infinityled.com.br/p/outro-endereco");
    for (const ruim of ["https://concorrente.com/p/x", "http://infinityled.com.br/p/x", "https://infinityled.com.br.evil.com/p/x", "javascript:alert(1)", "não é url", "//evil.com/p/x"]) {
      expect(await tenta(ruim), ruim).toBe(padrao);
    }
  });
});
