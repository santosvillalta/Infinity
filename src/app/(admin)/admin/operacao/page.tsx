import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { getOperations } from "@/modules/insights/insights.service";
import { orderProductThumbs } from "@/modules/orders/order-thumbs";
import { ProductThumb } from "@/components/admin/product-thumb";
import { money } from "@/components/admin/finance-ui";
import { orderStatusLabels, paymentStatusLabels, shipmentStatusLabels } from "@config/labels";
import { PageHeader, Card, EmptyState, StatusBadge, FilterTabs, ButtonLink } from "@/components/admin/ui";
import { SeverityBadge } from "@/components/admin/insights-ui";

export const dynamic = "force-dynamic";
const UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];
const d = (x: Date | null) => (x ? x.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

export default async function OperationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const { rows, filters: f, canSeeCost, hasMore } = await getOperations(user, sp);
  const thumbs = await orderProductThumbs(user, rows.map((r) => r.orderId));   // foto atual do produto (só leitura)
  const link = (filtro: string) => `/admin/operacao?filtro=${filtro}${f.uf ? `&uf=${f.uf}` : ""}`;
  return (<div>
    <PageHeader title="Operação de hoje" description="O que vendeu, para onde vai e o que falta fazer em cada pedido." />
    <FilterTabs current={f.filtro} items={[
      { label: "A enviar", href: link("a_enviar"), value: "a_enviar" }, { label: "Despacho atrasado", href: link("atrasados"), value: "atrasados" },
      { label: "Enviados hoje", href: link("enviados_hoje"), value: "enviados_hoje" }, { label: "Todos em andamento", href: link("todos"), value: "todos" }]} />
    <form className="mb-4 flex items-end gap-2 text-sm"><input type="hidden" name="filtro" value={f.filtro} />
      <label className="flex flex-col"><span className="text-xs text-slate-500">Estado de destino</span>
        <select name="uf" defaultValue={f.uf ?? ""} className="h-8 rounded-md border border-slate-300 px-2 dark:border-slate-700 dark:bg-slate-950"><option value="">Todos</option>{UFS.map((u) => <option key={u}>{u}</option>)}</select></label>
      <button className="h-8 rounded-md border border-slate-300 px-3 dark:border-slate-700">Filtrar</button></form>

    {rows.length === 0 && <EmptyState title="Nada por aqui" description={f.filtro === "atrasados" ? "Nenhum pedido com despacho atrasado." : "Nenhum pedido nesta situação."} />}
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.orderId}><Card className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <Link href={`/admin/pedidos/${r.orderId}`} className="ui-link">Pedido #{r.number}</Link>
              <span className="ml-2 text-xs text-slate-500">{d(r.placedAt)} · {r.customerName} · {r.city ?? "—"}/{r.uf ?? "—"}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <StatusBadge value={r.orderStatus} dict={orderStatusLabels} />
              <span className="text-xs text-slate-500">Pagamento</span><StatusBadge value={r.paymentStatus} dict={paymentStatusLabels} />
              <span className="text-xs text-slate-500">Envio</span>{r.shipmentStatus ? <StatusBadge value={r.shipmentStatus} dict={shipmentStatusLabels} /> : <span className="text-xs">não iniciado</span>}
            </div>
          </div>
          <table className="mt-3 w-full text-sm"><caption className="sr-only">Itens do pedido {r.number}</caption>
            <thead className="max-sm:sr-only"><tr className="text-left text-xs text-slate-500"><th className="py-1">Produto</th><th>Qtd.</th><th>Unitário</th><th>Total</th></tr></thead>
            <tbody>{r.items.map((i) => (
              <tr key={i.itemId} className="border-t border-slate-100 dark:border-slate-800 max-sm:flex max-sm:flex-wrap max-sm:gap-x-3">
                <td className="py-1.5"><span className="flex items-center gap-3"><ProductThumb thumb={thumbs[i.productId]} /><span className="min-w-0"><Link href={`/admin/pedidos/${r.orderId}/itens/${i.itemId}`} className="ui-link">{i.name}</Link>
                  <span className="block text-xs text-slate-500">{i.offerLabel ?? ""} · {i.sku}</span></span></span></td>
                <td>{i.quantity}×</td><td>{money(i.unitPriceCents)}</td><td>{money(i.totalCents)}</td>
              </tr>))}</tbody>
          </table>
          <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs text-slate-500">Cliente pagou</dt><dd className="font-medium">{money(r.totalCents)}</dd></div>
            <div><dt className="text-xs text-slate-500">Desconto</dt><dd>{r.discountCents ? `${money(r.discountCents)}${r.couponCode ? ` (cupom ${r.couponCode})` : ""}` : "—"}</dd></div>
            <div><dt className="text-xs text-slate-500">Frete cobrado</dt><dd>{money(r.shippingChargedCents)}</dd></div>
            {canSeeCost && <div><dt className="text-xs text-slate-500">Frete real</dt><dd>{r.shippingRealCostCents == null ? "não informado" : `${money(r.shippingRealCostCents)} (${r.shippingChargedCents - r.shippingRealCostCents >= 0 ? "sobra" : "subsídio"} ${money(Math.abs(r.shippingChargedCents - r.shippingRealCostCents))})`}</dd></div>}
            <div><dt className="text-xs text-slate-500">Transporte</dt><dd>{r.carrier ?? "—"}{r.service ? ` · ${r.service}` : ""}{r.trackingCode ? ` · ${r.trackingCode}` : ""}</dd></div>
            <div><dt className="text-xs text-slate-500">Despachar até</dt><dd>{r.shipDeadline ? d(r.shipDeadline) : r.shipDeadlineNote === "same_day" ? "no mesmo dia do pagamento (prazo 0)" : r.shipDeadlineNote === "awaiting_payment" ? "conta a partir do pagamento" : "prazo não configurado"} {r.late && <SeverityBadge s="acao" />}</dd></div>
            <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Próxima ação</dt><dd className="font-medium">{r.nextAction}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-slate-500">Situação fiscal: não há emissão de nota integrada ao sistema.</p>
        </Card></li>))}
    </ul>
    {hasMore && <div className="mt-3"><ButtonLink size="sm" variant="secondary" href={`${link(f.filtro)}&pagina=${f.pagina + 1}`}>Próximos →</ButtonLink></div>}
  </div>);
}
