import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight, Cable, ClipboardCheck, Cpu, LayoutGrid, Lightbulb, MessageCircle, Package, PackageSearch, Plug, ReceiptText, Router, ScanSearch, Wrench, Zap } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { searchExamples, storefrontHome } from "@config/storefront";
import { MAINTENANCE_START_HREF } from "@config/maintenance";
import { MAINTENANCE_LINK_LABEL } from "@config/maintenance-page";
import { BulkBuyNotice } from "@/components/store/bulk-buy-notice";
import { homeCategories, homeData, storeContact } from "@/modules/catalog/catalog.service";
import { LedPanelArt } from "@/components/store/led-panel-art";
import { HeroLogoLight } from "@/components/store/hero-logo/hero-logo-light";
import { pickupExpressPublic } from "@/modules/pickup-express";
import { PickupHomeBlock } from "@/components/store/pickup-express/pickup-showcase";
import { currentPricePartner } from "@/components/store/partner/current-partner";
import { TileGrid } from "@/components/store/product-tile";
import { PortfolioCard } from "@/components/store/portfolio-card";
import { homeCategoryView, pickSection, portfolioCaseView, tileFromCard } from "@/components/store/home-content";
import { listPublishedCases } from "@/modules/portfolio/portfolio.public-repo";
import { DEMO_CASES, DEMO_ENABLED, DEMO_PRODUCTS } from "@/components/store/home-demo";
import { pageMetadata } from "@/modules/seo/seo.service";

/** Preço, estoque e disponibilidade mudam a cada visita: página sempre montada na hora (o layout da loja já lê cookies; B-2 da revisão do #166). */
export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { name } = await storeContact();
  return pageMetadata({ title: `${name} | Peças e manutenção para painéis de LED`, absoluteTitle: true, path: "/", index: true,
    description: "Pixels, módulos, receiver cards e componentes para painéis de LED, com orientação técnica e manutenção de painéis." });
}

const CONTAINER = "mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8";
const MAINTENANCE_HREF = MAINTENANCE_START_HREF;
/** Sintomas em linguagem leiga: o cliente descreve o que vê, não o nome da peça. */
const SYMPTOMS = ["Módulos apagados ou parte da tela escura", "Imagem piscando, falhando ou travando", "Cores incorretas, manchas ou linhas", "Não sei identificar o defeito"];
const CATEGORY_ICON: Record<string, LucideIcon> = {
  "pixels-lampadas": Lightbulb, "modulos-pcb": LayoutGrid, "placas-receptoras": Cpu, controladoras: Router,
  fontes: Zap, cabos: Cable, conectores: Plug, "kits-manutencao": Wrench,
};

function DemoNotice({ children }: { children: React.ReactNode }) {
  return <p className="mb-5 inline-flex max-w-full items-center rounded-full border border-dashed border-st-line-strong px-3 py-1 text-xs text-st-muted">{children}</p>;
}

/** `phoneCompact` (Arq 42): no celular a seção da vitrine perde o cabeçalho visual (o título continua no HTML, só para leitor de tela)
 *  e o link de "ver tudo" (o botão "Ver todos os produtos" fica no fim da grade) — os produtos sobem na tela. */
function SectionHead({ id, eyebrow, title, text, action, phoneCompact = false }: { id: string; eyebrow: string; title: string; text?: string; action?: { href: string; label: string }; phoneCompact?: boolean }) {
  return (<div className={`mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 md:mb-8 ${phoneCompact ? "max-md:mb-0" : ""}`}>
    <div className="max-w-2xl"><p className={`text-xs font-semibold uppercase tracking-[0.14em] text-st-muted ${phoneCompact ? "max-md:hidden" : ""}`}>{eyebrow}</p>
      <h2 id={id} className={`mt-1.5 text-2xl font-semibold tracking-tight sm:text-[1.75rem] ${phoneCompact ? "max-md:sr-only" : ""}`}>{title}</h2>
      {text && <p className="mt-2 text-st-muted">{text}</p>}</div>
    {action && <Link href={action.href} className={`inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-st-muted hover:text-st-ink ${phoneCompact ? "max-md:hidden" : ""}`}><span className="st-link py-0.5">{action.label}</span><ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>}
  </div>);
}

