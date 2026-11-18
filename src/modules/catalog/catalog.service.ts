/**
 * CATÁLOGO PÚBLICO — único ponto que a loja usa para ler produtos.
 * Regras: só `active`; select explícito (products.public-repo); preço SEMPRE resolvido no servidor;
 * disponibilidade em faixa (nunca o número); nada de custo/margem/canal/alias/estoque exato.
 * Nada aqui lê planilha nem consulta outro canal.
 */
import { db, Prisma } from "@/lib/db";
import { findPublicProductBySlug, listPublicProducts, publicAvailabilityMany, PUBLIC_PRODUCT_SELECT, type PublicAvailability } from "@/modules/products/products.public-repo";
import { publicOfferPrice, publicOfferPriceMany, type PublicOfferPrice } from "@/modules/pricing/pricing.service";
import { getSetting } from "@/modules/settings/settings.service";
import { realOrNull, toParagraphs } from "@/lib/text";
import { baseUnitLabels, publicAvailabilityLabels } from "@config/labels";
import { productPage } from "@config/storefront";
import type { CatalogSort } from "./catalog.query";
import { maxOrderableQuantity, offerAvailability, offerPurchasable, productAvailability, publicStockView, smallestPurchase, type OfferAvailability } from "./offer-availability";
import { getStockDisplayThreshold } from "@/modules/store-settings/store-settings.service";
import { getSellableStock, sellsBeyondStock } from "@/modules/inventory/inventory.service";
import { publicCategoryWhere } from "./public-where";
import { searchProducts, type SearchOutcome } from "@/modules/search/search.service";
import { cachedSortKeys } from "./sort-cache";
import { DEFAULT_WARRANTY_TEXT } from "@config/warranty";

export type PublicOffer = {
  id: string; label: string; packQty: number; minQty: number; qtyStep: number; isDefault: boolean;
  /** null = sem preço no site → não comprável (item 4 do briefing) */
  price: { unitPriceCents: number; regularPriceCents: number; onSale: boolean } | null;
  /** estado derivado no servidor do estoque do PRODUTO (unidade base) × pack × mínimo — nunca o número */
  availability: OfferAvailability;
  purchasable: boolean;
  /** Maior quantidade (em ofertas) que o servidor aceita hoje — mesma conta do carrinho, com reservas descontadas e kit pelas peças.
   *  null = sem teto (encomenda). Único número de estoque público (pedido do dono, 30/10): limita o seletor e mostra "N disponíveis". */
  maxQuantity: number | null;
  /** Estoque ACIMA do teto de exibição (`store.stock_display_threshold`): a loja mostra só "Em estoque" e o número real NÃO sai do servidor (`maxQuantity` fica null). */
  plentyInStock: boolean;
};
export type PublicCard = {
  id: string; sku: string; name: string; slug: string; imageUrl: string | null; imageAlt: string | null;
  categoryName: string | null; brandName: string | null;
  /** menor preço entre as ofertas compráveis; null quando nenhuma tem preço */
  fromPriceCents: number | null; fromRegularCents: number | null; onSale: boolean;
  availability: PublicAvailability; purchasable: boolean; quoteOnly: boolean;
};

type CardRow = Awaited<ReturnType<typeof listPublicProducts>>[number];
/** Cartões de uma lista: a disponibilidade (M-2 da revisão do #159) e o preço (Arq. 13-c, "vitrine mais rápida") de TODOS vêm de uma vez. */
async function toCards(rows: CardRow[]): Promise<PublicCard[]> {
  const [availabilityOf, priceOf] = await Promise.all([publicAvailabilityMany(rows.map((p) => p.id)), publicOfferPriceMany(rows.flatMap((p) => p.offers.map((o) => o.id)))]);
  return rows.map((p) => toCard(p, availabilityOf.get(p.id) ?? "quote_only", p.offers.map((o) => priceOf.get(o.id) ?? null)));
}

