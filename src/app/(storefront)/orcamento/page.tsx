import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowRight, MessageCircle, Package, PlusCircle, Search, ShieldCheck, Wrench } from "lucide-react";
import { customerAccount } from "@config/customer-account";
import { MAINTENANCE_START_HREF } from "@config/maintenance";
import { findCustomerQuote, listCustomerQuotes, quoteRequestProduct, type CustomerQuote } from "@/modules/quotes/quotes.service";
import { storeContact } from "@/modules/catalog/catalog.service";
import { QuoteRequestWizard } from "@/components/store/quote/quote-request-wizard";
import { quoteWhatsappHref } from "@/components/store/quote/quote-request-model";
import { LeaveQuoteViewer, QuoteEmailLookup } from "@/components/store/quote-lookup";
import { QuoteDetail, QuoteListCard, viewStatus } from "@/components/store/quote-card";
import { QUOTES_COOKIE } from "@/modules/quotes/quote-access";
import { quoteAccessFromRequest } from "@/modules/quotes/quote-access-request";
import { quotePublicAccessOpen } from "@/modules/customers/customer-auth.service";
import { EntityConversation } from "@/components/store/account/entity-conversation";
import { getEntityConversationForCustomer } from "@/modules/support/support.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orçamento", robots: { index: false } };

const CONTAINER = "mx-auto w-full max-w-7xl px-4 md:px-6 lg:px-8";
const CONTACT_HREF = "/institucional/contato";
/** Só o que o sistema faz hoje: pedido → aviso por e-mail quando estiver pronto (B-10; sem valores) → valores e resposta do cliente na consulta. */
const HOW = [
  { t: "Liste os itens e as quantidades", d: "Produtos do catálogo ou peças que você descreve com suas palavras." },
  { t: "Informe seu contato", d: "Nome, e-mail e WhatsApp. Não pedimos CPF/CNPJ para orçar." },
  { t: "Receba o aviso por e-mail", d: "Quando o orçamento ficar pronto, veja os valores e aprove ou recuse em “Acompanhar solicitação”, com o mesmo e-mail." },
];

