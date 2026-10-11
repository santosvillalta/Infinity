import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { listAfterSales } from "@/modules/after-sales/after-sales.service";
import { reasonLabel, STATUS_PUBLIC, TYPE_LABEL, WITHDRAWAL_BADGE, WITHDRAWAL_BADGE_UNPAID, WITHDRAW_IN_TRANSIT, type AfterSalesStatus, type AfterSalesType } from "@config/after-sales";
import { RETURN_STATUS_ADMIN, type ReturnStatus } from "@config/returns";
import { formatBRL } from "@/lib/money";
import { PageHeader, FilterTabs, EmptyState, DataTable, THead, TH, TBody, TR, TD, Badge } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pós-venda" };

const TONE: Record<AfterSalesStatus, "warning" | "info" | "success" | "neutral"> = { open: "warning", under_review: "info", approved: "success", rejected: "neutral", completed: "neutral" };

/** Fila de solicitações de cancelamento/devolução + devoluções operacionais. Mais antigas primeiro (quem espera há mais tempo). */
export default async function AfterSalesQueue({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const r = await listAfterSales(user, sp);
  const tabs = [{ v: "acao", l: "Precisa de ação" }, { v: "ativas", l: "Em aberto" }, { v: "devolucao", l: "Devoluções" }, { v: "open", l: "Recebidas" }, { v: "under_review", l: "Em análise" },
    { v: "approved", l: "Aprovadas" }, { v: "rejected", l: "Não aprovadas" }, { v: "completed", l: "Concluídas" }];
  const q = (extra: string) => `/admin/pos-venda?status=${r.filter.status}${r.filter.tipo ? `&tipo=${r.filter.tipo}` : ""}${extra}`;
  return (<div>
    <PageHeader title="Pós-venda" description="Solicitações de cancelamento e devolução dos clientes e o andamento operacional (devolução, recebimento, inspeção, reembolso). Cada efeito é uma ação separada e confirmada no detalhe." />
    <PageFeedback sp={sp} />
    <div className="mb-2"><FilterTabs current={r.filter.status} items={tabs.map((t) => ({ label: t.l, value: t.v, href: `/admin/pos-venda?status=${t.v}`,
      count: t.v === "ativas" ? (r.counts.open ?? 0) + (r.counts.under_review ?? 0) + (r.counts.approved ?? 0) : r.counts[t.v as AfterSalesStatus | "acao" | "devolucao"] }))} /></div>
    <p className="mb-4 flex flex-wrap gap-3 text-sm"><span className="text-slate-500">Tipo:</span>
      {[{ v: "", l: "Todos" }, { v: "cancel", l: "Cancelamento" }, { v: "return", l: "Devolução" }].map((t) => <Link key={t.v} aria-current={(r.filter.tipo ?? "") === t.v ? "true" : undefined}
        className={`underline-offset-2 ${(r.filter.tipo ?? "") === t.v ? "font-semibold" : "underline"}`} href={`/admin/pos-venda?status=${r.filter.status}${t.v ? `&tipo=${t.v}` : ""}`}>{t.l}</Link>)}</p>
    {r.items.length === 0 ? <EmptyState title="Nada nesta visão" description="Quando um cliente pedir cancelamento ou devolução pela conta, ela aparece aqui." />
      : <DataTable caption="Solicitações de pós-venda">
        <THead><TH>Pedido</TH><TH>Cliente</TH><TH>Tipo</TH><TH>Motivo</TH><TH>Recebida</TH><TH>Situação</TH></THead>
        <TBody>{r.items.map((i) => (<TR key={i.id}>
          <TD label="Pedido" m="title"><Link className="font-medium underline underline-offset-2" href={`/admin/pos-venda/${i.id}`}>#{i.order.number}</Link><span className="block text-xs text-slate-500">{formatBRL(i.order.totalCents)}</span></TD>
          <TD label="Cliente" m="meta">{i.order.customerName || "—"}</TD>
          <TD label="Tipo">{TYPE_LABEL[i.type as AfterSalesType]}</TD>
          <TD label="Motivo">{reasonLabel(i.type, i.reason)}</TD>
          <TD label="Recebida" m="meta">{i.createdAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</TD>
          <TD label="Situação" m="wide"><span className="flex flex-wrap gap-1"><Badge tone={TONE[i.status as AfterSalesStatus]}>{STATUS_PUBLIC[i.status as AfterSalesStatus].label}</Badge>
            {i.returnStatus && <Badge tone={RETURN_STATUS_ADMIN[i.returnStatus as ReturnStatus]?.tone ?? "neutral"}>{`Devolução: ${RETURN_STATUS_ADMIN[i.returnStatus as ReturnStatus]?.label ?? i.returnStatus}`}</Badge>}
            {i.needsAction && <Badge tone="warning">Precisa de ação</Badge>}
            {i.withdrawal && <Badge tone="danger">{!i.paid ? WITHDRAWAL_BADGE_UNPAID : i.beforeDelivery ? WITHDRAW_IN_TRANSIT.withdrawalBadge : WITHDRAWAL_BADGE}</Badge>}
            {i.beforeDelivery && <Badge tone="warning">{WITHDRAW_IN_TRANSIT.badge}</Badge>}</span></TD>
        </TR>))}</TBody>
      </DataTable>}
    {r.pages > 1 && <p className="mt-3 flex gap-3 text-sm">{r.page > 1 && <Link className="underline" href={q(`&page=${r.page - 1}`)}>Anterior</Link>}
      <span>Página {r.page} de {r.pages}</span>{r.page < r.pages && <Link className="underline" href={q(`&page=${r.page + 1}`)}>Próxima</Link>}</p>}
  </div>);
}