/** Preço "a partir de" e "comprável" do cartão — UMA regra, usada pelo cartão e pela ordenação/filtro por preço (R-186). */
function cardPricing(saleMode: CardRow["saleMode"], availability: PublicAvailability, prices: (PublicOfferPrice | null)[]) {
  const priced = prices.filter((x): x is PublicOfferPrice => x !== null);
  const best = priced.length ? priced.reduce((a, b) => (b.unitPriceCents < a.unitPriceCents ? b : a)) : null;
  return {
    fromPriceCents: best?.unitPriceCents ?? null, fromRegularCents: best?.regularPriceCents ?? null, onSale: best?.onSale ?? false,
    availability, quoteOnly: saleMode === "quote" || availability === "quote_only",
    purchasable: best !== null && saleMode !== "quote" && (availability === "in_stock" || availability === "low_stock" || availability === "backorder"),
  };
}

function toCard(p: CardRow, availability: PublicAvailability, prices: (PublicOfferPrice | null)[]): PublicCard {
  const img = p.images.find((i) => i.isPrimary) ?? p.images[0] ?? null;
  return {
    id: p.id, sku: p.sku, name: p.name, slug: p.slug, imageUrl: img?.url ?? null, imageAlt: img?.alt ?? null,
    // marca provisória ([CONFIRMAR_MARCA_*]) não é marca: o cartão esconde, como a página do produto
    categoryName: p.category?.name ?? null, brandName: realOrNull(p.brand?.name),
    ...cardPricing(p.saleMode, availability, prices),
  };
}

/**
 * R-186 (docs/03-funcionalidades/R-186_R-187_VITRINE_ESTOQUE_PAGINADOS.md): o que a ordenação e os filtros por preço/"só disponíveis"
 * precisam de CADA produto do recorte — só id, modo de venda e ofertas ativas (sem textos, fotos, atributos, categoria e marca, que só os
 * da página leem). Preço e disponibilidade em lote, pela MESMA regra do cartão (`cardPricing`). Na ordem do banco (`orderBy`).
 */
async function priceSortKeys(where: Prisma.ProductWhereInput, orderBy: Prisma.ProductOrderByWithRelationInput[]) {
  const rows = await db.product.findMany({ where, orderBy, select: { id: true, saleMode: true, offers: PUBLIC_PRODUCT_SELECT.offers } });
  const [availabilityOf, priceOf] = await Promise.all([publicAvailabilityMany(rows.map((p) => p.id)), publicOfferPriceMany(rows.flatMap((p) => p.offers.map((o) => o.id)))]);
  return rows.map((p) => ({ id: p.id, ...cardPricing(p.saleMode, availabilityOf.get(p.id) ?? "quote_only", p.offers.map((o) => priceOf.get(o.id) ?? null)) }));
}

export type CatalogFilter = {
  categorySlug?: string; brandSlug?: string; q?: string; minCents?: number; maxCents?: number; onlyAvailable?: boolean;
  sort?: CatalogSort; page?: number; pageSize?: number;
  /** slug do atributo filtrável → valor (texto, sem diferenciar maiúsculas, ou número). Só produtos que têm o valor. */
  attributes?: Record<string, string>;
};

/** Busca (24B.2.5): `modules/search` — normalização, vocabulário, ranking explicável. Aliases resolvem internamente e
 *  NUNCA são devolvidos (item 9); motivos do ranking também não saem daqui. */
async function searchIds(q: string, limit: number) {
  return searchProducts(q, { limit });
}
/** Metadados públicos da busca para a tela (sem motivos internos, sem aliases). */
export type PublicSearchMeta = { didYouMean: string | null; relatedCategories: { name: string; slug: string }[]; problemLike: boolean; offerByProduct: Record<string, string>;
  /** para analytics (recibo): consulta normalizada, motor e tempo */
  normalized: string; engine: string; ms: number };
