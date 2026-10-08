import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { customerAccount } from "@config/customer-account";
import { MAINTENANCE_START_HREF } from "@config/maintenance";
import { findCustomerQuote, listCustomerQuotes } from "@/modules/quotes/quotes.service";
import { db } from "@/lib/db";
import { QuoteRequestForm } from "@/components/store/quote-form";
import { LeaveQuoteViewer, QuoteEmailLookup } from "@/components/store/quote-lookup";
import { QuoteCard } from "@/components/store/quote-card";
import { QUOTES_COOKIE } from "@/modules/quotes/quote-access";
import { quoteAccessFromRequest } from "@/modules/quotes/quote-access-request";
import { quotePublicAccessOpen } from "@/modules/customers/customer-auth.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orçamento", robots: { index: false } };

export default async function QuotePage({ searchParams }: { searchParams: Promise<{ produto?: string; numero?: string; assunto?: string }> }) {
  const sp = await searchParams;
  // 24A.4: manutenção tem fluxo guiado próprio; o link antigo continua funcionando
  if (sp.assunto === "manutencao" && !sp.produto) redirect(MAINTENANCE_START_HREF);
  const maintenance = false;
  const offer = sp.produto ? await db.productOffer.findFirst({ where: { id: sp.produto, isActive: true, product: { status: "active", deletedAt: null } }, include: { product: { select: { name: true } } } }) : null;
  // SEC-01B: só pelo e-mail — sessão de consulta (código no e-mail) ou conta com e-mail comprovado. `?numero=` só DESTACA
  // um orçamento que a pessoa já pode ver; sozinho não abre nada. Permissão antiga por orçamento (SEC-01) vale até expirar.
  const open = quotePublicAccessOpen();   // interruptor de rollback (QUOTE_PUBLIC_ACCESS=closed)
  const access = open ? await quoteAccessFromRequest() : null;
  const quotes = access ? await listCustomerQuotes(access) : [];
  const legacy = access && !access.viaViewer && quotes.length === 0 && sp.numero && (await cookies()).get(QUOTES_COOKIE)?.value
    ? await findCustomerQuote({ quoteNumber: sp.numero }, access) : null;
  const shown = legacy ? [legacy] : quotes;
  const hasAccess = !!access && (access.viaViewer || access.viaAccount || !!legacy);

  return (<div className="grid gap-10 md:grid-cols-2">
    <section>
      {maintenance ? (<>
        <h1 className="mb-1 text-xl font-semibold">Manutenção do seu painel</h1>
        <p className="mb-4 text-sm opacity-70">Não precisa saber o nome da peça: descreva o que o painel está fazendo (uma parte apagou, cores erradas, não liga…) e retornamos com os valores.</p>
      </>) : (<>
        <h1 className="mb-1 text-xl font-semibold">Solicitar orçamento</h1>
        <p className="mb-4 text-sm opacity-70">Peças em quantidade, itens sob consulta ou manutenção: conte o que precisa e retornamos com valores.</p>
      </>)}
      <QuoteRequestForm offerId={offer?.id ?? null} offerLabel={offer ? `${offer.product.name} (${offer.label})` : null} maintenance={maintenance} />
    </section>

    <section id="acompanhar" className="scroll-mt-32">
      <h2 className="mb-1 text-xl font-semibold">Acompanhar orçamentos</h2>
      {!open && <p role="status" className="mb-6 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">A consulta de orçamentos está temporariamente indisponível. Fale conosco pelo WhatsApp ou e-mail informando o número do orçamento.</p>}
      {open && !hasAccess && (<>
        <p className="mb-4 text-sm opacity-70">Informe o e-mail usado na solicitação. Enviaremos um código para você ver todos os seus orçamentos — não precisa do número.</p>
        <QuoteEmailLookup codeMinutes={customerAccount.code.ttlMinutes} />
      </>)}
      {open && hasAccess && (<>
        <p className="mb-4 text-sm opacity-70">{access!.viaViewer ? <>Orçamentos de <b className="break-all text-st-ink">{access!.viewerEmail}</b>.</> : access!.viaAccount ? "Orçamentos do e-mail da sua conta." : "Orçamento liberado neste navegador."}</p>
        {shown.length === 0 ? <p className="rounded-xl border border-dashed border-st-line-strong bg-st-surface p-6 text-center text-sm">Nenhum orçamento para este e-mail.</p>
          : <div className="grid gap-3">{shown.map((q) => <QuoteCard key={q.id} q={q} open={sp.numero === q.number} />)}</div>}
        {access!.viaViewer && <div className="mt-4"><LeaveQuoteViewer /></div>}
      </>)}
    </section>
  </div>);
}
