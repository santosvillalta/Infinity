import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowRight, MessageCircle, Package, Search, Wrench } from "lucide-react";
import { customerAccount } from "@config/customer-account";
import { MAINTENANCE_START_HREF } from "@config/maintenance";
import { findCustomerQuote, listCustomerQuotes } from "@/modules/quotes/quotes.service";
import { storeContact } from "@/modules/catalog/catalog.service";
import { db } from "@/lib/db";
import { QuoteRequestWizard, type QuoteProduct } from "@/components/store/quote/quote-request-wizard";
import { quoteWhatsappHref } from "@/components/store/quote/quote-request-model";
import { LeaveQuoteViewer, QuoteEmailLookup } from "@/components/store/quote-lookup";
import { QuoteCard } from "@/components/store/quote-card";
import { QUOTES_COOKIE } from "@/modules/quotes/quote-access";
import { quoteAccessFromRequest } from "@/modules/quotes/quote-access-request";
import { quotePublicAccessOpen } from "@/modules/customers/customer-auth.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orçamento", robots: { index: false } };

const CONTAINER = "mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8";
const CONTACT_HREF = "/institucional/contato";
/** Só o que o sistema faz hoje: pedido → valores por e-mail → resposta do cliente na consulta. */
const HOW = [
  { t: "Liste os itens e as quantidades", d: "Produtos do catálogo ou peças que você descreve com suas palavras." },
  { t: "Informe seu contato", d: "Nome, e-mail e WhatsApp. Não pedimos CPF/CNPJ para orçar." },
  { t: "Receba os valores por e-mail", d: "Depois, aprove ou recuse em “Acompanhar solicitação”, com o mesmo e-mail." },
];

