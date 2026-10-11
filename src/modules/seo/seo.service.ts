/**
 * SEO — Etapa 19.
 * Só lê dados públicos (catálogo público e o contato da loja em `settings/store-contact`): nada de custo, margem, estoque
 * numérico, taxas ou dados de cliente entra em title, description, Open Graph ou JSON-LD.
 * Campo ausente é OMITIDO — nunca preenchido com valor inventado.
 */
import { env } from "@config/env";
import { getSetting } from "@/modules/settings/settings.service";
import { storeContact } from "@/modules/settings/store-contact";
import type { Metadata } from "next";

/** Rotas privadas/transacionais: nunca indexadas, nunca no sitemap. */
export const PRIVATE_PATHS = ["/admin", "/api", "/carrinho", "/checkout", "/pedido", "/meus-pedidos", "/buscar", "/orcamento"] as const;

/** Domínio ainda é placeholder? (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md A6) Sem domínio real não emitimos canonical absoluto errado. */
export function siteUrl() {
  const raw = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  return { base: raw, isPlaceholder: /localhost|127\.0\.0\.1/.test(raw) };
}

export function absoluteUrl(path: string) {
  const { base } = siteUrl();
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export const productPath = (slug: string) => `/p/${slug}`;
export const categoryPath = (slug: string) => `/c/${slug}`;

/** Título curto e honesto: usa o que existe no catálogo, sem adjetivo inventado. */
function clamp(text: string | null | undefined, max: number) {
  const t = (text ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

export type PublicProductForSeo = {
  name: string; slug: string; sku: string; seoTitle: string | null; seoDescription: string | null; seoKeywords: string | null;
  canonicalUrl: string | null; shortDescription: string | null; descriptionHtml: string | null; updatedAt: Date;
  brand: { name: string } | null;
  category: { name: string; slug: string; parent: { name: string; slug: string } | null } | null;
  images: { url: string; alt: string | null; isPrimary: boolean }[];
  offers: { id: string; label: string; packQty: number; minQty: number }[];
};

/** Metadata da página de produto. Description sai do catálogo; se não houver, o campo é omitido. */
export async function productMetadata(p: PublicProductForSeo, price: { unitPriceCents: number } | null): Promise<Metadata> {
  const { name: storeName } = await storeContact();
  const title = p.seoTitle ?? p.name;
  const description = clamp(p.seoDescription ?? p.shortDescription ?? p.descriptionHtml, 160);
  const canonical = p.canonicalUrl ?? absoluteUrl(productPath(p.slug));
  const image = p.images.find((i) => i.isPrimary) ?? p.images[0] ?? null;
  const images = image ? [{ url: absoluteUrl(image.url), alt: image.alt ?? p.name }] : undefined;
  return {
    title,
    ...(description ? { description } : {}),
    ...(p.seoKeywords ? { keywords: p.seoKeywords } : {}),
    alternates: { canonical },
    openGraph: { type: "website", url: canonical, title, siteName: storeName, locale: "pt_BR", ...(description ? { description } : {}), ...(images ? { images } : {}) },
    twitter: { card: images ? "summary_large_image" : "summary", title, ...(description ? { description } : {}), ...(images ? { images: images.map((i) => i.url) } : {}) },
    robots: { index: true, follow: true },
    other: price ? {} : {},
  };
}

export async function categoryMetadata(c: { name: string; slug: string; description: string | null; seoTitle: string | null; seoDescription: string | null }): Promise<Metadata> {
  const { name: storeName } = await storeContact();
  const title = c.seoTitle ?? c.name;
  const description = clamp(c.seoDescription ?? c.description, 160);
  const canonical = absoluteUrl(categoryPath(c.slug));
  return {
    title, ...(description ? { description } : {}),
    alternates: { canonical },
    openGraph: { type: "website", url: canonical, title, siteName: storeName, locale: "pt_BR", ...(description ? { description } : {}) },
    twitter: { card: "summary", title, ...(description ? { description } : {}) },
    robots: { index: true, follow: true },
  };
}

/** Páginas com filtro/paginação: canônica aponta para a versão limpa e as variações não são indexadas. */
export function filteredListingMetadata(basePath: string, hasFilters: boolean): Metadata {
  return { alternates: { canonical: absoluteUrl(basePath) }, robots: hasFilters ? { index: false, follow: true } : { index: true, follow: true } };
}

// ------------------------------------------------------------------ JSON-LD
type Json = Record<string, unknown>;
/** Remove chaves nulas/vazias: campo sem dado simplesmente não aparece no schema. */
function compact(obj: Json): Json {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0) && v !== ""));
}

export type OfferSeo = { priceCents: number; availability: "in_stock" | "low_stock" | "out_of_stock" | "backorder" | "quote_only" };

const AVAILABILITY: Record<OfferSeo["availability"], string | null> = {
  in_stock: "https://schema.org/InStock",
  low_stock: "https://schema.org/LimitedAvailability",
  out_of_stock: "https://schema.org/OutOfStock",
  backorder: "https://schema.org/BackOrder",
  quote_only: null, // sem preço público: não declaramos disponibilidade
};

