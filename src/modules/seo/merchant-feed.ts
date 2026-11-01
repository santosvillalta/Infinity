/**
 * Feed de produtos do Google Merchant Center — docs/03-funcionalidades/GOOGLE_MERCHANT_FEED.md.
 *
 * Só LÊ e só usa o que a página do produto já mostra: cada produto vem de `getPublicProductPage` (a mesma função da página: preço de
 * `publicOfferPrice`, disponibilidade de `offerAvailability`, produto publicado), e a oferta escolhida segue a regra do painel de compra
 * (padrão com preço, senão a primeira com preço). Nada de custo, margem, estoque exato ou dado de cliente entra aqui: o item é montado
 * campo a campo (lista fechada), então um campo novo no cadastro nunca "vaza" sozinho.
 * Na dúvida o item fica FORA (encomenda, quantidade mínima ≠ 1, sem foto, só orçamento): nunca se inventa preço, prazo, GTIN ou marca.
 */
import { merchantFeed, type MerchantFeedConfig } from "@config/seo-feed";
import { storeDefaults } from "@config/store";
import { isRealText } from "@/lib/text";
import { getPublicProductPage, publicGtin } from "@/modules/catalog/catalog.service";
import { absoluteUrl, clamp, productCanonical, productPath, searchIndexingOpen } from "./seo.service";
import { publishedProductSlugs } from "./merchant-feed.public-repo";

/** Por quanto tempo o arquivo montado vale na memória do processo: limita a carga no banco (cada produto usa a leitura completa da página). */
export const FEED_TTL_MS = 60_000;
const CHUNK = 5;
const MAX_EXTRA_IMAGES = 10;

/** O que o feed lê de um produto publicado (subconjunto do que `getPublicProductPage` devolve). */
export type FeedSource = {
  slug: string; sku: string; name: string; canonicalUrl: string | null; gtin: string | null;
  shortDescription: string | null; seoDescription: string | null; descriptionHtml: string | null;
  brandName: string | null; categoryName: string | null; parentCategoryName: string | null; weightGrams: number | null; saleMode: string;
  images: { url: string; isPrimary: boolean; sortOrder: number }[];
  offers: { id: string; minQty: number; isDefault: boolean; price: { unitPriceCents: number } | null; availability: string }[];
};

export type FeedItem = {
  id: string; title: string; description: string; link: string; imageLink: string; additionalImageLinks: string[];
  availability: "in_stock" | "out_of_stock"; price: string; condition: "new";
  brand?: string; gtin?: string; identifierExists?: false; productType?: string; shippingWeight?: string;
};
export type FeedSkipReason = "quote_only" | "no_price" | "backorder" | "min_qty" | "no_image";
export type FeedSkip = { slug: string; reason: FeedSkipReason };

