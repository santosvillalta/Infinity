import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight, Award, CalendarDays, Check, Clock, FileText, Globe, Search, ShieldCheck, Truck, Wrench } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { storeContact } from "@/modules/catalog/catalog.service";
import { businessLocality, faqJsonLd, maintenanceServiceJsonLd, pageMetadata } from "@/modules/seo/seo.service";
import { listPublishedCases } from "@/modules/portfolio/portfolio.public-repo";
import { getPublicMaintenancePlans } from "@/modules/maintenance-plans/maintenance-plans.public-repo";
import { maintenanceGuides } from "@/modules/guides/guides.public-repo";
import { JsonLd } from "@/components/store/json-ld";
import { LedPanelArt } from "@/components/store/led-panel-art";
import { PortfolioCard, PortfolioSide } from "@/components/store/portfolio-card";
import { SymptomArt } from "@/components/store/symptom-art";
import { MaintenanceWizard } from "@/components/store/maintenance/maintenance-wizard";
import { pickSection, portfolioCaseView } from "@/components/store/home-content";
import { DEMO_CASES, DEMO_ENABLED } from "@/components/store/home-demo";
import {
  maintenanceFaq, MAINTENANCE_HEADER, MAINTENANCE_ONSITE, MAINTENANCE_PROOF, MAINTENANCE_REPAIRS, MAINTENANCE_SEGMENTS, MAINTENANCE_SEO, MAINTENANCE_STEPS, MAINTENANCE_SYMPTOMS, MAINTENANCE_SYMPTOMS_TITLE,
  MAINTENANCE_WHATSAPP, planMessage, WARRANTY_TEXT,
} from "@config/maintenance-page";

// Título e descrição de SEO: `MAINTENANCE_SEO` (config/maintenance-page.ts), a mesma fonte dos testes.
export const generateMetadata = () => pageMetadata({ ...MAINTENANCE_SEO, path: "/manutencao", index: true });

const CONTAINER = "mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8";
const ICON: Record<string, LucideIcon> = { award: Award, globe: Globe, truck: Truck, clock: Clock, file: FileText, shield: ShieldCheck, cal: CalendarDays, check: Check, wrench: Wrench };
const wa = (url: string | null, text: string) => (url ? `${url}?text=${encodeURIComponent(text)}` : null);

