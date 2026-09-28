/**
 * AUTOCOMPLETE (24B.2.5). Só dados PÚBLICOS e aprovados: produtos publicados, categorias ativas com produto e termos do
 * vocabulário aprovado. NUNCA consultas digitadas por outras pessoas (vazamento). Sem preço (o preço é dinâmico e só
 * aparece nas páginas que o resolvem no servidor). Prefixo por palavra: "rece" já sugere "Receiving card…".
 */
import { db } from "@/lib/db";
import { SEARCH } from "@config/search";
import { normalizeQuery } from "./normalize";
import { searchProducts } from "./search.service";

export type Suggestions = {
  products: { id: string; name: string; slug: string; category: string | null; imageUrl: string | null }[];
  categories: { name: string; slug: string }[];
  terms: { label: string; q: string }[];
};
const EMPTY: Suggestions = { products: [], categories: [], terms: [] };
const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function suggest(raw: string): Promise<Suggestions> {
  const q = normalizeQuery(raw, SEARCH.maxQueryLength);
  if (q.normalized.length < SEARCH.suggest.minChars || !q.tokens.length) return EMPTY;
  const S = SEARCH.suggest;
  // cada palavra digitada precisa ser INÍCIO de alguma palavra do produto (nome, SKU, categoria)
  const patterns = q.tokens.slice(0, 6).map((t) => `(^|[^a-z0-9])${reEscape(t)}`);
  const code = q.code.length >= 2 ? q.code : null;
  const [rows, cats, terms] = await Promise.all([
    db.$queryRaw<{ id: string; name: string; slug: string; category: string | null; image: string | null; code_hit: boolean }[]>`
      SELECT p.id, p.name, p.slug, c.name AS category,
             (SELECT i.url FROM product_images i WHERE i.product_id = p.id ORDER BY i.is_primary DESC, i.sort_order LIMIT 1) AS image,
             (${code}::text IS NOT NULL AND upper(regexp_replace(p.sku || ' ' || p.name, '[^A-Za-z0-9]', '', 'g')) LIKE '%' || ${code} || '%') AS code_hit
        FROM products p LEFT JOIN categories c ON c.id = p.category_id AND c.is_active AND c.deleted_at IS NULL
       WHERE p.status = 'active' AND p.deleted_at IS NULL
         AND ((SELECT bool_and(regexp_replace(unaccent(lower(p.name || ' ' || p.sku || ' ' || coalesce(c.name, ''))), '(\\d),(\\d)', '\\1.\\2', 'g') ~ pat) FROM unnest(${patterns}::text[]) pat)
              OR (${code}::text IS NOT NULL AND length(${code}) >= 3 AND upper(regexp_replace(p.sku || ' ' || p.name, '[^A-Za-z0-9]', '', 'g')) LIKE '%' || ${code} || '%'))
       ORDER BY code_hit DESC, (unaccent(lower(p.name)) LIKE ${q.tokens[0] + "%"}) DESC, p.is_featured DESC, p.name LIMIT ${S.products}`,
    db.$queryRaw<{ name: string; slug: string }[]>`
      SELECT c.name, c.slug FROM categories c
       WHERE c.is_active AND c.deleted_at IS NULL
         AND EXISTS (SELECT 1 FROM products p WHERE p.status = 'active' AND p.deleted_at IS NULL AND (p.category_id = c.id OR p.category_id IN (SELECT id FROM categories s WHERE s.parent_id = c.id)))
         AND ((SELECT bool_and(unaccent(lower(c.name)) ~ pat) FROM unnest(${patterns}::text[]) pat)
              OR c.id IN (SELECT a.category_id FROM search_aliases a WHERE a.is_active AND a.target_type = 'category' AND a.kind <> 'related_term' AND a.term_normalized LIKE ${q.normalized + "%"}))
       ORDER BY c.sort_order LIMIT ${S.categories}`,
    db.searchAlias.findMany({ where: { isActive: true, kind: { not: "related_term" }, termNormalized: { startsWith: q.normalized } }, select: { term: true, termNormalized: true }, distinct: ["termNormalized"], take: S.terms }),
  ]);
  let products = rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, category: r.category, imageUrl: r.image }));
  // nada por prefixo (erro de digitação, sinônimo): usa a busca completa, com a mesma precisão da página de resultados
  if (products.length === 0 && q.normalized.length >= 4) {
    const r = await searchProducts(raw, { limit: S.products });
    if (r.ids.length) {
      const found = await db.product.findMany({ where: { id: { in: r.ids }, status: "active", deletedAt: null }, select: { id: true, name: true, slug: true, category: { select: { name: true } }, images: { select: { url: true }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 } } });
      const pos = new Map(r.ids.map((id, i) => [id, i]));
      products = found.sort((a, b) => pos.get(a.id)! - pos.get(b.id)!).map((p) => ({ id: p.id, name: p.name, slug: p.slug, category: p.category?.name ?? null, imageUrl: p.images[0]?.url ?? null }));
    }
  }
  return { products, categories: cats, terms: terms.filter((t) => t.termNormalized !== q.normalized).map((t) => ({ label: t.term, q: t.term })) };
}
