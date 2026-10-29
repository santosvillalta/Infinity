import { db } from "@/lib/db";
import { getStock } from "@/modules/inventory/inventory.service";
import { productAvailability, type ProductAvailability } from "@/modules/catalog/offer-availability";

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
export type PublicAvailability = ProductAvailability;
/**
 * Fonte única do cartão (vitrine, catálogo, busca, relacionados) e do selo da página: o estoque de `getStock` — o mesmo do
 * carrinho e da reserva; kit montado pelas peças conta pelas peças — e a regra de `productAvailability` (Arquiteto 13: antes lia o
 * cache de estoque do próprio produto, sempre 0 no kit, e mostrava "Indisponível" com estoque).
 */
export async function publicAvailability(productId: string): Promise<PublicAvailability> {
  const p = await db.product.findFirst({ where: { id: productId, ...publicWhere }, select: { saleMode: true, allowBackorder: true, stockMin: true,
    offers: { where: { isActive: true }, select: { packQty: true, minQty: true } } } });
  if (!p || p.saleMode === "quote") return "quote_only";
  const { available } = await getStock(productId);
  return productAvailability({ availableBaseUnits: available, saleMode: p.saleMode, allowBackorder: p.allowBackorder, stockMin: p.stockMin, offers: p.offers });
}
