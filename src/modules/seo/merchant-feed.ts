/**
 * Feed de produtos do Google Merchant Center — docs/03-funcionalidades/GOOGLE_MERCHANT_FEED.md.
 *
 * Só LÊ e só usa o que a página do produto já mostra: cada produto vem de `getPublicProductPage` (a mesma função da página: preço de
 * `publicOfferPrice`, disponibilidade de `offerAvailability`, produto publicado), e a oferta enviada é a MESMA do JSON-LD da página
 * (`offerForGoogle`: padrão com preço, senão a primeira com preço). Nada de custo, margem, estoque exato ou dado de cliente entra aqui: o item é
 * montado campo a campo (lista fechada), então um campo novo no cadastro nunca "vaza" sozinho.
 * Na dúvida o item fica FORA (encomenda, quantidade mínima ≠ 1, sem foto, só orçamento): nunca se inventa preço, prazo, GTIN ou marca.
 */
import { merchantFeed, type MerchantFeedConfig } from "@config/seo-feed";
import { isRealText, toParagraphs } from "@/lib/text";
import { storeContact } from "@/modules/settings/store-contact";
import { getPublicProductPage, publicGtin } from "@/modules/catalog/catalog.service";
import { absoluteUrl, clamp, productCanonical, productPath, searchIndexingOpen } from "./seo.service";
import { offerForGoogle } from "./google-offer";
import { publicPackageWeights, publishedProductSlugs } from "./merchant-feed.public-repo";
import { offerShippingWeightGrams } from "@/modules/shipping/offer-package";

/** Por quanto tempo o arquivo montado vale na memória do processo: limita a carga no banco (cada produto usa a leitura completa da página). */
export const FEED_TTL_MS = 60_000;
/** Se a montagem falhar, o último arquivo bom vale mais este tempo (um preço velho não fica no ar por horas); depois disso, 503. */
export const FEED_STALE_MAX_MS = 15 * 60_000;
const CHUNK = 5;
const MAX_EXTRA_IMAGES = 10;
/** Limite do Google para `brand`. */
const BRAND_MAX = 70;

/** O que o feed lê de um produto publicado (subconjunto do que `getPublicProductPage` devolve). */
export type FeedSource = {
  slug: string; sku: string; name: string; canonicalUrl: string | null; gtin: string | null;
  /** `simple` | `bundle` (kit): kit é produto de VÁRIAS peças — não recebe o `mpn` da peça avulsa (r236 M-1) */
  kind?: string;
  shortDescription: string | null; seoDescription: string | null; descriptionHtml: string | null;
  brandName: string | null; categoryName: string | null; parentCategoryName: string | null; weightGrams: number | null; saleMode: string;
  images: { url: string; isPrimary: boolean; sortOrder: number }[];
  offers: { id: string; label: string; packQty: number; minQty: number; isDefault: boolean; price: { unitPriceCents: number } | null; availability: string;
    /** R-216: peso do PACOTE preenchido no painel (null = peso da unidade × pacote) */
    packageWeightGrams?: number | null }[];
};

export type FeedItem = {
  id: string; title: string; description: string; link: string; imageLink: string; additionalImageLinks: string[];
  availability: "in_stock" | "out_of_stock"; price: string; condition: "new";
  brand?: string; gtin?: string; mpn?: string; identifierExists?: false; productType?: string; shippingWeight?: string; multipack?: number;
};
export type FeedSkipReason = "quote_only" | "no_price" | "backorder" | "min_qty" | "no_image";
export type FeedSkip = { slug: string; reason: FeedSkipReason };
/** O que o item precisa saber da loja: o nome vem do painel (`storeContact`), o mesmo da página. */
export type FeedContext = Pick<MerchantFeedConfig, "brandFallback"> & { storeName: string };

