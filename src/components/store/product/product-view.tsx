import Link from "next/link";
import type { ProductPartner } from "@/components/store/partner/partner-ui";
import { ArrowRight, ChevronRight, MessageCircle, PackageSearch, ShieldCheck, Undo2, Wrench } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import type { ProductPageView } from "@/modules/catalog/catalog.service";
import { MAINTENANCE_START_HREF } from "@config/maintenance";
import { TileGrid } from "../product-tile";
import { artForCategory, type TileItem } from "../tile-model";
import { ProductGallery, type GalleryVideo } from "./product-gallery";
import { PurchasePanel } from "./purchase-panel";
import { StickyBox } from "./sticky-box";
import { ReturnNotice } from "./return-notice";
import { ProductQuestions } from "./product-questions";
import { ProductReviews } from "./product-reviews";
import { DEFAULT_WARRANTY_TEXT } from "@config/warranty";
import { ratingText, Stars } from "./stars";
import type { PublicQuestion, PublicReview, ReviewSummary } from "@/modules/product-feedback/product-feedback.public-repo";

/** Perguntas públicas (PR 2): só com o interruptor ligado (sem `questions`, a seção não existe). */
type QuestionsBlock = { items: PublicQuestion[]; total: number; all: boolean; page: number; loggedIn: boolean };
/** Avaliações (PR 3): só com o interruptor ligado (sem `reviews`, a seção e a linha de estrelas não existem). */
type ReviewsBlock = { summary: ReviewSummary; items: PublicReview[]; total: number; stars: number | null; all: boolean; page: number };

/** Página de produto mais larga que o resto da loja (Arq 23: aproveita telas largas como o Mercado Livre). */
const CONTAINER = "mx-auto w-full max-w-[90rem] px-4 md:px-6 lg:px-10";
const MAINTENANCE_HREF = MAINTENANCE_START_HREF;
/** Página institucional existente (texto vem de `settings`; sem texto, ela mesma avisa "em elaboração"). */
const RETURNS_POLICY_HREF = "/institucional/trocas";