const publicMeta = (o: SearchOutcome): PublicSearchMeta => ({ didYouMean: o.didYouMean, relatedCategories: o.relatedCategories, problemLike: o.query.problemLike,
  offerByProduct: o.offerByProduct, normalized: o.query.normalized, engine: o.engine, ms: o.ms });

const PUBLIC_WHERE = { status: "active" as const, deletedAt: null };
const categoryWhere = (slug?: string): Prisma.ProductWhereInput => slug ? { category: { OR: [{ slug }, { parent: { slug } }] } } : {};
/** Um filtro por atributo: o produto precisa ter o valor (texto sem diferenciar maiúsculas, ou o número). */
function attributeWhere(attrs: Record<string, string> = {}): Prisma.ProductWhereInput[] {
  return Object.entries(attrs).map(([slug, value]) => {
    const n = Number(value.replace(",", "."));
    return { attributes: { some: { attribute: { slug, isFilterable: true }, OR: [{ valueText: { equals: value, mode: "insensitive" as const } }, ...(Number.isFinite(n) ? [{ valueNumber: n }] : [])] } } };
  });
}
function listingWhere(f: CatalogFilter, rankedIds: string[] | null): Prisma.ProductWhereInput {
  const attrs = attributeWhere(f.attributes);
  return { ...PUBLIC_WHERE, ...categoryWhere(f.categorySlug), ...(f.brandSlug ? { brand: { slug: f.brandSlug } } : {}),
    ...(rankedIds ? { id: { in: rankedIds } } : {}), ...(attrs.length ? { AND: attrs } : {}) };
}

/** Página pedida → inteiro ≥ 1 (B-5 da revisão do #192: `Math.max(1, NaN)` dava NaN quando o serviço era chamado direto). */
const safePage = (p: number | undefined) => (p != null && Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1);

/** Lista uma página. Sem dependência de preço (ordenação/filtro por preço, "só disponíveis"), pagina NO BANCO e
 *  resolve preço só dos itens da página; com dependência, resolve todos (o preço só existe no servidor, por oferta). */
async function runBrowse(f: CatalogFilter, rankedIds: string[] | null) {
  const page = safePage(f.page); const pageSize = Math.min(48, f.pageSize ?? 24);
  const where = listingWhere(f, rankedIds);
  const sort: CatalogSort = f.sort === "relevance" && !rankedIds ? "featured" : f.sort ?? (rankedIds ? "relevance" : "featured");
  const orderBy: Prisma.ProductOrderByWithRelationInput[] = sort === "name" ? [{ name: "asc" }, { id: "asc" }]
    : sort === "newest" ? [{ createdAt: "desc" }, { id: "asc" }] : [{ isFeatured: "desc" }, { updatedAt: "desc" }, { id: "asc" }];
  const byRank = rankedIds !== null && sort === "relevance";
  const rankOf = (ids: string[]) => { const m = new Map(ids.map((id, i) => [id, i])); return (id: string) => m.get(id) ?? Number.MAX_SAFE_INTEGER; };
  const needsAllPrices = sort === "price_asc" || sort === "price_desc" || f.minCents != null || f.maxCents != null || f.onlyAvailable;

  if (!needsAllPrices) {
    if (byRank) {
      const rank = rankOf(rankedIds!);
      const matching = (await db.product.findMany({ where, select: { id: true } })).map((r) => r.id).sort((a, b) => rank(a) - rank(b));
      const pageIds = matching.slice((page - 1) * pageSize, page * pageSize);
      const rows = pageIds.length ? await db.product.findMany({ where: { ...where, id: { in: pageIds } }, select: PUBLIC_PRODUCT_SELECT }) : [];
      rows.sort((a, b) => rank(a.id) - rank(b.id));
      return { items: await toCards(rows), total: matching.length, page, pageSize };
    }
    const [total, rows] = await Promise.all([db.product.count({ where }),
      db.product.findMany({ where, select: PUBLIC_PRODUCT_SELECT, orderBy, skip: (page - 1) * pageSize, take: pageSize })]);
    return { items: await toCards(rows), total, page, pageSize };
  }

  // R-186: ordena e filtra pelas chaves leves de TODOS; só os produtos da PÁGINA são lidos por inteiro e viram cartão (antes: o catálogo
  // inteiro com textos, fotos e atributos, a cada acesso). Mesma ordem e mesmo filtro de antes (teste de equivalência arq18-vitrine-lote)
  let keys = [...await cachedSortKeys(JSON.stringify({ where, orderBy }), () => priceSortKeys(where, orderBy))];   // cópia: o guardado não muda
  if (byRank) { const rank = rankOf(rankedIds!); keys.sort((a, b) => rank(a.id) - rank(b.id)); }
  if (f.minCents != null) keys = keys.filter((c) => c.fromPriceCents != null && c.fromPriceCents >= f.minCents!);
  if (f.maxCents != null) keys = keys.filter((c) => c.fromPriceCents != null && c.fromPriceCents <= f.maxCents!);
  if (f.onlyAvailable) keys = keys.filter((c) => c.purchasable);
  if (sort === "price_asc" || sort === "price_desc") {
    const dir = sort === "price_asc" ? 1 : -1;
    keys.sort((a, b) => (a.fromPriceCents == null ? 1 : b.fromPriceCents == null ? -1 : (a.fromPriceCents - b.fromPriceCents) * dir));
  }
  const pageIds = keys.slice((page - 1) * pageSize, page * pageSize).map((k) => k.id);
  const at = new Map(pageIds.map((id, i) => [id, i]));
  const rows = pageIds.length ? await db.product.findMany({ where: { ...where, id: { in: pageIds } }, select: PUBLIC_PRODUCT_SELECT }) : [];
  rows.sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  return { items: await toCards(rows), total: keys.length, page, pageSize };
}

