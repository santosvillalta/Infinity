/**
 * Peças visuais da área do cliente (24B.2). Servidor (sem estado). Cor nunca é o único sinal: todo estado tem texto/ícone.
 * Recebem só DTOs de `customer-account.service` — nada de entidade do Prisma.
 */
import Link from "next/link";
import { AlertCircle, ArrowRight, Check, CircleDot, ClipboardList, Clock, CreditCard, FileText, Package, Truck, UserX, X } from "lucide-react";
import { formatBRL } from "@/lib/money";
import type { CustomerOrderSummaryDTO, CustomerOrderDetailDTO } from "@/modules/customers/customer-account.service";
import type { Tone } from "@/modules/customers/order-view";
import { ItemThumb } from "./item-thumb";

const TONE: Record<Tone, string> = {
  neutral: "bg-st-soft text-st-ink",
  info: "bg-[color-mix(in_srgb,var(--st-b)_14%,transparent)] text-st-ink",
  success: "bg-[color-mix(in_srgb,var(--st-g-ui)_18%,transparent)] text-st-ink",
  warning: "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100",
  danger: "bg-red-100 text-red-950 dark:bg-red-950 dark:text-red-100",
};
const DOT: Record<Tone, string> = { neutral: "bg-st-line-strong", info: "bg-[var(--st-b)]", success: "bg-[var(--st-g-ui)]", warning: "bg-amber-500", danger: "bg-red-600" };

export const dateBR = (d: Date, withTime = false) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: withTime ? "short" : "medium", ...(withTime ? { timeStyle: "short" } : {}) });

export function StatusBadge({ label, tone, size = "md" }: { label: string; tone: Tone; size?: "md" | "lg" }) {
  return (<span className={`inline-flex items-center gap-2 rounded-full font-semibold ${TONE[tone]} ${size === "lg" ? "px-3.5 py-1.5 text-sm" : "px-3 py-1 text-xs uppercase tracking-[0.06em]"}`}>
    <span aria-hidden className={`h-2 w-2 rounded-full ${DOT[tone]}`} />{label}</span>);
}

