import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { customerAccount } from "@config/customer-account";
import { MAINTENANCE_START_HREF } from "@config/maintenance";
import { findCustomerQuote } from "@/modules/quotes/quotes.service";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { QuoteRequestForm } from "@/components/store/quote-form";
import { QuoteLookup, QuoteResponse } from "@/components/store/quote-lookup";
import { QUOTES_COOKIE } from "@/modules/quotes/quote-access";
import { quotePublicAccessOpen } from "@/modules/customers/customer-auth.service";
import { currentCustomer } from "@/lib/customer-session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orçamento", robots: { index: false } };
const LABEL: Record<string, string> = { new_: "Recebido", in_progress: "Em análise", sent: "Aguardando sua resposta", accepted: "Aceito por você", rejected: "Recusado", expired: "Expirado", converted: "Convertido em pedido" };

export default async function QuotePage({ searchParams }: { searchParams: Promise<{ produto?: string; numero?: string; assunto?: string }> }) {
  const sp = await searchParams;
  // 24A.4: manutenção tem fluxo guiado próprio; o link antigo continua funcionando
  if (sp.assunto === "manutencao" && !sp.produto) redirect(MAINTENANCE_START_HREF);
  const maintenance = false;
  const offer = sp.produto ? await db.productOffer.findFirst({ where: { id: sp.produto, isActive: true, product: { status: "active", deletedAt: null } }, include: { product: { select: { name: true } } } }) : null;
  // SEC-01: só mostra com permissão deste navegador (código validado) ou conta com o e-mail do orçamento; `?email=` não abre nada
  const open = quotePublicAccessOpen();   // interruptor de rollback (QUOTE_PUBLIC_ACCESS=closed)
  const me = open && sp.numero ? await currentCustomer() : null;
  const consulta = open && sp.numero ? await findCustomerQuote({ quoteNumber: sp.numero },
    { grantCookie: (await cookies()).get(QUOTES_COOKIE)?.value ?? null, customerEmail: me?.email ?? null }) : null;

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

    <section>
      <h2 className="mb-1 text-xl font-semibold">Acompanhar orçamento</h2>
      {open && <p className="mb-4 text-sm opacity-70">Informe o número e o e-mail usados na solicitação.</p>}
      {!open && <p role="status" className="mb-6 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">A consulta de orçamentos está temporariamente indisponível. Fale conosco pelo WhatsApp ou e-mail informando o número do orçamento.</p>}
      {open && !consulta && <QuoteLookup key={sp.numero ?? ""} codeMinutes={customerAccount.code.ttlMinutes} defaultNumber={sp.numero} />}

      {consulta && (<article className="rounded-lg border border-black/10 p-4 text-sm dark:border-white/10">
        <div className="flex justify-between"><b>Orçamento #{consulta.number}</b><span>{LABEL[consulta.status] ?? consulta.status}</span></div>
        {consulta.validUntil && <p className="mt-1 text-xs opacity-60">Válido até {consulta.validUntil.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>}
        <ul className="mt-3 space-y-1">{consulta.items.map((i, n) => (<li key={n} className="flex justify-between gap-2">
          <span>{i.quantity}× {i.description}</span><span>{i.totalCents != null ? formatBRL(i.totalCents) : "a definir"}</span></li>))}</ul>
        <div className="mt-3 border-t border-black/10 pt-2 dark:border-white/10">
          {consulta.discountCents > 0 && <div className="flex justify-between"><span>Desconto</span><span>− {formatBRL(consulta.discountCents)}</span></div>}
          <div className="flex justify-between"><span>Frete</span><span>{consulta.shippingCents == null ? "a combinar" : formatBRL(consulta.shippingCents)}</span></div>
          <div className="flex justify-between font-semibold"><span>Total</span><span>{consulta.totalCents != null ? formatBRL(consulta.totalCents) : "a definir"}</span></div>
        </div>
        {consulta.status === "sent" && <QuoteResponse quoteId={consulta.id} />}
        {consulta.status === "accepted" && <p className="mt-3">Obrigado! Vamos gerar seu pedido e entrar em contato.</p>}
        {consulta.convertedOrder && <p className="mt-3">Pedido gerado: <b>#{consulta.convertedOrder.number}</b>.</p>}
      </article>)}
    </section>
  </div>);
}