export async function browseCatalog(f: CatalogFilter = {}) {
  const page = safePage(f.page); const pageSize = Math.min(48, f.pageSize ?? 24);
  let rankedIds: string[] | null = null;
  if (f.q) { rankedIds = (await searchIds(f.q, 200)).ids; if (rankedIds.length === 0) return { items: [], total: 0, page, pageSize }; }
  return runBrowse(f, rankedIds);
}

/** Slugs de atributos que podem virar filtro na URL (allowlist vinda do cadastro, não do navegador). */
export async function filterableAttributeSlugs(): Promise<string[]> {
  return (await db.attribute.findMany({ where: { isFilterable: true }, select: { slug: true } })).map((a) => a.slug);
}

export type CatalogFacets = {
  /** categorias raiz com a contagem de produtos publicados (inclui subcategorias) no recorte da busca. */
  categories: { name: string; slug: string; count: number }[];
  brands: { name: string; slug: string; count: number }[];
  attributes: { slug: string; name: string; unit: string | null; values: { value: string; count: number }[] }[];
  /** existe preço público no site? Sem preço, ordenar por preço não aparece. */
  hasPrices: boolean;
};

/** Facetas SÓ de dados reais publicados: categoria, marca (placeholder `[...]` fica de fora) e atributos preenchidos. */
async function facetsFor(f: CatalogFilter, rankedIds: string[] | null): Promise<CatalogFacets> {
  const base: Prisma.ProductWhereInput = { ...PUBLIC_WHERE, ...(rankedIds ? { id: { in: rankedIds } } : {}) };
  const inCategory: Prisma.ProductWhereInput = { ...base, ...categoryWhere(f.categorySlug) };
  const forAttributes: Prisma.ProductWhereInput = { ...inCategory, ...(f.brandSlug ? { brand: { slug: f.brandSlug } } : {}) };
  const [perCategory, categories, perBrand, attrValues, attributes, priced] = await Promise.all([
    db.product.groupBy({ by: ["categoryId"], where: base, _count: { _all: true } }),
    db.category.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, name: true, slug: true, parentId: true }, orderBy: { sortOrder: "asc" } }),
    db.product.groupBy({ by: ["brandId"], where: inCategory, _count: { _all: true } }),
    db.productAttributeValue.groupBy({ by: ["attributeId", "valueText", "valueNumber"], where: { product: forAttributes, attribute: { isFilterable: true } }, _count: { _all: true } }),
    db.attribute.findMany({ where: { isFilterable: true }, select: { id: true, slug: true, name: true, unit: true }, orderBy: { sortOrder: "asc" } }),
    db.channelPrice.count({ where: { isActive: true, channel: { code: "site" }, product: PUBLIC_WHERE } }),
  ]);
  const parentOf = new Map(categories.map((c) => [c.id, c.parentId]));
  const rootCount = new Map<string, number>();
  for (const row of perCategory) { if (!row.categoryId) continue; const root = parentOf.get(row.categoryId) ?? row.categoryId; rootCount.set(root, (rootCount.get(root) ?? 0) + row._count._all); }
  const brandIds = perBrand.map((b) => b.brandId).filter((id): id is string => !!id);
  const brands = brandIds.length ? await db.brand.findMany({ where: { id: { in: brandIds }, isActive: true, needsReview: false }, select: { id: true, name: true, slug: true } }) : [];
  const brandCount = new Map(perBrand.map((b) => [b.brandId, b._count._all]));
  return {
    categories: categories.filter((c) => !c.parentId).map((c) => ({ name: c.name, slug: c.slug, count: rootCount.get(c.id) ?? 0 })),
    brands: brands.filter((b) => realOrNull(b.name)).map((b) => ({ name: b.name, slug: b.slug, count: brandCount.get(b.id) ?? 0 })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    attributes: attributes.map((a) => ({ slug: a.slug, name: a.name, unit: a.unit,
      values: attrValues.filter((v) => v.attributeId === a.id).map((v) => ({ value: v.valueText ?? (v.valueNumber != null ? Number(v.valueNumber).toString() : ""), count: v._count._all }))
        .filter((v) => v.value).sort((x, y) => x.value.localeCompare(y.value, "pt-BR", { numeric: true })) })).filter((a) => a.values.length > 0),
    hasPrices: priced > 0,
  };
}

