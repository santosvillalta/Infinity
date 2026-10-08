import { formatBRL } from "@/lib/money";
import type { CustomerQuote } from "@/modules/quotes/quotes.service";
import { QuoteResponse } from "./quote-lookup";

/**
 * SEC-01B — cartão de UM orçamento na visão do cliente (consulta por e-mail em /orcamento e "Minha conta → Orçamentos").
 * Só dados da visão pública (`listCustomerQuotes`/`findCustomerQuote`). Detalhes abrem/fecham sem hover (<details>);
 * os que aguardam resposta já vêm abertos, com aceitar/recusar.
 */
export const QUOTE_STATUS_LABEL: Record<string, string> = { new_: "Recebido", in_progress: "Em análise", sent: "Aguardando sua resposta", accepted: "Aceito por você", rejected: "Recusado", expired: "Expirado", converted: "Convertido em pedido" };
const TONE: Record<string, string> = {
  sent: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  accepted: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  converted: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
};
const date = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function QuoteCard({ q, open }: { q: CustomerQuote; open?: boolean }) {
  const total = q.totalCents != null ? formatBRL(q.totalCents) : "a definir";
  return (<details id={`orcamento-${q.number}`} open={open || q.status === "sent"} className="group scroll-mt-32 rounded-xl border border-st-line bg-st-surface text-sm">
    <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3">
      <span className="flex flex-col"><b className="text-[0.95rem]">Orçamento #{q.number}</b><span className="text-xs text-st-muted">Pedido em {date(q.createdAt)}</span></span>
      <span className="flex items-center gap-3">
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${TONE[q.status] ?? "bg-st-soft text-st-ink"}`}>{QUOTE_STATUS_LABEL[q.status] ?? q.status}</span>
        <span className="font-semibold tabular-nums">{total}</span>
      </span>
    </summary>
    <div className="border-t border-st-line px-4 pb-4 pt-3">
      {q.validUntil && <p className="text-xs text-st-muted">Válido até {date(q.validUntil)}</p>}
      <ul className="mt-2 space-y-1">{q.items.map((i, n) => (<li key={n} className="flex justify-between gap-3">
        <span>{i.quantity}× {i.description}</span><span className="shrink-0 tabular-nums">{i.totalCents != null ? formatBRL(i.totalCents) : "a definir"}</span></li>))}</ul>
      <div className="mt-3 space-y-0.5 border-t border-st-line pt-2">
        {q.discountCents > 0 && <div className="flex justify-between"><span>Desconto</span><span className="tabular-nums">− {formatBRL(q.discountCents)}</span></div>}
        <div className="flex justify-between"><span>Frete</span><span>{q.shippingCents == null ? "a combinar" : formatBRL(q.shippingCents)}</span></div>
        <div className="flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{total}</span></div>
      </div>
      {q.status === "sent" && <QuoteResponse quoteId={q.id} />}
      {q.status === "accepted" && <p className="mt-3">Obrigado! Vamos gerar seu pedido e entrar em contato.</p>}
      {q.convertedOrder && <p className="mt-3">Pedido gerado: <b>#{q.convertedOrder.number}</b>.</p>}
      {(q.status === "new_" || q.status === "in_progress") && <p className="mt-3 text-st-muted">Estamos preparando os valores. Avisaremos por e-mail quando estiver pronto.</p>}
    </div>
  </details>);
}
