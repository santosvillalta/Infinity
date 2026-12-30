import Link from "next/link";
import { ArrowRight, MessagesSquare, MessageSquarePlus } from "lucide-react";
import { requireCustomer } from "@/lib/customer-session";
import { listCustomerCases, markCustomerInboxSeen } from "@/modules/support/support.service";
import { StatusBadge, dateBR } from "@/components/store/account/order-ui";
import { AutoRefresh } from "@/components/auto-refresh";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Atendimento", robots: { index: false } };

/**
 * Conversas do cliente com a Infinity (Etapa 26; 26A.2: linguagem de CONVERSA). Cada item: assunto, tipo, contexto, última
 * mensagem, situação em texto e "Nova resposta". Conversa assíncrona — nenhuma promessa de tempo real ou de prazo.
 */
export default async function SupportList({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const me = await requireCustomer("/minha-conta/suporte");
  const { pagina } = await searchParams;
  const r = await listCustomerCases(me.id, pagina);
  await markCustomerInboxSeen(me.id);                     // 26A: apaga o indicador GLOBAL; conversas seguem "Nova resposta" até abrir
  const cta = <Link href="/minha-conta/suporte/novo" className="st-btn st-btn-primary min-h-12"><MessageSquarePlus className="h-4 w-4" aria-hidden />Nova conversa</Link>;
  return (<div className="grid grid-cols-[minmax(0,1fr)] gap-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 max-w-2xl"><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Atendimento</h1>
        <p className="mt-1 text-lg font-medium">Converse {brand.with}</p>
        <p className="mt-1 text-st-muted">Este é um canal de conversa com a equipe {brand.name}. Abra uma conversa para tirar uma dúvida, informar um problema ou fazer uma reclamação — você pode responder quantas vezes precisar até o atendimento ser resolvido.</p></div>
      {r.total > 0 && cta}
    </header>
    <AutoRefresh marker={String(r.items.filter((x) => x.unread).length)} message={`Chegou resposta nova da equipe ${brand.name}`} intervalMs={60_000} />

    {r.total === 0 ? <section className="rounded-2xl border border-dashed border-st-line-strong bg-st-surface p-6 text-center sm:p-10">
      <span aria-hidden className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-st-soft"><MessagesSquare className="h-6 w-6" /></span>
      <h2 className="mt-4 text-lg font-semibold">Você ainda não tem conversas {brand.with}.</h2>
      <p className="mt-1 text-sm text-st-muted">Quando precisar, comece uma conversa: a equipe responde aqui e avisa você por e-mail.</p>
      <div className="mt-5">{cta}</div>
    </section>
      : <ul className="grid gap-3" aria-label="Suas conversas">{r.items.map((c) => (<li key={c.number}>
        <Link href={`/minha-conta/suporte/${c.number}`} aria-labelledby={`at-${c.number}`}
          className={`group grid gap-2 rounded-2xl border bg-st-surface p-4 hover:border-st-line-strong sm:p-5 ${c.unread ? "border-st-line-strong" : "border-st-line"}`}>
          <span className="flex flex-wrap items-start justify-between gap-2">
            <span className="min-w-0">
              <span id={`at-${c.number}`} className="block break-words font-semibold">{c.subject}</span>
              <span className="block text-sm text-st-muted">{[c.intentLabel, c.orderNumber ? `Pedido #${c.orderNumber}${c.aboutReturn ? " · devolução" : ""}` : "Assunto geral", `conversa #${c.number}`].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {c.unread && <span className="inline-flex items-center gap-1.5 rounded-full bg-st-ink px-3 py-1 text-xs font-semibold text-st-bg"><span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: "var(--st-rgb)" }} />Nova resposta</span>}
              <StatusBadge label={c.statusLabel} tone={c.statusTone} />
            </span>
          </span>
          {c.last && <span className="line-clamp-2 break-words text-sm text-st-muted"><span className="font-medium text-st-ink">{c.last.from}:</span> {c.last.text}</span>}
          <span className="flex flex-wrap items-center justify-between gap-2 text-xs text-st-muted">
            <span>Atualizada em {dateBR(c.lastMessageAt, true)}</span>
            <span className="inline-flex items-center gap-1 text-sm font-medium text-st-ink">Abrir conversa<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden /></span>
          </span>
        </Link></li>))}</ul>}

    {r.pages > 1 && <nav aria-label="Páginas" className="flex items-center gap-3 text-sm">
      {r.page > 1 && <Link className="st-btn min-h-11" href={`/minha-conta/suporte?pagina=${r.page - 1}`}>Anterior</Link>}
      <span>Página {r.page} de {r.pages}</span>
      {r.page < r.pages && <Link className="st-btn min-h-11" href={`/minha-conta/suporte?pagina=${r.page + 1}`}>Próxima</Link>}</nav>}
  </div>);
}
