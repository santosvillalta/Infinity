/**
 * BUSCA ANTIGA (Etapa 10/24A.3A) — preservada SEM mudanças para rollback (setting `search.engine = "legacy"`),
 * fallback se a nova falhar e comparação no golden set. Remover só depois de a v2 ser aprovada em produção.
 */
import { db } from "@/lib/db";

export async function legacySearchIds(q: string, limit: number): Promise<string[]> {
  const term = q.trim(); if (!term) return [];
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT p.id, MAX(score) AS score FROM (
      SELECT p.id, CASE WHEN upper(p.sku) = upper(${term}) OR p.gtin = ${term} THEN 100
                        WHEN upper(p.sku) LIKE upper(${term}) || '%' THEN 50
                        ELSE GREATEST(similarity(p.name, ${term}) * 2, similarity(p.sku, ${term}) * 2,
                                      similarity(unaccent(lower(coalesce(c.name, ''))), unaccent(lower(${term}))) * 1.2)
                             + CASE WHEN p.search_vector @@ plainto_tsquery('simple', unaccent(${term})) THEN 1 ELSE 0 END END AS score
        FROM products p LEFT JOIN categories c ON c.id = p.category_id AND c.is_active AND c.deleted_at IS NULL
       WHERE p.status = 'active' AND p.deleted_at IS NULL
      UNION ALL
      SELECT a.product_id AS id, CASE WHEN upper(a.alias) = upper(${term}) THEN 100 ELSE similarity(a.alias, ${term}) END AS score
        FROM product_aliases a JOIN products p2 ON p2.id = a.product_id
       WHERE a.status = 'resolved' AND p2.status = 'active' AND p2.deleted_at IS NULL
    ) p WHERE score > 0.15 GROUP BY p.id ORDER BY score DESC LIMIT ${limit}`;
  return rows.map((r) => r.id);
}
