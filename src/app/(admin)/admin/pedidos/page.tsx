import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { requireCurrentUser } from "@/lib/auth";
import { listOrders, orderCounters } from "@/modules/orders/orders.service";
import { orderItemPreviews } from "@/modules/orders/order-thumbs";
import { OrderProducts } from "@/components/admin/product-thumb";
import { formatBRL } from "@/lib/money";
import { civilDayBounds } from "@/lib/dates";
import { DateShortcutNav } from "@/components/admin/date-shortcut-nav";
import { periodHref } from "@/components/admin/date-shortcuts";
import { Button, Input, Select, StatusBadge, PageHeader, Toolbar, FieldLabel, FilterTabs, DataTable, THead, TH, TBody, TR, TD, EmptyState, Card, Feedback } from "@/components/admin/ui";
import { unconfirmedRefundCount } from "@/modules/payments/refunds.service";
import { unconfirmedPaymentCount } from "@/modules/payments/payment-creation.service";
import { openPaymentExceptionCount } from "@/modules/payments/payment-exceptions.service";
import { orderStatusLabels, paymentStatusLabels, paymentMethodLabels, labelFor } from "@config/labels";
import { PICKUP_EXPRESS_PROVIDER } from "@config/pickup-express";
import { pickupWaitingCount } from "@/modules/pickup-express";
import { partnerOptions } from "@/modules/partners/partners-admin.service";
import { PartnerOrderBadge } from "@/components/admin/partner-order-badge";



