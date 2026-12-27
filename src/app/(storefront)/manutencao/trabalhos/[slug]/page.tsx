import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { storeContact } from "@/modules/catalog/catalog.service";
import { breadcrumbJsonLd, pageMetadata, portfolioCaseSeo } from "@/modules/seo/seo.service";
import { getPublishedCase, listPublishedCases, type PublicMedia } from "@/modules/portfolio/portfolio.public-repo";
import { JsonLd } from "@/components/store/json-ld";
import { NavSectionHint } from "@/components/store/nav-section-hint";
import { PortfolioCard } from "@/components/store/portfolio-card";
import { ScrollVideo } from "@/components/store/scroll-video";
import { SafeImg } from "@/components/store/safe-img";
import { LedPanelArt } from "@/components/store/led-panel-art";
import { portfolioCaseView } from "@/components/store/home-content";
import { MAINTENANCE_LINK_LABEL, MAINTENANCE_WHATSAPP } from "@config/maintenance-page";
import { kindText, PORTFOLIO_PHASE_LABEL, PORTFOLIO_PHASES } from "@config/portfolio";

const CONTAINER = "mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8";
type Props = { params: Promise<{ slug: string }> };

/** Só trabalho PUBLICADO tem página; rascunho, tirado do ar ou endereço inventado = 404. Indexação: a mesma chave da loja (SEARCH_INDEXING). */
export async function generateMetadata({ params }: Props) {
  const c = await getPublishedCase((await params).slug);
  if (!c) return { title: "Trabalho não encontrado", robots: { index: false, follow: false } };
  const cover = c.media.find((m) => m.phase === "after" && !m.video) ?? c.media.find((m) => !m.video);
  return pageMetadata({ ...portfolioCaseSeo(c), path: `/manutencao/trabalhos/${c.slug}`, index: true,
    ...(cover ? { images: [{ url: cover.src, alt: cover.alt }] } : {}) });
}

function Media({ m }: { m: PublicMedia }) {
  return (<figure className="m-0 overflow-hidden rounded-2xl border border-st-line bg-st-surface">
    {m.video
      ? <ScrollVideo src={m.src} poster={m.poster} alt={m.alt} width={m.width} height={m.height} durationMs={m.durationMs} className="aspect-[16/10]" />
      : <div className="aspect-[16/10] bg-[#0c0d10]"><SafeImg src={m.src} alt={m.alt} width={m.width} height={m.height} loading="lazy" decoding="async" className="h-full w-full object-contain"
          fallback={<LedPanelArt id={`f-${m.id}`} label={false} className="h-full w-full" />} /></div>}
    <figcaption className="px-4 py-2.5 text-sm text-st-muted">{m.alt}{m.video ? " (vídeo sem som)" : ""}</figcaption>
  </figure>);
}

/**
 * Página de um trabalho (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §5.4 e §12): os dois textos com os nomes do TIPO (problema/solução
 * ou necessidade/o que foi feito), antes e depois, chamada e outros trabalhos. O endereço continua em /manutencao/trabalhos/ (já indexado).
 * Reparo não é projeto (R-225): a trilha e os "outros" seguem o tipo — manutenção passa por /manutencao, o resto por "Projetos" (/trabalhos).
 */
