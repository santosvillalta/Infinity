import { notFound, permanentRedirect } from "next/navigation";
import { resolveSlugRedirect } from "@/modules/catalog/slug-redirects";
import { getPublicProductPage, productPageView, publicGtin, relatedProducts, storeContact } from "@/modules/catalog/catalog.service";
import { JsonLd } from "@/components/store/json-ld";
import { TrackEvent } from "@/components/store/track-event";
import { ProductView } from "@/components/store/product/product-view";
import { tileFromCard } from "@/components/store/tile-model";
import { productMetadata, productJsonLd, breadcrumbJsonLd, type PublicProductForSeo } from "@/modules/seo/seo.service";
import { publicQuestions, publicReviews, reviewSummary } from "@/modules/product-feedback/product-feedback.public-repo";
import { reviewsForJsonLd } from "@/modules/product-feedback/reviews.service";
import { currentCustomer } from "@/lib/customer-session";

/** Preço, estoque e disponibilidade mudam a cada visita: página sempre montada na hora (o layout da loja já lê cookies; B-2 da revisão do #166). */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams?: Promise<{ perguntas?: string; pagina?: string; avaliacoes?: string; pagina_av?: string; nota?: string }> };
/** Menor preço público real entre as ofertas (Offer do schema só existe com preço). */
const bestPrice = (offers: { price: { unitPriceCents: number } | null }[]) =>
  offers.map((o) => o.price).filter((x): x is NonNullable<typeof x> => x !== null).sort((a, b) => a.unitPriceCents - b.unitPriceCents)[0] ?? null;

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const p = await getPublicProductPage(slug);
  // produto inexistente, draft, inactive ou archived: nada indexável
  if (!p) return { title: "Produto não encontrado", robots: { index: false, follow: false } };
  return productMetadata(p as unknown as PublicProductForSeo);
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = (await searchParams) ?? {};
  const all = sp.perguntas === "todas"; const page = Math.max(1, Math.min(500, Number.parseInt(sp.pagina ?? "1", 10) || 1));
  const allRev = sp.avaliacoes === "todas"; const pageRev = Math.max(1, Math.min(500, Number.parseInt(sp.pagina_av ?? "1", 10) || 1));
  const nota = Number.parseInt(sp.nota ?? "", 10); const stars = nota >= 1 && nota <= 5 ? nota : null;
  const [view, seo, gtin, related, contact, qs, me, rs, rv, rld] = await Promise.all([productPageView(slug), getPublicProductPage(slug), publicGtin(slug), relatedProducts(slug), storeContact(),
    publicQuestions(slug, { all, page }), currentCustomer(), reviewSummary(slug), publicReviews(slug, { stars: stars ?? undefined, all: allRev, page: pageRev }), reviewsForJsonLd(slug)]);
  if (!view || !seo) {
    // RG-9: o endereço mudou? vai para o atual (permanente), mantendo a paginação/filtros da URL; senão, 404 como sempre
    const to = await resolveSlugRedirect("product", slug);
    if (to) { const qs = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string")).toString(); permanentRedirect(`/p/${to}${qs ? `?${qs}` : ""}`); }
    notFound();
  }
  const best = bestPrice(view.offers);
  const defaultOffer = view.offers.find((o) => o.isDefault) ?? view.offers[0];
  const crumbs = [{ name: "Início", path: "/" }, { name: "Produtos", path: "/c" }, ...(view.category ? [{ name: view.category.name, path: `/c/${view.category.slug}` }] : []), { name: view.name, path: `/p/${view.slug}` }];
  return (<>
    <TrackEvent type="product_view" productId={seo.id} offerId={defaultOffer?.id} />
    <JsonLd data={[
      productJsonLd(seo as unknown as PublicProductForSeo, best ? { priceCents: best.unitPriceCents, availability: view.availability } : null, gtin, rld),
      breadcrumbJsonLd(crumbs),
    ]} />
    <ProductView p={view} whatsappUrl={contact.whatsappUrl} related={related.map(tileFromCard)}
      questions={qs.enabled ? { items: qs.items, total: qs.total, all, page, loggedIn: !!me } : null}
      reviews={rs.enabled ? { summary: rs, items: rv.items, total: rv.total, stars, all: allRev, page: pageRev } : null} />
  </>);
}
