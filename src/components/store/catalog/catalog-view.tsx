import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, ChevronRight, PackageSearch, Search, Wrench, X } from "lucide-react";
import { searchExamples } from "@config/storefront";
import { MAINTENANCE_START_HREF } from "@config/maintenance";
import { MAINTENANCE_LINK_LABEL } from "@config/maintenance-page";
import { categoryServiceText } from "@config/category-service";
import { BulkBuyNotice } from "@/components/store/bulk-buy-notice";
import { activeFilterCount, catalogHref, type CatalogQuery } from "@/modules/catalog/catalog.query";
import type { CatalogFacets, PublicCard, PublicSearchMeta } from "@/modules/catalog/catalog.service";
import { TileGrid } from "../product-tile";
import type { ProductPartner } from "../partner/partner-ui";
import { tileFromCard, type TileItem } from "../tile-model";
import { FiltersShell } from "./filters-shell";
import { SortSelect } from "./sort-select";
import { activeChips, categoryNav, emptyKind, formatAttributeValue, showDemo, sortOptions, type CatalogMode, type EmptyKind } from "./catalog-view-model";

const CONTAINER = "mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8";
const MAINTENANCE_HREF = MAINTENANCE_START_HREF;

type Props = {
  mode: CatalogMode; basePath: string; state: CatalogQuery;
  result: { items: PublicCard[]; total: number; page: number; pageSize: number; facets: CatalogFacets };
  category?: { name: string; slug: string; description: string | null } | null;
  /** fixture visual da Home (só dev); a regra de quando aparece é `showDemo`. */
  demo: { enabled: boolean; items: TileItem[] };
  /** metadados públicos da busca (sugestão de grafia, categorias relacionadas, sinal de problema) — só em /buscar */
  search?: PublicSearchMeta | null;
  /** número da loja (`storeContact().whatsappUrl`) para o aviso de compra em quantidade; sem ele o aviso leva ao orçamento */
  whatsappUrl?: string | null;
  /** Arq 49: parceiro do link (preço cortado nos cartões); null = preço cheio */
  partner?: ProductPartner | null;
  /** Linha "Veja o guia" abaixo dos produtos da categoria (só com o guia no ar) */
  guideLines?: { lead: string; link: string; href: string }[];
};

