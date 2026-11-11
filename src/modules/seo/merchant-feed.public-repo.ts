import { db } from "@/lib/db";
import { publicWhere } from "@/modules/products/products.public-repo";

/**
 * Produtos PUBLICADOS (mesma regra da página, do sitemap e da busca: `status active` e não excluído) — só os slugs, em ordem fixa.
 * O resto (preço, disponibilidade, fotos) vem de `getPublicProductPage`, a função da própria página do produto.
 */
export async function publishedProductSlugs(): Promise<string[]> {
  const rows = await db.product.findMany({ where: publicWhere, select: { slug: true }, orderBy: { slug: "asc" } });
  return rows.map((r) => r.slug);
}

/** R-216: peso do PACOTE (preenchido no painel) das opções à venda de um produto publicado — o `g:shipping_weight` usa o do pacote quando há. */
export async function publicPackageWeights(slug: string): Promise<Map<string, number | null>> {
  const rows = await db.productOffer.findMany({ where: { isActive: true, product: { slug, ...publicWhere } }, select: { id: true, packageWeightGrams: true } });
  return new Map(rows.map((r) => [r.id, r.packageWeightGrams]));
}
