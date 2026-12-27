import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { GuideBlocks, GuideLinkList, Inline } from "@/components/store/guides/guide-blocks";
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
    <nav aria-label="Trilha de navegação" className="mb-4 text-sm text-st-muted">
      <ol className="flex flex-wrap items-center gap-1.5"><li><Link href="/" className="ui-link">Início</Link></li><li aria-hidden>›</li>
        <li><Link href="/guias" className="ui-link">Guias</Link></li><li aria-hidden>›</li><li aria-current="page">{d.crumb}</li></ol>
    </nav>
    <header className="mb-5">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">{d.kind === "defeito" ? "Guia de defeito" : "Guia de peça"}</p>
      <h1 className="mt-2 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{d.title}</h1>
    </header>
    <div className="rounded-2xl border border-l-4 border-st-line border-l-st-ink bg-st-surface px-5 py-4 leading-relaxed">
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">{t.answerLabel}</p>
      <p><Inline text={d.answer} /></p>
    </div>
    <GuideBlocks blocks={d.blocks} />
    <GuideLinkList title={t.othersTitle} items={others} />
  </article>);
}
