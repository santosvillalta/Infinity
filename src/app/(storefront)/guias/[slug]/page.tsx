import { notFound, permanentRedirect } from "next/navigation";
import { GuideArticle } from "@/components/store/guides/guide-article";
import { JsonLd } from "@/components/store/json-ld";
import { getGuideTexts, getPublishedGuide, listPublishedGuides, resolveOldGuideSlug } from "@/modules/guides/guides.public-repo";
import { breadcrumbJsonLd, pageMetadata } from "@/modules/seo/seo.service";

/** Publicar, tirar do ar ou trocar o endereço vale na hora. */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const g = await getPublishedGuide((await params).slug);
  if (!g) return { title: "Guia não encontrado", robots: { index: false, follow: false } };
  return pageMetadata({ title: g.doc.seoTitle, absoluteTitle: true, description: g.doc.seoDescription, path: `/guias/${g.slug}`, index: true });
}

export default async function GuidePage({ params }: Props) {
  const { slug } = await params;
  const g = await getPublishedGuide(slug);
  if (!g) {
    const to = await resolveOldGuideSlug(slug);
    if (to) permanentRedirect(`/guias/${to}`);
    notFound();
  }
  const [t, all] = await Promise.all([getGuideTexts(), listPublishedGuides()]);
  const d = g.doc;
  const others = all.filter((o) => o.id !== g.id).map((o) => ({ label: o.cardTitle, href: `/guias/${o.slug}` }));
  return (<article className="mx-auto w-full max-w-3xl py-4 sm:py-8">
    <JsonLd data={breadcrumbJsonLd([{ name: "Início", path: "/" }, { name: "Guias", path: "/guias" }, { name: d.crumb, path: `/guias/${g.slug}` }])} />
    <GuideArticle doc={d} blocks={d.blocks} answerLabel={t.answerLabel} othersTitle={t.othersTitle} others={others} />
  </article>);
}
