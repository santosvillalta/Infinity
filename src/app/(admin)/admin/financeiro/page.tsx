import { requireCurrentUser } from "@/lib/auth";
import { toCivilDate } from "@/lib/dates";
import { requirePermission } from "@/modules/auth/rbac";
import { getKpis, getSeries, getChannelComparison, getProductPerformance, getProductsWithoutSales } from "@/modules/finance/finance.service";
import { Kpi, MiniBars, money, pct } from "@/components/admin/finance-ui";
import { Section, Alert, btn, input } from "@/components/admin/ui";
import { PageHeader } from "@/components/admin/ui";
import Link from "next/link";
import { dateShortcuts } from "@/components/admin/date-shortcuts";
import { cn } from "@/components/admin/ui/cn";

export const dynamic = "force-dynamic";
// dia de Brasília (não o de UTC): "Até 11/10" lido como 23:59 de Brasília voltava ao campo como 12/10 e cada "Aplicar" somava um dia
const iso = (d: Date) => toCivilDate(d);

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; channel?: string; g?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "finance.read");
  const sp = await searchParams;
  const from = sp.from ? new Date(`${sp.from}T00:00:00-03:00`) : new Date(Date.now() - 29 * 86_400_000);
  const to = sp.to ? new Date(`${sp.to}T23:59:59-03:00`) : new Date();
  const channel = (["all", "site", "mercado_livre"] as const).find((c) => c === sp.channel) ?? "all";   // só valores conhecidos (vão para links e filtros)
  const granularity = sp.g === "week" ? "week" : "day";
  const period = { from, to, channel };
  const [kpis, serie, canais, perf, semVenda] = await Promise.all([
    getKpis(user, period), getSeries(user, period, granularity), getChannelComparison(user, period),
    getProductPerformance(user, period), getProductsWithoutSales(user, period, 20),
  ]);

  return (<div>
    <PageHeader title="Financeiro" description="Faturamento, custos, taxas, lucro e margem — site e Mercado Livre na mesma visão." />
    {/* atalhos de período (dias de Brasília); o formulário abaixo continua para qualquer intervalo */}
    <nav aria-label="Período" className="mb-3 flex flex-wrap gap-1">{dateShortcuts().map((s) => { const on = sp.from === s.from && sp.to === s.to;
      return <Link key={s.key} href={`/admin/financeiro?from=${s.from}&to=${s.to}&channel=${channel}&g=${granularity}`} aria-current={on ? "page" : undefined}
        className={cn("inline-flex min-h-10 items-center rounded-lg px-3 text-sm sm:min-h-8", on ? "bg-ad-accent font-medium text-ad-on-accent" : "text-ad-muted hover:bg-ad-subtle hover:text-ad-ink")}>{s.label}</Link>; })}</nav>
    <form className="mb-4 flex flex-wrap items-end gap-2">
      <label className="text-sm">De<input type="date" name="from" defaultValue={iso(from)} className={input} /></label>
      <label className="text-sm">Até<input type="date" name="to" defaultValue={iso(to)} className={input} /></label>
      <label className="text-sm">Canal<select name="channel" defaultValue={channel} className={input}><option value="all">Todos</option><option value="site">Site</option><option value="mercado_livre">Mercado Livre</option></select></label>
      <label className="text-sm">Agrupar<select name="g" defaultValue={granularity} className={input}><option value="day">Por dia</option><option value="week">Por semana</option></select></label>
      <button className={btn}>Aplicar</button>
    </form>

    {kpis.missingCostLines > 0 && <Alert kind="warn">{kpis.missingCostLines} venda(s) do período sem custo cadastrado — lucro e margem ficam indisponíveis até o custo ser informado.</Alert>}

    <div className="grid gap-3 md:grid-cols-4">
      <Kpi label="Faturamento" value={money(kpis.revenueCents)} hint={`${kpis.ordersCount} pedido(s) · ${kpis.itemsCount} item(ns)`} />
      <Kpi label="Custo dos produtos" value={money(kpis.costCents)} warn={kpis.costCents === null} />
      <Kpi label="Tarifas do canal" value={money(kpis.channelFeeCents)} hint={`gateway ${money(kpis.gatewayFeeCents)}`} />
      <Kpi label="Frete pago pela loja" value={money(kpis.shippingCostCents)} />
      <Kpi label="Imposto" value={money(kpis.taxCents)} hint={`alíquota ${kpis.taxRatePercent}% (configurável)`} />
      <Kpi label="Lucro líquido" value={money(kpis.profitCents)} warn={kpis.profitCents === null} />
      <Kpi label="Margem" value={pct(kpis.marginRatio)} />
      <Kpi label="Ticket médio" value={money(kpis.avgTicketCents)} hint="faturamento ÷ pedidos" />
    </div>

    <Section title={granularity === "week" ? "Faturamento por semana (segunda a domingo)" : "Faturamento por dia"}>
      <MiniBars points={serie.map((s) => ({ label: s.bucket, value: s.revenueCents }))} />
      <table className="mt-4 w-full text-sm"><thead><tr className="text-left opacity-70"><th>Período</th><th>Pedidos</th><th>Faturamento</th><th>Custo</th><th>Taxas</th><th>Frete</th><th>Lucro</th><th>Margem</th></tr></thead><tbody>
        {serie.map((s) => (<tr key={s.bucket} className="border-t border-black/5"><td className="py-1">{s.bucket}</td><td>{s.ordersCount}</td><td>{money(s.revenueCents)}</td>
          <td>{money(s.costCents)}</td><td>{money(s.feeCents)}</td><td>{money(s.shippingCents)}</td><td>{money(s.profitCents)}</td><td>{pct(s.marginRatio)}</td></tr>))}
        {serie.length === 0 && <tr><td colSpan={8} className="py-2 opacity-60">Sem vendas no período.</td></tr>}
      </tbody></table>
    </Section>

    <Section title="Comparação entre canais">
      <table className="w-full text-sm"><thead><tr className="text-left opacity-70"><th>Canal</th><th>Pedidos</th><th>Faturamento</th><th>Custo</th><th>Taxas</th><th>Lucro</th><th>Margem</th><th>Ticket</th></tr></thead><tbody>
        {canais.map((c) => (<tr key={c.channel} className="border-t border-black/5"><td className="py-1">{c.channel === "site" ? "Site" : "Mercado Livre"}</td><td>{c.ordersCount}</td>
          <td>{money(c.revenueCents)}</td><td>{money(c.costCents)}</td><td>{money(c.feeCents)}</td><td>{money(c.profitCents)}</td><td>{pct(c.marginRatio)}</td><td>{money(c.avgTicketCents)}</td></tr>))}
        {canais.length === 0 && <tr><td colSpan={8} className="py-2 opacity-60">Sem vendas no período.</td></tr>}
      </tbody></table>
    </Section>

    <div className="grid gap-4 md:grid-cols-2">
      <Section title="Mais vendidos (por faturamento)">
        <ol className="space-y-1 text-sm">{perf.topByRevenue.map((p) => (<li key={p.productId} className="flex justify-between gap-2"><span><span className="font-mono text-xs opacity-60">{p.sku}</span> {p.name}</span><span>{money(p.revenueCents)}</span></li>))}
          {perf.topByRevenue.length === 0 && <li className="opacity-60">Sem vendas.</li>}</ol>
      </Section>
      <Section title="Margem por produto">
        <div className="text-sm"><b>Melhores</b><ul className="mt-1 space-y-1">{perf.topByMargin.map((p) => <li key={p.productId} className="flex justify-between"><span>{p.sku}</span><span>{pct(p.marginRatio)}</span></li>)}</ul></div>
        <div className="mt-3 text-sm"><b>Menores</b><ul className="mt-1 space-y-1">{perf.worstByMargin.map((p) => <li key={p.productId} className="flex justify-between"><span>{p.sku}</span><span>{pct(p.marginRatio)}</span></li>)}</ul></div>
      </Section>
    </div>

    <Section title="Produtos ativos sem venda no período">
      <p className="text-sm">{semVenda.length === 0 ? "Todos os produtos ativos venderam no período." : semVenda.map((p) => p.sku).join(", ")}</p>
    </Section>
  </div>);
}
