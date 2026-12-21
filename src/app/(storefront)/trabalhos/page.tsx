import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { breadcrumbJsonLd, pageMetadata } from "@/modules/seo/seo.service";
import { listPublishedCases, publishedCaseCount, publishedKindFilters } from "@/modules/portfolio/portfolio.public-repo";
import { JsonLd } from "@/components/store/json-ld";
import { ProjectCard } from "@/components/store/project-card";
import { pickSection, portfolioCaseView } from "@/components/store/home-content";
import { DEMO_CASES, DEMO_ENABLED } from "@/components/store/home-demo";
import { MAINTENANCE_LINK_LABEL } from "@config/maintenance-page";
import { PORTFOLIO_PAGE } from "@config/portfolio";

/**
 * PROJETOS (antes "Trabalhos"; mesmo cadastro, mesmo painel, mesmos endereços — decisão 21/12: coordenacao/portfolio/2026-12-21-projetos-pr1/processo/decisao-projetos-x-trabalhos.md) — página pública com TODOS os tipos de serviço (os do painel — tabela editável; TRABALHOS_E_MANUTENCAO.md §12).
 * Filtro por tipo com LINKS (`?tipo=<código estável do tipo>`), sem JavaScript e sem depender de passar o mouse; só aparece tipo ATIVO
 * com trabalho publicado, na ordem do painel e com o nome que o dono deu. O endereço com filtro aponta o canonical para `/trabalhos` (uma página só para o Google). Leitura só pelo `public-repo`
 * (só publicado). A página de cada projeto continua em `/manutencao/trabalhos/<slug>`.
 */
const CONTAINER = "mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8";
type Props = { searchParams: Promise<{ tipo?: string }> };

/** Indexável só com trabalho publicado (revisão r220 B-3): sem nenhum, a página existe (link do rodapé) mas não vai ao Google. */
export const generateMetadata = async () => pageMetadata({ title: PORTFOLIO_PAGE.title, absoluteTitle: PORTFOLIO_PAGE.absoluteTitle,
  description: PORTFOLIO_PAGE.description, path: "/trabalhos", index: (await publishedCaseCount()) > 0 });

export default async function PortfolioPage({ searchParams }: Props) {
  const { tipo } = await searchParams;
  const [kinds, total] = await Promise.all([publishedKindFilters(), publishedCaseCount()]);
  const kind = kinds.find((k) => k.code === tipo) ?? null;                            // tipo inventado/desativado = "Todos"
  const published = await listPublishedCases(undefined, kind ? { kind: kind.code } : {});
  const cases = pickSection(published.map(portfolioCaseView), kind ? [] : DEMO_CASES, DEMO_ENABLED);
  const chip = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium";

  return (<div data-layout="full" className={`${CONTAINER} pb-16`}>
    <JsonLd data={breadcrumbJsonLd([{ name: "Início", path: "/" }, { name: "Projetos", path: "/trabalhos" }])} />
    <nav aria-label="Trilha de navegação" className="pt-6 text-sm text-st-muted">
      <ol className="flex flex-wrap items-center gap-1.5"><li><Link href="/" className="ui-link">Início</Link></li><li aria-hidden>›</li>
        <li aria-current="page" className="text-st-ink">Projetos</li></ol>
    </nav>
    <header className="max-w-3xl pt-5">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">Portfólio</p>
      <h1 className="mt-2 text-balance text-[2rem] font-semibold leading-tight tracking-tight sm:text-[2.5rem]">{PORTFOLIO_PAGE.heading}</h1>
      <p className="mt-3 leading-relaxed text-st-muted">{PORTFOLIO_PAGE.lead}</p>
      <Link href="/manutencao" className="ui-link mt-1 inline-flex min-h-11 items-center font-semibold">{MAINTENANCE_LINK_LABEL} em São Paulo</Link>
    </header>

    {kinds.length > 1 && <nav aria-label="Filtrar por tipo de serviço" className="-mx-4 mt-7 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
      {[null, ...kinds].map((k) => {
        const active = (k?.code ?? null) === (kind?.code ?? null);
        return (<Link key={k?.code ?? "todos"} href={k ? `/trabalhos?tipo=${encodeURIComponent(k.code)}` : "/trabalhos"} aria-current={active ? "page" : undefined} scroll={false}
          className={`${chip} ${active ? "border-st-ink bg-st-ink text-st-surface" : "border-st-line-strong bg-st-surface text-st-ink hover:border-st-ink"}`}>
          {k ? k.name : "Todos"}<span className={active ? "opacity-80" : "text-st-muted"}>{k ? k.count : total}</span>
        </Link>);
      })}
    </nav>}

    <section aria-label={kind ? `Projetos: ${kind.name}` : "Todos os projetos"} className="mt-7">
      {cases
        ? <>{cases.demo && <p className="mb-5 inline-flex rounded-full border border-dashed border-st-line-strong px-3 py-1 text-xs text-st-muted">Estrutura de exemplo — ilustrações, não são trabalhos reais; só em desenvolvimento</p>}
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {cases.items.map((c) => <li key={c.key}><ProjectCard item={c} /></li>)}
          </ul></>
        : <p className="rounded-2xl border border-st-line bg-st-surface p-6 text-st-muted">{kind ? "Nenhum projeto deste tipo publicado ainda." : "Nenhum projeto publicado ainda."}{kind && <>{" "}<Link href="/trabalhos" className="ui-link">Ver todos os projetos</Link></>}</p>}
    </section>

    <section aria-labelledby="cta-titulo" className="mt-12 grid gap-4 rounded-[1.25rem] border border-st-line bg-st-surface p-6 sm:p-7 md:grid-cols-[1fr_auto] md:items-center">
      <div><h2 id="cta-titulo" className="text-xl font-semibold tracking-tight">Quer um serviço assim no seu painel?</h2>
        <p className="mt-1 text-st-muted">Conte o que você precisa: instalação, conserto ou manutenção. A Infinity responde em minutos ou poucas horas.</p></div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link href="/orcamento" className="st-btn st-btn-primary">Pedir orçamento<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
        <Link href="/manutencao#solicitar" className="st-btn st-btn-secondary">Painel com defeito</Link>
      </div>
    </section>
  </div>);
}
