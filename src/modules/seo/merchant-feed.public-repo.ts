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