/** GTIN válido = 8, 12, 13 ou 14 dígitos com o dígito verificador GS1 correto. */
export function gtinIsValid(value: string) {
  if (!/^\d+$/.test(value) || ![8, 12, 13, 14].includes(value.length)) return false;
  const digits = [...value].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((n, d, i) => n + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** Centavos inteiros → "197.95 BRL" (sem ponto flutuante). */
const money = (cents: number) => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")} BRL`;

/** Foto pública: só https, com espaço/acento codificados. Qualquer outra coisa não entra. */
function feedImage(url: string) {
  try { const u = new URL(absoluteUrl(url)); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}

/** Um produto → um item do feed, ou o motivo de ficar de fora. */
export function feedItem(s: FeedSource, cfg: Pick<MerchantFeedConfig, "brandFallback">): { item: FeedItem } | { skip: FeedSkipReason } {
  if (s.saleMode === "quote") return { skip: "quote_only" };
  const offer = s.offers.find((o) => o.isDefault && o.price) ?? s.offers.find((o) => o.price);   // a mesma escolha do painel de compra da página
  if (!offer?.price) return { skip: "no_price" };
  if (offer.availability === "quote_only") return { skip: "quote_only" };
  if (offer.availability === "backorder") return { skip: "backorder" };   // o Google exige data de disponibilidade; não inventamos
  if (offer.availability !== "in_stock" && offer.availability !== "out_of_stock") return { skip: "quote_only" };
  if (offer.minQty !== 1) return { skip: "min_qty" };   // o preço da página é "a partir de N unidades": não existe preço de 1 unidade
  const sorted = [...s.images].sort((a, b) => a.sortOrder - b.sortOrder);
  const primary = sorted.find((i) => i.isPrimary) ?? sorted[0];
  const imageLink = primary ? feedImage(primary.url) : null;
  if (!imageLink) return { skip: "no_image" };
  const extra = sorted.filter((i) => i !== primary).map((i) => feedImage(i.url)).filter((u): u is string => u !== null && u !== imageLink).slice(0, MAX_EXTRA_IMAGES);

  const brandReal = isRealText(s.brandName) ? s.brandName.trim() : null;
  const brand = brandReal ?? (cfg.brandFallback === "store" ? storeDefaults.name : null);
  const gtin = s.gtin && gtinIsValid(s.gtin.trim()) ? s.gtin.trim() : null;
  const description = clamp(s.seoDescription ?? s.shortDescription ?? s.descriptionHtml, 5000)
    ?? `${brandReal ? `${s.name}, marca ${brandReal}` : s.name}. Peças para painéis de LED na ${storeDefaults.name}.`;
  const productType = s.categoryName ? (s.parentCategoryName ? `${s.parentCategoryName} > ${s.categoryName}` : s.categoryName) : null;

  return { item: {
    id: s.sku, title: clamp(s.name, 150) ?? s.sku, description, link: productCanonical({ slug: s.slug, canonicalUrl: s.canonicalUrl }) || absoluteUrl(productPath(s.slug)),
    imageLink, additionalImageLinks: extra, availability: offer.availability, price: money(offer.price.unitPriceCents), condition: "new",
    ...(brand ? { brand } : {}), ...(gtin ? { gtin } : { identifierExists: false as const }),
    ...(productType ? { productType } : {}), ...(s.weightGrams ? { shippingWeight: `${s.weightGrams} g` } : {}),
  } };
}

// ------------------------------------------------------------------ XML
/** Caracteres que o XML 1.0 não aceita (controle, exceto tab/LF/CR) saem; os cinco especiais viram entidade. */
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const esc = (v: string) => v.replace(INVALID_XML, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const tag = (name: string, value: string | undefined) => (value === undefined ? "" : `<g:${name}>${esc(value)}</g:${name}>`);

/** Monta o RSS 2.0 do Google. Os omitidos vão num comentário curto (endereço e motivo, nada interno) para facilitar o diagnóstico no Merchant Center. */
export function renderMerchantFeed(storeName: string, items: FeedItem[], skipped: FeedSkip[]) {
  const entries = items.map((i) => [
    "<item>", tag("id", i.id), tag("title", i.title), tag("description", i.description), tag("link", i.link), tag("image_link", i.imageLink),
    ...i.additionalImageLinks.map((u) => tag("additional_image_link", u)), tag("availability", i.availability), tag("price", i.price), tag("condition", i.condition),
    tag("brand", i.brand), tag("gtin", i.gtin), tag("identifier_exists", i.identifierExists === false ? "no" : undefined), tag("product_type", i.productType),
    tag("shipping_weight", i.shippingWeight), "</item>",
  ].filter(Boolean).join("\n"));
  const omitted = skipped.length ? `\n<!-- omitidos: ${skipped.map((s) => `${s.slug.replace(/[^a-z0-9-]/gi, "")} (${s.reason})`).join(", ")} -->` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${esc(storeName)}</title>
<link>${esc(absoluteUrl("/"))}</link>
<description>${esc(`Produtos da ${storeName}`)}</description>${omitted}
${entries.join("\n")}
</channel>
</rss>
`;
}

// ------------------------------------------------------------------ montagem
function sourceFromPage(p: {
  slug: string; sku: string; name: string; canonicalUrl: string | null; shortDescription: string | null; seoDescription: string | null; descriptionHtml: string | null;
  brand: { name: string } | null; category: { name: string; parent: { name: string } | null } | null; weightGrams: number | null; saleMode: string;
  images: { url: string; isPrimary: boolean; sortOrder: number }[];
  offers: { id: string; minQty: number; isDefault: boolean; price: { unitPriceCents: number } | null; availability: string }[];
}, gtin: string | null): FeedSource {
  return {
    slug: p.slug, sku: p.sku, name: p.name, canonicalUrl: p.canonicalUrl, gtin, shortDescription: p.shortDescription, seoDescription: p.seoDescription, descriptionHtml: p.descriptionHtml,
    brandName: p.brand?.name ?? null, categoryName: p.category?.name ?? null, parentCategoryName: p.category?.parent?.name ?? null, weightGrams: p.weightGrams, saleMode: p.saleMode,
    images: p.images.map((i) => ({ url: i.url, isPrimary: i.isPrimary, sortOrder: i.sortOrder })),
    offers: p.offers.map((o) => ({ id: o.id, minQty: o.minQty, isDefault: o.isDefault, price: o.price ? { unitPriceCents: o.price.unitPriceCents } : null, availability: o.availability })),
  };
}

/**
 * Lê os produtos publicados e monta os itens. QUALQUER falha de leitura derruba a montagem (a rota responde 503): um arquivo parcial
 * faria o Merchant Center despublicar produtos que continuam à venda. Produto que deixou de ser público no meio (página nula) apenas sai.
 */
export async function loadMerchantFeed(cfg: MerchantFeedConfig = merchantFeed): Promise<{ items: FeedItem[]; skipped: FeedSkip[] }> {
  const slugs = await publishedProductSlugs();
  const items: FeedItem[] = []; const skipped: FeedSkip[] = [];
  for (let i = 0; i < slugs.length && items.length < cfg.maxItems; i += CHUNK) {
    const batch = await Promise.all(slugs.slice(i, i + CHUNK).map(async (slug) => {
      const page = await getPublicProductPage(slug);
      return page ? { slug, source: sourceFromPage(page, await publicGtin(slug)) } : null;
    }));
    for (const b of batch) {
      if (!b || items.length >= cfg.maxItems) continue;
      const r = feedItem(b.source, cfg);
      if ("item" in r) items.push(r.item); else skipped.push({ slug: b.slug, reason: r.skip });
    }
  }
  return { items, skipped };
}

let cache: { at: number; xml: string } | null = null;
let pending: Promise<string> | null = null;
export function resetMerchantFeedCache() { cache = null; pending = null; }

/**
 * O arquivo pronto. Loja fechada ao Google (`SEARCH_INDEXING` ≠ on, domínio provisório ou http): arquivo vazio, sem tocar no banco (como o sitemap).
 * Aberta: vale 60 s na memória (uma montagem por vez, mesmo com várias leituras juntas); erro não é guardado.
 */
export async function getMerchantFeedXml(now = Date.now()): Promise<string> {
  if (!searchIndexingOpen()) return renderMerchantFeed(storeDefaults.name, [], []);
  if (cache && now - cache.at < FEED_TTL_MS) return cache.xml;
  if (!pending) {
    pending = loadMerchantFeed()
      .then(({ items, skipped }) => { const xml = renderMerchantFeed(storeDefaults.name, items, skipped); cache = { at: now, xml }; return xml; })
      .finally(() => { pending = null; });
  }
  return pending;
}