/** Card do pedido: situação em segundos — status, pagamento, envio, itens, total e a ação certa. */
export function OrderCard({ o, headingLevel = 3 }: { o: CustomerOrderSummaryDTO; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const href = `/minha-conta/pedidos/${o.number}`;
  return (<article aria-labelledby={`pedido-${o.number}`} className={`rounded-2xl border bg-st-surface ${o.action ? "border-amber-400 dark:border-amber-600" : "border-st-line"}`}>
    <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
      <div className="min-w-0">
        <H id={`pedido-${o.number}`} className="text-lg font-semibold tabular-nums">Pedido #{o.number}</H>
        <p className="text-sm text-st-muted">{dateBR(o.placedAt)}</p>
      </div>
      <StatusBadge label={o.headline.label} tone={o.headline.tone} />
    </div>

    {o.action && <p className="mx-4 mb-1 flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 sm:mx-5 dark:bg-amber-950 dark:text-amber-100">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span><b>{o.action.label}.</b> {o.action.hint}</span></p>}
    {o.placedWithoutAccount && <p className="mx-4 mb-1 flex items-start gap-2 rounded-xl bg-st-soft px-3.5 py-2.5 text-sm sm:mx-5" data-testid="pedido-sem-conta">
      <UserX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>Feito sem entrar na conta.</span></p>}
    {o.afterSales && <p className="mx-4 mb-1 flex items-start gap-2 rounded-xl bg-st-soft px-3.5 py-2.5 text-sm sm:mx-5">
      <ClipboardList className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span><b>{o.afterSales.title}.</b></span></p>}

    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-st-line px-4 py-4 text-sm sm:grid-cols-3 sm:px-5">
      <div><dt className="flex items-center gap-1.5 text-xs text-st-muted"><CreditCard className="h-3.5 w-3.5" aria-hidden />Pagamento</dt>
        <dd className="mt-0.5 font-medium">{o.payment.label}{o.payment.method ? <span className="font-normal text-st-muted"> · {o.payment.method}</span> : null}</dd></div>
      <div><dt className="flex items-center gap-1.5 text-xs text-st-muted"><Truck className="h-3.5 w-3.5" aria-hidden />Envio</dt>
        <dd className="mt-0.5 font-medium">{o.delivery.label}</dd></div>
      <div className="col-span-2 sm:col-span-1"><dt className="text-xs text-st-muted">Total</dt>
        <dd className="mt-0.5 text-base font-semibold tabular-nums">{formatBRL(o.totalCents)}</dd></div>
      {o.trackingCode && <div className="col-span-2 sm:col-span-3"><dt className="text-xs text-st-muted">Rastreio</dt>
        <dd className="mt-0.5 font-medium tabular-nums">{o.trackingCode}{o.carrier ? <span className="font-normal text-st-muted"> · {o.carrier}</span> : null}</dd></div>}
    </dl>

    <div className="border-t border-st-line px-4 py-4 sm:px-5">
      <p className="mb-2 flex items-center gap-1.5 text-xs text-st-muted"><Package className="h-3.5 w-3.5" aria-hidden />{o.itemsCount} {o.itemsCount === 1 ? "item" : "itens"}</p>
      <ul className="grid gap-3">{o.items.map((i, n) => (<li key={n} className="flex items-center gap-3 text-sm">
        <ItemThumb thumb={i.thumb} />
        <span className="min-w-0"><span className="block font-medium leading-snug">{i.name}</span>
        <span className="block text-st-muted">{i.qty}{i.units ? ` · ${i.units}` : ""}</span></span></li>))}</ul>
      {o.moreItems > 0 && <p className="mt-2 text-sm text-st-muted">+ {o.moreItems} {o.moreItems === 1 ? "item" : "itens"}</p>}
    </div>

    <div className="flex flex-wrap gap-2 border-t border-st-line p-4 sm:px-5">
      <Link href={href} className={`st-btn min-h-11 flex-1 sm:flex-none ${o.action ? "st-btn-primary" : "st-btn-secondary"}`} aria-describedby={`pedido-${o.number}`}>
        {o.action ? "Ver e pagar" : "Ver detalhes"}<ArrowRight className="h-4 w-4" aria-hidden /></Link>
      {o.trackingCode && !o.action && <Link href={`${href}#entrega`} className="st-btn min-h-11 text-sm text-st-ink hover:bg-st-soft"><Truck className="h-4 w-4" aria-hidden />Rastrear<span className="sr-only"> o pedido #{o.number}</span></Link>}
    </div>
  </article>);
}

/** Etapas do pedido: ✓ feito · ● agora · ○ depois · ✕ interrompido. Nada é marcado como feito sem ter acontecido. */
export function OrderSteps({ steps }: { steps: CustomerOrderDetailDTO["steps"] }) {
  return (<ol className="grid gap-3 sm:grid-cols-5 sm:gap-2">
    {steps.map((s) => (<li key={s.key} className="flex items-center gap-3 sm:flex-col sm:items-start sm:gap-2">
      <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 ${s.state === "done" ? "border-[var(--st-g-ui)] bg-[var(--st-g-ui)] text-white" : s.state === "current" ? "border-st-ink text-st-ink" : "border-st-line text-st-muted"}`}>
        {s.state === "done" ? <Check className="h-4 w-4" strokeWidth={3} /> : s.state === "current" ? <CircleDot className="h-4 w-4" /> : s.state === "stopped" ? <X className="h-4 w-4" /> : null}</span>
      <span className="text-sm leading-tight"><span className={`block ${s.state === "todo" || s.state === "stopped" ? "text-st-muted" : "font-medium"}`}>{s.label}</span>
        <span className="block text-xs text-st-muted">{s.state === "done" ? (s.detail ?? "Concluído") : s.state === "current" ? (s.detail ?? "Em andamento") : s.state === "stopped" ? "Interrompido" : "Aguardando"}</span></span>
    </li>))}
  </ol>);
}

/** Linha do tempo: SÓ eventos com data registrada. */
export function OrderTimeline({ events }: { events: CustomerOrderDetailDTO["timeline"] }) {
  return (<ol className="relative ml-2 border-l border-st-line">
    {events.map((e, n) => (<li key={n} className="mb-4 ml-5 last:mb-0">
      <span aria-hidden className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-st-ink" />
      <p className="text-sm font-medium">{e.label}</p>
      <p className="text-xs text-st-muted"><Clock className="mr-1 inline h-3 w-3" aria-hidden />{dateBR(e.at, true)}</p>
    </li>))}
  </ol>);
}

/**
 * Documentos: SÓ aparecem botões para documentos que EXISTEM e pertencem ao pedido do cliente (rota protegida).
 * Sem documento: nenhum botão falso — a seção explica em uma linha, sem prometer data.
 */
export function DocumentsBlock({ docs }: { docs: CustomerOrderDetailDTO["documents"] }) {
  const label = (k: string) => (k === "nfe_danfe" ? "Baixar DANFE (PDF)" : "Baixar XML");
  return (<section aria-labelledby="docs-t" className="rounded-2xl border border-st-line bg-st-surface p-5">
    <h2 id="docs-t" className="flex items-center gap-2 text-lg font-semibold"><FileText className="h-5 w-5" aria-hidden />Documentos</h2>
    {docs.length === 0
      ? <p className="mt-2 text-sm text-st-muted">Nenhuma nota fiscal disponível para este pedido até o momento.</p>
      : <>
        {docs.some((d) => d.isTestFixture) && <p className="mt-2 rounded-xl bg-st-soft px-3 py-2 text-xs font-medium">Ambiente de teste: documento fictício, sem valor fiscal.</p>}
        <p className="mt-2 text-sm">{docs[0].title}{docs[0].number ? ` nº ${docs[0].number}` : ""}{docs[0].issuedAt ? ` · emitida em ${dateBR(docs[0].issuedAt)}` : ""}</p>
        <div className="mt-3 flex flex-wrap gap-2">{docs.map((d) => (<a key={d.id} href={`/minha-conta/documentos/${d.id}`} className="st-btn st-btn-secondary min-h-11 text-sm">
          <FileText className="h-4 w-4" aria-hidden />{label(d.kind)}</a>))}</div>
      </>}
  </section>);
}