/**
 * Schema Product. `offers` só existe quando há preço público real; disponibilidade em faixa,
 * nunca quantidade. Sem avaliações (não temos), sem GTIN inventado, sem marca inventada.
 */
export function productJsonLd(p: PublicProductForSeo, offer: OfferSeo | null, gtin: string | null): Json {
  const image = p.images.map((i) => absoluteUrl(i.url));
  const url = p.canonicalUrl ?? absoluteUrl(productPath(p.slug));
  const availability = offer ? AVAILABILITY[offer.availability] : null;
  return compact({
    "@context": "https://schema.org", "@type": "Product",
    name: p.name, sku: p.sku,
    ...(gtin ? { gtin } : {}),
    description: clamp(p.seoDescription ?? p.shortDescription ?? p.descriptionHtml, 300),
    image, url,
    ...(p.brand ? { brand: { "@type": "Brand", name: p.brand.name } } : {}),
    ...(p.category ? { category: p.category.name } : {}),
    ...(offer && offer.availability !== "quote_only"
      ? { offers: compact({ "@type": "Offer", url, priceCurrency: "BRL", price: (offer.priceCents / 100).toFixed(2), ...(availability ? { availability } : {}), itemCondition: "https://schema.org/NewCondition" }) }
      : {}),
  });
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]): Json {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: items.map((i, n) => ({ "@type": "ListItem", position: n + 1, name: i.name, item: absoluteUrl(i.path) })) };
}

/** Organization/WebSite: só com os dados que existem em settings (razão social, CNPJ, contato). */
export async function organizationJsonLd(): Promise<Json> {
  const contact = await storeContact();
  const [legalName, cnpj, address] = await Promise.all([
    getSetting<string>("store.legal_name", ""), getSetting<string>("store.cnpj", ""), getSetting<string>("store.address", ""),
  ]);
  const real = (v: string) => (v && !v.startsWith("[CONFIGURAR") ? v : null);
  return compact({
    "@context": "https://schema.org", "@type": "Organization",
    name: contact.name, url: absoluteUrl("/"),
    ...(real(legalName) ? { legalName: real(legalName) } : {}),
    ...(real(cnpj) ? { taxID: real(cnpj) } : {}),
    ...(real(address) ? { address: real(address) } : {}),
    ...(contact.email ? { email: contact.email } : {}),
    ...(contact.whatsappDigits ? { telephone: `+${contact.whatsappDigits}` } : {}),
  });
}

export function websiteJsonLd(storeName: string): Json {
  return compact({ "@context": "https://schema.org", "@type": "WebSite", name: storeName, url: absoluteUrl("/"), inLanguage: "pt-BR" });
}

// ------------------------------------------------------------------ sitemap
export type SitemapEntry = { url: string; lastModified?: Date; changeFrequency?: "daily" | "weekly" | "monthly"; priority?: number };

/** Somente conteúdo público e indexável: home, catálogo, categorias ativas com produto, produtos ativos e institucionais. */
export async function buildSitemap(): Promise<SitemapEntry[]> {
  const { db } = await import("@/lib/db");
  const [products, categories] = await Promise.all([
    db.product.findMany({ where: { status: "active", deletedAt: null }, select: { slug: true, updatedAt: true }, orderBy: { updatedAt: "desc" } }),
    db.category.findMany({ where: { isActive: true, deletedAt: null, products: { some: { status: "active", deletedAt: null } } }, select: { slug: true } }),
  ]);
  const institucional = ["sobre", "contato", "privacidade", "trocas", "envio", "garantia", "termos"];
  return [
    { url: absoluteUrl("/"), changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl("/c"), changeFrequency: "daily", priority: 0.8 },
    { url: absoluteUrl("/manutencao"), changeFrequency: "monthly", priority: 0.7 },   // 24A.4 — página pública de manutenção
    ...categories.map((c) => ({ url: absoluteUrl(categoryPath(c.slug)), changeFrequency: "weekly" as const, priority: 0.7 })),
    ...products.map((p) => ({ url: absoluteUrl(productPath(p.slug)), lastModified: p.updatedAt, changeFrequency: "weekly" as const, priority: 0.9 })),
    ...institucional.map((s) => ({ url: absoluteUrl(`/institucional/${s}`), changeFrequency: "monthly" as const, priority: 0.3 })),
  ];
}

/** Regras do robots.txt. Sem domínio real configurado, bloqueamos tudo para não indexar um preview. */
export function buildRobots() {
  const { isPlaceholder } = siteUrl();
  if (isPlaceholder) return { rules: [{ userAgent: "*", disallow: "/" }], sitemap: undefined, host: undefined };
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: [...PRIVATE_PATHS.map((p) => `${p}/`), ...PRIVATE_PATHS, "/*?*"] }],
    sitemap: absoluteUrl("/sitemap.xml"),
    host: absoluteUrl("/"),
  };
}
