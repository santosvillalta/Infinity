import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { civilDayBounds, toCivilDate } from "@/lib/dates";
import { requirePermission } from "@/modules/auth/rbac";
import { getKpis, getSeries, getChannelComparison, getProductPerformance, getProductsWithoutSales, getSiteShippingCharged } from "@/modules/finance/finance.service";
import { previousRange } from "@/modules/insights/insights.service";
import { money, pct } from "@/components/admin/finance-ui";
import { PageHeader, Section, StatCard, Feedback, DataTable, THead, TH, TBody, TR, TD, Select, Button, inputClass } from "@/components/admin/ui";
import { cn } from "@/components/admin/ui/cn";
import { DateShortcutNav } from "@/components/admin/date-shortcut-nav";
import { Delta } from "@/components/admin/insights-ui";
import { BarChart, RankBars, SplitBar } from "@/components/admin/charts";
import { barParts, fillSeries, revenueBreakdown, shippingBalance, type BreakdownKey } from "@/components/admin/finance-model";

export const dynamic = "force-dynamic";
// dia de Brasília (não o de UTC): "Até 11/10" lido como 23:59 de Brasília voltava ao campo como 12/10 e cada "Aplicar" somava um dia
const iso = (d: Date) => toCivilDate(d);
/** Data do filtro → limites do dia de Brasília (os mesmos da Visão Geral); valor inválido é ignorado (vale o padrão). */
const bound = (s: string | undefined, edge: "start" | "end") => { if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; try { return civilDayBounds(s)[edge]; } catch { return null; } };
/** Eixo e rótulos do gráfico em reais inteiros ("R$ 1.000"): cabem no eixo; os centavos estão na tabela logo abaixo. */
const reais = (cents: number) => `R$ ${Math.round(cents / 100).toLocaleString("pt-BR")}`;
const fmtDay = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
/** Cor de cada parte do faturamento: tokens do painel (o texto ao lado diz o que é — cor nunca sozinha). */
const PART_COLOR: Record<BreakdownKey, string> = { cost: "var(--ad-c-ticket)", channelFee: "var(--ad-c-orders)", gatewayFee: "var(--ad-c-conv)", shipping: "var(--ad-c-revenue)", tax: "var(--ad-muted)", profit: "var(--ad-c-profit)" };
const PERF_LIMIT = 10;   // o mesmo limite padrão de getProductPerformance
/** Lista de produtos por margem: barra para margem positiva; negativa em vermelho, com texto "prejuízo". */
function MarginList({ items }: { items: { productId: string; sku: string; name: string; marginRatio: number | null }[] }) {
  return (<ol className="grid gap-2.5 text-sm">{items.map((p) => { const loss = (p.marginRatio ?? 0) < 0; return (<li key={p.productId} className="min-w-0">
    <div className="flex items-baseline justify-between gap-2"><Link href={`/admin/produtos/${p.productId}`} className="min-w-0 truncate hover:underline">{p.name}</Link>
      <span className={cn("shrink-0 tabular-nums", loss ? "font-semibold text-ad-danger" : "font-medium")}>{pct(p.marginRatio)}{loss && <span className="ml-1 text-xs">(prejuízo)</span>}</span></div>
    {!loss && <div className="mt-1 h-2 rounded-full bg-ad-subtle"><div className="h-2 rounded-full" style={{ width: `${Math.max(2, Math.min(100, (p.marginRatio ?? 0) * 100))}%`, background: "var(--ad-c-profit)" }} /></div>}
    <p className="mt-0.5 text-xs text-ad-muted">{p.sku}</p></li>); })}</ol>);
}
const CHANNEL = { site: "Loja própria", mercado_livre: "Mercado Livre" } as Record<string, string>;

/**
 * Financeiro (visual do painel — docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md). Só lê os serviços que já existem
 * (finance.service; período anterior = `previousRange`, o mesmo da Visão Geral); a tela só monta e explica.
 */