/** Página de catálogo completa (lista + facetas) com UMA busca textual. Usada por `/c`, `/c/<categoria>` e `/buscar`. */
export async function catalogListing(f: CatalogFilter) {
  const page = safePage(f.page); const pageSize = Math.min(48, f.pageSize ?? 24);
  const outcome = f.q ? await searchIds(f.q, 200) : null;
  const rankedIds = outcome ? outcome.ids : null;
  const search = outcome ? publicMeta(outcome) : null;
  if (rankedIds && rankedIds.length === 0) {
    return { items: [] as PublicCard[], total: 0, page, pageSize, facets: await facetsFor(f, []), search };
  }
  const [result, facets] = await Promise.all([runBrowse(f, rankedIds), facetsFor(f, rankedIds)]);
  return { ...result, facets, search };
}

const BASE_UNIT_LABEL = baseUnitLabels;


/** DTO PÚBLICO da página de produto — campos explícitos; nenhuma entidade Prisma chega à interface. */
export type ProductPageView = {
  slug: string; name: string; sku: string;
  category: { name: string; slug: string } | null; brandName: string | null;
  images: { url: string; alt: string | null }[];
  shortDescription: string | null; description: string[]; technical: string[];
  /** "Compatibilidade e aplicação": atributos de `productPage.compatibilityAttributes` que têm valor. */
  compat: { name: string; value: string }[];
  /** "Especificações técnicas": demais atributos + embalagens, unidade base, medidas e peso — só o que existe. */
  specs: { name: string; value: string }[];
  /** oferta = forma de venda do MESMO produto (pack ≠ produto). `packQty` em unidade base. */
  offers: PublicOffer[];
  baseUnit: { one: string; many: string };
  availability: PublicAvailability; availabilityLabel: string; purchasable: boolean; quoteOnly: boolean;
  leadTimeDays: number | null; warrantyText: string | null; returnPolicyText: string | null;
  demo?: boolean;
};

