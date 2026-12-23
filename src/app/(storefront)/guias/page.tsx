import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/store/json-ld";
import { getGuideTexts, listPublishedGuides } from "@/modules/guides/guides.public-repo";
import { breadcrumbJsonLd, pageMetadata } from "@/modules/seo/seo.service";

/** Publicar ou tirar do ar vale na hora. */
export const dynamic = "force-dynamic";

/** Sem guia no ar a lista não existe (404). */
export async function generateMetadata() {
  const [guides, t] = await Promise.all([listPublishedGuides(), getGuideTexts()]);
  if (!guides.length) return { title: "Página não encontrada", robots: { index: false, follow: false } };
  return pageMetadata({ title: t.listSeoTitle, absoluteTitle: true, description: t.listSeoDescription, path: "/guias", index: true });
}

export default async function GuidesPage() {
  const [guides, t] = await Promise.all([listPublishedGuides(), getGuideTexts()]);
  if (!guides.length) notFound();
  return (<article className="mx-auto w-full max-w-3xl py-4 sm:py-8">
    <JsonLd data={breadcrumbJsonLd([{ name: "Início", path: "/" }, { name: "Guias", path: "/guias" }])} />
    <nav aria-label="Trilha de navegação" className="mb-4 text-sm text-st-muted">
      <ol className="flex flex-wrap items-center gap-1.5"><li><Link href="/" className="ui-link">Início</Link></li><li aria-hidden>›</li><li aria-current="page">Guias</li></ol>
    </nav>
    <header className="mb-6">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">{t.listEyebrow}</p>
      <h1 className="mt-2 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{t.listTitle}</h1>
      <p className="mt-3 text-st-muted">{t.listIntro}</p>
    </header>
    <ul className="grid gap-3">{guides.map((g) => (<li key={g.id}>
      <Link href={`/guias/${g.slug}`} className="grid gap-1.5 rounded-[1.25rem] border border-st-line bg-st-surface p-5 hover:border-st-line-strong">
        <span className="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-st-muted">{g.kind === "defeito" ? "Defeito" : "Peça"}</span>
        <span className="text-lg font-semibold">{g.cardTitle}</span>
        <span className="text-sm text-st-muted">{g.cardSummary}</span>
        <span className="ui-link justify-self-start text-sm">{t.readLabel} →</span>
      </Link>
    </li>))}</ul>
    <aside className="mt-8 flex flex-col gap-4 rounded-[1.25rem] border border-st-line bg-st-soft p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div><p className="font-semibold">{t.ctaTitle}</p><p className="mt-1 text-sm text-st-muted">{t.ctaText}</p></div>
      <Link href="/manutencao" className="st-btn st-btn-primary shrink-0 whitespace-normal text-center">{t.ctaButton}</Link>
    </aside>
  </article>);
}