/** Visão única do catálogo — `/c`, `/c/<categoria>` e `/buscar` usam esta mesma base (grade, filtros, ordem, vazio). */
export function CatalogView({ mode, basePath, state, result, category, demo, search, whatsappUrl = null, partner = null, guideLines = [] }: Props) {
  const { facets, total, items, page, pageSize } = result;
  const filters = activeFilterCount(state);
  const chips = activeChips(basePath, state, facets, mode);
  const sort = sortOptions(basePath, state, facets.hasPrices);
  const empty = emptyKind(mode, state, total, items.length);
  const demoItems = showDemo(mode, state, total, demo.enabled) ? demo.items : null;
  const title = mode === "category" ? category!.name : mode === "search" ? (state.q ? `Resultados para “${state.q}”` : "Buscar produtos") : "Produtos";
  const countText = demoItems ? "Nenhum produto publicado ainda" : `${total} ${total === 1 ? "produto" : "produtos"}`;
  // Busca: no catálogo geral vai para /buscar; dentro da categoria busca nela mesma. Filtros atuais vão junto.
  const searchAction = mode === "category" ? basePath : "/buscar";
  // categorias de manutenção: texto e link do serviço ABAIXO dos produtos (no celular o foco são os produtos — SEO.md §15)
  const service = mode === "category" && category ? categoryServiceText(category.slug) : null;

  return (<div data-layout="full" className={`${CONTAINER} pb-6 pt-6 md:pt-8`}>
    {/* ===== Cabeçalho ===== */}
    <nav aria-label="Trilha" className="mb-3 flex flex-wrap items-center gap-1 text-sm text-st-muted">
      <Link href="/" className="inline-flex min-h-10 items-center hover:text-st-ink"><span className="st-link py-0.5">Início</span></Link>
      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
      {mode === "catalog" ? <span aria-current="page" className="text-st-ink">Produtos</span>
        : <Link href="/c" className="inline-flex min-h-10 items-center hover:text-st-ink"><span className="st-link py-0.5">Produtos</span></Link>}
      {mode !== "catalog" && <><ChevronRight className="h-3.5 w-3.5" aria-hidden /><span aria-current="page" className="max-w-[60vw] truncate text-st-ink">{mode === "category" ? category!.name : "Busca"}</span></>}
    </nav>
    <div className="mb-6 flex flex-col gap-4 md:mb-8 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <h1 className="text-balance text-[1.75rem] font-semibold leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-4xl">{title}</h1>
        {mode === "category" && category?.description && <p className="mt-2 max-w-2xl text-st-muted">{category.description}</p>}
        {!(mode === "search" && !state.q) && <p className="mt-2 text-sm text-st-muted" aria-live="polite">{countText}</p>}
      </div>
      <form action={searchAction} role="search" className="w-full lg:max-w-md">
        <label htmlFor="busca-catalogo" className="sr-only">{mode === "category" ? `Buscar em ${category!.name}` : "Buscar produtos"}</label>
        <div className="group relative">
          <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-st-muted group-focus-within:text-st-ink" />
          <input id="busca-catalogo" name="q" type="search" defaultValue={state.q ?? ""} maxLength={80} autoComplete="off"
            placeholder={mode === "category" ? `Buscar em ${category!.name}` : "Nome ou código (ex.: P3.9, MRV208)"}
            className="h-12 w-full rounded-full border border-st-line bg-st-surface pl-11 pr-28 text-[0.95rem] text-st-ink outline-none transition-[border-color,box-shadow] placeholder:text-st-muted hover:border-st-line-strong focus:border-st-ink focus:shadow-[0_0_0_4px_color-mix(in_srgb,var(--st-b)_14%,transparent)]" />
          {state.brandSlug && <input type="hidden" name="marca" value={state.brandSlug} />}
          {Object.entries(state.attributes).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          {state.onlyAvailable && <input type="hidden" name="disp" value="1" />}
          <button className="st-btn st-btn-primary absolute right-1 top-1/2 min-h-10 -translate-y-1/2 px-4 text-sm">Buscar</button>
        </div>
      </form>
    </div>

    <FiltersShell activeCount={filters} mobileBar={<SortSelect id="ordem-celular" options={sort.options} current={sort.current} />}
      panel={<FacetPanel state={state} facets={facets} basePath={basePath} currentCategory={category?.slug ?? null} demoEnabled={demo.enabled} filters={filters} />}>
      {/* barra do desktop: ordenação */}
      <div className="mb-4 hidden items-center justify-between gap-4 lg:flex">
        <p className="text-sm text-st-muted">{demoItems ? "Exemplos de layout" : empty ? "" : `Mostrando ${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + items.length} de ${total}`}</p>
        <SortSelect id="ordem-desktop" options={sort.options} current={sort.current} />
      </div>

      {chips.length > 0 && <ul aria-label="Filtros ativos" className="mb-5 flex flex-wrap items-center gap-2">
        {chips.map((c) => <li key={c.key}><Link href={c.href} aria-label={`Remover ${c.label}`}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-st-line-strong bg-st-surface py-1 pl-3.5 pr-2.5 text-sm transition-colors hover:border-st-ink">
          <span className="max-w-[16rem] truncate">{c.label}</span><X className="h-3.5 w-3.5 text-st-muted" aria-hidden /></Link></li>)}
        {filters > 0 && <li><Link href={catalogHref(basePath, state, { clearFilters: true })} className="inline-flex min-h-10 items-center px-2 text-sm font-medium text-st-muted hover:text-st-ink"><span className="st-link py-0.5">Limpar filtros</span></Link></li>}
      </ul>}

      {demoItems && <p className="mb-5 inline-flex max-w-full rounded-full border border-dashed border-st-line-strong px-3 py-1 text-xs text-st-muted">
        Produtos de exemplo — só em desenvolvimento. Busca e filtros atuam sobre o catálogo real.</p>}

      {search?.didYouMean && state.q && <p className="mb-5 rounded-xl bg-st-soft px-4 py-3 text-sm" role="note">
        Você quis dizer <Link href={catalogHref(basePath, state, { q: search.didYouMean })} className="ui-link [overflow-wrap:anywhere]">{search.didYouMean}</Link>?
        {total > 0 && <span className="text-st-muted"> Mostrando os resultados para “{state.q}”.</span>}</p>}

      {demoItems ? <TileGrid items={demoItems} layout="sidebar" />
        : empty ? <EmptyState kind={empty} mode={mode} state={state} basePath={basePath} category={category?.name ?? null} search={search ?? null} />
        : <TileGrid items={items.map(tileFromCard)} layout="sidebar" partner={partner} />}

      {!empty && total > pageSize && <Pagination basePath={basePath} state={state} page={page} pages={Math.ceil(total / pageSize)} />}
      {!empty && <HelpBand />}
      {/* compra em quantidade (06/12/2026): depois da lista e da ajuda, nunca antes dos produtos (no celular o foco são os produtos) */}
      {!empty && <BulkBuyNotice variant="card" whatsappUrl={whatsappUrl} className="mt-4" />}
      {service && <p className="mt-6 max-w-2xl text-sm leading-relaxed text-st-muted">{service.note}{" "}
        <Link href="/manutencao" className="ui-link inline-flex min-h-11 items-center font-semibold">{MAINTENANCE_LINK_LABEL}: como funciona</Link></p>}
      {guideLines.map((g) => <p key={g.href} className="mt-6 rounded-[1.25rem] border border-st-line bg-st-surface px-5 py-4">{g.lead}{" "}
        <Link href={g.href} className="ui-link inline-flex min-h-11 items-center font-semibold">{g.link} →</Link></p>)}
    </FiltersShell>
  </div>);
}

/** Painel de filtros — só facetas com dado real. Cada opção é um link (estado na URL). */
function FacetPanel({ state, facets, basePath, currentCategory, demoEnabled, filters }:
  { state: CatalogQuery; facets: CatalogFacets; basePath: string; currentCategory: string | null; demoEnabled: boolean; filters: number }) {
  const cats = categoryNav(state, facets, currentCategory, demoEnabled);
  return (<div className="grid gap-7 text-sm">
    {filters > 0 && <Link href={catalogHref(basePath, state, { clearFilters: true })} className="inline-flex min-h-10 items-center gap-1.5 self-start font-medium text-st-muted hover:text-st-ink">
      <X className="h-4 w-4" aria-hidden /><span className="st-link py-0.5">Limpar filtros ({filters})</span></Link>}

    <FacetGroup title="Categorias">
      {cats.preview && <p className="mb-2 rounded-lg border border-dashed border-st-line-strong px-2.5 py-1.5 text-xs text-st-muted">Prévia: categorias reais ainda sem produto publicado (só em desenvolvimento).</p>}
      <FacetLink href={cats.all.href} current={cats.all.current} label="Todas as categorias" />
      {cats.items.map((c) => <FacetLink key={c.slug} href={c.href} current={c.current} label={c.name} count={cats.preview ? undefined : c.count} />)}
    </FacetGroup>

    <FacetGroup title="Disponibilidade">
      <FacetLink href={catalogHref(basePath, state, { onlyAvailable: !state.onlyAvailable })} current={state.onlyAvailable} label="Só disponíveis para compra" toggle />
    </FacetGroup>

    {facets.brands.length > 0 && <FacetGroup title="Marca">
      {facets.brands.map((b) => { const on = state.brandSlug === b.slug;
        return <FacetLink key={b.slug} href={catalogHref(basePath, state, { brandSlug: on ? null : b.slug })} current={on} label={b.name} count={b.count} toggle />; })}
    </FacetGroup>}

    {facets.attributes.map((a) => <FacetGroup key={a.slug} title={a.name}>
      {a.values.map((v) => { const on = state.attributes[a.slug]?.toLowerCase() === v.value.toLowerCase();
        return <FacetLink key={v.value} href={catalogHref(basePath, state, { attributes: { [a.slug]: on ? null : v.value } })} current={on} label={formatAttributeValue(v.value, a.unit)} count={v.count} toggle />; })}
    </FacetGroup>)}

    {demoEnabled && facets.attributes.length === 0 && <p className="rounded-lg border border-dashed border-st-line-strong px-2.5 py-2 text-xs leading-relaxed text-st-muted">
      Filtros por pitch, ambiente, tensão e compatibilidade já existem no modelo e aparecem aqui quando os produtos publicados tiverem esses dados. (Aviso só em desenvolvimento.)</p>}
  </div>);
}

function FacetGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (<section><h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{title}</h2><ul className="grid gap-0.5">{children}</ul></section>);
}