/** Página pública: `null` para inexistente, rascunho, inativo, arquivado ou excluído. */
export async function productPageView(slug: string): Promise<ProductPageView | null> {
  const p = await getPublicProductPage(slug);
  if (!p) return null;
  const dims = [p.widthMm, p.heightMm, p.lengthMm].every((v) => v != null) ? `${p.widthMm} × ${p.heightMm} × ${p.lengthMm} mm` : null;
  const attrs = p.attributes.flatMap((a) => {
    const value = realOrNull(a.valueText) ?? (a.valueNumber != null ? `${Number(a.valueNumber).toLocaleString("pt-BR")}${a.attribute.unit ? ` ${a.attribute.unit}` : ""}` : null);
    return value ? [{ slug: a.attribute.slug, name: a.attribute.name, value }] : [];
  });
  const isCompat = (slug: string) => (productPage.compatibilityAttributes as readonly string[]).includes(slug);
  const baseUnit = BASE_UNIT_LABEL[p.baseUnit] ?? BASE_UNIT_LABEL.un;
  return {
    slug: p.slug, name: p.name, sku: p.sku,
    category: p.category ? { name: p.category.name, slug: p.category.slug } : null, brandName: realOrNull(p.brand?.name),
    images: [...p.images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder).map((i) => ({ url: i.url, alt: i.alt })),
    shortDescription: realOrNull(p.shortDescription),
    description: p.descriptionHtml ? toParagraphs(p.descriptionHtml) : [], technical: p.technicalHtml ? toParagraphs(p.technicalHtml) : [],
    // só o que existe no cadastro; medidas/peso da unidade base entram quando preenchidos
    compat: attrs.filter((a) => isCompat(a.slug)).map(({ name, value }) => ({ name, value })),
    specs: [...attrs.filter((a) => !isCompat(a.slug)).map(({ name, value }) => ({ name, value })),
      ...(p.offers.length ? [{ name: "Embalagens", value: p.offers.map((o) => o.label).join(" · ") }] : []),
      { name: "Unidade de estoque", value: baseUnit.one },
      ...(dims ? [{ name: "Medidas (unidade)", value: dims }] : []), ...(p.weightGrams ? [{ name: "Peso (unidade)", value: `${p.weightGrams} g` }] : [])],
    offers: p.offers, baseUnit,
    availability: p.availability, availabilityLabel: publicAvailabilityLabels[p.availability] ?? "Sob consulta",
    purchasable: p.purchasable, quoteOnly: p.quoteOnly,
    leadTimeDays: p.leadTimeDays, warrantyText: p.warrantyText, returnPolicyText: realOrNull(p.returnPolicyText),
  };
}

/** GTIN só para o JSON-LD (existe no cadastro → entra; nunca inventado). Mesma regra de publicação. */
export async function publicGtin(slug: string): Promise<string | null> {
  return (await db.product.findFirst({ where: { slug, ...PUBLIC_WHERE }, select: { gtin: true } }))?.gtin ?? null;
}

/** Relacionados por regra REAL e simples: outros produtos publicados da mesma categoria. */
export async function relatedProducts(slug: string, limit = 4): Promise<PublicCard[]> {
  const self = await db.product.findFirst({ where: { slug, ...PUBLIC_WHERE }, select: { id: true, categoryId: true } });
  if (!self?.categoryId) return [];
  const rows = await db.product.findMany({ where: { ...PUBLIC_WHERE, categoryId: self.categoryId, id: { not: self.id } }, select: PUBLIC_PRODUCT_SELECT,
    orderBy: [{ isFeatured: "desc" }, { updatedAt: "desc" }, { id: "asc" }], take: limit });
  return toCards(rows);
}

