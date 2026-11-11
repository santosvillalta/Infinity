import { db } from "@/lib/db";
import { getStockMany, sellCeiling, sellsBeyondStock } from "@/modules/inventory/inventory.service";
import { productAvailability, smallestPurchase, type ProductAvailability } from "@/modules/catalog/offer-availability";
import { OFFER_ORDER } from "./offer-order";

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
  offers: { where: { isActive: true }, select: { id: true, label: true, packQty: true, minQty: true, qtyStep: true, isDefault: true }, orderBy: OFFER_ORDER },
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
  return (await publicAvailabilityMany([productId])).get(productId) ?? "quote_only";
}

/**
 * `publicAvailability` de uma LISTA (cartões da vitrine, do catálogo e da busca) com um número FIXO de consultas (~8, cada relação do Prisma é uma consulta),
 * em vez de ~4 por cartão
 * (M-2 da revisão do #159). Mesma regra; fora da loja ou inexistente → "quote_only". Estoque mínimo e "aceita encomenda" são
 * internos: lidos aqui e nunca devolvidos. R-188: "aceita encomenda" é o teto do checkout (`sellCeiling`: kit pelas peças → a regra da
 * peça), com +1 consulta (a marca das peças) para a lista inteira.
 */
export async function publicAvailabilityMany(productIds: string[]): Promise<Map<string, PublicAvailability>> {
  const out = new Map<string, PublicAvailability>(productIds.map((id) => [id, "quote_only"]));
  if (productIds.length === 0) return out;
  const rows = await db.product.findMany({ where: { id: { in: productIds }, ...publicWhere }, select: { id: true, saleMode: true, allowBackorder: true, stockMin: true,
    offers: { where: { isActive: true }, select: { packQty: true, minQty: true } } } });
  const stock = await getStockMany(rows.filter((p) => p.saleMode !== "quote").map((p) => p.id));
  const partIds = [...new Set([...stock.values()].flatMap((s) => (s.components ?? []).map((c) => c.productId)))];
  const partBackorder = new Map(partIds.length ? (await db.product.findMany({ where: { id: { in: partIds } }, select: { id: true, allowBackorder: true } })).map((x) => [x.id, x.allowBackorder]) : []);
  for (const p of rows) {
    const s = stock.get(p.id); if (!s) continue;
    const ceiling = sellCeiling(s, p.allowBackorder, (id) => partBackorder.get(id) ?? false);
    out.set(p.id, productAvailability({ availableBaseUnits: s.available, saleMode: p.saleMode, allowBackorder: sellsBeyondStock({ available: s.available, ceiling }, smallestPurchase(p.offers)), stockMin: p.stockMin, offers: p.offers }));
  }
  return out;
}
