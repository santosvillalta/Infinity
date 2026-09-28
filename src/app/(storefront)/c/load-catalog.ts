import { catalogPageSize } from "@config/storefront";
import { catalogListing, filterableAttributeSlugs } from "@/modules/catalog/catalog.service";
import { effectiveSort, parseCatalogQuery } from "@/modules/catalog/catalog.query";

type Raw = Record<string, string | string[] | undefined>;

/** Carga comum de `/c`, `/c/<categoria>` e `/buscar`: URL validada (allowlist do cadastro) → catálogo + facetas. */
export async function loadCatalog(raw: Raw, categorySlug?: string) {
  const state = parseCatalogQuery(raw, await filterableAttributeSlugs());
  const result = await catalogListing({
    q: state.q, categorySlug, brandSlug: state.brandSlug, attributes: state.attributes, onlyAvailable: state.onlyAvailable,
    sort: effectiveSort(state), page: state.page, pageSize: catalogPageSize,
  });
  return { state, result };
}

/** Qualquer parâmetro na URL = listagem filtrada/paginada → `noindex, follow` (sem páginas infinitas indexáveis). */
export const hasQuery = (raw: Raw) => Object.values(raw).some((v) => v != null && v !== "");
