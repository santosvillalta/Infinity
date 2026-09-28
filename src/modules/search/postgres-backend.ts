/**
 * Backend de busca em PostgreSQL (implementação inicial). Usa extensões que JÁ existem no banco (pg_trgm, unaccent —
 * migration init) e o `search_vector` gerado. Tudo parametrizado (Prisma.sql): nenhuma concatenação de texto do usuário.
 * Recall generoso aqui (qualquer sinal traz o candidato, até o teto); a precisão vem do ranking.
 */
import { db, Prisma } from "@/lib/db";
import type { SearchBackend } from "./search-backend";
import type { Candidate, VocabKind, VocabMatch } from "./rank";

/** trechos contíguos de 1..4 palavras (para casar "receiver card" dentro de "receiver card novastar") */
function ngrams(tokens: string[], max = 4) {
  const out = new Set<string>();
  for (let n = 1; n <= Math.min(max, tokens.length); n++) for (let i = 0; i + n <= tokens.length; i++) out.add(tokens.slice(i, i + n).join(" "));
  return [...out];
}
const like = (t: string) => `%${t.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export const postgresSearchBackend: SearchBackend = {
  id: "postgres",

  async vocabulary(q) {
    if (!q.tokens.length) return [];
    const rows = await db.searchAlias.findMany({ where: { isActive: true, termNormalized: { in: ngrams(q.tokens) } },
      select: { termNormalized: true, kind: true, targetType: true, productId: true, categoryId: true, targetTerm: true,
        product: { select: { status: true, deletedAt: true } }, category: { select: { isActive: true, deletedAt: true } } } });
    return rows.flatMap((r): VocabMatch[] => {
      const kind = r.kind as VocabKind;
      if (r.targetType === "product" && r.productId && r.product?.status === "active" && !r.product.deletedAt) return [{ term: r.termNormalized, kind, target: { type: "product", id: r.productId } }];
      if (r.targetType === "category" && r.categoryId && r.category?.isActive && !r.category.deletedAt) return [{ term: r.termNormalized, kind, target: { type: "category", id: r.categoryId } }];
      if (r.targetType === "term" && r.targetTerm) return [{ term: r.termNormalized, kind, target: { type: "term", term: r.targetTerm } }];
      return [];   // destino despublicado/inativo: o termo simplesmente não age
    });
  },

  async candidates(q, vocab, limit) {
    const words = [...new Set([...q.tokens, ...vocab.flatMap((v) => (v.target.type === "term" ? v.target.term.toLowerCase().split(/\s+/) : []))])].filter((t) => t.length >= 2).slice(0, 12);
    const patterns = words.map(like);
    const productIds = vocab.flatMap((v) => (v.target.type === "product" ? [v.target.id] : []));
    const categoryIds = vocab.flatMap((v) => (v.target.type === "category" ? [v.target.id] : []));
    const text = q.normalized;
    const code = q.code.length >= 3 ? q.code : null;
    const rows = await db.$queryRaw<{ id: string; sku: string; gtin: string | null; name: string; category_id: string | null; category_name: string | null; brand_name: string | null;
      pitch: Prisma.Decimal | null; ambiente: string | null; tensao: Prisma.Decimal | null; identifiers: { alias: string; offerId: string | null }[] }[]>`
      SELECT p.id, p.sku, p.gtin, p.name, p.category_id, c.name AS category_name,
             -- marca placeholder ([CONFIRMAR_MARCA_*]) não é marca: não casa com a busca
             CASE WHEN b.needs_review OR b.name LIKE '[%' THEN NULL ELSE b.name END AS brand_name,
             (SELECT v.value_number FROM product_attribute_values v JOIN attributes a ON a.id = v.attribute_id AND a.slug = 'pitch' WHERE v.product_id = p.id) AS pitch,
             (SELECT v.value_text FROM product_attribute_values v JOIN attributes a ON a.id = v.attribute_id AND a.slug = 'ambiente' WHERE v.product_id = p.id) AS ambiente,
             (SELECT v.value_number FROM product_attribute_values v JOIN attributes a ON a.id = v.attribute_id AND a.slug = 'tensao' WHERE v.product_id = p.id) AS tensao,
             COALESCE((SELECT json_agg(json_build_object('alias', pa.alias, 'offerId', pa.offer_id)) FROM product_aliases pa WHERE pa.product_id = p.id AND pa.status = 'resolved'), '[]'::json) AS identifiers
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id AND c.is_active AND c.deleted_at IS NULL
        LEFT JOIN brands b ON b.id = p.brand_id AND b.is_active
       WHERE p.status = 'active' AND p.deleted_at IS NULL AND (
             (${code}::text IS NOT NULL AND (upper(regexp_replace(p.sku, '[^A-Za-z0-9]', '', 'g')) LIKE '%' || ${code} || '%'
                OR upper(regexp_replace(p.name, '[^A-Za-z0-9]', '', 'g')) LIKE '%' || ${code} || '%' OR p.gtin = ${code}))
          OR unaccent(lower(p.name || ' ' || coalesce(c.name, '') || ' ' || CASE WHEN b.needs_review OR b.name LIKE '[%' THEN '' ELSE coalesce(b.name, '') END)) LIKE ANY(${patterns}::text[])
          OR word_similarity(${text}, unaccent(lower(p.name))) > 0.3
          OR word_similarity(${text}, unaccent(lower(coalesce(c.name, '')))) > 0.3
          OR p.id = ANY(${productIds}::uuid[]) OR p.category_id = ANY(${categoryIds}::uuid[])
          OR EXISTS (SELECT 1 FROM product_aliases pa WHERE pa.product_id = p.id AND pa.status = 'resolved' AND (
                 (${code}::text IS NOT NULL AND upper(regexp_replace(pa.alias, '[^A-Za-z0-9]', '', 'g')) LIKE ${code} || '%')
              OR word_similarity(${text}, unaccent(lower(pa.alias))) > 0.3))
          OR (${q.pitch}::numeric IS NOT NULL AND EXISTS (SELECT 1 FROM product_attribute_values v JOIN attributes a ON a.id = v.attribute_id AND a.slug = 'pitch'
                                                          WHERE v.product_id = p.id AND v.value_number = ${q.pitch}::numeric)))
       LIMIT ${limit}`;
    return rows.map((r): Candidate => ({ id: r.id, sku: r.sku, gtin: r.gtin, name: r.name, categoryId: r.category_id, categoryName: r.category_name, brandName: r.brand_name,
      pitch: r.pitch == null ? null : Number(r.pitch), ambiente: r.ambiente, tensao: r.tensao == null ? null : Number(r.tensao), identifiers: r.identifiers ?? [] }));
  },

  async similarWords(term, limit) {
    if (term.length < 3) return [];
    const rows = await db.$queryRaw<{ word: string; similarity: number }[]>`
      WITH words AS (
        SELECT regexp_split_to_table(unaccent(lower(p.name || ' ' || coalesce(c.name, ''))), '[^a-z0-9.]+') AS w
          FROM products p LEFT JOIN categories c ON c.id = p.category_id AND c.is_active AND c.deleted_at IS NULL
         WHERE p.status = 'active' AND p.deleted_at IS NULL
        UNION SELECT regexp_split_to_table(unaccent(lower(name)), '[^a-z0-9.]+') FROM categories WHERE is_active AND deleted_at IS NULL
        UNION SELECT regexp_split_to_table(term_normalized, ' ') FROM search_aliases WHERE is_active)
      SELECT w AS word, similarity(w, ${term})::float AS similarity FROM words
       WHERE length(w) >= 3 AND w <> ${term} AND similarity(w, ${term}) > 0.3
       ORDER BY similarity(w, ${term}) DESC, w LIMIT ${limit}`;
    return rows;
  },

  async relatedCategories(q, vocab, limit) {
    const ids = vocab.flatMap((v) => (v.target.type === "category" ? [v.target.id] : []));
    if (!q.normalized) return [];
    return db.$queryRaw<{ name: string; slug: string }[]>`
      SELECT c.name, c.slug FROM categories c
       WHERE c.is_active AND c.deleted_at IS NULL
         AND EXISTS (SELECT 1 FROM products p WHERE p.status = 'active' AND p.deleted_at IS NULL AND (p.category_id = c.id OR p.category_id IN (SELECT id FROM categories s WHERE s.parent_id = c.id)))
         AND (c.id = ANY(${ids}::uuid[]) OR word_similarity(${q.normalized}, unaccent(lower(c.name))) > 0.35 OR word_similarity(unaccent(lower(c.name)), ${q.normalized}) > 0.35)
       ORDER BY c.sort_order LIMIT ${limit}`;
  },

  async similarCodes(code, limit) {
    if (code.length < 4) return [];
    return db.$queryRaw<{ sku: string; name: string }[]>`
      SELECT p.sku, p.name FROM products p
       WHERE p.status = 'active' AND p.deleted_at IS NULL
         AND (similarity(upper(regexp_replace(p.sku, '[^A-Za-z0-9]', '', 'g')), ${code}) > 0.15
              OR similarity(upper(regexp_replace(p.name, '[^A-Za-z0-9 ]', '', 'g')), ${code}) > 0.1)
       ORDER BY similarity(upper(regexp_replace(p.sku, '[^A-Za-z0-9]', '', 'g')), ${code}) DESC LIMIT ${limit}`;
  },
};
