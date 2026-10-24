import { notFound } from "next/navigation";
import { publicCategory } from "@/modules/catalog/catalog.service";
import { JsonLd } from "@/components/store/json-ld";
import { CatalogView } from "@/components/store/catalog/catalog-view";
import { categoryMetadata, breadcrumbJsonLd, filteredListingMetadata, categoryPath } from "@/modules/seo/seo.service";
import { hasQuery, loadCatalog } from "../load-catalog";

/** Preço, estoque e disponibilidade mudam: nada de HTML estático servindo preço velho. */
export const revalidate = 60;

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: Props) {
  const { slug } = await params;
  const c = await publicCategory(slug);
  if (!c) return { title: "Categoria não encontrada", robots: { index: false, follow: false } };
  const base = await categoryMetadata({ name: c.name, description: c.description, seoTitle: c.seoTitle, seoDescription: c.seoDescription, slug });
  // filtros/busca/paginação apontam para a versão limpa e não são indexados
  return { ...base, ...filteredListingMetadata(categoryPath(slug), hasQuery(await searchParams)) };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const category = await publicCategory(slug);
  if (!category) notFound();
  const { state, result } = await loadCatalog(await searchParams, slug);
  return (<>
    <JsonLd data={breadcrumbJsonLd([{ name: "Início", path: "/" }, { name: "Produtos", path: "/c" }, { name: category.name, path: `/c/${slug}` }])} />
    <CatalogView mode="category" basePath={`/c/${slug}`} state={state} result={result} category={category} demo={{ enabled: false, items: [] }} />
  </>);
}