export default async function PortfolioCasePage({ params }: Props) {
  const c = await getPublishedCase((await params).slug);
  if (!c) notFound();
  const section = c.kind.maintenance ? { name: "Manutenção", path: "/manutencao", others: "Outros trabalhos de manutenção" } : { name: "Projetos", path: "/trabalhos", others: "Outros projetos" };
  const [contact, others] = await Promise.all([storeContact(), listPublishedCases(4, { maintenance: c.kind.maintenance })]);   // 3 outros + este, no máximo
  const more = others.filter((o) => o.id !== c.id).slice(0, 3).map(portfolioCaseView);
  const path = `/manutencao/trabalhos/${c.slug}`;
  const kt = kindText(c.kind);
  return (<div data-layout="full" className={`${CONTAINER} pb-16`}>
    <JsonLd data={breadcrumbJsonLd([{ name: "Início", path: "/" }, { name: section.name, path: section.path }, { name: c.panelType, path }])} />
    <NavSectionHint section={c.kind.maintenance ? "manutencao" : "projetos"} />
    <nav aria-label="Trilha de navegação" className="pt-6 text-sm text-st-muted">
      <ol className="flex flex-wrap items-center gap-1.5"><li><Link href="/" className="ui-link">Início</Link></li><li aria-hidden>›</li>
        <li><Link href={section.path} className="ui-link">{section.name}</Link></li><li aria-hidden>›</li><li aria-current="page" className="text-st-ink">{c.kind.maintenance ? "Trabalho" : "Projeto"}</li></ol>
    </nav>
    <header className="max-w-3xl pt-5">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{c.kind.name}</p>
      <h1 className="mt-2 text-balance text-[2rem] font-semibold leading-tight tracking-tight sm:text-[2.5rem]">{c.panelType}</h1>
    </header>
    <div className="mt-5 grid gap-3.5 md:grid-cols-2">
      {[[kt.problem, c.problem], [kt.solution, c.solution]].map(([t, v]) => (
        <section key={t} className="rounded-2xl border border-st-line bg-st-surface p-5"><h2 className="text-xs font-bold uppercase tracking-[0.1em] text-st-muted">{t}</h2>
          <p className="mt-2 leading-relaxed">{v}</p></section>))}
    </div>
    <div className="mt-9 grid gap-8 lg:grid-cols-2">
      {PORTFOLIO_PHASES.map((p) => (<section key={p} aria-labelledby={`fase-${p}`}>
        <h2 id={`fase-${p}`} className="mb-3.5 flex items-center gap-2.5 text-xl font-semibold"><span aria-hidden className={`h-2.5 w-2.5 rounded-full ${p === "before" ? "bg-[var(--st-r)]" : "bg-[var(--st-g-ui)]"}`} />{PORTFOLIO_PHASE_LABEL[p]}</h2>
        <div className="grid gap-3.5">{c.media.filter((m) => m.phase === p).map((m) => <Media key={m.id} m={m} />)}</div>
      </section>))}
    </div>
    <section aria-labelledby="cta-titulo" className="mt-10 grid gap-4 rounded-[1.25rem] border border-st-line bg-st-surface p-6 sm:p-7 md:grid-cols-[1fr_auto] md:items-center">
      <div><h2 id="cta-titulo" className="text-xl font-semibold tracking-tight">Seu painel está assim?</h2>
        <p className="mt-1 text-st-muted">Conte o que está vendo e mande fotos. A Infinity responde em minutos ou poucas horas.</p>
        <Link href="/manutencao" className="ui-link mt-1 inline-flex min-h-11 items-center font-semibold">{MAINTENANCE_LINK_LABEL}: como funciona</Link></div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link href="/manutencao#solicitar" className="st-btn st-btn-primary">Descrever o problema<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
        {contact.whatsappUrl && <a href={`${contact.whatsappUrl}?text=${encodeURIComponent(MAINTENANCE_WHATSAPP)}`} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary">
          <WhatsAppIcon className="h-4 w-4" />WhatsApp</a>}
      </div>
    </section>
    {more.length > 0 && <section aria-labelledby="outros-titulo" className="mt-12">
      <h2 id="outros-titulo" className="mb-5 text-xl font-semibold tracking-tight">{section.others}</h2>
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:gap-5 md:overflow-visible md:px-0">
        {more.map((o) => <li key={o.key} className="w-[84%] shrink-0 snap-start sm:w-[60%] md:w-auto"><PortfolioCard item={o} /></li>)}
      </ul>
    </section>}
  </div>);
}