function Head({ id, eyebrow, title, text }: { id: string; eyebrow?: string; title: string; text?: string }) {
  return (<div className="mb-7 max-w-3xl md:mb-9">
    {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.14em] text-st-muted">{eyebrow}</p>}
    <h2 id={id} className="mt-1.5 text-balance text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h2>
    {text && <p className="mt-2 leading-relaxed text-st-muted">{text}</p>}
  </div>);
}
function Ext({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
}

/**
 * MANUTENÇÃO — página que vende o serviço, só com VERDADES do dono (textos em `config/maintenance-page.ts`; desenho e decisões em
 * docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §5.5 e §8). Os Trabalhos publicados no painel entram sozinhos (antes e depois).
 * O fluxo de pedir avaliação continua o mesmo (`MaintenanceWizard`, `#solicitar`), assim como o WhatsApp e o "Acompanhar solicitação".
 */
export default async function MaintenancePage() {
  const [contact, published, pk, locality, guides] = await Promise.all([storeContact(), listPublishedCases(undefined, { maintenance: true }), getPublicMaintenancePlans(), businessLocality(), maintenanceGuides()]);
  const faq = maintenanceFaq(pk);
  const freqs = [...new Set(pk.plans.map((p) => p.frequency))];
  const WAY_ICON = [Wrench, Truck, Check];
  const cases = pickSection(published.map(portfolioCaseView), DEMO_CASES, DEMO_ENABLED);
  const hero = published.find((c) => c.before && c.after) ?? null;
  const whatsapp = wa(contact.whatsappUrl, MAINTENANCE_WHATSAPP);

  return (<div data-layout="full">
    <JsonLd data={[maintenanceServiceJsonLd(contact.name, pk.plans, locality), faqJsonLd(faq)]} />

    {/* ===== 1. Herói: prova curta ===== */}
    <section className="border-b border-st-line bg-st-surface">
      <div className={`${CONTAINER} grid items-center gap-10 py-10 sm:py-14 lg:grid-cols-[1.05fr_1fr] lg:py-16`}>
        <div>
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-st-muted"><Wrench className="h-3.5 w-3.5" aria-hidden />{MAINTENANCE_HEADER.eyebrow}</p>
          <h1 className="mt-3 text-balance text-[2.1rem] font-semibold leading-[1.08] tracking-tight sm:text-5xl">{MAINTENANCE_HEADER.h1}</h1>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-st-muted"><strong className="font-semibold text-st-ink">{MAINTENANCE_HEADER.question}</strong> Você conta o que está vendo, manda fotos e a Infinity responde em minutos ou poucas horas.
            Diagnóstico em poucas horas depois que o painel chega, relatório técnico assinado e {WARRANTY_TEXT.charAt(0).toLowerCase() + WARRANTY_TEXT.slice(1)}</p>
          <ul className="mt-5 flex flex-wrap gap-2" aria-label="Por que a Infinity">
            {MAINTENANCE_PROOF.map((p) => { const I = ICON[p.icon]; return (
              <li key={p.text} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-st-line bg-st-bg px-3 py-1 text-sm font-medium"><I className="h-4 w-4 text-st-muted" aria-hidden />{p.text}</li>); })}
          </ul>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <a href="#solicitar" className="st-btn st-btn-primary w-full sm:w-auto">Descrever o problema<ArrowRight className="st-shift h-4 w-4" aria-hidden /></a>
            {whatsapp ? <Ext href={whatsapp} className="st-btn st-btn-secondary w-full sm:w-auto"><WhatsAppIcon className="h-4 w-4" />Falar no WhatsApp</Ext>
              : <Link href="/institucional/contato" className="st-btn st-btn-secondary w-full sm:w-auto">Falar com a equipe</Link>}
          </div>
          <Link href="/orcamento?acompanhar=1" className="ui-link mt-5 inline-flex min-h-10 items-center gap-1.5 text-sm"><Search className="h-4 w-4" aria-hidden />Já enviou uma solicitação? <span className="font-medium text-st-ink">Acompanhar solicitação</span></Link>
        </div>
        {hero
          ? <Link href={`/manutencao/trabalhos/${hero.slug}`} className="group block" aria-label={`Ver o trabalho: ${hero.panelType}`}>
              <div className="grid grid-cols-2 gap-1 overflow-hidden rounded-[1.25rem] bg-st-line shadow-[var(--st-shadow)]">
                <PortfolioSide id="hero-antes" media={hero.before} label="Antes" diagnostic eager /><PortfolioSide id="hero-depois" media={hero.after} label="Depois" diagnostic={false} eager />
              </div>
              <p className="mt-3 text-sm text-st-muted">{hero.panelType} — <span className="st-link">ver o trabalho</span></p>
            </Link>
          : <LedPanelArt id="arte-manutencao-hero" diagnostic className="mx-auto hidden w-full max-w-lg sm:block lg:max-w-none" />}
      </div>
    </section>

    {/* ===== 2. Sintomas ===== */}
    <section aria-labelledby="sintomas-titulo" className={`${CONTAINER} py-14 md:py-20`}>
      <Head id="sintomas-titulo" title={MAINTENANCE_SYMPTOMS_TITLE} text="Não precisa saber o nome do defeito. Se parece com algum destes, a Infinity avalia." />
      <ul className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {MAINTENANCE_SYMPTOMS.map((s) => (<li key={s.title} className="flex overflow-hidden rounded-2xl border border-st-line bg-st-surface max-sm:flex-row sm:flex-col">
          <SymptomArt kind={s.art} className="w-[36%] shrink-0 bg-[#0c0d10] sm:aspect-[2/1] sm:w-full" />
          <div className="flex flex-1 flex-col gap-1.5 p-4 sm:p-5">
            <h3 className="font-semibold">{s.title}</h3><p className="text-sm leading-relaxed text-st-muted">{s.text}</p>
            <a href="#solicitar" className="ui-link mt-auto inline-flex min-h-10 items-center gap-1.5 pt-2 text-sm font-semibold">É isso? Descrever o problema<ArrowRight className="st-shift h-4 w-4 shrink-0" aria-hidden /></a>
          </div>
        </li>))}
      </ul>
    </section>

    {/* ===== O que é consertado (as peças pelo nome: é o que se busca) ===== */}
    <section aria-labelledby="conserta-titulo" className={`${CONTAINER} pb-14 md:pb-20`}>
      <Head id="conserta-titulo" title={MAINTENANCE_REPAIRS.title} text={MAINTENANCE_REPAIRS.text} />
      <ul className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {MAINTENANCE_REPAIRS.items.map((r) => (<li key={r.title} className="rounded-2xl border border-st-line bg-st-surface p-5">
          <h3 className="font-semibold">{r.title}</h3><p className="mt-1 text-sm leading-relaxed text-st-muted">{r.text}</p>
        </li>))}
      </ul>
      <p className="mt-4 text-st-muted">{MAINTENANCE_REPAIRS.shopText} <Link href="/c" className="ui-link inline-flex min-h-11 items-center font-semibold">{MAINTENANCE_REPAIRS.shopLink}</Link></p>
    </section>

    {/* ===== 3. Para quem é ===== */}
    <section aria-labelledby="quem-titulo" className={CONTAINER}>
      <div className="st-band grid gap-6 rounded-[1.5rem] px-6 py-8 sm:px-10 sm:py-12 lg:grid-cols-[1fr_1.2fr] lg:items-center">
        <div><h2 id="quem-titulo" className="text-balance text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Para qualquer negócio com painel de LED</h2>
          <p className="mt-3 leading-relaxed text-[var(--st-band-muted)]">Painel apagado é propaganda parada. A Infinity cuida do painel de quem depende dele para aparecer.</p></div>
        <ul className="flex flex-wrap gap-2.5" aria-label="Exemplos de negócios">
          {MAINTENANCE_SEGMENTS.map((s) => <li key={s} className="rounded-full border border-[var(--st-band-line)] px-3.5 py-2 text-[0.93rem]">{s}</li>)}
        </ul>
      </div>
    </section>

    {/* ===== 4. Como funciona ===== */}
    <section aria-labelledby="como-titulo" className={`${CONTAINER} py-14 md:py-20`}>
      <Head id="como-titulo" title="Como funciona" text="Do primeiro contato ao painel funcionando, você sabe o que vai acontecer." />
      <ol className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-5">
        {MAINTENANCE_STEPS.map((s, i) => { const B = "badge" in s ? ICON[s.badge.icon] : null; return (
          <li key={s.title} className="rounded-2xl border border-st-line bg-st-surface p-5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-st-ink text-sm font-semibold text-st-bg">{i + 1}</span>
            <p className="mt-3 font-semibold">{s.title}</p><p className="mt-1 text-sm leading-relaxed text-st-muted">{s.text}</p>
            {"badge" in s && B && <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-st-soft px-2.5 py-1 text-xs font-semibold"><B className="h-3.5 w-3.5" aria-hidden />{s.badge.text}</p>}
          </li>); })}
      </ol>
    </section>

    {/* ===== 5. Duas formas: avulso × preventiva (destacada) ===== */}
    <section aria-labelledby="formas-titulo" className={CONTAINER}>
      <Head id="formas-titulo" title="Duas formas de cuidar do seu painel" text="Conserte quando der problema, ou evite que ele apareça." />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
        <article className="flex flex-col gap-3.5 rounded-[1.4rem] border border-st-line bg-st-surface p-6 sm:p-7 max-lg:order-2">
          <span className="self-start rounded-full bg-st-soft px-3 py-1 text-xs font-bold uppercase tracking-[0.06em] text-st-muted">Quando der defeito</span>
          <h3 className="text-xl font-semibold tracking-tight">Reparo avulso</h3>
          <p className="leading-relaxed text-st-muted">O painel apresentou defeito? Você descreve, a Infinity diagnostica, passa o orçamento e faz o reparo.</p>
          <ul className="grid gap-2.5 text-[0.95rem]">{[MAINTENANCE_ONSITE, "Diagnóstico em poucas horas depois que o painel chega", "Relatório técnico assinado", WARRANTY_TEXT.replace(/\.$/, "")].map((t) =>
            <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#19c37d]" aria-hidden />{t}</li>)}</ul>
          <a href="#solicitar" className="st-btn st-btn-secondary mt-auto self-start">Descrever o problema<ArrowRight className="st-shift h-4 w-4" aria-hidden /></a>
        </article>
        <article className="st-band relative flex flex-col gap-3.5 overflow-hidden rounded-[1.4rem] p-6 sm:p-7">
          <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,var(--st-r),var(--st-g)_50%,var(--st-b))]" />
          <span className="self-start rounded-full bg-[#2a2d35] px-3 py-1 text-xs font-bold uppercase tracking-[0.06em] text-[#dcdcd6]">Para não ficar com o painel apagado</span>
          <h3 className="text-xl font-semibold tracking-tight">Manutenção preventiva</h3>
          <p className="leading-relaxed text-[var(--st-band-muted)]">Revisões programadas para encontrar o problema antes que ele apareça na tela.{pk.plans.length > 0 ? ` ${pk.plans.length === 1 ? "Um pacote" : `${pk.plans.length} pacotes`}, com preço sob consulta.` : " Fale com a Infinity para montar o plano do seu painel."}</p>
          <ul className="grid gap-2.5 text-[0.95rem]">{[...freqs.map((t) => [CalendarDays, t] as const), [FileText, "Relatório técnico assinado"] as const].map(([Icon, t]) =>
            <li key={t} className="flex gap-2.5"><Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#19c37d]" aria-hidden />{t}</li>)}</ul>
          {pk.plans.length > 0 ? <a href="#pacotes" className="st-btn st-btn-light mt-auto self-start">Ver os pacotes<ArrowRight className="st-shift h-4 w-4" aria-hidden /></a>
            : whatsapp && <Ext href={whatsapp} className="st-btn st-btn-light mt-auto self-start"><WhatsAppIcon className="h-4 w-4" />Falar no WhatsApp</Ext>}
        </article>
      </div>
    </section>

    {/* ===== 6. Pacotes da preventiva (preço sob consulta) ===== */}
    {pk.plans.length > 0 ? <section id="pacotes" aria-labelledby="pacotes-titulo" className={`${CONTAINER} scroll-mt-24 py-14 md:py-20`}>
      <Head id="pacotes-titulo" eyebrow="Manutenção preventiva" title="Escolha o pacote do seu painel" text="Preço sob consulta: peça a proposta e receba o valor para o seu painel." />
      <ul className="mb-6 grid gap-3 md:grid-cols-2" aria-label="Formas de atendimento">
        {pk.ways.map((w, i) => { const I = WAY_ICON[i] ?? Check; return (<li key={w.title} className="flex items-start gap-3 rounded-2xl border border-st-line bg-st-surface p-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-st-soft"><I className="h-5 w-5" aria-hidden /></span>
          <span><span className="block font-semibold">{w.title}</span><span className="block text-sm leading-relaxed text-st-muted">{w.text}</span></span></li>); })}
      </ul>
      <ul className="grid gap-4 lg:grid-cols-3">
        {pk.plans.map((p) => { const href = wa(contact.whatsappUrl, planMessage(p.name)); const flag = !!p.badge; return (
          <li key={p.id} className={`relative flex flex-col gap-3.5 rounded-[1.4rem] bg-st-surface p-6 sm:p-7 ${flag ? "mt-3 border-2 border-st-ink shadow-[var(--st-shadow)] lg:mt-0" : "border border-st-line"}`}>
            {flag && <span className="absolute -top-3 left-6 rounded-full bg-st-ink px-3 py-1 text-xs font-bold tracking-[0.04em] text-st-bg">{p.badge}</span>}
            <h3 className="text-[1.35rem] font-semibold tracking-tight">{p.name}</h3>
            <p className="text-[0.93rem] leading-relaxed text-st-muted">{p.audience}</p>
            <p className="border-y border-st-line py-2.5 font-semibold">Preço sob consulta<span className="block text-[0.8rem] font-normal text-st-muted">valor combinado na proposta</span></p>
            <ul className="grid gap-2.5 text-[0.95rem]">
              <li className="flex gap-2.5"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-[#19c37d]" aria-hidden />{p.frequency}</li>
              {p.items.map((t, n) => <li key={n} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#19c37d]" aria-hidden />{t}</li>)}
              <li className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#19c37d]" aria-hidden />Tudo o que todos os pacotes incluem</li>
            </ul>
            {href ? <Ext href={href} className={`st-btn mt-auto w-full ${flag ? "st-btn-primary" : "st-btn-secondary"}`}><WhatsAppIcon className="h-4 w-4" />Pedir proposta<span className="sr-only"> do pacote {p.name}</span></Ext>
              : <Link href="/institucional/contato" className={`st-btn mt-auto w-full ${flag ? "st-btn-primary" : "st-btn-secondary"}`}>Pedir proposta<span className="sr-only"> do pacote {p.name}</span></Link>}
            <p className="text-center text-[0.8rem] text-st-muted">ou pelo <Link href="/orcamento" className="ui-link">formulário de orçamento</Link></p>
          </li>); })}
      </ul>
      <div className="mt-5 grid gap-5 rounded-[1.4rem] border border-st-line bg-st-surface p-6 sm:p-8 lg:grid-cols-[1.4fr_1fr]">
        <div><h3 className="text-lg font-semibold">Todos os pacotes incluem</h3>
          <ul className="mt-3.5 grid gap-2.5 text-[0.95rem] sm:grid-cols-2">{pk.includes.map((t) =>
            <li key={t} className="flex gap-2.5 leading-snug"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#19c37d]" aria-hidden />{t}</li>)}</ul></div>
        <div className="grid content-start gap-3 text-sm leading-relaxed">
          <p className="rounded-xl bg-st-soft p-4"><strong className="block">Garantia</strong>{WARRANTY_TEXT}</p>
          <p className="rounded-xl bg-st-soft p-4"><strong className="block">Não inclui</strong>{pk.excludes}</p>
        </div>
      </div>
    </section> : null}

    {/* ===== 7. Antes e depois (Trabalhos publicados no painel) ===== */}
    {cases && <section id="trabalhos" aria-labelledby="casos-titulo" className={`${CONTAINER} scroll-mt-24 pb-14 md:pb-20`}>
      <Head id="casos-titulo" title="Antes e depois" text="Trabalhos feitos pela Infinity: tipo de painel, problema encontrado e solução." />
      {cases.demo && <p className="mb-5 inline-flex rounded-full border border-dashed border-st-line-strong px-3 py-1 text-xs text-st-muted">Estrutura de exemplo — ilustrações, não são trabalhos reais; só em desenvolvimento</p>}
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:gap-5 md:overflow-visible md:px-0">
        {cases.items.map((c) => <li key={c.key} className="w-[84%] shrink-0 snap-start sm:w-[60%] md:w-auto"><PortfolioCard item={c} /></li>)}
      </ul>
      {!cases.demo && <Link href="/trabalhos" className="ui-link mt-5 inline-flex min-h-11 items-center gap-1.5 font-semibold">Ver todos os trabalhos, inclusive instalações<ArrowRight className="h-4 w-4" aria-hidden /></Link>}
    </section>}

    {/* ===== 8. Fluxo guiado (o de hoje, sem mudança) ===== */}
    <div id="solicitar" className={`${CONTAINER} scroll-mt-24 pb-12 md:pb-16`}>
      <MaintenanceWizard whatsappUrl={contact.whatsappUrl} />
    </div>

    {/* Guias publicados (docs/03-funcionalidades/GUIAS.md): sem guia no ar o bloco não existe */}
    {guides && <section aria-labelledby="guias-titulo" className={`${CONTAINER} pb-14 md:pb-20`}>
      <Head id="guias-titulo" title={guides.title} />
      <ul className="grid gap-3.5 md:grid-cols-3">{guides.guides.map((g) => (<li key={g.id}>
        <Link href={`/guias/${g.slug}`} className="flex h-full flex-col gap-1.5 rounded-[1.25rem] border border-st-line bg-st-surface p-5 hover:border-st-line-strong">
          <span className="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-st-muted">{g.kind === "defeito" ? "Defeito" : "Peça"}</span>
          <span className="text-lg font-semibold">{g.cardTitle}</span>
          <span className="text-sm text-st-muted">{g.cardSummary}</span>
          <span className="ui-link mt-auto self-start pt-2 text-sm">{guides.readLabel} →</span>
        </Link>
      </li>))}</ul>
    </section>}

    {/* ===== 9. Perguntas frequentes (a mesma lista vira o FAQPage) ===== */}
    <section aria-labelledby="faq-titulo" className={`${CONTAINER} pb-14 md:pb-20`}>
      <Head id="faq-titulo" title="Perguntas frequentes" />
      <div className="grid max-w-3xl gap-2.5">
        {faq.map((f) => (<details key={f.q} className="group rounded-2xl border border-st-line bg-st-surface">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3.5 font-semibold [&::-webkit-details-marker]:hidden">
            {f.q}<span aria-hidden className="text-xl font-normal text-st-muted group-open:hidden">+</span><span aria-hidden className="hidden text-xl font-normal text-st-muted group-open:inline">–</span>
          </summary>
          <p className="px-5 pb-5 leading-relaxed text-st-muted">{f.a}</p>
        </details>))}
      </div>
    </section>

    {/* ===== 10. Chamada final ===== */}
    <section aria-labelledby="final-titulo" className={`${CONTAINER} pb-16`}>
      <div className="st-band flex flex-col gap-6 rounded-[1.5rem] px-6 py-8 sm:px-10 sm:py-12 md:flex-row md:items-center md:justify-between">
        <div><h2 id="final-titulo" className="text-balance text-2xl font-semibold tracking-tight">Seu painel está com defeito ou você quer evitar que fique?</h2>
          <p className="mt-2 text-[var(--st-band-muted)]">Fale com a Infinity: a resposta vem em minutos ou poucas horas.</p>
          <p className="mt-3 inline-flex min-h-10 items-center gap-1.5 text-sm text-[var(--st-band-muted)]"><Search className="h-4 w-4" aria-hidden />Já enviou? <Link href="/orcamento?acompanhar=1" className="ui-link font-medium">Acompanhar solicitação</Link></p></div>
        <div className="flex flex-col gap-3 sm:flex-row md:shrink-0">
          <a href="#solicitar" className="st-btn st-btn-light">Descrever o problema<ArrowRight className="st-shift h-4 w-4" aria-hidden /></a>
          {whatsapp ? <Ext href={whatsapp} className="st-btn st-btn-outline-light"><WhatsAppIcon className="h-4 w-4" />WhatsApp</Ext>
            : <Link href="/institucional/contato" className="st-btn st-btn-outline-light">Contato</Link>}
        </div>
      </div>
    </section>
  </div>);
}