/** Categoria ativa por slug (título/descrição da página). */
export async function publicCategory(slug: string) {
  return db.category.findFirst({ where: { slug, ...publicCategoryWhere }, select: { name: true, slug: true, description: true, seoTitle: true, seoDescription: true } });
}

export async function getPublicProductPage(slug: string) {
  const p = await findPublicProductBySlug(slug);
  if (!p) return null;
  // estoque e "aceita encomenda" são INTERNOS: usados só para derivar o estado de cada oferta (mesma fonte do carrinho)
  // R-188: "aceita encomenda" e o teto do seletor saem do teto do CHECKOUT (kit pelas peças → a regra da peça), não só da marca do item
  const internal = await db.product.findUnique({ where: { id: p.id }, select: { allowBackorder: true, stockMin: true } });
  const stock = await getSellableStock(p.id, db, internal?.allowBackorder ?? false);
  const displayThreshold = await getStockDisplayThreshold();
  const offers: PublicOffer[] = await Promise.all(p.offers.map(async (o) => {
    const price = await publicOfferPrice(o.id);
    // M-2 da r206: a encomenda só vale se o teto do checkout cabe a menor compra DESTA oferta (pacote maior que o teto → indisponível)
    const availability = offerAvailability({ availableBaseUnits: stock.available, saleMode: p.saleMode, allowBackorder: sellsBeyondStock(stock, Math.max(1, o.minQty) * Math.max(1, o.packQty)),
      offer: { packQty: o.packQty, minQty: o.minQty, isActive: true }, hasPrice: price !== null });
    // só onde há compra: oferta sob consulta/sem preço/inativa não expõe número (estoque de item "sob consulta" é informação comercial)
    const realMax = availability === "quote_only" ? null : maxOrderableQuantity({ availableBaseUnits: stock.ceiling ?? 0, packQty: o.packQty, minQty: o.minQty, qtyStep: o.qtyStep, allowBackorder: stock.ceiling === null });
    const { maxQuantity, plenty: plentyInStock } = publicStockView(realMax, stock.ceiling ?? stock.available, displayThreshold);   // pouco estoque: o número real; muito: só "em estoque"
    return { id: o.id, label: o.label, packQty: o.packQty, minQty: o.minQty, qtyStep: o.qtyStep, isDefault: o.isDefault, price, availability, purchasable: offerPurchasable(availability), maxQuantity, plentyInStock: plentyInStock && stock.available > 0 };
  }));
  // selo da página: a MESMA regra do cartão (`publicAvailability`), com o mesmo retrato do estoque das ofertas acima
  const availability = productAvailability({ availableBaseUnits: stock.available, saleMode: p.saleMode, allowBackorder: sellsBeyondStock(stock, smallestPurchase(p.offers)),
    stockMin: internal?.stockMin ?? 0, offers: p.offers });
  const purchasableOffers = offers.filter((o) => o.price !== null);
  const leadTimeFallback = await getSetting<number>("shipping.default_lead_time_days", 0);
  return {
    ...p, offers, availability,
    // marca placeholder ([CONFIRMAR_MARCA_*]) não é marca: nem na página, nem nas metatags/JSON-LD (24A.3B)
    brand: p.brand && realOrNull(p.brand.name) ? p.brand : null,
    // marcador de pendência nunca é exibido ao cliente (página, metatags e JSON-LD leem daqui) — Etapa 23B
    shortDescription: realOrNull(p.shortDescription), descriptionHtml: realOrNull(p.descriptionHtml), technicalHtml: realOrNull(p.technicalHtml),
    // garantia vazia = a padrão da loja (config/warranty.ts, pedido do dono 18/11/2026); com texto próprio, o do produto
    warrantyText: realOrNull(p.warrantyText) ?? DEFAULT_WARRANTY_TEXT, seoTitle: realOrNull(p.seoTitle), seoDescription: realOrNull(p.seoDescription),
    /** só apresenta o que existe: specs/garantia/prazo ausentes não são inventados (item 7) */
    specs: p.attributes.map((a) => ({ name: a.attribute.name, value: a.valueText ?? (a.valueNumber != null ? `${a.valueNumber}${a.attribute.unit ? ` ${a.attribute.unit}` : ""}` : null) })).filter((s) => s.value),
    leadTimeDays: p.leadTimeDays ?? (leadTimeFallback || null),
    // comprável se ao menos UM pack é comprável (preço + estoque para a menor compra válida dele, ou encomenda)
    purchasable: p.saleMode !== "quote" && offers.some((o) => o.purchasable),
    quoteOnly: p.saleMode === "quote" || purchasableOffers.length === 0,
  };
}

