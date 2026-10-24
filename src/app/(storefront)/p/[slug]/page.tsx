import { notFound } from "next/navigation";
import { getPublicProductPage, productPageView, publicGtin, relatedProducts, storeContact } from "@/modules/catalog/catalog.service";
import { JsonLd } from "@/components/store/json-ld";
import { TrackEvent } from "@/components/store/track-event";
import { ProductView } from "@/components/store/product/product-view";
import { tileFromCard } from "@/components/store/tile-model";
import { productMetadata, productJsonLd, breadcrumbJsonLd, type PublicProductForSeo } from "@/modules/seo/seo.service";

/** Preço, estoque e disponibilidade mudam: nada de HTML estático servindo preço velho. */
export const revalidate = 60;

type Props = { params: Promise<{ slug: string }> };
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

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const [view, seo, gtin, related, contact] = await Promise.all([productPageView(slug), getPublicProductPage(slug), publicGtin(slug), relatedProducts(slug), storeContact()]);
  if (!view || !seo) notFound();
  const best = bestPrice(view.offers);
  const defaultOffer = view.offers.find((o) => o.isDefault) ?? view.offers[0];
  const crumbs = [{ name: "Início", path: "/" }, { name: "Produtos", path: "/c" }, ...(view.category ? [{ name: view.category.name, path: `/c/${view.category.slug}` }] : []), { name: view.name, path: `/p/${view.slug}` }];
  return (<>
    <TrackEvent type="product_view" productId={seo.id} offerId={defaultOffer?.id} />
    <JsonLd data={[
      productJsonLd(seo as unknown as PublicProductForSeo, best ? { priceCents: best.unitPriceCents, availability: view.availability } : null, gtin),
      breadcrumbJsonLd(crumbs),
    ]} />
    <ProductView p={view} whatsappUrl={contact.whatsappUrl} related={related.map(tileFromCard)} />
  </>);
}
