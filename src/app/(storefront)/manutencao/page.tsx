import Link from "next/link";
import { ArrowRight, MessageCircle, Search, Wrench } from "lucide-react";
import { storeContact } from "@/modules/catalog/catalog.service";
import { absoluteUrl } from "@/modules/seo/seo.service";
import { LedPanelArt } from "@/components/store/led-panel-art";
import { PortfolioCard } from "@/components/store/portfolio-card";
import { MaintenanceWizard } from "@/components/store/maintenance/maintenance-wizard";
import { pickSection, type PortfolioCase } from "@/components/store/home-content";
import { DEMO_CASES, DEMO_ENABLED } from "@/components/store/home-demo";

export const metadata = {
  title: "Manutenção de painéis de LED",
  description: "Conte o que está acontecendo com seu painel de LED, envie fotos e solicite uma avaliação da Infinity — sem precisar saber o nome técnico do defeito.",
  alternates: { canonical: absoluteUrl("/manutencao") },
};

const CONTAINER = "mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8";
/** Casos reais: ainda não existe fonte no sistema (mesma regra da Home). */
const REAL_CASES: PortfolioCase[] = [];
const HOW = [
  { t: "Conte o que está acontecendo", d: "Marque o que você vê no painel. Não precisa saber o nome técnico." },
  { t: "Envie fotos e informações", d: "Fotos e o que souber sobre o painel ajudam na avaliação." },
  { t: "A Infinity avalia", d: "A causa real é identificada na avaliação técnica — nada é diagnosticado automaticamente." },
  { t: "Você recebe orientação e orçamento", d: "Pelo telefone/WhatsApp ou e-mail informados." },
];

export default async function MaintenancePage() {
  const contact = await storeContact();
  const cases = pickSection(REAL_CASES, DEMO_CASES, DEMO_ENABLED);
  return (<div data-layout="full">
    {/* ===== Hero ===== */}
    <section className="border-b border-st-line bg-st-surface">
      <div className={`${CONTAINER} grid items-center gap-10 py-10 sm:py-14 lg:grid-cols-[1.1fr_1fr] lg:py-16`}>
        <div>
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-st-muted"><Wrench className="h-3.5 w-3.5" aria-hidden />Manutenção e reparo</p>
          <h1 className="mt-3 text-balance text-[2.1rem] font-semibold leading-[1.08] tracking-tight sm:text-5xl">Manutenção de painéis de LED</h1>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-st-muted">Conte o que está acontecendo com o seu painel, envie fotos e a Infinity avalia. Você não precisa saber o nome do defeito nem da peça.</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <a href="#solicitar" className="st-btn st-btn-primary w-full sm:w-auto">Descrever o problema<ArrowRight className="st-shift h-4 w-4" aria-hidden /></a>
            {contact.whatsappUrl ? <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary w-full sm:w-auto"><MessageCircle className="h-4 w-4" aria-hidden />Falar no WhatsApp</a>
              : <Link href="/institucional/contato" className="st-btn st-btn-secondary w-full sm:w-auto">Falar com a equipe</Link>}
          </div>
          <Link href="/orcamento?acompanhar=1" className="mt-5 inline-flex min-h-10 items-center gap-1.5 text-sm text-st-muted underline-offset-4 hover:text-st-ink hover:underline"><Search className="h-4 w-4" aria-hidden />Já enviou uma solicitação? <span className="font-medium text-st-ink">Acompanhar solicitação</span></Link>
        </div>
        <LedPanelArt id="arte-manutencao-hero" diagnostic className="mx-auto hidden w-full max-w-lg sm:block lg:max-w-none" />
      </div>
    </section>

    {/* ===== Fluxo guiado ===== */}
    <div id="solicitar" className={`${CONTAINER} scroll-mt-24 py-12 md:py-16`}>
      <MaintenanceWizard whatsappUrl={contact.whatsappUrl} />
    </div>

    {/* ===== Como funciona ===== */}
    <section aria-labelledby="como-titulo" className={`${CONTAINER} pb-14 md:pb-20`}>
      <h2 id="como-titulo" className="mb-6 text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Como funciona</h2>
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {HOW.map((s, i) => (<li key={s.t} className="rounded-2xl border border-st-line bg-st-surface p-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-st-ink text-sm font-semibold text-st-bg">{i + 1}</span>
          <p className="mt-3 font-semibold">{s.t}</p><p className="mt-1 text-sm leading-relaxed text-st-muted">{s.d}</p></li>))}
      </ol>
    </section>

    {/* ===== Portfólio (prova; não é formulário) ===== */}
    {cases && <section aria-labelledby="casos-titulo" className={`${CONTAINER} pb-14 md:pb-20`}>
      <h2 id="casos-titulo" className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Trabalhos de manutenção</h2>
      <p className="mt-2 text-st-muted">Tipo de painel, problema encontrado e solução aplicada.</p>
      {cases.demo && <p className="mb-5 mt-3 inline-flex rounded-full border border-dashed border-st-line-strong px-3 py-1 text-xs text-st-muted">Estrutura de exemplo — ilustrações, não são trabalhos reais; só em desenvolvimento</p>}
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:gap-5 md:overflow-visible md:px-0">
        {cases.items.map((c) => <li key={c.key} className="w-[82%] shrink-0 snap-start sm:w-[60%] md:w-auto"><PortfolioCard item={c} /></li>)}
      </ul>
    </section>}

    {/* ===== Contato ===== */}
    <section aria-labelledby="contato-titulo" className={`${CONTAINER} pb-16`}>
      <div className="flex flex-col gap-4 rounded-[1.25rem] border border-st-line bg-st-surface p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div><h2 id="contato-titulo" className="text-xl font-semibold tracking-tight">Prefere falar com alguém?</h2>
          <p className="mt-1 text-st-muted">Já enviou uma solicitação? Acompanhe com o e-mail usado no pedido — enviamos um código para confirmar.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
          {contact.whatsappUrl ? <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary"><MessageCircle className="h-4 w-4" aria-hidden />WhatsApp</a>
            : <Link href="/institucional/contato" className="st-btn st-btn-secondary">Contato</Link>}
          <Link href="/orcamento?acompanhar=1" className="st-btn text-st-ink hover:bg-st-soft">Acompanhar solicitação</Link>
        </div>
      </div>
    </section>
  </div>);
}
