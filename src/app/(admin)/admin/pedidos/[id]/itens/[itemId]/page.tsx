import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { ZodError } from "zod";
import { getOrderItemContext } from "@/modules/insights/insights.service";
import { money, pct } from "@/components/admin/finance-ui";
import { orderStatusLabels, shipmentStatusLabels } from "@config/labels";
import { PageHeader, Section, StatusBadge } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function OrderItemPage({ params }: { params: Promise<{ id: string; itemId: string }> }) {
  const user = await requireCurrentUser();
  const { id, itemId } = await params;
  let c; try { c = await getOrderItemContext(user, id, itemId); } catch (e) { if (e instanceof NotFoundError || e instanceof ZodError) notFound(); throw e; }
  const p = c.product; const o = c.orderMoney; const f = c.finance;
  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="flex justify-between gap-4 border-b border-slate-100 py-1 text-sm dark:border-slate-800"><dt className="text-slate-500">{k}</dt><dd className="text-right">{v}</dd></div>;
  return (<div>
    <PageHeader title={p.name} breadcrumbs={[{ label: "Pedidos", href: "/admin/pedidos" }, { label: `#${c.order.number}`, href: `/admin/pedidos/${c.order.id}` }, { label: "Item" }]}
      description={`Venda do pedido #${c.order.number}`} actions={<StatusBadge value={c.order.status} dict={orderStatusLabels} />} />
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="Produto" className="mt-0"><dl>
        <Row k="Código" v={p.sku} /><Row k="Opção" v={`${p.offerLabel ?? "—"} (${p.packQty} un.)`} /><Row k="Quantidade" v={`${p.quantity}×`} />
        <Row k="Preço unitário" v={money(p.unitPriceCents)} />{p.itemDiscountCents > 0 && <Row k="Desconto no item" v={money(p.itemDiscountCents)} />}<Row k="Total do item" v={money(p.itemTotalCents)} />
      </dl><p className="mt-2 text-sm"><Link className="ui-link" href={`/admin/produtos/${p.id}`}>Abrir produto</Link></p></Section>
      <Section title="Pedido" className="mt-0 lg:mt-0"><dl>
        <Row k="Subtotal" v={money(o.subtotalCents)} /><Row k="Desconto" v={o.discountCents ? `${money(o.discountCents)}${o.couponCode ? ` · cupom ${o.couponCode}` : ""}` : "—"} />
        <Row k="Frete cobrado" v={money(o.shippingChargedCents)} /><Row k="Total pago" v={<b>{money(o.totalCents)}</b>} />
      </dl></Section>
      {f && <Section title="Resultado deste item" className="mt-0" description="Taxas e frete real rateados pelo valor do item, como em Faturamento e lucro.">
        <dl>
          <Row k="Taxas" v={money(f.feesCents)} /><Row k="Frete pago pela loja (parte do item)" v={money(f.shippingRealShareCents)} /><Row k="Imposto" v={money(f.taxCents)} />
          {f.canSeeCost ? <><Row k="Custo do produto" v={f.costKnown ? money(f.costCents) : "sem custo cadastrado"} />
            <Row k="Lucro" v={f.profitCents === null ? "indisponível" : money(f.profitCents)} /><Row k="Margem" v={f.marginRatio === null ? "indisponível" : pct(f.marginRatio)} /></>
            : <Row k="Custo e lucro" v="visíveis só para quem tem acesso a custos" />}
        </dl></Section>}
      <Section title="Destino e envio" className="mt-0"><dl>
        <Row k="Cliente" v={c.destination.customerName} /><Row k="Destino" v={`${c.destination.city ?? "—"}/${c.destination.uf ?? "—"}`} />
        {c.shipment ? <><Row k="Transporte" v={`${c.shipment.carrier} · ${c.shipment.service}`} /><Row k="Rastreio" v={c.shipment.trackingCode ?? "não informado"} />
          <Row k="Situação" v={<StatusBadge value={c.shipment.status} dict={shipmentStatusLabels} />} />
          <Row k="Postado em" v={c.shipment.postedAt ? c.shipment.postedAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—"} />
          {c.shipment.realCostCents != null && <Row k="Custo real do frete" v={money(c.shipment.realCostCents)} />}</>
          : <Row k="Envio" v="ainda não registrado" />}
      </dl>
      {c.shipment && c.shipment.events.length > 0 && <ul className="mt-2 text-xs text-slate-600 dark:text-slate-400">{c.shipment.events.map((e, i) => <li key={i}>{e.at ? new Date(e.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : ""} · {e.status ?? ""}{e.source === "manual" ? " (confirmado manualmente)" : ""}</li>)}</ul>}
      <p className="mt-2 text-xs text-slate-500">Endereço completo: <Link className="ui-link" href={`/admin/pedidos/${c.order.id}`}>detalhe do pedido</Link>. Previsão de entrega e eventos da transportadora dependem de rastreamento integrado (ainda não disponível).</p>
      </Section>
    </div>
  </div>);
}