export default async function QuotePage({ searchParams }: { searchParams: Promise<{ produto?: string; numero?: string; assunto?: string }> }) {
  const sp = await searchParams;
  // 24A.4: manutenção tem fluxo guiado próprio; o link antigo continua funcionando
  if (sp.assunto === "manutencao" && !sp.produto) redirect(MAINTENANCE_START_HREF);
  const [offer, contact] = await Promise.all([
    sp.produto && /^[0-9a-f-]{36}$/i.test(sp.produto) ? db.productOffer.findFirst({ where: { id: sp.produto, isActive: true, product: { status: "active", deletedAt: null } },
      include: { product: { select: { name: true, slug: true, images: { select: { url: true }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 } } } } }) : null,
    storeContact(),
  ]);
  const product: QuoteProduct | null = offer ? { offerId: offer.id, label: `${offer.product.name} (${offer.label})`, imageUrl: offer.product.images[0]?.url ?? null, href: `/p/${offer.product.slug}` } : null;

  // SEC-01B: só pelo e-mail — sessão de consulta (código no e-mail) ou conta com e-mail comprovado. `?numero=` só DESTACA
  // um orçamento que a pessoa já pode ver; sozinho não abre nada. Permissão antiga por orçamento (SEC-01) vale até expirar.
  const open = quotePublicAccessOpen();   // interruptor de rollback (QUOTE_PUBLIC_ACCESS=closed)
  const access = open ? await quoteAccessFromRequest() : null;
  const quotes = access ? await listCustomerQuotes(access) : [];
  const legacy = access && !access.viaViewer && quotes.length === 0 && sp.numero && (await cookies()).get(QUOTES_COOKIE)?.value
    ? await findCustomerQuote({ quoteNumber: sp.numero }, access) : null;
  const shown = legacy ? [legacy] : quotes;
  const hasAccess = !!access && (access.viaViewer || access.viaAccount || !!legacy);

  return (<div data-layout="full">
    {/* ===== Entrada: o que dá para fazer, como começar, falar com alguém, onde acompanhar ===== */}
    <section className="border-b border-st-line bg-st-surface">
      <div className={`${CONTAINER} grid items-center gap-10 py-9 sm:py-12 lg:grid-cols-[1.25fr_1fr] lg:py-14`}>
        <div>
        <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-st-muted"><Package className="h-3.5 w-3.5" aria-hidden />Orçamento</p>
        <h1 className="mt-3 max-w-3xl text-balance text-[2.1rem] font-semibold leading-[1.08] tracking-tight sm:text-5xl">Orçamento de produtos e peças</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-st-muted">{product
          ? <>Você está pedindo valores para <b className="font-semibold text-st-ink">{product.label}</b>. Confirme a quantidade e, se quiser, inclua outros itens.</>
          : "Peça valores para produtos, peças e quantidades. A equipe da Infinity responde por e-mail — enviar o pedido não gera compra nem cobrança."}</p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <a href="#solicitar" className="st-btn st-btn-primary w-full sm:w-auto">Solicitar orçamento online<ArrowRight className="st-shift h-4 w-4" aria-hidden /></a>
          {contact.whatsappUrl ? <a href={quoteWhatsappHref(contact.whatsappUrl)} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary w-full sm:w-auto"><MessageCircle className="h-4 w-4" aria-hidden />Falar no WhatsApp</a>
            : <Link href={CONTACT_HREF} className="st-btn st-btn-secondary w-full sm:w-auto">Falar com a equipe</Link>}
        </div>
        <ul className="mt-6 flex flex-col gap-1 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
          <li><a href="#acompanhar" className="inline-flex min-h-10 items-center gap-1.5 text-st-muted underline-offset-4 hover:text-st-ink hover:underline"><Search className="h-4 w-4" aria-hidden />Já enviou um pedido? <span className="font-medium text-st-ink">Acompanhar solicitação</span></a></li>
          <li><Link href={MAINTENANCE_START_HREF} className="inline-flex min-h-10 items-center gap-1.5 text-st-muted underline-offset-4 hover:text-st-ink hover:underline"><Wrench className="h-4 w-4" aria-hidden />Painel com defeito? <span className="font-medium text-st-ink">Manutenção</span></Link></li>
        </ul>
        </div>
        <ol aria-label="Como funciona" className="hidden gap-3 lg:grid">
          {HOW.map((h, i) => (<li key={h.t} className="flex gap-4 rounded-2xl border border-st-line bg-st-bg p-5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-st-ink text-sm font-semibold text-st-bg">{i + 1}</span>
            <span><span className="block font-semibold">{h.t}</span><span className="mt-0.5 block text-sm leading-relaxed text-st-muted">{h.d}</span></span></li>))}
        </ol>
      </div>
    </section>

    {/* ===== Nova solicitação ===== */}
    <div id="solicitar" className={`${CONTAINER} scroll-mt-24 py-10 md:py-14`}>
      <QuoteRequestWizard product={product} whatsappUrl={contact.whatsappUrl} contactHref={CONTACT_HREF} />
    </div>

    {/* ===== Acompanhar: área própria, abaixo — não disputa espaço com a nova solicitação ===== */}
    <section id="acompanhar" aria-labelledby="acompanhar-titulo" className="scroll-mt-24 border-t border-st-line bg-st-surface">
      <div className={`${CONTAINER} grid gap-6 py-10 md:py-14 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-10`}>
        <div>
          <h2 id="acompanhar-titulo" className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Acompanhar solicitação</h2>
          <p className="mt-2 text-st-muted">Veja os orçamentos já pedidos com o seu e-mail, sem precisar do número.</p>
        </div>
        <div className="min-w-0 max-w-3xl">
          {!open && <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">A consulta de orçamentos está temporariamente indisponível. Fale conosco pelo WhatsApp ou e-mail informando o número do orçamento.</p>}
          {open && !hasAccess && (<>
            <p className="mb-4 text-sm text-st-muted">Informe o e-mail usado na solicitação. Enviaremos um código para você ver todos os seus orçamentos.</p>
            <QuoteEmailLookup codeMinutes={customerAccount.code.ttlMinutes} />
          </>)}
          {open && hasAccess && (<>
            <p className="mb-4 text-sm text-st-muted">{access!.viaViewer ? <>Orçamentos de <b className="break-all text-st-ink">{access!.viewerEmail}</b>.</> : access!.viaAccount ? "Orçamentos do e-mail da sua conta." : "Orçamento liberado neste navegador."}</p>
            {shown.length === 0 ? <p className="rounded-xl border border-dashed border-st-line-strong bg-st-surface p-6 text-center text-sm">Nenhum orçamento para este e-mail.</p>
              : <div className="grid gap-3">{shown.map((q) => <QuoteCard key={q.id} q={q} open={sp.numero === q.number} />)}</div>}
            {access!.viaViewer && <div className="mt-4"><LeaveQuoteViewer /></div>}
          </>)}
        </div>
      </div>
    </section>
  </div>);
}
