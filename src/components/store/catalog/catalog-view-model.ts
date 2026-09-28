/**
 * Modelo de apresentação do catálogo (Etapa 24A.3A) — puro, sem JSX, testável.
 * Recebe o estado validado da URL (`CatalogQuery`) e as facetas reais; devolve links prontos.
 */
import { activeFilterCount, catalogHref, effectiveSort, isFilteredListing, type CatalogQuery, type CatalogSort } from "@/modules/catalog/catalog.query";
import type { CatalogFacets } from "@/modules/catalog/catalog.service";
import { homeCategoryView } from "../home-content";

export type CatalogMode = "catalog" | "category" | "search";

const SORT_LABEL: Record<CatalogSort, string> = {
  relevance: "Relevância", featured: "Destaques", newest: "Mais recentes", name: "Nome (A–Z)", price_asc: "Menor preço", price_desc: "Maior preço",
};

/** Só opções calculáveis: relevância exige busca; preço exige preço público real. */
export function sortOptions(path: string, s: CatalogQuery, hasPrices: boolean) {
  const values: CatalogSort[] = [...(s.q ? ["relevance" as const] : []), "featured", "newest", "name", ...(hasPrices ? ["price_asc" as const, "price_desc" as const] : [])];
  return { current: effectiveSort(s), options: values.map((v) => ({ value: v, label: SORT_LABEL[v], href: catalogHref(path, s, { sort: v }) })) };
}

/** Número de atributo em pt-BR ("3.9" → "3,9") + unidade. */
export function formatAttributeValue(value: string, unit: string | null): string {
  const shown = /^-?\d+(\.\d+)?$/.test(value) ? value.replace(".", ",") : value;
  return unit ? `${shown} ${unit}` : shown;
}

export type Chip = { key: string; label: string; href: string };

/** Filtros ativos como chips removíveis, cada um com o link que o remove. */
export function activeChips(path: string, s: CatalogQuery, facets: CatalogFacets, mode: CatalogMode): Chip[] {
  const chips: Chip[] = [];
  if (s.q) chips.push({ key: "q", label: `Busca: “${s.q}”`, href: catalogHref(mode === "search" ? "/c" : path, s, { q: null }) });
  if (s.brandSlug) chips.push({ key: "marca", label: `Marca: ${facets.brands.find((b) => b.slug === s.brandSlug)?.name ?? s.brandSlug}`, href: catalogHref(path, s, { brandSlug: null }) });
  for (const [slug, value] of Object.entries(s.attributes)) {
    const a = facets.attributes.find((x) => x.slug === slug);
    chips.push({ key: `a-${slug}`, label: `${a?.name ?? slug}: ${formatAttributeValue(value, a?.unit ?? null)}`, href: catalogHref(path, s, { attributes: { [slug]: null } }) });
  }
  if (s.onlyAvailable) chips.push({ key: "disp", label: "Só disponíveis", href: catalogHref(path, s, { onlyAvailable: false }) });
  return chips;
}

/** Navegação de categorias do catálogo. Trocar de categoria mantém busca/disponibilidade/ordem e descarta
 *  marca/atributos (são do recorte anterior). Sem produto publicado: prévia só em desenvolvimento. */
export function categoryNav(s: CatalogQuery, facets: CatalogFacets, currentSlug: string | null, demoEnabled: boolean) {
  const view = homeCategoryView(facets.categories.map((c) => ({ name: c.name, slug: c.slug, hasProducts: c.count > 0 })), demoEnabled);
  const carry: CatalogQuery = { ...s, brandSlug: undefined, attributes: {}, page: 1 };
  const counts = new Map(facets.categories.map((c) => [c.slug, c.count]));
  return {
    preview: view?.preview ?? false,
    all: { href: catalogHref("/c", carry), current: currentSlug === null },
    items: (view?.items ?? []).map((c) => ({ name: c.name, slug: c.slug, count: counts.get(c.slug) ?? 0, href: catalogHref(`/c/${c.slug}`, carry), current: c.slug === currentSlug })),
  };
}

export type EmptyKind = "prompt" | "search" | "filters" | "category" | "catalog" | "page";

/** Qual estado vazio mostrar (ou nenhum). */
export function emptyKind(mode: CatalogMode, s: CatalogQuery, total: number, itemsOnPage: number): EmptyKind | null {
  if (mode === "search" && !s.q) return "prompt";
  if (total > 0 && itemsOnPage === 0) return "page";
  if (total > 0) return null;
  if (s.q) return "search";
  if (activeFilterCount(s) > 0) return "filters";
  return mode === "category" ? "category" : "catalog";
}

/** Exemplos visuais só no catálogo principal, limpo (sem busca/filtro/página), vazio de verdade, em desenvolvimento. */
export function showDemo(mode: CatalogMode, s: CatalogQuery, total: number, demoEnabled: boolean): boolean {
  return demoEnabled && mode === "catalog" && total === 0 && !isFilteredListing(s);
}
