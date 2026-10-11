import { Check, Circle, Download, MessageCircleQuestion, PackageOpen, Truck } from "lucide-react";
import { formatBRL } from "@/lib/money";
import type { PublicReturn } from "@/modules/returns/return-view";
import { dateBR } from "./order-ui";

/**
 * Devolução para o CLIENTE (Etapa 25) — componente de servidor: só dados do DTO público. Etapas reais (✓ feito,
 * ● atual, ○ a seguir) sempre com texto; envio reverso separado do envio original; etiqueta só se EXISTE de verdade.
 */
export function ReturnCard({ r, instructions, orderNumber, supportHref }: { r: PublicReturn; instructions: string | null; orderNumber?: string; supportHref?: string }) {
  return (<div className="rounded-xl border border-st-line p-4 text-sm" data-testid="devolucao">
    <p className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 font-medium"><PackageOpen className="h-4 w-4" aria-hidden />{r.label}</span></p>
    <p className="mt-1 text-st-muted">{r.hint}</p>
    {r.steps.length > 0 && <ol className="mt-3 grid gap-2 sm:grid-cols-4" aria-label="Etapas da devolução">{r.steps.map((s) => (
      <li key={s.key} className="flex items-start gap-2">
        <span aria-hidden className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${s.state === "done" ? "border-st-ink bg-st-ink text-st-bg" : s.state === "current" ? "border-st-ink" : "border-st-line"}`}>
          {s.state === "done" ? <Check className="h-3 w-3" /> : s.state === "current" ? <Circle className="h-2 w-2 fill-current" /> : null}</span>
        <span><span className={s.state === "todo" ? "text-st-muted" : "font-medium"}>{s.label}</span>
          <span className="sr-only">{s.state === "done" ? " — concluída" : s.state === "current" ? " — etapa atual" : " — a seguir"}</span>
          {s.at && <span className="block text-xs text-st-muted">{dateBR(s.at, true)}</span>}</span></li>))}</ol>}
    <ul className="mt-3 grid gap-1">{r.items.map((it, n) => <li key={n}>{it.name} — {it.expected}{it.received != null && it.received !== it.expected ? <span className="text-st-muted"> · recebido: {it.received}</span> : null}</li>)}</ul>

    {!r.cancelled && r.status === "authorized" && !r.shipment && (instructions
      ? <div className="mt-3 rounded-lg bg-st-soft p-3"><p className="font-medium">Como enviar o produto</p><p className="mt-1 whitespace-pre-line">{instructions}</p></div>
      : supportHref
        // página pública do pedido (conferência do delta do PR #38, B-2): não há atendimento "logo abaixo" — link para o Atendimento
        ? <p className="mt-3 rounded-lg bg-st-soft p-3">Aguarde o contato da nossa equipe com as instruções de envio, no e-mail da compra. Se preferir, fale com o <a href={supportHref} className="font-medium underline underline-offset-4">atendimento</a>.</p>
        : <p className="mt-3 rounded-lg bg-st-soft p-3">Aguarde o contato da nossa equipe com as instruções de envio. Se preferir, fale com o atendimento logo abaixo.</p>)}

    {r.shipment && <div className="mt-3 rounded-lg border border-st-line p-3">
      <p className="flex items-center gap-1.5 text-xs text-st-muted"><Truck className="h-3.5 w-3.5" aria-hidden />Envio da devolução · {r.shipment.provider}{r.shipment.service ? ` · ${r.shipment.service}` : ""}</p>
      <p className="mt-1 font-medium">{r.shipment.statusLabel}</p>
      {r.shipment.code && <p className="mt-1 break-all font-semibold tabular-nums tracking-wide">{r.shipment.code}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {/* w-full + quebra de linha no celular: em 320 px o rótulo não cabe numa linha só */}
        {r.shipment.labelHref && <a href={r.shipment.labelHref} className="st-btn st-btn-primary min-h-11 w-full whitespace-normal text-center text-sm sm:w-auto"><Download className="h-4 w-4 shrink-0" aria-hidden />Baixar etiqueta de devolução</a>}
        {r.shipment.url && <a href={r.shipment.url} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-secondary min-h-11 w-full whitespace-normal text-center text-sm sm:w-auto">Acompanhar devolução</a>}
      </div>
      {r.shipment.events.length > 0 && <ol className="mt-3 grid gap-1 text-xs text-st-muted" aria-label="Eventos do envio da devolução">{r.shipment.events.map((e, n) => <li key={n}>{dateBR(e.at, true)} — {e.label}{e.location ? ` · ${e.location}` : ""}</li>)}</ol>}
      {r.shipment.lastSyncAt && <p className="mt-1 text-xs text-st-muted">Última atualização da transportadora: {dateBR(r.shipment.lastSyncAt, true)}</p>}
    </div>}

    {r.refunds.length > 0 && <ul className="mt-3 grid gap-1" aria-label="Reembolso">{r.refunds.map((x, n) => <li key={n} className="font-medium">{x.label}: {formatBRL(x.amountCents)} <span className="font-normal text-st-muted">· {dateBR(x.at, true)}</span></li>)}</ul>}
    {/* Etapa 26: conversa sobre ESTA devolução (não cria outra devolução; o servidor liga pelo pedido do próprio cliente) */}
    {orderNumber && <a href={`/minha-conta/suporte/novo?pedido=${encodeURIComponent(orderNumber)}&assunto=return&devolucao=1`} className="mt-3 inline-flex min-h-11 items-center gap-1.5 font-medium underline underline-offset-4">
      <MessageCircleQuestion className="h-4 w-4 shrink-0" aria-hidden />Tenho uma dúvida sobre minha devolução</a>}
  </div>);
}
