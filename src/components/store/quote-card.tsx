import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowLeft, ArrowRight, CalendarX, CircleCheck, CircleX, Clock, Hourglass, Inbox, Info, PackageCheck } from "lucide-react";
import { formatBRL } from "@/lib/money";
import type { CustomerQuote } from "@/modules/quotes/quotes.service";
import { QuoteDecision } from "./quote-lookup";
import { WhatsAppChoice } from "./whatsapp-choice";

/**
 * SEC-01B — visão do CLIENTE dos orçamentos que o servidor já autorizou (`listCustomerQuotes`/`findCustomerQuote`).
 * Lista: identificar e abrir. Detalhe: itens, valores persistidos, validade, próximo passo e a decisão. Nenhum valor é
 * calculado aqui: o que falta aparece como "a definir"/"a combinar", nunca R$ 0,00.
 */
type Tone = "wait" | "act" | "ok" | "off";
type StatusView = { label: string; icon: LucideIcon; tone: Tone };
const STATUS: Record<string, StatusView> = {
  new_: { label: "Recebido", icon: Inbox, tone: "wait" },
  in_progress: { label: "Em análise", icon: Clock, tone: "wait" },
  sent: { label: "Aguardando sua resposta", icon: Hourglass, tone: "act" },
  accepted: { label: "Aprovado por você", icon: CircleCheck, tone: "ok" },
  rejected: { label: "Recusado", icon: CircleX, tone: "off" },
  expired: { label: "Prazo encerrado", icon: CalendarX, tone: "off" },
  converted: { label: "Virou pedido", icon: PackageCheck, tone: "ok" },
};
export const QUOTE_STATUS_LABEL: Record<string, string> = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label]));
const TONE: Record<Tone, string> = {
  wait: "border-st-line-strong bg-st-soft text-st-ink",
  act: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  ok: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  off: "border-st-line bg-st-surface text-st-muted",
};
const date = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** "sent" com validade vencida ainda não marcada pelo job: o servidor já recusa a resposta — a tela mostra o prazo encerrado. */
export function viewStatus(q: Pick<CustomerQuote, "status" | "validUntil">, now = Date.now()) {
  if (q.status === "sent" && q.validUntil && q.validUntil.getTime() <= now) return "expired";
  return q.status;
}

/** Rótulo do total sem afirmar mais do que o domínio sabe: com frete a combinar, é total SEM frete. */
export function totalView(q: Pick<CustomerQuote, "totalCents" | "shippingCents" | "status">) {
  if (q.totalCents == null) return { label: "Total", value: q.status === "new_" || q.status === "in_progress" ? "Em preparação" : "A definir", pending: true };
  return { label: q.shippingCents == null ? "Total sem frete" : "Total", value: formatBRL(q.totalCents), pending: false };
}

export function StatusChip({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, icon: Info, tone: "wait" as Tone };
  const Icon = s.icon;
  return (<span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE[s.tone]}`}><Icon className="h-3.5 w-3.5" aria-hidden />{s.label}</span>);
}

/** Cartão da lista: identifica e abre. O cartão inteiro é o alvo do link (sem depender de hover). */
export function QuoteListCard({ q, href }: { q: CustomerQuote; href: string }) {
  const st = viewStatus(q); const t = totalView(q);
  return (<article className="relative rounded-2xl border border-st-line bg-st-surface p-4 transition-colors has-[a:focus-visible]:outline has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-st-ink hover:border-st-line-strong sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h3 className="text-lg font-semibold tracking-tight"><Link href={href} className="outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']">Orçamento #{q.number}</Link></h3>
        <p className="mt-0.5 text-sm text-st-muted">Pedido em {date(q.createdAt)} · {q.items.length === 1 ? "1 item" : `${q.items.length} itens`}</p>
      </div>
      <StatusChip status={st} />
    </div>
    <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-st-line pt-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{t.label}</p>
        <p className={`mt-0.5 tabular-nums ${t.pending ? "text-st-muted" : "text-lg font-semibold"}`}>{t.value}</p>
        {st === "sent" && q.validUntil && <p className="mt-0.5 text-sm font-medium">Responda até {date(q.validUntil)}</p>}
      </div>
      <span aria-hidden className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold">Abrir orçamento<ArrowRight className="h-4 w-4" /></span>
    </div>
  </article>);
}

const NEXT: Record<string, (q: CustomerQuote) => string> = {
  new_: () => "Recebemos seu pedido. A equipe vai preparar os valores e avisar por e-mail quando o orçamento estiver pronto.",
  in_progress: () => "A equipe está preparando os valores. Você recebe um e-mail quando o orçamento estiver pronto.",
  sent: (q) => `Confira os itens e os valores. Se estiver de acordo, aprove o orçamento${q.validUntil ? ` até ${date(q.validUntil)}` : ""}.`,
  accepted: () => "Você aprovou este orçamento. A equipe da Infinity vai entrar em contato para combinar os próximos passos.",
  rejected: () => "Este orçamento foi recusado. Se quiser outra proposta, faça um novo pedido ou fale com a equipe.",
  expired: () => "O prazo para responder este orçamento terminou. Para valores atualizados, faça um novo pedido ou fale com a equipe.",
  converted: (q) => `Este orçamento virou o pedido #${q.convertedOrder?.number ?? ""}. Para acompanhar o pedido, use “Meus pedidos”.`,
};

