import { db } from "@/lib/db";

/**
 * Acesso PÚBLICO (loja). `select` explícito — NUNCA adicionar aqui: custos, margem, estoque exato,
 * dados de canal/anúncio, aliases, notas internas, needs_review. Só produtos `active` e não excluídos.
 * O teste `tests/db/products.test.ts` fixa o conjunto de chaves permitidas.
 */
export const PUBLIC_PRODUCT_SELECT = {
  id: true, sku: true, name: true, slug: true, kind: true, shortDescription: true, descriptionHtml: true, technicalHtml: true,
  baseUnit: true, saleMode: true, weightGrams: true, heightMm: true, widthMm: true, lengthMm: true, origin: true,
  leadTimeDays: true, warrantyText: true, returnPolicyText: true, isFeatured: true,
  seoTitle: true, seoDescription: true, seoKeywords: true, canonicalUrl: true, updatedAt: true,
  category: { select: { id: true, name: true, slug: true, parent: { select: { id: true, name: true, slug: true } } } },
  brand: { select: { id: true, name: true, slug: true } },
  images: { select: { url: true, alt: true, isPrimary: true, sortOrder: true }, orderBy: { sortOrder: "asc" as const } },
  offers: { where: { isActive: true }, select: { id: true, label: true, packQty: true, minQty: true, qtyStep: true, isDefault: true }, orderBy: { sortOrder: "asc" as const } },
  attributes: { select: { valueText: true, valueNumber: true, attribute: { select: { name: true, slug: true, unit: true, type: true } } } },
} as const;

export const PUBLIC_PRODUCT_KEYS = Object.keys(PUBLIC_PRODUCT_SELECT).sort();
/** Colunas que jamais podem aparecer em uma resposta pública (regra 2 / item 19). */
export const FORBIDDEN_PUBLIC_KEYS = ["costs", "unitCostCents", "stockOnHandCached", "stockReservedCached", "stockMin", "aliases", "listings", "channelPrices", "needsReview", "dataCompleteness", "deletedAt", "status"] as const;

/** Regra de publicação: única — a loja, o sitemap (`seo.public-repo`) e a busca usam esta. */
export const publicWhere = { status: "active" as const, deletedAt: null };

export async function findPublicProductBySlug(slug: string) {
  return db.product.findFirst({ where: { slug, ...publicWhere }, select: PUBLIC_PRODUCT_SELECT });
}

/**
 * Referência mínima de um produto PUBLICADO para ligar uma conversa do Atendimento ("Tire sua dúvida sobre este produto").
 * Só id (uso interno do serviço, nunca vai ao navegador), nome e código — nada de preço, estoque ou custo.
 */
export async function findPublicProductRef(slug: string) {
  return db.product.findFirst({ where: { slug, ...publicWhere }, select: { id: true, name: true, sku: true, slug: true } });
}

export async function listPublicProducts(opts: { categoryId?: string; take?: number; skip?: number; featured?: boolean } = {}) {
  return db.product.findMany({
    where: { ...publicWhere, ...(opts.categoryId ? { categoryId: opts.categoryId } : {}), ...(opts.featured ? { isFeatured: true } : {}) },
    select: PUBLIC_PRODUCT_SELECT, orderBy: [{ isFeatured: "desc" }, { updatedAt: "desc" }], take: opts.take ?? 24, skip: opts.skip ?? 0,
  });
}

/** Disponibilidade pública em FAIXA — nunca o número exato (regra 2). */
export type PublicAvailability = "in_stock" | "low_stock" | "out_of_stock" | "backorder" | "quote_only";
export async function publicAvailability(productId: string): Promise<PublicAvailability> {
  const p = await db.product.findFirst({ where: { id: productId, ...publicWhere }, select: { saleMode: true, allowBackorder: true, stockOnHandCached: true, stockReservedCached: true, stockMin: true } });
  if (!p || p.saleMode === "quote") return "quote_only";
  const available = p.stockOnHandCached - p.stockReservedCached;
  if (available <= 0) return p.allowBackorder ? "backorder" : "out_of_stock";
  return available <= Math.max(p.stockMin, 3) ? "low_stock" : "in_stock";
}
