import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { METRICS, getMetricDrill, type Metric } from "@/modules/insights/insights.service";
import { money, pct } from "@/components/admin/finance-ui";
import { PageHeader, Section, Card, Feedback, EmptyState, DataTable, THead, TH, TBody, TR, TD, ButtonLink } from "@/components/admin/ui";
import { PeriodFilter, Delta, qs } from "@/components/admin/insights-ui";

export const dynamic = "force-dynamic";

const fmt = (m: Metric, v: number | null) => (m === "pedidos" || m === "itens" ? (v == null ? "—" : String(v)) : m === "margem" ? pct(v) : money(v));

export default async function MetricPage({ params, searchParams }: { params: Promise<{ metrica: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const { metrica } = await params; const sp = await searchParams;
  if (!(METRICS as readonly string[]).includes(metrica)) notFound();
  const m = metrica as Metric;
  let drill; let erro: string | null = null;
  try { drill = await getMetricDrill(user, m, sp); }
  catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; drill = await getMetricDrill(user, m, {}); }
  const f = drill.filters; const c = drill.current; const estimado = c.estimatedCostLines > 0 && (m === "lucro" || m === "margem") && drill.value !== null;
  const somaPagina = drill.rows.reduce((acc, r) => ({ items: acc.items + r.items, revenue: acc.revenue + r.revenueCents }), { items: 0, revenue: 0 });
  const unicaPagina = drill.page === 1 && !drill.hasMore;

  return (<div>
    <PageHeader title={drill.label} breadcrumbs={[{ label: "Visão geral", href: `/admin${qs(f)}` }, { label: drill.label }]}
      description={`${drill.range.label}. Pedidos pagos da loja própria e vendas importadas do Mercado Livre — a mesma base de Faturamento e lucro.`}
      actions={<ButtonLink href={`/admin/financeiro`} variant="secondary" size="sm">Abrir Faturamento e lucro</ButtonLink>} />
    {erro && <Feedback kind="error">{erro} Mostrando os últimos 30 dias.</Feedback>}
    <PeriodFilter base={`/admin/indicadores/${m}`} f={f} />
    {f.produto && <Feedback kind="info">Filtrado por um produto. <Link className="ui-link" href={`/admin/indicadores/${m}${qs({ ...f, produto: undefined })}`}>Remover filtro</Link></Feedback>}

    <div className="grid gap-3 sm:grid-cols-3">
      <Card className="p-4"><p className="text-xs text-slate-500">{drill.label} no período{estimado && " (estimado)"}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{fmt(m, drill.value)}</p>
        <Delta cur={drill.value} prev={drill.previousValue} kind={m === "margem" ? "ratio" : "number"} /></Card>
      <Card className="p-4"><p className="text-xs text-slate-500">Período anterior</p><p className="mt-1 text-2xl font-semibold tabular-nums">{fmt(m, drill.previousValue)}</p></Card>
      <Card className="p-4 text-sm"><p className="text-xs text-slate-500">Composição</p>
        <p>Faturamento {money(c.revenueCents)}</p><p>Custo dos produtos {c.costCents === null ? "indisponível" : money(c.costCents)}</p>
        <p>Taxas {money(c.feesCents)} · Frete pago {money(c.shippingCostCents)} · Imposto {money(c.taxCents)}</p>
        {estimado && <p className="mt-1 text-ad-muted">Estimado: há vendas importadas com o custo de hoje (anterior ao primeiro custo cadastrado).</p>}
        {c.missingCostLines > 0 && <p className="mt-1 text-amber-800 dark:text-amber-300">! {plural(c.missingCostLines, "linha", "linhas")} sem custo: lucro e margem ficam indisponíveis. <Link href="/admin/custos" className="ui-link">Cadastrar custos</Link></p>}
      </Card>
    </div>

    <Section title="Pedidos que compõem o número" description={drill.hasMore ? "Mostrando 100 por página." : undefined}>
      {drill.rows.length === 0 ? <EmptyState title="Nenhuma venda neste período" description="Não há venda registrada com esses filtros." /> : <>
        <DataTable caption={`Pedidos de ${drill.label}`}>
          <THead><TH>Pedido</TH><TH>Data</TH><TH>Canal</TH><TH>Itens</TH><TH>Faturamento</TH><TH>Taxas</TH><TH>Frete pago</TH>{drill.canSeeCost && <><TH>Custo</TH><TH>Lucro</TH></>}</THead>
          <TBody>
            {drill.rows.map((r) => (<TR key={r.orderRef}>
              <TD label="Pedido">{r.href ? <Link href={r.href} className="ui-link">{r.label}</Link> : <span>{r.label}</span>}</TD>
              <TD label="Data"><span className="text-xs">{r.orderedAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span></TD>
              <TD label="Canal">{r.channel}</TD><TD label="Itens">{r.items}</TD><TD label="Faturamento">{money(r.revenueCents)}</TD>
              <TD label="Taxas">{money(r.feesCents)}</TD><TD label="Frete pago">{money(r.shippingCostCents)}</TD>
              {drill.canSeeCost && <><TD label="Custo">{r.costCents === null ? <span title="Sem custo cadastrado">indisponível</span> : money(r.costCents)}</TD>
                <TD label="Lucro">{r.profitCents === null ? "indisponível" : money(r.profitCents)}{r.costEstimated && r.profitCents !== null && <span className="ml-1 text-xs text-ad-muted">estimado</span>}</TD></>}
            </TR>))}
            {unicaPagina && <TR className="font-semibold"><TD label="Total">Total ({drill.rows.length} pedidos)</TD><TD /><TD /><TD label="Itens">{somaPagina.items}</TD><TD label="Faturamento">{money(somaPagina.revenue)}</TD><TD /><TD />{drill.canSeeCost && <><TD /><TD /></>}</TR>}
          </TBody>
        </DataTable>
        {unicaPagina && somaPagina.revenue !== c.revenueCents && <Feedback kind="error">A soma das linhas não bate com o total — avise o suporte técnico.</Feedback>}
        <div className="mt-3 flex gap-2">
          {drill.page > 1 && <ButtonLink size="sm" variant="secondary" href={`/admin/indicadores/${m}${qs(f, { pagina: drill.page - 1 })}`}>← Anteriores</ButtonLink>}
          {drill.hasMore && <ButtonLink size="sm" variant="secondary" href={`/admin/indicadores/${m}${qs(f, { pagina: drill.page + 1 })}`}>Próximos →</ButtonLink>}
        </div>
      </>}
      {!drill.canSeeCost && <p className="mt-2 text-xs text-slate-500">Custo e lucro por pedido aparecem só para quem tem acesso a custos.</p>}
    </Section>
  </div>);
}