/** Detalhe de UM orçamento já autorizado. */
export function QuoteDetail({ q, backHref, whatsappUrl, contactHref }: { q: CustomerQuote; backHref: string; whatsappUrl: string | null; contactHref: string }) {
  const st = viewStatus(q); const t = totalView(q);
  const missingPrice = q.items.some((i) => i.totalCents == null);
  const help = whatsappUrl
    ? <WhatsAppChoice url={whatsappUrl} generic="Olá! Tenho uma dúvida sobre um orçamento." withContext={`Olá! Tenho uma dúvida sobre o orçamento #${q.number}.`} contextLabel={`Incluir o número do orçamento (#${q.number}) na mensagem`} className="st-btn st-btn-secondary w-full sm:w-auto" />
    : <Link href={contactHref} className="st-btn st-btn-secondary w-full sm:w-auto">Falar com a equipe</Link>;
  return (<article id="orcamento" aria-labelledby="orcamento-titulo" className="scroll-mt-32">
    <Link href={backHref} className="-ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Todos os orçamentos</Link>
    <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div>
        <h2 id="orcamento-titulo" tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none sm:text-[1.75rem]">Orçamento #{q.number}</h2>
        <p className="mt-1 text-sm text-st-muted">Pedido em {date(q.createdAt)}{q.sentAt ? ` · Enviado em ${date(q.sentAt)}` : ""}{q.validUntil && (st === "sent" || st === "expired") ? ` · Válido até ${date(q.validUntil)}` : ""}</p>
      </div>
      <StatusChip status={st} />
    </div>

    <p className="mt-5 flex gap-2.5 rounded-xl bg-st-soft px-4 py-3 text-sm"><Info className="mt-0.5 h-4 w-4 shrink-0 text-st-muted" aria-hidden /><span>{NEXT[st]?.(q) ?? ""}</span></p>

    <section aria-labelledby="itens-titulo" className="mt-6 rounded-2xl border border-st-line bg-st-surface p-5 sm:p-6">
      <h3 id="itens-titulo" className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">{q.items.length === 1 ? "Item" : `Itens (${q.items.length})`}</h3>
      <ul className="mt-3 divide-y divide-st-line">{q.items.map((i, n) => (<li key={n} className="grid gap-1 py-3 first:pt-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
        <div className="min-w-0">{i.description != null ? <p className="break-words font-medium">{i.description}</p> : <p className="font-medium text-st-muted">Item do pedido</p>}
          <p className="mt-0.5 text-sm text-st-muted tabular-nums">Quantidade: {i.quantity.toLocaleString("pt-BR")}{i.unitPriceCents != null ? ` · ${formatBRL(i.unitPriceCents)} cada` : ""}</p></div>
        <p className={`tabular-nums sm:text-right ${i.totalCents == null ? "text-st-muted" : "font-semibold"}`}>{i.totalCents != null ? formatBRL(i.totalCents) : "A definir"}</p>
      </li>))}</ul>
      <dl className="mt-2 grid gap-1.5 border-t border-st-line pt-3 text-sm">
        {q.discountCents > 0 && <div className="flex justify-between gap-4"><dt>Desconto</dt><dd className="tabular-nums">− {formatBRL(q.discountCents)}</dd></div>}
        <div className="flex justify-between gap-4"><dt>Frete</dt><dd className={`tabular-nums ${q.shippingCents == null ? "text-st-muted" : ""}`}>{q.shippingCents == null ? "A combinar" : formatBRL(q.shippingCents)}</dd></div>
        <div className="flex justify-between gap-4 pt-1 text-base font-semibold"><dt>{t.label}</dt><dd className={`tabular-nums ${t.pending ? "font-normal text-st-muted" : ""}`}>{t.value}</dd></div>
      </dl>
      {(missingPrice || q.shippingCents == null) && st !== "converted" && <p className="mt-2 text-xs text-st-muted">{missingPrice ? "Há itens ainda sem preço; o total sai quando todos forem precificados." : "O frete é combinado com a equipe e não está incluído no total."}</p>}
      {!q.textsVisible && <p className="mt-2 text-xs text-st-muted">{q.status === "rejected" || q.status === "expired"
        ? "Por segurança, o que foi escrito no pedido (descrição dos itens e observações) não aparece nesta consulta, porque o orçamento não chegou a ser enviado."
        : "Por segurança, o que foi escrito no pedido (descrição dos itens e observações) aparece aqui quando a equipe enviar o orçamento."}</p>}
    </section>

    {q.message && <section aria-labelledby="obs-titulo" className="mt-4 rounded-2xl border border-st-line bg-st-surface p-5 sm:p-6">
      <h3 id="obs-titulo" className="text-xs font-semibold uppercase tracking-[0.12em] text-st-muted">Suas observações</h3>
      <p className="mt-1 text-xs text-st-muted">Como enviadas no pedido, em {date(q.createdAt)}. Os itens e valores atuais do orçamento estão acima.</p>
      <p className="mt-2 whitespace-pre-line break-words text-sm">{q.message}</p>
    </section>}

    <div className="mt-6">
      {st === "sent" ? <QuoteDecision quoteId={q.id} number={q.number} help={help} seenValues={q.valuesSeen} />
        : (<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
          {st === "converted" && <Link href={q.convertedOrder?.number ? `/meus-pedidos?numero=${q.convertedOrder.number}` : "/meus-pedidos"} className="st-btn st-btn-primary w-full sm:w-auto">Ir para Meus pedidos<ArrowRight className="st-shift h-4 w-4" aria-hidden /></Link>}
          {(st === "rejected" || st === "expired") && <Link href="/orcamento" className="st-btn st-btn-primary w-full sm:w-auto">Fazer novo pedido de orçamento</Link>}
          <div>{help}</div>
        </div>)}
    </div>
  </article>);
}