export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  // data impossível digitada na URL (ex.: 2026-02-30): avisa e lista sem o filtro de datas, em vez de erro
  const dataOk = (s?: string) => { if (!s) return true; try { civilDayBounds(s); return true; } catch { return false; } };
  const dataInvalida = !dataOk(sp.from) || !dataOk(sp.to);
  const from = dataInvalida ? undefined : sp.from; const to = dataInvalida ? undefined : sp.to;
  // filtros da tela que os atalhos de período e a paginação mantêm (só valores conhecidos vão para os links)
  const keep = { q: sp.q, status: sp.status, estorno: sp.estorno === "sem_confirmacao" ? sp.estorno : undefined, pagamento: sp.pagamento === "sem_confirmacao" || sp.pagamento === "excecao" ? sp.pagamento : undefined, retirada: sp.retirada === "expressa" ? sp.retirada : undefined, parceiro: /^[0-9a-f-]{36}$/i.test(sp.parceiro ?? "") ? sp.parceiro : undefined };
  const [{ items, total, page, pageSize }, counters] = await Promise.all([
    listOrders(user, { ...keep, from, to, page: sp.page }),
    orderCounters(user),
  ]);
  const [semConfirmacao, cobrancasSemConfirmacao, excecoes, retiradas, parceiros] = await Promise.all([unconfirmedRefundCount(), unconfirmedPaymentCount(), openPaymentExceptionCount(), pickupWaitingCount(user), partnerOptions(user)]);
  const previews = await orderItemPreviews(user, items.map((o) => o.id));        // fotos atuais dos produtos (só leitura)
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (<div>
    <PageHeader title="Pedidos" description={`${plural(total, "pedido", "pedidos")} no período selecionado.`} />
    {dataInvalida && <Feedback kind="warning">Data inválida no filtro: mostrando os pedidos sem o filtro de datas.</Feedback>}
    {/* retirada expressa (plano §4.1): o motorista pode estar a caminho — a fila aparece antes de tudo, e some quando não há nenhuma */}
    {sp.retirada === "expressa"
      ? <Feedback kind="warning">Mostrando só retiradas expressas pagas e ainda não entregues. <Link className="ui-link" href="/admin/pedidos">Ver todos</Link></Feedback>
      : retiradas > 0 && <Feedback kind="warning">⚡ {plural(retiradas, "retirada expressa esperando", "retiradas expressas esperando")}: pagas e prontas para entregar ao motorista. <Link className="ui-link" href="/admin/pedidos?retirada=expressa">Ver as retiradas</Link></Feedback>}
    {/* 26C.3: estorno sem resultado confirmado precisa ser visto — valor reservado até verificar no Mercado Pago */}
    {sp.estorno === "sem_confirmacao"
      ? <Feedback kind="warning">Mostrando só pedidos com estorno sem resultado confirmado. Abra cada um e use “Verificar situação no Mercado Pago”. <Link className="ui-link" href="/admin/pedidos">Ver todos</Link></Feedback>
      : semConfirmacao > 0 && <Feedback kind="warning">{plural(semConfirmacao, "estorno", "estornos")} com resultado ainda não confirmado pelo Mercado Pago — o valor está reservado. <Link className="ui-link" href="/admin/pedidos?estorno=sem_confirmacao">Ver pedidos</Link></Feedback>}
    {/* R-37: dinheiro recebido fora do fluxo normal (sem estoque, pedido cancelado, cobrança sem vínculo) */}
    {sp.pagamento === "excecao"
      ? <Feedback kind="error">Mostrando só pedidos com pagamento que exige ação (recebido sem estoque, em pedido cancelado ou sem vínculo). Abra cada um e resolva. <Link className="ui-link" href="/admin/pedidos">Ver todos</Link></Feedback>
      : excecoes > 0 && <Feedback kind="error">{plural(excecoes, "pagamento recebido que exige", "pagamentos recebidos que exigem")} ação — não prepare nem envie esses pedidos sem resolver. <Link className="ui-link" href="/admin/pedidos?pagamento=excecao">Abrir pedidos que exigem ação</Link></Feedback>}
    {/* R-37: cobrança possivelmente criada no Mercado Pago sem a resposta ter chegado */}
    {sp.pagamento === "sem_confirmacao"
      ? <Feedback kind="warning">Mostrando só pedidos com cobrança de resultado não confirmado. Abra cada um e use “Verificar situação no Mercado Pago”. <Link className="ui-link" href="/admin/pedidos">Ver todos</Link></Feedback>
      : cobrancasSemConfirmacao > 0 && <Feedback kind="warning">{plural(cobrancasSemConfirmacao, "cobrança", "cobranças")} com resultado ainda não confirmado pelo Mercado Pago — não gere outra cobrança. <Link className="ui-link" href="/admin/pedidos?pagamento=sem_confirmacao">Ver pedidos</Link></Feedback>}
    <FilterTabs current={sp.status}
      items={[{ label: "Todos", href: "/admin/pedidos" },
        ...Object.entries(orderStatusLabels).map(([v, l]) => ({ label: l.label, href: `/admin/pedidos?status=${v}`, value: v, count: counters[v as keyof typeof counters] }))]} />
    {/* atalhos de período (dias de Brasília; o serviço interpreta as datas); o formulário abaixo continua para qualquer intervalo */}
    <DateShortcutNav path="/admin/pedidos" keep={keep} from={from} to={to} allLabel="Todo o período" />
    <form><Toolbar>
      <FieldLabel label="Buscar" className="w-full max-w-xs"><Input name="q" defaultValue={sp.q} placeholder="Número, cliente, e-mail ou código" /></FieldLabel>
      {sp.status && <input type="hidden" name="status" value={sp.status} />}
      <FieldLabel label="De"><Input name="from" type="date" defaultValue={sp.from} /></FieldLabel>
      <FieldLabel label="Até"><Input name="to" type="date" defaultValue={sp.to} /></FieldLabel>
      {parceiros.length > 0 && <FieldLabel label="Parceiro"><Select name="parceiro" defaultValue={keep.parceiro ?? ""}>
        <option value="">Todos</option>{parceiros.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></FieldLabel>}
      <Button type="submit" variant="secondary">Filtrar</Button>
    </Toolbar></form>
    <Card className="p-4"><DataTable caption="Pedidos"><THead><TH>Nº</TH><TH>Data</TH><TH>Cliente</TH><TH>Produtos</TH><TH>Total</TH><TH>Pagamento</TH><TH>Envio</TH><TH>Situação</TH></THead><TBody>
      {items.map((o) => { const c = o.customerSnapshot as { name?: string; email?: string }; const p = o.payments[0]; const s = o.shipments[0];
        return (<TR key={o.id}>
          <TD label="Nº" m="title"><Link href={`/admin/pedidos/${o.id}`} className="ui-link">#{o.number}</Link>{o.partnerName && <> <PartnerOrderBadge name={o.partnerName} discount={o.partnerDiscount} /></>}</TD>
          <TD label="Data" m="meta"><span className="text-xs">{o.placedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</span></TD>
          <TD label="Cliente" m="meta">{c.name}<span className="block text-xs text-slate-500">{c.email}</span></TD>
          <TD label="Produtos" m="wide"><OrderProducts preview={previews[o.id]} /></TD>
          <TD label="Total">{formatBRL(o.totalCents)}</TD>
          <TD label="Pagamento">{p ? <span className="text-xs">{labelFor(paymentMethodLabels, p.method).label} · {labelFor(paymentStatusLabels, p.status).label}</span> : "—"}</TD>
          <TD label="Envio"><span className="text-xs">{(o.shippingSelected as { provider?: string } | null)?.provider === PICKUP_EXPRESS_PROVIDER ? "⚡ Retirada expressa" : s?.trackingCode ?? (s ? "Preparando" : "—")}</span></TD>
          <TD label="Situação" m="badge"><StatusBadge value={o.status} dict={orderStatusLabels} /></TD></TR>); })}
    </TBody></DataTable>
    {items.length === 0 && <EmptyState title="Nenhum pedido por aqui"
      description={sp.q || sp.status || sp.from || keep.parceiro ? "Tente outro filtro ou período." : "Quando um cliente finalizar a compra na loja, o pedido aparece aqui."} />}
    </Card>
    {/* a paginação leva o período (De / Até válidos) e os outros filtros — antes a página 2 perdia o período */}
    {pages > 1 && <div className="mt-3 flex gap-2 text-sm">{Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Link key={n} href={periodHref("/admin/pedidos", { from, to }, { ...keep, page: String(n) })} className={n === page ? "font-bold" : "ui-link"}>{n}</Link>)}</div>}
  </div>);
}
