import { pageMetadata } from "@/modules/seo/seo.service";
import { CatalogView } from "@/components/store/catalog/catalog-view";
import { DEMO_ENABLED, DEMO_PRODUCTS } from "@/components/store/home-demo";
import { hasQuery, loadCatalog } from "./load-catalog";

/** Preço, estoque e disponibilidade mudam: nada de HTML estático servindo preço velho. */
export const revalidate = 60;

type SP = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: SP) {
  // filtro/busca/paginação: canonical na versão limpa e fora do índice (pageMetadata mantém o canonical mesmo sem indexar)
  return pageMetadata({ title: "Catálogo de produtos para painéis de LED", path: "/c", index: !hasQuery(await searchParams),
    description: "Catálogo de pixels, módulos, placas receptoras e peças para painéis de LED." });
}

export default async function CatalogPage({ searchParams }: SP) {
  const { state, result } = await loadCatalog(await searchParams);
  return <CatalogView mode="catalog" basePath="/c" state={state} result={result} demo={{ enabled: DEMO_ENABLED, items: DEMO_PRODUCTS }} />;
}
