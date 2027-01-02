import { notFound, permanentRedirect } from "next/navigation";
import { queryString, resolveSlugRedirect } from "@/modules/catalog/slug-redirects";
import { getPublicProductPage, productPageView, publicGtin, relatedProducts, storeContact } from "@/modules/catalog/catalog.service";
import { JsonLd } from "@/components/store/json-ld";
import { TrackEvent } from "@/components/store/track-event";
import { ProductView } from "@/components/store/product/product-view";
import { pickupOfferBadge } from "@/modules/pickup-express";
import { tileFromCard } from "@/components/store/tile-model";
import { productMetadata, productJsonLd, breadcrumbJsonLd, type PublicProductForSeo } from "@/modules/seo/seo.service";
import { jsonLdOffer } from "@/modules/seo/google-offer";
import { publicQuestions, publicReviews, reviewSummary } from "@/modules/product-feedback/product-feedback.public-repo";
import { reviewsForJsonLd } from "@/modules/product-feedback/reviews.service";
import { currentCustomer } from "@/lib/customer-session";
import { publicFreeShippingPolicy } from "@/modules/shipping/shipping.service";
import { currentPricePartner } from "@/components/store/partner/current-partner";
import { publicProductVideos } from "@/modules/product-videos/product-videos.public-repo";
import { warmSquareImage } from "@/modules/photo-variants/square-warm";

/** Preço, estoque e disponibilidade mudam a cada visita: página sempre montada na hora (o layout da loja já lê cookies; B-2 da revisão do #166). */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams?: Promise<{ perguntas?: string; pagina?: string; avaliacoes?: string; pagina_av?: string; nota?: string }> };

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
  const pickupBadge = await pickupOfferBadge(slug).catch(() => ({ offerIds: [] as string[], label: null }));   // selo é só informação: falha de leitura não derruba a página
  const [view, seo, gtin, related, contact, qs, me, rs, rv, rld, freeShipping] = await Promise.all([productPageView(slug), getPublicProductPage(slug), publicGtin(slug), relatedProducts(slug), storeContact(),
    publicQuestions(slug, { all, page }), currentCustomer(), reviewSummary(slug), publicReviews(slug, { stars: stars ?? undefined, all: allRev, page: pageRev }), reviewsForJsonLd(slug),
    // r212 M-1: a linha do frete subsidiado é só informação — se a leitura falhar, a linha some e a página continua
    publicFreeShippingPolicy().catch(() => null)]);
  // Arq 49 (LINK_PARCEIRO.md §17): preço cortado só na tela de quem tem o cookie; metadados e JSON-LD continuam com o preço cheio (o robô não o tem).
  // r250 B-2: com um cupom digitado no lugar, o carrinho NÃO dá esse preço — volta o preço cheio (só quem tem o cookie paga esta leitura)
  const [partner, cardPartner] = await Promise.all([currentPricePartner("produto"), currentPricePartner("cartoes")]);
  // vídeos da galeria: só a tela os usa (preço, metadados e JSON-LD não os leem); se a leitura falhar, a galeria fica só com as fotos
  const videos = await publicProductVideos(slug).catch(() => []);
  if (!view || !seo) {
    // RG-9: o endereço mudou? vai para o atual (permanente), mantendo a paginação/filtros da URL; senão, 404 como sempre
    const to = await resolveSlugRedirect("product", slug);
    if (to) { const qs = queryString(sp); permanentRedirect(`/p/${to}${qs ? `?${qs}` : ""}`); }
    notFound();
  }
  const defaultOffer = view.offers.find((o) => o.isDefault) ?? view.offers[0];
  // Foto quadrada do Google (Arq 43): pede a da foto principal em segundo plano, SEM esperar — quando o robô vier buscar a imagem (depois de ler esta página) ela já está pronta
  const seoImages = (seo as unknown as PublicProductForSeo).images;
  void warmSquareImage((seoImages.find((i) => i.isPrimary) ?? seoImages[0])?.url);
  const crumbs = [{ name: "Início", path: "/" }, { name: "Produtos", path: "/c" }, ...(view.category ? [{ name: view.category.name, path: `/c/${view.category.slug}` }] : []), { name: view.name, path: `/p/${view.slug}` }];
  return (<>
    <TrackEvent type="product_view" productId={seo.id} offerId={defaultOffer?.id} />
    <JsonLd data={[
      // Offer do schema = a MESMA oferta do feed do Merchant Center e do painel de compra (padrão com preço): preço e disponibilidade batem com a tela
      productJsonLd(seo as unknown as PublicProductForSeo, jsonLdOffer(view), gtin, rld),
      breadcrumbJsonLd(crumbs),
    ]} />
    <ProductView p={view} videos={videos} pickupBadge={pickupBadge} whatsappUrl={contact.whatsappUrl} related={related.map(tileFromCard)} freeShipping={freeShipping} partner={partner} cardPartner={cardPartner}
      questions={qs.enabled ? { items: qs.items, total: qs.total, all, page, loggedIn: !!me } : null}
      reviews={rs.enabled ? { summary: rs, items: rv.items, total: rv.total, stars, all: allRev, page: pageRev } : null} />
  </>);
}