/** GTIN válido = 8, 12, 13 ou 14 dígitos com o dígito verificador GS1 correto. */
export function gtinIsValid(value: string) {
  if (!/^\d+$/.test(value) || ![8, 12, 13, 14].includes(value.length)) return false;
  const digits = [...value].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((n, d, i) => n + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * MPN (código do fabricante) dos receivers NovaStar — auditoria dos anúncios, 18/11/2026 (docs/03-funcionalidades/PAINEL_CORRECOES_PRODUTO.md §4).
 * O cadastro não tem campo "modelo": ele sai do NOME do produto, só quando a marca é NovaStar e o texto casa o padrão dos modelos da loja
 * (DH7508-S, DH7512-S, MRV208-N, MRV412: `DH` + 4 dígitos ou `MRV` + 3 dígitos, sufixo "-X" opcional). Qualquer outro caso: nada é inventado.
 */
export function novastarMpn(name: string, brand: string | null, opts: { kind?: string; packQty?: number } = {}): string | null {
  if (!brand || !/^nova\s?star$/i.test(brand.trim())) return null;
  // r236 M-1: o TIPO e o pacote do modelo decidem primeiro — kit (`bundle`) e oferta de pacote (packQty > 1) são várias peças, não a placa avulsa
  if (opts.kind === "bundle" || (opts.packQty ?? 1) > 1) return null;
  // depois, lista de PERMISSÃO pelo nome: tem de começar como a placa ("Receiver/Receiving card…", "Placa receptora…") e não pode indicar várias peças
  // (kit, pacote, combo, lote, conjunto, par, "2x", "+", "10 unidades/placas") — produto que só cita o modelo ("Cabo compatível com DH7508-S") também fica de fora
  if (!/^\s*(?:placa\s+)?(?:receiv|receptora)/i.test(name)) return null;
  if (/\b(?:kit|pacote|combo|lote|conjunto|conj|par)\b|\b\d+\s*x\b|\bx\s*\d+\b|\+|\b\d[\d.]*\s*(?:un\b|unid\w*|unidades?|p[çc]s?\b|pcs\b|pe[çc]as?|placas)/i.test(name)) return null;
  // modelo inteiro: depois do sufixo opcional não pode vir letra, número nem hífen ("DH7508-SX" não vira "DH7508")
  const m = /(?<![A-Za-z0-9])((?:DH\d{4}|MRV\d{3})(?:-[A-Za-z])?)(?![A-Za-z0-9-])/i.exec(name);
  return m ? m[1]!.toUpperCase() : null;
}

/** Centavos inteiros → "197.95 BRL" (sem ponto flutuante). */
const money = (cents: number) => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")} BRL`;

/** Foto pública: só https, com espaço/acento codificados. Qualquer outra coisa não entra. */
function feedImage(url: string) {
  try { const u = new URL(absoluteUrl(url)); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}

/** Texto puro da descrição: tira HTML e decodifica entidades (`&amp;` vira `&` uma vez; o XML escapa depois). Vazio ou placeholder = nada. */
const plainText = (v: string | null) => toParagraphs(v).join(" ").replace(/\s+/g, " ").trim() || null;

/** Um produto → um item do feed, ou o motivo de ficar de fora. */
export function feedItem(s: FeedSource, ctx: FeedContext): { item: FeedItem } | { skip: FeedSkipReason } {
  if (s.saleMode === "quote") return { skip: "quote_only" };
  const offer = offerForGoogle(s.offers);   // a MESMA oferta que o JSON-LD da página declara ao Google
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

  const pack = offer.packQty > 1;   // o preço é o do PACOTE: o título diz qual, o Google recebe `multipack` e o peso do pacote inteiro
  const brandReal = isRealText(s.brandName) ? s.brandName.trim() : null;
  // o nome da loja só serve de marca se for texto real (não placeholder) e couber no limite do Google (70 caracteres)
  const storeBrand = ctx.brandFallback === "store" && isRealText(ctx.storeName) ? clamp(ctx.storeName, BRAND_MAX) : null;
  const brand = brandReal ?? storeBrand;
  const mpn = novastarMpn(s.name, brandReal, { kind: s.kind, packQty: offer.packQty });
  const gtin = !pack && s.gtin && gtinIsValid(s.gtin.trim()) ? s.gtin.trim() : null;   // o GTIN do cadastro é da unidade: não vale para o pacote
  const description = clamp(plainText(s.seoDescription) ?? plainText(s.shortDescription) ?? plainText(s.descriptionHtml), 5000)
    ?? `${brandReal ? `${s.name}, marca ${brandReal}` : s.name}. Peças para painéis de LED na ${ctx.storeName}.`;
  const productType = s.categoryName ? (s.parentCategoryName ? `${s.parentCategoryName} > ${s.categoryName}` : s.categoryName) : null;
  // link: o canônico do produto, mas só se apontar para a página DELE (um canonical do painel apontando para outro produto levaria o item a outro preço)
  const own = absoluteUrl(productPath(s.slug));
  const canonical = productCanonical({ slug: s.slug, canonicalUrl: s.canonicalUrl });
  const link = (() => { try { return new URL(canonical).pathname === productPath(s.slug) ? canonical : own; } catch { return own; } })();
  // R-216: o peso do frete é o do pacote preenchido no painel; senão, unidade × pacote (`offerShippingWeightGrams`, a regra de `offerPackage`)
  const shippingGrams = offerShippingWeightGrams({ packQty: offer.packQty, packageWeightGrams: offer.packageWeightGrams ?? null }, s.weightGrams);

  return { item: {
    id: pack ? `${s.sku}-${offer.packQty}` : s.sku,
    title: clamp(pack ? `${s.name} — ${offer.label}` : s.name, 150) ?? s.sku,
    description, link, imageLink, additionalImageLinks: extra, availability: offer.availability, price: money(offer.price.unitPriceCents), condition: "new",
    ...(brand ? { brand } : {}), ...(gtin ? { gtin } : {}), ...(mpn ? { mpn } : {}),
    // marca + GTIN ou marca + MPN já são identificadores; sem nenhum dos dois, o Google recebe `identifier_exists = no`
    ...(gtin || mpn ? {} : { identifierExists: false as const }),
    ...(productType ? { productType } : {}), ...(shippingGrams ? { shippingWeight: `${shippingGrams} g` } : {}),
    ...(pack ? { multipack: offer.packQty } : {}),
  } };
}

// ------------------------------------------------------------------ XML
/** Caracteres que o XML 1.0 não aceita (controle, exceto tab/LF/CR) saem; os cinco especiais viram entidade. */
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const esc = (v: string) => v.replace(INVALID_XML, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const tag = (name: string, value: string | undefined) => (value === undefined ? "" : `<g:${name}>${esc(value)}</g:${name}>`);
/** Dentro de comentário XML `--` é proibido (o painel aceita slug com hífens seguidos): só letras, números e hífen simples. */
const commentSafe = (v: string) => v.replace(/[^a-z0-9-]/gi, "").replace(/-{2,}/g, "-").replace(/^-|-$/g, "");

/** Monta o RSS 2.0 do Google. Os omitidos vão num comentário curto (endereço e motivo, nada interno) para facilitar o diagnóstico no Merchant Center. */
export function renderMerchantFeed(storeName: string, items: FeedItem[], skipped: FeedSkip[]) {
  const entries = items.map((i) => [
    "<item>", tag("id", i.id), tag("title", i.title), tag("description", i.description), tag("link", i.link), tag("image_link", i.imageLink),
    ...i.additionalImageLinks.map((u) => tag("additional_image_link", u)), tag("availability", i.availability), tag("price", i.price), tag("condition", i.condition),
    tag("brand", i.brand), tag("gtin", i.gtin), tag("mpn", i.mpn), tag("identifier_exists", i.identifierExists === false ? "no" : undefined), tag("multipack", i.multipack === undefined ? undefined : String(i.multipack)),
    tag("product_type", i.productType), tag("shipping_weight", i.shippingWeight), "</item>",
  ].filter(Boolean).join("\n"));
  const omitted = skipped.length ? `\n<!-- omitidos: ${skipped.map((s) => `${commentSafe(s.slug)} (${s.reason})`).join(", ")} -->` : "";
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
  kind: string; slug: string; sku: string; name: string; canonicalUrl: string | null; shortDescription: string | null; seoDescription: string | null; descriptionHtml: string | null;
  brand: { name: string } | null; category: { name: string; parent: { name: string } | null } | null; weightGrams: number | null; saleMode: string;
  images: { url: string; isPrimary: boolean; sortOrder: number }[];
  offers: { id: string; label: string; packQty: number; minQty: number; isDefault: boolean; price: { unitPriceCents: number } | null; availability: string }[];
}, gtin: string | null, packageWeights: ReadonlyMap<string, number | null> = new Map()): FeedSource {
  return {
    kind: p.kind, slug: p.slug, sku: p.sku, name: p.name, canonicalUrl: p.canonicalUrl, gtin, shortDescription: p.shortDescription, seoDescription: p.seoDescription, descriptionHtml: p.descriptionHtml,
    brandName: p.brand?.name ?? null, categoryName: p.category?.name ?? null, parentCategoryName: p.category?.parent?.name ?? null, weightGrams: p.weightGrams, saleMode: p.saleMode,
    images: p.images.map((i) => ({ url: i.url, isPrimary: i.isPrimary, sortOrder: i.sortOrder })),
    offers: p.offers.map((o) => ({ id: o.id, label: o.label, packQty: o.packQty, minQty: o.minQty, isDefault: o.isDefault, price: o.price ? { unitPriceCents: o.price.unitPriceCents } : null, availability: o.availability,
      packageWeightGrams: packageWeights.get(o.id) ?? null })),
  };
}

/**
 * Lê os produtos publicados e monta os itens. QUALQUER falha de leitura derruba a montagem (a rota responde 503): um arquivo parcial
 * faria o Merchant Center despublicar produtos que continuam à venda. Produto que deixou de ser público no meio (página nula) apenas sai.
 */
export async function loadMerchantFeed(cfg: MerchantFeedConfig = merchantFeed): Promise<{ items: FeedItem[]; skipped: FeedSkip[]; storeName: string }> {
  const [slugs, { name: storeName }] = await Promise.all([publishedProductSlugs(), storeContact()]);
  const ctx: FeedContext = { brandFallback: cfg.brandFallback, storeName };
  const items: FeedItem[] = []; const skipped: FeedSkip[] = [];
  for (let i = 0; i < slugs.length && items.length < cfg.maxItems; i += CHUNK) {
    const batch = await Promise.all(slugs.slice(i, i + CHUNK).map(async (slug) => {
      const page = await getPublicProductPage(slug);
      return page ? { slug, source: sourceFromPage(page, await publicGtin(slug), await publicPackageWeights(slug)) } : null;
    }));
    for (const b of batch) {
      if (!b || items.length >= cfg.maxItems) continue;
      const r = feedItem(b.source, ctx);
      if ("item" in r) items.push(r.item); else skipped.push({ slug: b.slug, reason: r.skip });
    }
  }
  return { items, skipped, storeName };
}

let cache: { at: number; xml: string } | null = null;
let lastGood: { at: number; xml: string } | null = null;
let pending: Promise<string> | null = null;
export function resetMerchantFeedCache() { cache = null; lastGood = null; pending = null; }

/**
 * O arquivo pronto. Loja fechada ao Google (`SEARCH_INDEXING` ≠ on, domínio provisório ou http): arquivo vazio, sem tocar no banco (como o sitemap).
 * Aberta: vale 60 s na memória (uma montagem por vez, mesmo com várias leituras juntas). Montagem com erro: serve o último arquivo bom se tiver
 * até 15 min (`FEED_STALE_MAX_MS`); sem ele (ou mais velho), o erro sobe e a rota responde 503 — nunca arquivo vazio ou parcial.
 */
export async function getMerchantFeedXml(now = Date.now()): Promise<string> {
  if (!searchIndexingOpen()) return renderMerchantFeed((await storeContact()).name, [], []);
  if (cache && now - cache.at < FEED_TTL_MS) return cache.xml;
  if (!pending) {
    pending = loadMerchantFeed()
      .then(({ items, skipped, storeName }) => { const xml = renderMerchantFeed(storeName, items, skipped); cache = { at: now, xml }; lastGood = { at: now, xml }; return xml; })
      .catch((e: unknown) => {
        if (lastGood && now - lastGood.at < FEED_STALE_MAX_MS) { console.error("[merchant-feed] montagem falhou; servindo o último arquivo bom", e instanceof Error ? e.message : e); return lastGood.xml; }
        throw e;
      })
      .finally(() => { pending = null; });
  }
  return pending;
}