/** Preço de UMA oferta na quantidade escolhida — usado quando o cliente troca oferta/quantidade. Sempre servidor.
 *  Superfície PÚBLICA: só oferta ativa de produto publicado (sem isso, o id de uma oferta de rascunho/inativo
 *  revelaria o preço cadastrado — `resolveUnitPrice` é também usado pelo painel e não filtra publicação). */
export async function quoteOfferPrice(offerId: string, quantity: number) {
  const { resolveUnitPrice, PriceUnavailableError, ZeroPriceError } = await import("@/modules/pricing/pricing.service");
  const offer = await db.productOffer.findFirst({ where: { id: offerId, isActive: true, product: PUBLIC_WHERE }, select: { id: true } });
  if (!offer) return { ok: false as const, reason: "Esta opção não está disponível." };
  try {
    const r = await resolveUnitPrice({ offerId, channelCode: "site", quantity });
    return { ok: true as const, unitPriceCents: r.unitPriceCents, lineTotalCents: r.lineTotalCents, regularPriceCents: r.regularPriceCents, onSale: r.unitPriceCents < r.regularPriceCents };
  } catch (e) {
    // texto ao CLIENTE: nunca a mensagem interna (nome da promoção, "ajustar o preço") — a mesma frase do carrinho
    if (e instanceof PriceUnavailableError) return { ok: false as const, reason: e instanceof ZeroPriceError ? "Este item está sob consulta. Fale conosco para um orçamento." : e.message };
    throw e;
  }
}

export async function homeData() {
  const [featured, latest, categories] = await Promise.all([
    listPublicProducts({ featured: true, take: 8 }).then(toCards),
    listPublicProducts({ take: 8 }).then(toCards),
    db.category.findMany({ where: { isActive: true, deletedAt: null, parentId: null, products: { some: { status: "active", deletedAt: null } } }, select: { name: true, slug: true, imageUrl: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  return { featured, latest: latest.filter((l) => !featured.some((f) => f.id === l.id)), categories };
}

/** Categorias raiz com produto publicado, para a navegação da loja (antes consultadas direto no layout). */
export async function navCategories() {
  return db.category.findMany({ where: { isActive: true, deletedAt: null, parentId: null, products: { some: { status: "active", deletedAt: null } } }, select: { name: true, slug: true }, orderBy: { sortOrder: "asc" }, take: 8 });
}

/** Categorias escolhidas para a Home, na ordem pedida, com a informação de ter ou não produto publicado.
 *  Quem decide exibir categoria vazia é a apresentação (em produção, só as que têm produto). */
export async function homeCategories(slugs: readonly string[]) {
  const rows = await db.category.findMany({ where: { slug: { in: [...slugs] }, isActive: true, deletedAt: null, parentId: null },
    select: { name: true, slug: true, _count: { select: { products: { where: { status: "active", deletedAt: null } } } } } });
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  return slugs.flatMap((s) => { const r = bySlug.get(s); return r ? [{ name: r.name, slug: r.slug, hasProducts: r._count.products > 0 }] : []; });
}

/** Texto público de contato/WhatsApp — fonte única em `@/modules/settings/store-contact` (reexportada aqui). */
export { storeContact } from "@/modules/settings/store-contact";