export default async function HomePage() {
  const [{ featured, latest }, cats, contact, published, partner] = await Promise.all([homeData(), homeCategories(storefrontHome.categorySlugs), storeContact(), listPublishedCases(3), currentPricePartner("cartoes")]);

  // Dado real sempre vence; a demonstração só preenche seção vazia em desenvolvimento.
  const categories = homeCategoryView(cats, DEMO_ENABLED);
  const products = pickSection([...featured, ...latest].slice(0, Math.max(storefrontHome.products, storefrontHome.productsMobile)).map(tileFromCard), DEMO_PRODUCTS, DEMO_ENABLED);
  // Trabalhos publicados no painel (tela Trabalhos); sem nenhum, a seção some (exemplos só em desenvolvimento)
  const cases = pickSection(published.map(portfolioCaseView), DEMO_CASES, DEMO_ENABLED);
  const attendance = contact.whatsappUrl
    ? { href: contact.whatsappUrl, external: true, text: "Fale pelo WhatsApp e tire dúvidas antes de comprar." }
    : { href: "/institucional/contato", external: false, text: "Veja os canais de contato e tire dúvidas antes de comprar." };

  const pickupOn = await pickupExpressPublic().catch(() => false);

  return (<div data-layout="full">
    {/* ===== 1. Hero: a Infinity como um todo ===== */}
    <section className="relative overflow-hidden border-b border-st-line bg-st-surface">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--st-line-strong)_1px,transparent_1px)] [background-size:22px_22px] opacity-50 [mask-image:radial-gradient(ellipse_at_75%_40%,black,transparent_70%)]" />
      <div className={`${CONTAINER} relative grid items-center gap-10 pb-4 pt-5 md:pb-10 md:pt-14 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:pb-16 lg:pt-20`}>
        <div>
          <p className="hidden items-center gap-2 rounded-full border border-st-line bg-st-bg px-3 py-1 text-xs font-medium text-st-muted md:inline-flex">
            <span aria-hidden className="flex gap-0.5"><i className="h-1.5 w-1.5 rounded-full bg-[var(--st-r)]" /><i className="h-1.5 w-1.5 rounded-full bg-[var(--st-g)]" /><i className="h-1.5 w-1.5 rounded-full bg-[var(--st-b)]" /></span>
            {contact.name} · painéis de LED
          </p>
          <h1 className="text-balance text-[1.5rem] font-semibold leading-[1.12] tracking-tight md:mt-5 md:text-5xl md:leading-[1.08] lg:text-[3.35rem]">
            Peças, componentes e soluções para painéis de LED.
          </h1>
          <p className="mt-2 line-clamp-2 max-w-xl text-sm leading-snug text-st-muted md:mt-5 md:line-clamp-none md:text-lg md:leading-relaxed">
            Pixels, módulos, receiver cards, controladoras e itens de reparo — com orientação técnica para encontrar a peça certa e manutenção quando o painel precisa.
          </p>
          {/* celular (< 768 px): dois botões curtos, para quem compra e para quem precisa de conserto (R-226, dono 27/12); sem atalhos de busca
              aqui — a vitrine está logo abaixo e a busca está no topo */}
          <div data-testid="hero-celular" className="mt-3 grid grid-cols-2 gap-2.5 md:hidden">
            <Link href="/c" className="st-btn st-btn-primary st-btn-duo">Comprar peças</Link>
            <Link href="/manutencao" className="st-btn st-btn-duo border border-st-ink text-st-ink"><Wrench className="h-4 w-4 shrink-0" aria-hidden />Consertar painel</Link>
          </div>
          <div className="mt-8 hidden gap-3 md:flex md:flex-row md:items-center">
            <Link href="/c" className="st-btn st-btn-primary w-full sm:w-auto">Ver produtos<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
            <Link href="#manutencao" className="st-btn w-full text-st-ink hover:bg-st-soft sm:w-auto"><Wrench className="h-4 w-4" aria-hidden />Manutenção de painéis</Link>
          </div>
          <div className="mt-8 hidden flex-wrap items-center gap-2 text-sm md:flex">
            <span className="mr-1 inline-flex items-center gap-1.5 text-st-muted"><ScanSearch className="h-4 w-4" aria-hidden />Busque por nome ou código:</span>
            {searchExamples.map((q) => <Link key={q} href={`/buscar?q=${encodeURIComponent(q)}`}
              className="inline-flex min-h-9 items-center rounded-full border border-st-line bg-st-bg px-3 text-st-ink transition-colors hover:border-st-ink">{q}</Link>)}
          </div>
        </div>
        {/* O ∞ da marca se encaixando em três cores (decoração), no quadro do antigo painel de LED. No celular, faixa baixa e discreta
            (HERO_ART_ON_PHONE em hero-logo-light.tsx) para as categorias quase não descerem. Arq 42: no celular a vitrine é o foco da página
            inicial, então a arte não aparece (HERO_ART_ON_PHONE = false: some e nada é baixado). */}
        <HeroLogoLight className="mx-auto -mt-4 max-w-lg sm:mt-0 lg:max-w-none" />
      </div>
    </section>

    {/* ===== 2. Categorias (celular: fileira de fichas que rola de lado; a partir de md: a grade de sempre) ===== */}
    {categories && <section id="categorias" aria-labelledby="categorias-titulo" className={`${CONTAINER} scroll-mt-40 pt-3 md:pt-16`}>
      <SectionHead id="categorias-titulo" eyebrow="Catálogo" title="Categorias" action={{ href: "/c", label: "Ver todos os produtos" }} phoneCompact />
      {categories.preview && <DemoNotice>Categorias reais, ainda sem produto publicado — aviso visível só em desenvolvimento</DemoNotice>}
      <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:thin] md:mx-0 md:grid md:grid-cols-3 md:gap-3 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-4">
        <li className="shrink-0 md:hidden"><Link href="/c" className="st-tile st-chip">Todos os produtos</Link></li>
        <li className="shrink-0 md:hidden"><Link href={MAINTENANCE_HREF} className="st-tile st-chip border-dashed"><Wrench className="mr-1.5 h-4 w-4" aria-hidden />Manutenção de painéis</Link></li>
        {categories.items.map((c) => { const Icon = CATEGORY_ICON[c.slug] ?? Package;
          // md+: ícone e nome em cartão (de md a lg, ícone ao lado do nome); celular: ficha só de texto (st-chip, ver globals.css)
          return (<li key={c.slug} className="max-md:shrink-0"><Link href={c.href} className="st-tile st-chip h-full">
            <span aria-hidden className="st-tile-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-st-soft max-md:hidden"><Icon className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1 whitespace-nowrap text-[0.93rem] font-medium leading-snug md:whitespace-normal">{c.name}</span>
            <ArrowRight className="st-shift hidden h-4 w-4 shrink-0 text-st-muted md:block" aria-hidden />
          </Link></li>); })}
      </ul>
    </section>}

    {/* ===== 3. Produtos ===== */}
    {products && <section aria-labelledby="produtos-titulo" className={`${CONTAINER} pt-2 md:pt-16`}>
      <SectionHead id="produtos-titulo" eyebrow="Loja" title="Produtos em destaque" action={{ href: "/c", label: "Ver catálogo" }} phoneCompact />
      {products.demo && <DemoNotice>Produtos de exemplo — só em desenvolvimento; somem quando houver catálogo publicado</DemoNotice>}
      <TileGrid items={products.items} mobileLimit={storefrontHome.productsMobile} desktopLimit={storefrontHome.products} priorityCount={storefrontHome.productsPriority} partner={partner} />
      <div className="mt-6 flex justify-center lg:hidden"><Link href="/c" className="st-btn st-btn-secondary w-full sm:w-auto">Ver todos os produtos<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link></div>
    </section>}

    {/* Retirada expressa: depois da vitrine (Arq 42, "sim" do dono em 19/11); a faixa amarela "Precisa hoje?" continua no topo de todas as páginas */}
    {pickupOn && <PickupHomeBlock containerClass={CONTAINER} />}

    {/* ===== 4. Manutenção: especialidade, integrada à página ===== */}
    <section id="manutencao" aria-labelledby="manutencao-titulo" className={`${CONTAINER} scroll-mt-40 pt-14 md:pt-20`}>
      <div className="st-band relative overflow-hidden rounded-[1.75rem]">
        <div aria-hidden className="st-rgb-line absolute inset-x-0 top-0 opacity-80" />
        <div className="grid items-center gap-8 p-6 sm:p-10 lg:grid-cols-[1.15fr_1fr] lg:gap-12 lg:p-14">
          <div>
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--st-band-muted)]"><Wrench className="h-3.5 w-3.5" aria-hidden />Manutenção e reparo</p>
            <h2 id="manutencao-titulo" className="mt-3 text-balance text-[1.9rem] font-semibold leading-tight tracking-tight sm:text-4xl">Seu painel de LED está com problema?</h2>
            <p className="mt-4 max-w-lg leading-relaxed text-[var(--st-band-muted)]">
              A Infinity também faz manutenção de painéis. Conte o que está acontecendo — não precisa saber o nome da peça nem o termo técnico.
            </p>
            <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {SYMPTOMS.map((s) => <li key={s} className="flex items-start gap-3 rounded-xl border border-[var(--st-band-line)] px-3.5 py-3 text-[0.95rem]">
                <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--st-r)]" />{s}</li>)}
            </ul>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={MAINTENANCE_HREF} className="st-btn st-btn-light w-full sm:w-auto">Solicitar avaliação<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
              {contact.whatsappUrl
                ? <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-outline-light w-full sm:w-auto"><WhatsAppIcon className="h-4 w-4" />Falar no WhatsApp</a>
                // Número ainda não configurado no painel: nada inventado — o botão existe, desabilitado, e diz por quê.
                : <span role="link" aria-disabled="true" className="st-btn st-btn-outline-light w-full cursor-not-allowed opacity-55 sm:w-auto"><WhatsAppIcon className="h-4 w-4" />WhatsApp em breve</span>}
            </div>
            <p className="mt-4 text-sm text-[var(--st-band-muted)]">Você descreve o problema e recebe um aviso por e-mail quando o orçamento estiver pronto, com os valores no site.</p>
            <Link href="/manutencao" className="ui-link mt-1 inline-flex min-h-11 items-center text-sm font-semibold">{MAINTENANCE_LINK_LABEL}: como funciona</Link>
          </div>
          <LedPanelArt id="arte-manutencao" diagnostic className="mx-auto w-full max-w-md lg:max-w-none" />
        </div>
      </div>
    </section>

    {/* ===== 5. Não sabe qual peça precisa? ===== */}
    <section id="ajuda" aria-labelledby="ajuda-titulo" className={`${CONTAINER} pt-14 md:pt-20`}>
      <SectionHead id="ajuda-titulo" eyebrow="Ajuda" title="Não sabe qual peça precisa?" text="Você não precisa saber o nome técnico. Escolha como prefere começar:" />
      <ul className="grid gap-3 md:grid-cols-3">
        {[
          { icon: PackageSearch, title: "Identificar uma peça", text: "Informe o código impresso na peça, o modelo do painel ou onde ela é usada.", href: "/orcamento", external: false },
          { icon: Wrench, title: "Avaliar um defeito", text: "Descreva o que o painel está fazendo e receba a avaliação com os valores.", href: MAINTENANCE_HREF, external: false },
          { icon: MessageCircle, title: "Falar com o atendimento", text: attendance.text, href: attendance.href, external: attendance.external },
        ].map((p) => (<li key={p.title}>
          <Link href={p.href} {...(p.external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="st-tile h-full items-start py-5">
            <span aria-hidden className="st-tile-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-st-soft"><p.icon className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">{p.title}</span><span className="mt-1 block text-sm text-st-muted">{p.text}</span></span>
            <ArrowRight className="st-shift mt-1 h-4 w-4 shrink-0 text-st-muted" aria-hidden />
          </Link></li>))}
      </ul>
      {/* compra em quantidade (06/12/2026) */}
      <BulkBuyNotice variant="card" whatsappUrl={contact.whatsappUrl} className="mt-4" />
    </section>

    {/* ===== 6. Portfólio: os Trabalhos publicados no painel (até 3, na ordem do painel) ===== */}
    {cases && <section id="portfolio" aria-labelledby="portfolio-titulo" className={`${CONTAINER} scroll-mt-40 pt-14 md:pt-20`}>
      {/* só manutenção publicada = o texto de sempre; com instalação/outro serviço, o texto fala de todos (nunca promete o que não há) */}
      <SectionHead id="portfolio-titulo" eyebrow="Portfólio" {...(published.every((c) => c.kind.maintenance)
        ? { title: "Trabalhos de manutenção", text: "Antes e depois de painéis consertados pela Infinity." }
        : { title: "Trabalhos da Infinity", text: "Antes e depois de painéis instalados e consertados pela Infinity." })}
        action={cases.demo ? undefined : { href: "/trabalhos", label: "Ver todos os projetos" }} />
      {cases.demo && <DemoNotice>Estrutura de exemplo — ilustrações, não são trabalhos reais; só em desenvolvimento</DemoNotice>}
      {/* celular: trilho com rolagem lateral (sem depender de hover); desktop: grade de 3 */}
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] md:mx-0 md:grid md:grid-cols-3 md:gap-5 md:overflow-visible md:px-0 md:pb-0">
        {cases.items.map((c) => <li key={c.key} className="w-[82%] shrink-0 snap-start sm:w-[60%] md:w-auto"><PortfolioCard item={c} /></li>)}
      </ul>
    </section>}

    {/* ===== 7. Confiança: só o que o sistema já sustenta ===== */}
    <section aria-labelledby="confianca-titulo" className={`${CONTAINER} py-14 md:py-20`}>
      <h2 id="confianca-titulo" className="sr-only">Como a Infinity atende</h2>
      <ul className="grid gap-x-8 gap-y-6 border-t border-st-line pt-10 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { icon: Cpu, title: "Componentes para manutenção", text: "Pixels, módulos, receptoras, fontes e cabos para reparo de painéis de LED." },
          { icon: Wrench, title: "Atendimento técnico", text: "Ajuda para identificar a peça pelo código ou pelo modelo do painel." },
          { icon: ClipboardCheck, title: "Orçamento para quantidade", text: "Peças em volume ou sob consulta com orçamento próprio." },
          { icon: ReceiptText, title: "Acompanhamento de pedidos", text: "Consulte a situação do pedido pelo número e e-mail." },
        ].map((b) => (<li key={b.title} className="flex gap-3.5">
          <b.icon className="mt-0.5 h-5 w-5 shrink-0 text-st-muted" aria-hidden />
          <div><p className="font-semibold">{b.title}</p><p className="mt-1 text-sm leading-relaxed text-st-muted">{b.text}</p></div>
        </li>))}
      </ul>
    </section>
  </div>);
}