/** Opção de filtro. Estado selecionado com marca + texto (não só cor); `toggle` mostra caixa de seleção. */
function FacetLink({ href, label, current, count, toggle = false }: { href: string; label: string; current: boolean; count?: number; toggle?: boolean }) {
  return (<li><Link href={href} aria-current={current && !toggle ? "page" : undefined} scroll={false}
    className={`group flex min-h-11 items-center gap-2.5 rounded-xl px-2.5 transition-colors hover:bg-st-soft ${current ? "font-semibold text-st-ink" : "text-st-muted hover:text-st-ink"}`}>
    {toggle && <span aria-hidden className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${current ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line-strong bg-st-surface group-hover:border-st-ink"}`}>
      {current && <Check className="h-3 w-3" strokeWidth={3} />}</span>}
    <span className="min-w-0 flex-1 leading-snug">{label}{toggle && current && <span className="sr-only"> (selecionado — remover)</span>}</span>
    {count != null && <span className="shrink-0 text-xs tabular-nums text-st-muted">{count}</span>}
    {!toggle && current && <Check className="h-4 w-4 shrink-0" aria-hidden />}
  </Link></li>);
}

function Pagination({ basePath, state, page, pages }: { basePath: string; state: CatalogQuery; page: number; pages: number }) {
  const shown = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1);
  const btn = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3 text-sm transition-colors";
  return (<nav aria-label="Paginação" className="mt-10 flex flex-wrap items-center justify-center gap-2">
    {page > 1 && <Link href={catalogHref(basePath, state, { page: page - 1 })} className={`${btn} gap-1.5 border-st-line bg-st-surface hover:border-st-ink`}><ArrowLeft className="h-4 w-4" aria-hidden />Anterior</Link>}
    {shown.map((n, i) => (<span key={n} className="contents">
      {i > 0 && n - shown[i - 1] > 1 && <span aria-hidden className="px-1 text-st-muted">…</span>}
      <Link href={catalogHref(basePath, state, { page: n })} aria-current={n === page ? "page" : undefined} aria-label={`Página ${n}`}
        className={`${btn} ${n === page ? "border-st-ink bg-st-ink text-st-bg" : "border-st-line bg-st-surface hover:border-st-ink"}`}>{n}</Link></span>))}
    {page < pages && <Link href={catalogHref(basePath, state, { page: page + 1 })} className={`${btn} gap-1.5 border-st-line bg-st-surface hover:border-st-ink`}>Próxima<ArrowRight className="h-4 w-4" aria-hidden /></Link>}
  </nav>);
}

