import { pageMetadata } from "@/modules/seo/seo.service";
import { CatalogView } from "@/components/store/catalog/catalog-view";
import { DEMO_ENABLED, DEMO_PRODUCTS } from "@/components/store/home-demo";
import { storeContact } from "@/modules/settings/store-contact";
import { currentPricePartner } from "@/components/store/partner/current-partner";
import { hasQuery, loadCatalog } from "./load-catalog";

/** Preço, estoque e disponibilidade mudam a cada visita: página sempre montada na hora (o layout da loja já lê cookies; B-2 da revisão do #166). */
export const dynamic = "force-dynamic";

type SP = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: SP) {
  // filtro/busca/paginação: canonical na versão limpa e fora do índice (pageMetadata mantém o canonical mesmo sem indexar)
  return pageMetadata({ title: "Catálogo de produtos para painéis de LED", path: "/c", index: !hasQuery(await searchParams),
    description: "Catálogo de pixels, módulos, receiver cards e peças para painéis de LED." });
}

export default async function CatalogPage({ searchParams }: SP) {
  const [{ state, result }, { whatsappUrl }, partner] = await Promise.all([loadCatalog(await searchParams), storeContact(), currentPricePartner("cartoes")]);
  return <CatalogView mode="catalog" basePath="/c" state={state} result={result} demo={{ enabled: DEMO_ENABLED, items: DEMO_PRODUCTS }} whatsappUrl={whatsappUrl} partner={partner} />;
}
