import { redirect } from "next/navigation";
import { MAINTENANCE_START_HREF } from "@config/maintenance";
import { findCustomerQuote } from "@/modules/quotes/quotes.service";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";
import { QuoteRequestForm } from "@/components/store/quote-form";
import { respondQuoteAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orçamento", robots: { index: false } };
const LABEL: Record<string, string> = { new_: "Recebido", in_progress: "Em análise", sent: "Aguardando sua resposta", accepted: "Aceito por você", rejected: "Recusado", expired: "Expirado", converted: "Convertido em pedido" };

export default async function QuotePage({ searchParams }: { searchParams: Promise<{ produto?: string; numero?: string; email?: string; assunto?: string }> }) {
  const sp = await searchParams;
  // 24A.4: manutenção tem fluxo guiado próprio; o link antigo continua funcionando
  if (sp.assunto === "manutencao" && !sp.produto) redirect(MAINTENANCE_START_HREF);
  const maintenance = false;
  const offer = sp.produto ? await db.productOffer.findFirst({ where: { id: sp.produto, isActive: true, product: { status: "active", deletedAt: null } }, include: { product: { select: { name: true } } } }) : null;
  const consulta = sp.numero && sp.email ? await findCustomerQuote({ quoteNumber: sp.numero, email: sp.email }).catch(() => null) : null;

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
      <p className="mb-4 text-sm opacity-70">Informe o número e o e-mail usados na solicitação.</p>
      <form className="mb-6 grid gap-3 md:grid-cols-[1fr_2fr_auto] md:items-end">
        <label className="text-sm">Número<input name="numero" defaultValue={sp.numero ?? ""} required inputMode="numeric" className="mt-1 w-full rounded border border-black/20 bg-transparent px-3 py-2 text-sm dark:border-white/20" /></label>
        <label className="text-sm">E-mail<input name="email" type="email" defaultValue={sp.email ?? ""} required className="mt-1 w-full rounded border border-black/20 bg-transparent px-3 py-2 text-sm dark:border-white/20" /></label>
        <button className="rounded bg-blue-700 px-4 py-2 text-sm text-white">Consultar</button>
      </form>

      {sp.numero && sp.email && !consulta && <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">Não encontramos um orçamento com esse número e e-mail.</p>}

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
        {consulta.status === "sent" && (<div className="mt-4 flex gap-2">
          <form action={respondQuoteAction}><input type="hidden" name="numero" value={consulta.number} /><input type="hidden" name="email" value={sp.email!} /><input type="hidden" name="accept" value="1" />
            <button className="rounded bg-blue-700 px-4 py-2 text-white">Aceitar orçamento</button></form>
          <form action={respondQuoteAction}><input type="hidden" name="numero" value={consulta.number} /><input type="hidden" name="email" value={sp.email!} /><input type="hidden" name="accept" value="0" />
            <button className="rounded border border-black/20 px-4 py-2 dark:border-white/20">Recusar</button></form></div>)}
        {consulta.status === "accepted" && <p className="mt-3">Obrigado! Vamos gerar seu pedido e entrar em contato.</p>}
        {consulta.convertedOrder && <p className="mt-3">Pedido gerado: <b>#{consulta.convertedOrder.number}</b>.</p>}
      </article>)}
    </section>
  </div>);
}