const EMPTY_TEXT: Record<EmptyKind, { title: string; text: string }> = {
  prompt: { title: "O que você procura?", text: "Busque pelo nome, pelo código impresso na peça ou pela aplicação." },
  search: { title: "Não encontramos produtos para essa busca.", text: "Confira a grafia, tente só o código (ex.: MRV208) ou navegue pelas categorias." },
  filters: { title: "Nenhum produto com esses filtros.", text: "Remova algum filtro para ver mais resultados." },
  category: { title: "Ainda não há produtos publicados nesta categoria.", text: "Veja o catálogo completo ou peça ajuda para encontrar a peça." },
  catalog: { title: "O catálogo está sendo preparado.", text: "Enquanto isso, peça um orçamento: retornamos com a indicação e os valores." },
  page: { title: "Esta página não existe.", text: "Volte para a primeira página dos resultados." },
};

function EmptyState({ kind, mode, state, basePath, category, search }: { kind: EmptyKind; mode: CatalogMode; state: CatalogQuery; basePath: string; category: string | null; search: PublicSearchMeta | null }) {
  const t = EMPTY_TEXT[kind];
  const problem = kind === "search" && !!search?.problemLike;
  const primary = kind === "search" ? { href: catalogHref(mode === "search" ? "/c" : basePath, state, { q: null }), label: "Limpar busca" }
    : kind === "filters" ? { href: catalogHref(basePath, state, { clearFilters: true }), label: "Limpar filtros" }
    : kind === "page" ? { href: catalogHref(basePath, state, { page: 1 }), label: "Ir para a primeira página" }
    : kind === "category" ? { href: "/c", label: "Ver todos os produtos" } : null;
  return (<div className="rounded-[1.25rem] border border-st-line bg-st-surface px-5 py-10 text-center sm:px-10 sm:py-14">
    <span aria-hidden className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-st-soft"><PackageSearch className="h-6 w-6" /></span>
    <h2 className="mx-auto mt-4 max-w-md text-balance text-xl font-semibold tracking-tight">{t.title}</h2>
    <p className="mx-auto mt-2 max-w-md text-st-muted">{kind === "category" && category ? `Ainda não há produtos publicados em ${category}.` : problem ? "Parece a descrição de um problema no painel. A manutenção guiada ajuda a identificar a peça ou o conserto." : t.text}</p>
    {problem && <Link href={MAINTENANCE_HREF} className="st-btn st-btn-primary mx-auto mt-5 w-full sm:w-auto"><Wrench className="h-4 w-4" aria-hidden />Descrever o problema na manutenção</Link>}
    {kind === "search" && search && search.relatedCategories.length > 0 && <div className="mt-5">
      <p className="text-sm font-medium">Categorias relacionadas</p>
      <ul className="mt-2 flex flex-wrap justify-center gap-2">{search.relatedCategories.map((c) => <li key={c.slug}>
        <Link href={`/c/${c.slug}`} className="inline-flex min-h-10 items-center rounded-full border border-st-line bg-st-bg px-3.5 text-sm transition-colors hover:border-st-ink">{c.name}</Link></li>)}</ul></div>}
    {kind === "prompt" && <div className="mt-5 flex flex-wrap justify-center gap-2">
      {searchExamples.map((q) => <Link key={q} href={`/buscar?q=${encodeURIComponent(q)}`} className="inline-flex min-h-10 items-center rounded-full border border-st-line bg-st-bg px-3.5 text-sm transition-colors hover:border-st-ink">{q}</Link>)}</div>}
    <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row sm:flex-wrap">
      {primary && <Link href={primary.href} className="st-btn st-btn-primary w-full sm:w-auto">{primary.label}</Link>}
      {kind !== "prompt" && kind !== "page" && <>
        <Link href="/c" className="st-btn st-btn-secondary w-full sm:w-auto">Ver categorias</Link>
        <Link href="/orcamento" className="st-btn w-full text-st-ink hover:bg-st-soft sm:w-auto"><PackageSearch className="h-4 w-4" aria-hidden />Pedir ajuda para identificar</Link>
        <Link href={MAINTENANCE_HREF} className="st-btn w-full text-st-ink hover:bg-st-soft sm:w-auto"><Wrench className="h-4 w-4" aria-hidden />Manutenção de painéis</Link>
      </>}
    </div>
  </div>);
}

/** Ajuda discreta ao fim da lista (cliente que não sabe o nome técnico). */
function HelpBand() {
  return (<aside aria-label="Ajuda para encontrar a peça" className="mt-10 flex flex-col gap-4 rounded-[1.25rem] border border-st-line bg-st-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
    <div><p className="font-semibold">Não sabe qual peça precisa?</p>
      <p className="mt-1 text-sm text-st-muted">Informe o código da peça ou o modelo do painel — ou descreva o defeito.</p></div>
    <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
      <Link href="/orcamento" className="st-btn st-btn-secondary min-h-11 text-sm">Pedir ajuda<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
      <Link href={MAINTENANCE_HREF} className="st-btn min-h-11 text-sm text-st-ink hover:bg-st-soft"><Wrench className="h-4 w-4" aria-hidden />Manutenção</Link>
    </div>
  </aside>);
}