export default async function QuotePage({ searchParams }: { searchParams: Promise<{ produto?: string; numero?: string; assunto?: string; acompanhar?: string }> }) {
  const sp = await searchParams;
  // 24A.4: manutenção tem fluxo guiado próprio; o link antigo continua funcionando
  if (sp.assunto === "manutencao" && !sp.produto) redirect(MAINTENANCE_START_HREF);
  // Acompanhar tem tela própria: `?acompanhar` (rodapé, entrada, após o código) ou `?numero=` (links de e-mail, confirmação
  // do pedido e da manutenção). O número só escolhe QUAL orçamento abrir entre os que o servidor já autorizou.
  const numero = typeof sp.numero === "string" && /^\d{1,12}$/.test(sp.numero) ? sp.numero : null;
  const tracking = sp.acompanhar !== undefined || sp.numero !== undefined;
  const [product, contact] = await Promise.all([
    !tracking && sp.produto ? quoteRequestProduct(sp.produto) : null,
    storeContact(),
  ]);

  // SEC-01B: só pelo e-mail — sessão de consulta (código no e-mail) ou conta com e-mail comprovado. `?numero=` sozinho não
  // abre nada. Permissão antiga por orçamento (SEC-01) vale até expirar.
  const open = quotePublicAccessOpen();   // interruptor de rollback (QUOTE_PUBLIC_ACCESS=closed)
  const access = open ? await quoteAccessFromRequest() : null;
  const quotes = access ? await listCustomerQuotes(access) : [];
  const legacy = access && !access.viaViewer && quotes.length === 0 && numero && (await cookies()).get(QUOTES_COOKIE)?.value
    ? await findCustomerQuote({ quoteNumber: numero }, access) : null;
  const shown: CustomerQuote[] = legacy ? [legacy] : quotes;
  const hasAccess = !!access && (access.viaViewer || access.viaAccount || !!legacy);
  const talk = contact.whatsappUrl
    ? <a href={quoteWhatsappHref(contact.whatsappUrl)} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary w-full sm:w-auto"><MessageCircle className="h-4 w-4" aria-hidden />Falar no WhatsApp</a>
    : <Link href={CONTACT_HREF} className="st-btn st-btn-secondary w-full sm:w-auto">Falar com a equipe</Link>;

  if (tracking) {
    const selected = numero ? shown.find((q) => q.number === numero) ?? null : null;
    // "Falar com o cliente": a conversa da loja sobre ESTE orçamento, com o mesmo acesso da consulta (SEC-01)
    const conv = selected && access ? await getEntityConversationForCustomer({ kind: "quote", quoteNumber: selected.number }, { quote: access }) : null;
    const waiting = shown.filter((q) => viewStatus(q) === "sent").length;
    return (<div data-layout="full">
      <section className="border-b border-st-line bg-st-surface">
        <div className={`${CONTAINER} py-8 sm:py-10`}>
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-st-muted"><Search className="h-3.5 w-3.5" aria-hidden />Orçamento</p>
          <h1 className="mt-3 text-balance text-[2rem] font-semibold leading-[1.1] tracking-tight sm:text-[2.6rem]">Acompanhar solicitação</h1>
          <p className="mt-3 max-w-2xl text-lg leading-relaxed text-st-muted">Veja seus orçamentos com o e-mail usado no pedido. Para sua segurança, confirmamos esse e-mail com um código.</p>
          <div className="mt-5 flex flex-col gap-1 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
            <Link href="/orcamento" className="inline-flex min-h-11 items-center gap-1.5 text-st-muted underline-offset-4 hover:text-st-ink hover:underline"><PlusCircle className="h-4 w-4" aria-hidden />Precisa de outros valores? <span className="font-medium text-st-ink">Fazer novo pedido</span></Link>
            {contact.whatsappUrl ? <a href={quoteWhatsappHref(contact.whatsappUrl)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-st-muted underline-offset-4 hover:text-st-ink hover:underline"><MessageCircle className="h-4 w-4" aria-hidden />Dúvidas? <span className="font-medium text-st-ink">Falar no WhatsApp</span></a>
              : <Link href={CONTACT_HREF} className="inline-flex min-h-11 items-center gap-1.5 text-st-muted underline-offset-4 hover:text-st-ink hover:underline"><MessageCircle className="h-4 w-4" aria-hidden />Dúvidas? <span className="font-medium text-st-ink">Falar com a equipe</span></Link>}
          </div>
        </div>
      </section>

      <div id="acompanhar" className={`${CONTAINER} scroll-mt-24 py-8 md:py-12`}>
        {!open ? (<div role="status" className="max-w-2xl rounded-2xl border border-st-line bg-st-surface p-6 sm:p-8">
          <h2 className="text-xl font-semibold tracking-tight">Consulta temporariamente indisponível</h2>
          <p className="mt-2 text-st-muted">Não é possível ver os orçamentos pelo site agora. A equipe atende pelo contato abaixo — tenha em mãos o número do orçamento, se tiver.</p>
          <div className="mt-5">{talk}</div>
        </div>)
        : !hasAccess ? (<div className="grid gap-8 lg:grid-cols-[minmax(0,36rem)_minmax(0,1fr)] lg:gap-12">
          <div>
            <h2 className="sr-only">Confirmar e-mail</h2>
            {numero && <p className="mb-4 rounded-xl bg-st-soft px-4 py-3 text-sm">Para abrir o orçamento #{numero}, confirme o e-mail usado no pedido.</p>}
            <QuoteEmailLookup codeMinutes={customerAccount.code.ttlMinutes} numero={numero} />
          </div>
          <aside aria-labelledby="como-consulta" className="text-sm">
            <h2 id="como-consulta" className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4" aria-hidden />Como funciona a consulta</h2>
            <ol className="mt-3 grid gap-3">{[
              "Informe o e-mail usado no pedido de orçamento ou na manutenção.",
              "Digite o código que chega nesse e-mail. Ele vale uma vez só e por pouco tempo.",
              `Pronto: você vê todos os orçamentos desse e-mail neste navegador por até ${customerAccount.quoteViewer.ttlHours} horas. Pode sair quando quiser.`,
            ].map((t, i) => (<li key={i} className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-st-ink text-xs font-semibold text-st-bg">{i + 1}</span><span className="pt-1 text-st-muted">{t}</span></li>))}</ol>
          </aside>
        </div>)
        : selected ? (<div className="max-w-3xl">
          {conv && <EntityConversation conv={conv} kind="quote" number={selected.number} endpoint="/orcamento/conversa" fields={{ quoteNumber: selected.number }} />}
          <QuoteDetail q={selected} backHref="/orcamento?acompanhar=1" whatsappUrl={contact.whatsappUrl} contactHref={CONTACT_HREF} /></div>)
        : (<div className="max-w-3xl">
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Seus orçamentos</h2>
              <p className="mt-1 text-sm text-st-muted">{access!.viaViewer ? <>Do e-mail <b className="break-all font-semibold text-st-ink">{access!.viewerEmail}</b></> : access!.viaAccount ? "Do e-mail da sua conta" : "Liberado neste navegador"}{shown.length ? ` · ${shown.length === 1 ? "1 orçamento" : `${shown.length} orçamentos`}` : ""}</p>
            </div>
            {access!.viaViewer && <LeaveQuoteViewer />}
          </div>
          {numero && <p role="status" className="mt-4 rounded-xl bg-st-soft px-4 py-3 text-sm">O orçamento #{numero} não está entre os orçamentos deste e-mail. Confira o e-mail usado no pedido ou fale com a equipe.</p>}
          {waiting > 0 && <p className="mt-4 text-sm font-medium">{waiting === 1 ? "1 orçamento aguarda sua resposta." : `${waiting} orçamentos aguardam sua resposta.`}</p>}
          {shown.length === 0 ? (<div className="mt-5 rounded-2xl border border-dashed border-st-line-strong bg-st-surface p-6 text-center sm:p-8">
            <p className="font-semibold">Nenhum orçamento para este e-mail</p>
            <p className="mt-1 text-sm text-st-muted">Se o pedido foi feito com outro e-mail, saia desta consulta e use esse e-mail.</p>
            <Link href="/orcamento" className="st-btn st-btn-primary mt-4">Fazer pedido de orçamento</Link>
          </div>)
            : <ul className="mt-5 grid gap-3">{shown.map((q) => <li key={q.id}><QuoteListCard q={q} href={`/orcamento?numero=${q.number}`} /></li>)}</ul>}
        </div>)}
      </div>
    </div>);
  }

  return (<div data-layout="full">
    {/* ===== Entrada: o que dá para fazer, como começar, falar com alguém, onde acompanhar ===== */}
    <section className="border-b border-st-line bg-st-surface">
      <div className={`${CONTAINER} grid items-center gap-10 py-9 sm:py-12 lg:grid-cols-[1.25fr_1fr] lg:py-14`}>
        <div>
        <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-st-muted"><Package className="h-3.5 w-3.5" aria-hidden />Orçamento</p>
        <h1 className="mt-3 max-w-3xl text-balance text-[2.1rem] font-semibold leading-[1.08] tracking-tight sm:text-5xl">Orçamento de produtos e peças</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-st-muted">{product
          ? <>Você está pedindo valores para <b className="font-semibold text-st-ink">{product.label}</b>. Confirme a quantidade e, se quiser, inclua outros itens.</>
          : "Peça valores para produtos, peças e quantidades. A equipe da Infinity avisa por e-mail quando o orçamento estiver pronto — enviar o pedido não gera compra nem cobrança."}</p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <a href="#solicitar" className="st-btn st-btn-primary w-full sm:w-auto">Solicitar orçamento online<ArrowRight className="st-shift h-4 w-4" aria-hidden /></a>
          {contact.whatsappUrl ? <a href={quoteWhatsappHref(contact.whatsappUrl)} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary w-full sm:w-auto"><MessageCircle className="h-4 w-4" aria-hidden />Falar no WhatsApp</a>
            : <Link href={CONTACT_HREF} className="st-btn st-btn-secondary w-full sm:w-auto">Falar com a equipe</Link>}
        </div>
        <ul className="mt-6 flex flex-col gap-1 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
          <li><Link href="/orcamento?acompanhar=1" className="inline-flex min-h-10 items-center gap-1.5 text-st-muted underline-offset-4 hover:text-st-ink hover:underline"><Search className="h-4 w-4" aria-hidden />Já enviou um pedido? <span className="font-medium text-st-ink">Acompanhar solicitação</span></Link></li>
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
          <p className="mt-2 text-st-muted">Veja os orçamentos já pedidos com o seu e-mail, sem precisar do número. <Link href="/orcamento?acompanhar=1" className="font-medium text-st-ink underline underline-offset-4">Abrir a consulta</Link></p>
        </div>
        <div className="min-w-0 max-w-xl">
          {!open && <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">A consulta de orçamentos está temporariamente indisponível. Fale com a equipe pelo WhatsApp ou e-mail.</p>}
          {open && !hasAccess && <QuoteEmailLookup codeMinutes={customerAccount.code.ttlMinutes} />}
          {open && hasAccess && (<div className="rounded-2xl border border-st-line bg-st-surface p-5 sm:p-7">
            <p className="font-semibold">{shown.length === 1 ? "Você tem 1 orçamento neste navegador." : `Você tem ${shown.length} orçamentos neste navegador.`}</p>
            <p className="mt-1 text-sm text-st-muted">Veja valores, validade e responda aos que aguardam você.</p>
            <Link href="/orcamento?acompanhar=1" className="st-btn st-btn-primary mt-4 w-full sm:w-auto">Ver meus orçamentos<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>
          </div>)}
        </div>
      </div>
    </section>
  </div>);
}