export default async function FinancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; channel?: string; g?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "finance.read");
  const sp = await searchParams;
  const from = bound(sp.from, "start") ?? new Date(Date.now() - 29 * 86_400_000);
  const to = bound(sp.to, "end") ?? new Date();
  const channel = (["all", "site", "mercado_livre"] as const).find((c) => c === sp.channel) ?? "all";   // só valores conhecidos (vão para links e filtros)
  const granularity = sp.g === "week" ? "week" : "day";
  const period = { from, to, channel };
  const prev = previousRange({ from, to, label: "", days: 0 });
  const [kpis, kPrev, serie, canais, perf, semVenda, freteCobrado] = await Promise.all([
    getKpis(user, period), getKpis(user, { from: prev.from, to: prev.to, channel }), getSeries(user, period, granularity), getChannelComparison(user, period),
    getProductPerformance(user, period), getProductsWithoutSales(user, period, 20), getSiteShippingCharged(user, period),
  ]);
  const b = revenueBreakdown(kpis); const bar = barParts(b);
  const pontos = fillSeries(serie.map((s) => ({ bucket: s.bucket, revenueCents: s.revenueCents })), from, to, granularity, (bucket) => ({ bucket, revenueCents: 0 }))
    .map((s) => ({ key: s.bucket, label: `${s.bucket.slice(8, 10)}/${s.bucket.slice(5, 7)}`, value: s.revenueCents }));
  // frete pago pela loja NA LOJA PRÓPRIA: o mesmo número dos KPIs/canais (custo real registrado na expedição)
  const fretePagoSite = channel === "site" ? kpis.shippingCostCents : canais.find((c) => c.channel === "site")?.shippingCents ?? 0;
  const saldo = freteCobrado ? shippingBalance(freteCobrado.chargedCents, fretePagoSite) : null;
  const totalCanais = canais.reduce((s, c) => s + c.revenueCents, 0);

  return (<div>
    <PageHeader title="Financeiro" description="Faturamento, custos, taxas, lucro e margem — loja própria e Mercado Livre na mesma visão."
      meta={<span className="text-xs text-ad-muted">{fmtDay(from)} a {fmtDay(to)}{channel !== "all" ? ` · ${CHANNEL[channel]}` : ""}</span>} />

    {/* período: atalhos (dias de Brasília) + intervalo livre, canal e agrupamento — GET, funciona sem JavaScript */}
    <div className="mb-5 rounded-xl border border-ad-line bg-ad-raised p-3">
      <DateShortcutNav path="/admin/financeiro" keep={{ channel, g: granularity }} from={sp.from} to={sp.to} />
      <form className="grid grid-cols-2 gap-2 md:grid-cols-5 md:items-end" aria-label="Período, canal e agrupamento">
        <label className="text-xs text-ad-muted">De<input type="date" name="from" defaultValue={iso(from)} className={cn(inputClass, "mt-1")} /></label>
        <label className="text-xs text-ad-muted">Até<input type="date" name="to" defaultValue={iso(to)} className={cn(inputClass, "mt-1")} /></label>
        <label className="text-xs text-ad-muted">Canal<Select name="channel" defaultValue={channel} className="mt-1"><option value="all">Todos</option><option value="site">Loja própria</option><option value="mercado_livre">Mercado Livre</option></Select></label>
        <label className="text-xs text-ad-muted">Agrupar<Select name="g" defaultValue={granularity} className="mt-1"><option value="day">Por dia</option><option value="week">Por semana</option></Select></label>
        <div className="col-span-2 md:col-span-1"><Button type="submit" variant="secondary" className="w-full">Aplicar</Button></div>
      </form>
    </div>

    {kpis.missingCostLines > 0 && <Feedback kind="warning">{kpis.missingCostLines} venda(s) do período sem custo cadastrado: custo, lucro e margem ficam <b>desconhecidos</b> (nunca zero) até o custo ser informado.{" "}
      <Link href="/admin/custos?situacao=sem-custo" className="font-medium underline">Ver produtos sem custo</Link></Feedback>}

    {/* ===== resumo, com a comparação ao período anterior de mesma duração ===== */}
    <section aria-labelledby="fin-resumo">
      <h2 id="fin-resumo" className="sr-only">Resumo do período</h2>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <div className="col-span-2 xl:col-span-1"><StatCard accent="var(--ad-c-revenue)" label="Faturamento" value={money(kpis.revenueCents)} hint={<><Delta cur={kpis.revenueCents} prev={kPrev.revenueCents} /><span className="mt-1 block">{kpis.itemsCount} item(ns) vendido(s)</span></>} /></div>
        <StatCard accent="var(--ad-c-orders)" label="Pedidos" value={String(kpis.ordersCount)} hint={<Delta cur={kpis.ordersCount} prev={kPrev.ordersCount} />} />
        <StatCard accent="var(--ad-c-ticket)" label="Ticket médio" value={money(kpis.avgTicketCents)} hint={<><Delta cur={kpis.avgTicketCents} prev={kPrev.avgTicketCents} /><span className="mt-1 block">faturamento ÷ pedidos</span></>} />
        <StatCard accent="var(--ad-c-profit)" tone={b.loss ? "danger" : undefined} label="Lucro líquido" value={kpis.profitCents == null ? "Desconhecido" : money(kpis.profitCents)}
          hint={<>{kpis.profitCents == null ? <span className="block">há venda sem custo</span> : <Delta cur={kpis.profitCents} prev={kPrev.profitCents} />}{b.loss && <span className="mt-1 block font-medium text-ad-danger">prejuízo no período</span>}</>} />
        <StatCard accent="var(--ad-c-profit)" label="Margem" value={kpis.marginRatio == null ? "Desconhecida" : pct(kpis.marginRatio)} hint={<><Delta cur={kpis.marginRatio} prev={kPrev.marginRatio} kind="ratio" /><span className="mt-1 block">lucro ÷ faturamento</span></>} />
      </div>
      <p className="mt-2 text-xs text-ad-muted">Comparado com {fmtDay(prev.from)} a {fmtDay(prev.to)} — mesma duração, logo antes{channel !== "all" ? `, ${CHANNEL[channel]}` : ""}.</p>
    </section>

    {/* ===== para onde vai o faturamento ===== */}
    <Section landmark title="Para onde vai o faturamento" description="Cada real faturado no período, dividido entre o que sai e o que sobra.">
      {bar && <div className="mb-4 flex h-3 overflow-hidden rounded-full bg-ad-subtle" role="img" aria-label={bar.map((p) => `${p.label} ${pct(p.share)}`).join(", ")}>
        {bar.map((p) => <div key={p.key} style={{ width: `${(p.cents! / kpis.revenueCents) * 100}%`, background: PART_COLOR[p.key] }} />)}</div>}
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{b.parts.map((p) => (
        <div key={p.key} className="flex items-baseline justify-between gap-3 border-b border-ad-line py-1.5 last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0">
          <dt className="inline-flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PART_COLOR[p.key] }} />{p.label}
            {p.key === "tax" && <span className="text-xs text-ad-muted">(alíquota {kpis.taxRatePercent}%)</span>}</dt>
          <dd className={cn("shrink-0 tabular-nums", p.key === "profit" && b.loss && "font-semibold text-ad-danger")}>
            {p.cents == null ? <span className="text-ad-warning">desconhecido</span> : money(p.cents)}
            {p.share != null && <span className="ml-1 text-xs text-ad-muted">· {pct(p.share)}</span>}{p.key === "profit" && b.loss && <span className="ml-1 text-xs">(prejuízo)</span>}</dd>
        </div>))}</dl>
      {!bar && kpis.revenueCents > 0 && <p className="mt-3 text-xs text-ad-muted">{b.costUnknown ? "A barra só aparece quando todo o custo é conhecido." : "A barra não aparece com prejuízo ou com abatimento de frete (valor negativo): a lista mostra cada parte."}</p>}
    </Section>

    {/* ===== faturamento no tempo ===== */}
    <Section landmark title={granularity === "week" ? "Faturamento por semana (segunda a domingo)" : "Faturamento por dia"} description="Dia sem venda aparece como zero. A tabela completa fica logo abaixo do gráfico.">
      <BarChart title="Faturamento" points={pontos} format={reais} color="var(--ad-c-revenue)" />
      <div className="mt-4">
        <DataTable caption={granularity === "week" ? "Resultado por semana" : "Resultado por dia"}>
          <THead><TH>Período</TH><TH>Pedidos</TH><TH>Faturamento</TH><TH>Custo</TH><TH>Taxas</TH><TH>Frete</TH><TH>Lucro</TH><TH>Margem</TH></THead>
          <TBody>
            {serie.map((s) => (<TR key={s.bucket}><TD m="title">{fmtDay(new Date(`${s.bucket}T12:00:00Z`))}</TD><TD label="Pedidos">{s.ordersCount}</TD><TD label="Faturamento">{money(s.revenueCents)}</TD>
              <TD label="Custo">{s.costCents == null ? "desconhecido" : money(s.costCents)}</TD><TD label="Taxas">{money(s.feeCents)}</TD><TD label="Frete">{money(s.shippingCents)}</TD>
              <TD label="Lucro" className={s.profitCents != null && s.profitCents < 0 ? "text-ad-danger" : undefined}>{s.profitCents == null ? "desconhecido" : money(s.profitCents)}</TD><TD label="Margem">{pct(s.marginRatio)}</TD></TR>))}
            {serie.length === 0 && <TR><TD m="wide">Sem vendas no período.</TD></TR>}
          </TBody>
        </DataTable>
      </div>
    </Section>

    <div className="grid gap-x-6 2xl:grid-cols-2">
      {/* ===== frete da loja própria ===== */}
      <Section landmark title="Frete da loja própria" description="O que o cliente pagou de frete × o que a loja pagou para enviar.">
        {freteCobrado && saldo ? (<>
          <dl className="grid gap-3 sm:grid-cols-3">
            <div><dt className="text-xs text-ad-muted">Cobrado do cliente</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{money(freteCobrado.chargedCents)}</dd><dd className="text-xs text-ad-muted">{freteCobrado.ordersCount} pedido(s)</dd></div>
            <div><dt className="text-xs text-ad-muted">Pago pela loja</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{money(fretePagoSite)}</dd><dd className="text-xs text-ad-muted">custo real registrado</dd></div>
            <div><dt className="text-xs text-ad-muted">Diferença</dt><dd className={cn("mt-0.5 text-lg font-semibold tabular-nums", saldo.kind === "falta" && "text-ad-danger", saldo.kind === "sobra" && "text-ad-success")}>{money(saldo.diffCents)}</dd>
              <dd className="text-xs text-ad-muted">{saldo.kind === "sobra" ? "a loja cobrou mais do que pagou" : saldo.kind === "falta" ? "a loja bancou essa parte do frete" : "cobrado = pago"}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-ad-muted">“Pago pela loja” é o custo real informado em “Salvar expedição”; pedido sem esse registro conta R$ 0. No Mercado Livre o frete vem nas vendas importadas e entra em “Frete pago pela loja”, acima.</p>
        </>) : <p className="text-sm text-ad-muted">Com o filtro “Mercado Livre” não há frete cobrado pela loja própria: o frete do Mercado Livre vem nas vendas importadas e entra em “Frete pago pela loja”, acima.</p>}
      </Section>

      {/* ===== canais e taxas ===== */}
      <Section landmark title="Canais e taxas" description="Faturamento de cada canal e o que cada um cobra (tarifa do canal + meio de pagamento).">
        {totalCanais > 0 && <div className="mb-3"><SplitBar parts={canais.map((c) => ({ key: c.channel, label: CHANNEL[c.channel] ?? c.channel, value: c.revenueCents, color: c.channel === "site" ? "var(--ad-c-site)" : "var(--ad-c-ml)" }))} format={money} /></div>}
        <DataTable caption="Comparação entre canais">
          <THead><TH>Canal</TH><TH>Pedidos</TH><TH>Faturamento</TH><TH>Taxas</TH><TH>Lucro</TH><TH>Margem</TH><TH>Ticket</TH></THead>
          <TBody>
            {canais.map((c) => (<TR key={c.channel}><TD m="title">{CHANNEL[c.channel] ?? c.channel}</TD><TD label="Pedidos">{c.ordersCount}</TD><TD label="Faturamento">{money(c.revenueCents)}</TD><TD label="Taxas">{money(c.feeCents)}</TD>
              <TD label="Lucro">{c.profitCents == null ? "desconhecido" : money(c.profitCents)}</TD><TD label="Margem">{pct(c.marginRatio)}</TD><TD label="Ticket">{money(c.avgTicketCents)}</TD></TR>))}
            {canais.length === 0 && <TR><TD m="wide">Sem vendas no período.</TD></TR>}
          </TBody>
        </DataTable>
      </Section>
    </div>

    {/* ===== produtos ===== */}
    <div className="grid gap-x-6 2xl:grid-cols-2">
      <Section landmark title="Mais vendidos" description="Por faturamento no período.">
        <RankBars items={perf.topByRevenue.map((p) => ({ key: p.productId, label: p.name, value: p.revenueCents, sub: `${p.sku} · ${p.itemsCount} un. · ${p.ordersCount} pedido(s)`, href: `/admin/produtos/${p.productId}` }))}
          format={money} empty="Sem vendas no período." />
      </Section>
      <Section landmark title="Margem por produto" description="Lucro ÷ faturamento de cada produto no período.">
        {perf.topByMargin.length === 0 ? <p className="text-sm text-ad-muted">Sem margem calculável no período.</p>
          : perf.topByMargin.length < PERF_LIMIT ? (   // poucos produtos: todos cabem em uma lista, do maior para o menor (duas listas repetiriam os mesmos)
            <MarginList items={perf.topByMargin} />)
          : (<div className="grid gap-5 sm:grid-cols-2">
            <div className="min-w-0"><h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-ad-muted">Maiores</h3><MarginList items={perf.topByMargin} /></div>
            <div className="min-w-0"><h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-ad-muted">Menores</h3><MarginList items={perf.worstByMargin} /></div>
          </div>)}
      </Section>
    </div>

    <Section landmark title="Produtos ativos sem venda no período" description="Para revisar preço, anúncio ou estoque.">
      {semVenda.length === 0 ? <p className="text-sm text-ad-muted">Todos os produtos ativos venderam no período.</p> : (
        <ul className="flex flex-wrap gap-2">{semVenda.map((p) => <li key={p.productId}><Link href={`/admin/produtos/${p.productId}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-ad-line bg-ad-subtle px-3 text-xs hover:border-ad-line-strong sm:min-h-8">
          <span className="font-mono text-ad-muted">{p.sku}</span>{p.name}</Link></li>)}</ul>)}
    </Section>
  </div>);
}
