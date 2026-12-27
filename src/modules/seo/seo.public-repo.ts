import { db } from "@/lib/db";
import { publicWhere as publicProduct } from "@/modules/products/products.public-repo";
/** Trabalhos publicados (mesma regra da página do trabalho — fonte única no módulo de portfólio). */
export { publishedCasesForSitemap as sitemapPortfolio } from "@/modules/portfolio/portfolio.public-repo";
/** Guias publicados (fonte única no módulo dos guias). */
export { guidesForSitemap as sitemapGuides } from "@/modules/guides/guides.public-repo";

/**
 * Leituras PÚBLICAS do sitemap. Mesma regra de publicação da página (`status: active`, não excluído): o que está aqui
 * é exatamente o que a loja mostra. Só slug, datas e endereços das fotos públicas — nada de preço, custo, estoque ou dado de cliente.
 */
export async function sitemapProducts() {
  return db.product.findMany({
    where: publicProduct,
    select: { slug: true, updatedAt: true, images: { select: { url: true }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 6 } },
    orderBy: [{ updatedAt: "desc" }, { slug: "asc" }],
  });
}

/** Categorias ativas com ao menos um produto publicado, com a data do produto mais recente dentro delas. */
export async function sitemapCategories() {
  const rows = await db.category.findMany({
    where: { isActive: true, deletedAt: null, products: { some: publicProduct } },
    select: { slug: true, updatedAt: true, products: { where: publicProduct, select: { updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 1 } },
    orderBy: { slug: "asc" },
  });
  return rows.map((c) => ({ slug: c.slug, updatedAt: c.products[0] && c.products[0].updatedAt > c.updatedAt ? c.products[0].updatedAt : c.updatedAt }));
}

/** Data da última edição de cada configuração (texto das páginas institucionais). Chave sem linha = ausente. */
export async function settingsUpdatedAt(keys: string[]) {
  const rows = await db.setting.findMany({ where: { key: { in: keys } }, select: { key: true, updatedAt: true } });
  return new Map(rows.map((r) => [r.key, r.updatedAt]));
}

/** Marcas dos produtos publicados da categoria (só nome; marca em revisão/inativa fica fora). Usada na descrição quando o dono não escreveu uma. */
export async function categoryBrandNames(categorySlug: string) {
  const rows = await db.brand.findMany({
    where: { isActive: true, needsReview: false, products: { some: { AND: [publicProduct, { category: { slug: categorySlug } }] } } },
    select: { name: true }, orderBy: { name: "asc" }, take: 6,
  });
  return rows.map((b) => b.name);
}

/** Quanto tempo a lista de títulos vale (M4 da revisão do #194): a página de produto não relê o catálogo inteiro a cada visita. */
export const TITLE_SOURCES_TTL_MS = 60_000;
let titleSources: { at: number; rows: Awaited<ReturnType<typeof loadTitleSources>> } | null = null;

function loadTitleSources() {
  return db.product.findMany({ where: publicProduct, select: { slug: true, sku: true, name: true, seoTitle: true, brand: { select: { name: true } } }, orderBy: { slug: "asc" } });
}

/**
 * Produtos publicados: só o que decide o título (nome, SKU, título do painel, marca). Serve para garantir que dois produtos não saiam com o mesmo
 * `<title>`. Guardada por 60 s na memória do processo (só leitura bem-sucedida entra; erro não é guardado): renomear um produto vale em até 1 minuto
 * para a checagem de título repetido, que é só uma rede de segurança — o título em si sempre sai do nome atual do produto.
 */
export async function publishedProductTitleSources(now = Date.now()) {
  if (titleSources && now - titleSources.at < TITLE_SOURCES_TTL_MS) return titleSources.rows;
  const rows = await loadTitleSources();
  titleSources = { at: now, rows };
  return rows;
}

/** Esquece a lista guardada (testes e, se um dia for preciso, o salvamento de produto). */
export function resetTitleSourcesCache() { titleSources = null; }
