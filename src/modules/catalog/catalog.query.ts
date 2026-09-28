/**
 * Estado do catálogo na URL (Etapa 24A.3A) — puro, sem banco.
 * Tudo que vem da query string passa por aqui: allowlist de chaves, limites de tamanho e valores padrão seguros.
 * Parâmetros: q · marca · <slug de atributo filtrável> · disp=1 · sort · page. Nada fora disso é lido.
 */
import { z } from "zod";

export const CATALOG_SORTS = ["relevance", "featured", "newest", "name", "price_asc", "price_desc"] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];
/** Nomes usados pela própria URL — um atributo com esse slug nunca vira filtro. */
export const RESERVED_PARAMS = ["q", "marca", "disp", "sort", "page"] as const;
export const MAX_QUERY_LENGTH = 80;
export const MAX_PAGE = 200;

export type CatalogQuery = {
  q?: string; brandSlug?: string; attributes: Record<string, string>;
  onlyAvailable: boolean; sort?: CatalogSort; page: number;
};

type RawParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
/** Remove caracteres de controle e espaços repetidos. */
const clean = (v: string) => Array.from(v, (ch) => { const c = ch.charCodeAt(0); return c < 32 || c === 127 ? " " : ch; }).join("").replace(/\s+/g, " ").trim();
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60);
const attrValue = z.string().min(1).max(60);

/** Converte a query string em estado validado. Valor inválido é ignorado (cai no padrão), nunca propagado. */
export function parseCatalogQuery(raw: RawParams, filterableAttributes: readonly string[] = []): CatalogQuery {
  const qRaw = first(raw.q);
  const q = qRaw ? clean(qRaw).slice(0, MAX_QUERY_LENGTH) : "";
  const sortRaw = first(raw.sort);
  const sort = CATALOG_SORTS.find((s) => s === sortRaw);
  const pageNum = Number.parseInt(first(raw.page) ?? "1", 10);
  const brand = slug.safeParse(first(raw.marca) ?? "");
  const attributes: Record<string, string> = {};
  for (const key of filterableAttributes) {
    if ((RESERVED_PARAMS as readonly string[]).includes(key)) continue;
    const v = first(raw[key]); if (v == null) continue;
    const parsed = attrValue.safeParse(clean(v));
    if (parsed.success) attributes[key] = parsed.data;
  }
  return {
    q: q || undefined, brandSlug: brand.success ? brand.data : undefined, attributes,
    onlyAvailable: first(raw.disp) === "1", sort,
    page: Number.isFinite(pageNum) && pageNum >= 1 ? Math.min(pageNum, MAX_PAGE) : 1,
  };
}

/** Ordenação efetiva: com busca o padrão é relevância; sem busca, destaques. "relevance" sem busca vira destaques. */
export function effectiveSort(s: CatalogQuery): CatalogSort {
  if (!s.sort) return s.q ? "relevance" : "featured";
  if (s.sort === "relevance" && !s.q) return "featured";
  return s.sort;
}

/** Filtros que restringem o resultado (a busca e a ordenação não contam). */
export function activeFilterCount(s: CatalogQuery): number {
  return (s.brandSlug ? 1 : 0) + Object.keys(s.attributes).length + (s.onlyAvailable ? 1 : 0);
}

export type CatalogPatch = { q?: string | null; brandSlug?: string | null; attributes?: Record<string, string | null>; onlyAvailable?: boolean; sort?: CatalogSort | null; page?: number; clearFilters?: boolean };

/** URL canônica do estado + alteração. Ordem fixa de parâmetros; padrões omitidos; mudar filtro volta à página 1. */
export function catalogHref(path: string, s: CatalogQuery, patch: CatalogPatch = {}): string {
  const next: CatalogQuery = { ...s, attributes: { ...s.attributes } };
  if (patch.clearFilters) { next.brandSlug = undefined; next.attributes = {}; next.onlyAvailable = false; }
  if (patch.q !== undefined) next.q = patch.q || undefined;
  if (patch.brandSlug !== undefined) next.brandSlug = patch.brandSlug || undefined;
  for (const [k, v] of Object.entries(patch.attributes ?? {})) { if (v) next.attributes[k] = v; else delete next.attributes[k]; }
  if (patch.onlyAvailable !== undefined) next.onlyAvailable = patch.onlyAvailable;
  if (patch.sort !== undefined) next.sort = patch.sort || undefined;
  const filtersChanged = patch.clearFilters || patch.q !== undefined || patch.brandSlug !== undefined || patch.attributes !== undefined || patch.onlyAvailable !== undefined || patch.sort !== undefined;
  next.page = patch.page ?? (filtersChanged ? 1 : next.page);

  const p = new URLSearchParams();
  if (next.q) p.set("q", next.q);
  if (next.brandSlug) p.set("marca", next.brandSlug);
  for (const k of Object.keys(next.attributes).sort()) p.set(k, next.attributes[k]);
  if (next.onlyAvailable) p.set("disp", "1");
  const sort = effectiveSort(next);
  if (next.sort && sort !== (next.q ? "relevance" : "featured")) p.set("sort", sort);
  if (next.page > 1) p.set("page", String(next.page));
  const qs = p.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Há algo além da listagem limpa? (metadata: listagem filtrada/paginada não é indexada) */
export function isFilteredListing(s: CatalogQuery): boolean {
  return Boolean(s.q || s.sort || s.page > 1 || activeFilterCount(s) > 0);
}