function SectionTitle({ id, eyebrow, children }: { id: string; eyebrow: string; children: React.ReactNode }) {
  return (<div className="mb-6"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">{eyebrow}</p>
    <h2 id={id} className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-[1.7rem]">{children}</h2></div>);
}

/** Página de produto — só o DTO público chega aqui. Mesma composição para produto real e exemplo (dev). */
export function ProductView({ p, videos = [], whatsappUrl, related, questions, reviews, freeShipping, shippingBadge, pickupBadge, partner = null, cardPartner = null }: { partner?: ProductPartner | null; /** o mesmo, para os cartões "Da mesma categoria" */ cardPartner?: ProductPartner | null; /** vídeos da galeria (tabela à parte das fotos; depois das fotos, nunca a 1ª mídia) */ videos?: GalleryVideo[]; p: ProductPageView; pickupBadge?: { offerIds: string[]; label: string | null }; whatsappUrl: string | null; related: TileItem[]; questions?: QuestionsBlock | null; reviews?: ReviewsBlock | null;
  /** R-190 lido no servidor (`publicFreeShippingPolicy`); sem ele, a linha do frete subsidiado não aparece */
  freeShipping?: { capCents: number; freeAboveCents: number } | null;
  /** espaço do selo "Retirada expressa em SP" (#205), logo abaixo do frete na caixa de compra; hoje ninguém passa nada */
  shippingBadge?: React.ReactNode }) {
  const rated = reviews && !p.demo && reviews.summary.count > 0 && reviews.summary.average !== null ? reviews.summary : null;
  const attendance = whatsappUrl ?? "/institucional/contato";
  const external = whatsappUrl ? { target: "_blank", rel: "noopener noreferrer" } : {};
  // "Tire sua dúvida sobre este produto" (PR 1): conversa PARTICULAR do Atendimento já ligada ao produto (sem conta, o login volta
  // para ela). Na página de exemplo (dev) não existe produto de verdade: o botão leva ao contato.
  const askHref = p.demo ? "/institucional/contato" : `/minha-conta/suporte/novo?produto=${p.slug}`;
  const facts = [
    // garantia vazia no cadastro = a padrão (legal) da loja, só na EXIBIÇÃO: a camada de dados do catálogo continua devolvendo `null` (config/warranty.ts)
    { icon: ShieldCheck, text: `Garantia: ${p.warrantyText ?? DEFAULT_WARRANTY_TEXT}` },
    p.returnPolicyText ? { icon: Undo2, text: `Trocas: ${p.returnPolicyText}` } : null,
  ].filter((f): f is NonNullable<typeof f> => f !== null);
  const hasDescription = p.description.length > 0 || p.technical.length > 0;
  // atalhos logo abaixo da foto (Arq 23): as dúvidas mais comuns a um toque, na ordem das seções
  const jumps: { href: string; label: string; count?: number }[] = [
    ...(hasDescription ? [{ href: "#descricao", label: "Descrição" }] : []),
    ...(p.compat.length > 0 ? [{ href: "#compatibilidade", label: "Compatibilidade" }] : []),   // sem dado cadastrado não há seção nem atalho (Merchant, 18/11/2026)
    { href: "#especificacoes", label: "Especificações" },
    ...(reviews && !p.demo ? [{ href: "#avaliacoes", label: "Avaliações", count: reviews.total }] : []),
    ...(questions && !p.demo ? [{ href: "#perguntas", label: "Perguntas", count: questions.total }] : []),
  ];

  return (<div data-layout="full" className={`${CONTAINER} pb-28 pt-6 md:pt-10 lg:pb-16`}>
    {p.demo && <p className="mb-6 rounded-xl border border-dashed border-st-line-strong px-3.5 py-2 text-sm text-st-muted">
      <b className="font-semibold text-st-ink">Página de exemplo</b> — só em desenvolvimento. Nome, packs e especificações são ilustrativos; nada é gravado e a compra está desativada.</p>}

    <nav aria-label="Trilha" className="mb-3 flex flex-wrap items-center gap-1 text-sm text-st-muted">
      <Link href="/c" className="inline-flex min-h-10 items-center hover:text-st-ink"><span className="st-link py-0.5">Produtos</span></Link>
      {p.category && <><ChevronRight className="h-3.5 w-3.5" aria-hidden />
        <Link href={`/c/${p.category.slug}`} className="inline-flex min-h-10 items-center hover:text-st-ink"><span className="st-link py-0.5">{p.category.name}</span></Link></>}
    </nav>

    {/* ===== Área principal (Arq 23, PR A): foto | coluna de compra; abaixo da foto, as seções de dúvida =====
        celular: foto → nome, preço e compra → seções (a ordem do DOM é a do celular);
        tablet (md): foto à esquerda, compra à direita; computador (lg): miniaturas em pé | foto | compra. */}
    <div className="grid gap-x-6 gap-y-8 md:grid-cols-[minmax(0,1fr)_20rem] md:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-x-8 xl:grid-cols-[minmax(0,1fr)_28rem] xl:gap-x-10">
      <div className="min-w-0 md:col-start-1 md:row-start-1">
        <ProductGallery images={p.images} videos={videos} name={p.name} art={artForCategory(p.category?.name ?? null)} />
      </div>

      {/* PR B: caixa de compra em cartão, fixa ao rolar a partir do tablet (StickyBox decide grudar no topo ou pelo fim) */}
      <div className="min-w-0 md:col-start-2 md:row-span-2 md:row-start-1">
        <StickyBox className="md:rounded-2xl md:border md:border-st-line md:bg-st-surface md:p-5 md:shadow-[var(--st-shadow)]">
        <h1 id="produto-nome" title={p.name} className="text-balance text-[1.45rem] font-semibold leading-[1.2] tracking-tight [overflow-wrap:anywhere] sm:text-[1.6rem] md:line-clamp-2 lg:text-[1.7rem]">{p.name}</h1>
        <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1.5 text-sm text-st-muted">
          <div className="flex gap-1.5"><dt>Código</dt><dd className="font-semibold text-st-ink [overflow-wrap:anywhere]">{p.sku}</dd></div>
          {p.brandName && <div className="flex gap-1.5"><dt>Marca</dt><dd className="font-semibold text-st-ink">{p.brandName}</dd></div>}
        </dl>
        {/* PR 3: estrelas reais (nunca antes da 1ª avaliação) com atalho para as seções */}
        {rated && rated.average !== null && <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.95rem]">
          <a href="#avaliacoes" className="inline-flex min-h-10 items-center gap-2"><Stars value={rated.average} /><b>{ratingText(rated.average)}</b>
            <span className="st-link py-0.5 text-st-muted">{rated.count === 1 ? "1 avaliação" : `${rated.count.toLocaleString("pt-BR")} avaliações`}</span></a>
          {questions && questions.total > 0 && <><span aria-hidden className="text-st-muted">·</span><a href="#perguntas" className="inline-flex min-h-10 items-center text-st-muted"><span className="st-link py-0.5">
            {questions.total === 1 ? "1 pergunta respondida" : `${questions.total.toLocaleString("pt-BR")} perguntas respondidas`}</span></a></>}
        </p>}
        <div className="mt-4 border-t border-st-line pt-4">
          <PurchasePanel offers={p.offers} baseUnit={p.baseUnit} purchasable={p.purchasable} availabilityLabel={p.availabilityLabel}
            leadTimeDays={p.leadTimeDays} whatsappUrl={whatsappUrl} productName={p.name} demo={p.demo} askHref={askHref}
            freeShipping={freeShipping} shippingBadge={shippingBadge} pickupBadge={pickupBadge} partner={partner} />
        </div>

        {/* direito de arrependimento — discreto, logo abaixo da compra/frete; a página da política já existe */}
        <div className="mt-4 border-t border-st-line pt-3"><ReturnNotice policyHref={RETURNS_POLICY_HREF} compact /></div>
        {facts.length > 0 && <ul className="mt-2 grid gap-1.5 text-sm text-st-muted">
          {facts.map((f) => <li key={f.text} className="flex gap-2.5"><f.icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{f.text}</li>)}
        </ul>}
        <p className="mt-1 flex flex-wrap gap-x-5 text-sm">
          <Link href="/institucional/envio" className="inline-flex min-h-10 items-center text-st-muted hover:text-st-ink"><span className="st-link py-0.5">Política de envio</span></Link>
        </p>
        </StickyBox>
      </div>

      {/* ===== Abaixo da foto: atalhos + seções (no celular, depois da compra) ===== */}
      {/* linha 1 = altura da foto; a sobra da coluna de compra (que ocupa as 2 linhas) vai para a linha 2, sem esticar nada */}
      {/* @container: as seções (especificações, avaliações, perguntas) medem esta coluna, não a janela (r210 A-1/M-1) */}
      <div className="@container grid min-w-0 content-start gap-14 md:col-start-1 md:row-start-2">
      {/* PR B: a descrição curta saiu da caixa de compra (para ela caber na tela) e abre a coluna das seções */}
      {p.shortDescription && <p className="-mb-6 max-w-3xl text-[1.05rem] leading-relaxed text-st-muted">{p.shortDescription}</p>}
      <nav aria-label="Nesta página" className="-mb-6 flex flex-wrap gap-2">
        {jumps.map((j) => <a key={j.href} href={j.href} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-st-line bg-st-surface px-4 text-sm font-medium transition-colors hover:border-st-line-strong">
          {j.label}{j.count != null && j.count > 0 && <span className="tabular-nums text-st-muted">{j.count.toLocaleString("pt-BR")}</span>}</a>)}
      </nav>
      {/* ===== A. Descrição ===== */}
      {hasDescription && <section id="descricao" aria-labelledby="desc-titulo" className="max-w-3xl scroll-mt-28">
        <SectionTitle id="desc-titulo" eyebrow="Sobre o produto">Descrição</SectionTitle>
        <div className="space-y-4 text-[1.02rem] leading-relaxed text-st-muted">
          {p.description.map((t, i) => <p key={`d${i}`} className="whitespace-pre-line">{t}</p>)}
          {p.technical.map((t, i) => <p key={`t${i}`} className="whitespace-pre-line">{t}</p>)}
        </div>
      </section>}

      {/* ===== B. Compatibilidade e aplicação ===== */}
      {/* Transparência (Merchant, 18/11/2026): sem compatibilidade cadastrada, a seção NÃO aparece (nada de "ainda não foi cadastrada" em todo produto);
          no lugar, só o convite curto com o link de atendimento que já existe. */}
      {p.compat.length > 0
        ? <section id="compatibilidade" aria-labelledby="compat-titulo" className="scroll-mt-28">
          <SectionTitle id="compat-titulo" eyebrow="Serve no meu painel?">Compatibilidade e aplicação</SectionTitle>
          <dl className="grid gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
            {p.compat.map((c) => <div key={c.name} className="rounded-2xl border border-st-line bg-st-surface px-5 py-4">
              <dt className="text-sm text-st-muted">{c.name}</dt><dd className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]">{c.value}</dd></div>)}
          </dl>
        </section>
        : <p data-testid="convite-compatibilidade" className="max-w-2xl leading-relaxed text-st-muted"><b className="font-semibold text-st-ink">Não sabe se serve no seu painel?</b> Envie o código da peça e a Infinity confirma. <Link href={askHref} className="ui-link inline-flex min-h-11 items-center">Falar com a Infinity</Link></p>}

      {/* ===== C. Especificações técnicas ===== */}
      <section id="especificacoes" aria-labelledby="specs-titulo" className="scroll-mt-28">
        <SectionTitle id="specs-titulo" eyebrow="Detalhes">Especificações técnicas</SectionTitle>
        {/* grade com fio de 1px entre células (fundo da grade aparece pelo gap) */}
        <dl className="grid gap-px overflow-hidden rounded-2xl border border-st-line bg-st-line @2xl:grid-cols-2">
          {p.specs.map((s) => <div key={s.name} className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-4 bg-st-surface px-5 py-3.5 text-sm">
            <dt className="text-st-muted">{s.name}</dt><dd className="font-medium [overflow-wrap:anywhere]">{s.value}</dd></div>)}
          {p.specs.length % 2 === 1 && <div aria-hidden className="hidden bg-st-surface @2xl:block" />}
        </dl>
      </section>

      {/* ===== C1. Avaliações (PR 3; nunca na página de exemplo) ===== */}
      {reviews && !p.demo && <ProductReviews slug={p.slug} {...reviews} />}

      {/* ===== C2. Perguntas e respostas (PR 2; nunca na página de exemplo) ===== */}
      {questions && !p.demo && <ProductQuestions slug={p.slug} {...questions} />}
      </div>
    </div>

    <div className="mt-16 grid gap-16 border-t border-st-line pt-16">
      {/* ===== D. Ajuda / suporte ===== */}
      <section aria-labelledby="ajuda-titulo" className="grid gap-6 rounded-[1.5rem] border border-st-line bg-st-surface p-6 sm:p-10 lg:grid-cols-[1.2fr_1fr] lg:items-center">
        <div>
          <h2 id="ajuda-titulo" className="flex items-center gap-2.5 text-xl font-semibold tracking-tight sm:text-2xl"><PackageSearch className="h-5 w-5" aria-hidden />Não sabe se essa peça serve no seu painel?</h2>
          <p className="mt-2 max-w-xl leading-relaxed text-st-muted">Envie o código impresso na peça que você tem, o modelo ou o pitch do painel e onde ela é usada. A Infinity confere antes de você comprar — e, se o painel estiver com defeito, avalia o reparo.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:justify-end">
          <Link href={askHref} className="st-btn st-btn-brand whitespace-normal py-2 text-center"><MessageCircle className="st-brand-icon h-5 w-5" aria-hidden />Tire sua dúvida sobre este produto</Link>
          <Link href={MAINTENANCE_HREF} className="st-btn st-btn-secondary"><Wrench className="h-4 w-4" aria-hidden />Manutenção</Link>
          <Link href={attendance} {...external} className="st-btn text-st-ink hover:bg-st-soft">{whatsappUrl ? <WhatsAppIcon className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" aria-hidden />}{whatsappUrl ? "WhatsApp" : "Atendimento"}</Link>
        </div>
      </section>

      {/* ===== E. Relacionados (mesma categoria, publicados) ===== */}
      {related.length > 0 && <section aria-labelledby="rel-titulo">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">Mesma categoria</p>
            <h2 id="rel-titulo" className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-[1.7rem]">Da mesma categoria</h2></div>
          {p.category && <Link href={`/c/${p.category.slug}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-st-muted hover:text-st-ink"><span className="st-link py-0.5">Ver {p.category.name.toLowerCase()}</span><ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>}
        </div>
        <TileGrid items={related} partner={cardPartner} />
      </section>}
    </div>
  </div>);
}
