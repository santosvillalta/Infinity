import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { requireCurrentUser } from "@/lib/auth";
import { toCivilDate } from "@/lib/dates";
import { requirePermission } from "@/modules/auth/rbac";
import { getKpis, getSeries, getChannelComparison, getProductPerformance, getProductsWithoutSales, getSiteShippingCharged } from "@/modules/finance/finance.service";
import { previousRange } from "@/modules/insights/insights.service";
import { money, pct } from "@/components/admin/finance-ui";
import { PageHeader, Section, StatCard, Feedback, DataTable, THead, TH, TBody, TR, TD, Select, Button, inputClass } from "@/components/admin/ui";
import { cn } from "@/components/admin/ui/cn";
import type { ReactNode } from "react";
import { DateShortcutNav } from "@/components/admin/date-shortcut-nav";
import { Delta } from "@/components/admin/insights-ui";
import { BarChart, RankBars, SplitBar } from "@/components/admin/charts";
import { barParts, estimatedProfitNote, fillSeries, financePeriod, revenueBreakdown, revenueParts, seriesBucketCount, shippingBalance, shippingPendingNote, shippingPendingText, type BreakdownKey } from "@/components/admin/finance-model";

export const dynamic = "force-dynamic";
// dia de Brasília (não o de UTC): "Até 11/10" lido como 23:59 de Brasília voltava ao campo como 12/10 e cada "Aplicar" somava um dia
const iso = (d: Date) => toCivilDate(d);
/** Eixo e rótulos do gráfico em reais inteiros ("R$ 1.000"): cabem no eixo; os centavos estão na tabela logo abaixo. */
const reais = (cents: number) => `R$ ${Math.round(cents / 100).toLocaleString("pt-BR")}`;
const fmtDay = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
/** Cor de cada parte do faturamento: tokens do painel (o texto ao lado diz o que é — cor nunca sozinha). */
const PART_COLOR: Record<BreakdownKey, string> = { cost: "var(--ad-c-ticket)", channelFee: "var(--ad-c-orders)", gatewayFee: "var(--ad-c-conv)", shipping: "var(--ad-c-revenue)", tax: "var(--ad-muted)", profit: "var(--ad-c-profit)" };
const PERF_LIMIT = 10;   // o mesmo limite padrão de getProductPerformance
/** Lista de produtos por margem: barra para margem positiva; negativa em vermelho, com texto "prejuízo". */
function MarginList({ items }: { items: { productId: string; sku: string; name: string; marginRatio: number | null; costEstimated?: boolean }[] }) {
  return (<ol className="grid gap-2.5 text-sm">{items.map((p) => { const loss = (p.marginRatio ?? 0) < 0; return (<li key={p.productId} className="min-w-0">
    <div className="flex items-baseline justify-between gap-2"><Link href={`/admin/produtos/${p.productId}`} className="min-w-0 truncate hover:underline">{p.name}</Link>
      <span className={cn("shrink-0 tabular-nums", loss ? "font-semibold text-ad-danger" : "font-medium")}>{pct(p.marginRatio)}{loss && <span className="ml-1 text-xs">(prejuízo)</span>}</span></div>
    {!loss && <div className="mt-1 h-2 rounded-full bg-ad-subtle"><div className="h-2 rounded-full" style={{ width: `${Math.max(2, Math.min(100, (p.marginRatio ?? 0) * 100))}%`, background: "var(--ad-c-profit)" }} /></div>}
    <p className="mt-0.5 text-xs text-ad-muted">{p.sku}{p.costEstimated && <span className="text-ad-warning"> · custo estimado</span>}</p></li>); })}</ol>);
}
const CHANNEL = { site: "Loja própria", mercado_livre: "Mercado Livre" } as Record<string, string>;

/** Cor do resultado do frete: só sobra/falta EXATAS têm cor; o "incompleto" (custo de frete desconhecido) fica neutro. */
const TOM_SALDO = { sobra: "text-ad-success", falta: "text-ad-danger", empate: "", incompleto: "" } as const;
/** Uma linha do bloco de frete: rótulo, valor e uma nota curta. */
function Linha({ rotulo, valor, nota, className }: { rotulo: string; valor: string; nota?: ReactNode; className?: string }) {
  return (<div className="flex items-baseline justify-between gap-3 border-b border-ad-line py-2 last:border-b-0">
    <dt className="min-w-0 text-sm"><span className="block">{rotulo}</span>{nota && <span className="block text-xs text-ad-muted">{nota}</span>}</dt>
    <dd className={cn("shrink-0 text-base font-semibold tabular-nums", className)}>{valor}</dd></div>);
}

/**
 * Financeiro (visual do painel — docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md). Só lê os serviços que já existem
 * (finance.service; período anterior = `previousRange`, o mesmo da Visão Geral); a tela só monta e explica.
 */
export default async function FinancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; channel?: string; g?: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "finance.read");
  const sp = await searchParams;
  const periodo = financePeriod(sp);   // M-1: o mesmo sentido da Visão Geral — Até limitado a agora; padrão = início do dia de hoje − 29
  const { from, to } = periodo;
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
  // frete pago pela loja NA LOJA PRÓPRIA: o mesmo número dos KPIs/canais (o custo informado na expedição; a view conta o ausente como R$ 0 — por isso a pendência abaixo)
  const fretePagoSite = channel === "site" ? kpis.shippingCostCents : canais.find((c) => c.channel === "site")?.shippingCents ?? 0;
  const saldo = freteCobrado ? shippingBalance(freteCobrado.chargedCents, fretePagoSite, freteCobrado.ordersWithoutShippingCost) : null;   // M-2: com pedido sem custo de frete registrado, não conclui
  const pendencia = freteCobrado ? shippingPendingText(freteCobrado.ordersWithoutShippingCost, freteCobrado.ordersCount) : null;
  // pacote financeiro (R-131): lucro, margem e divisão contam o custo de frete ausente como R$ 0 e não abatem estorno sem resultado
  // confirmado — por isso o lucro sai ESTIMADO, com as contagens (a de frete vem da MESMA leitura do bloco de frete)
  const pendenciaLucro = estimatedProfitNote(freteCobrado?.ordersWithoutShippingCost ?? 0, freteCobrado?.ordersCount ?? 0, kpis.ordersWithRefundPending, kpis.ordersWithEstimatedCost);
  const partes = revenueParts(kpis);   // de onde vem o faturamento (R-130)
  const pendenciaFrete = freteCobrado ? shippingPendingNote(freteCobrado.ordersWithoutShippingCost, freteCobrado.ordersCount, "frete") : null;
  const omitidos = seriesBucketCount(from, to, granularity) - pontos.length;   // B-2: período longo — o gráfico traz os últimos; a tabela é completa
  const totalCanais = canais.reduce((s, c) => s + c.revenueCents, 0);

  return (<div>
    <PageHeader title="Faturamento e lucro" description="Faturamento, custos, taxas, lucro e margem — loja própria e Mercado Livre na mesma visão."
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

    {kpis.missingCostLines > 0 && <Feedback kind="warning">{plural(kpis.missingCostLines, "venda", "vendas")} do período sem custo gravado: custo, lucro e margem ficam <b>desconhecidos</b> (nunca zero). O custo de uma venda é gravado na hora da venda: informar o custo agora vale para as próximas vendas, não para as já feitas. Kit vendido grava a soma do custo das peças; vendas de kit feitas antes disso continuam sem custo.{" "}
      <Link href="/admin/custos?situacao=sem-custo" className="font-medium underline">Ver produtos sem custo</Link></Feedback>}

    {/* ===== resumo, com a comparação ao período anterior de mesma duração ===== */}
    <section aria-labelledby="fin-resumo">
      <h2 id="fin-resumo" className="sr-only">Resumo do período</h2>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <div className="col-span-2 xl:col-span-1"><StatCard accent="var(--ad-c-revenue)" label="Faturamento" value={money(kpis.revenueCents)} hint={<><Delta cur={kpis.revenueCents} prev={kPrev.revenueCents} /><span className="mt-1 block">{plural(kpis.itemsCount, "item vendido", "itens vendidos")}{kpis.shippingChargedCents > 0 ? " · inclui o frete cobrado" : ""}</span></>} /></div>
        <StatCard accent="var(--ad-c-orders)" label="Pedidos" value={String(kpis.ordersCount)} hint={<Delta cur={kpis.ordersCount} prev={kPrev.ordersCount} />} />
        <StatCard accent="var(--ad-c-ticket)" label="Ticket médio" value={money(kpis.avgTicketCents)} hint={<><Delta cur={kpis.avgTicketCents} prev={kPrev.avgTicketCents} /><span className="mt-1 block">faturamento ÷ pedidos</span></>} />
        <StatCard accent="var(--ad-c-profit)" tone={b.loss ? "danger" : undefined} label={kpis.profitEstimated ? "Lucro líquido (estimado)" : "Lucro líquido"} value={kpis.profitCents == null ? "Desconhecido" : money(kpis.profitCents)}
          hint={<>{kpis.profitCents == null ? <span className="block">há venda sem custo</span> : <Delta cur={kpis.profitCents} prev={kPrev.profitCents} />}{b.loss && <span className="mt-1 block font-medium text-ad-danger">prejuízo no período</span>}{kpis.profitCents != null && pendenciaLucro && <span className="mt-1 block text-ad-warning">{pendenciaLucro}</span>}</>} />
        <StatCard accent="var(--ad-c-profit)" label={kpis.profitEstimated ? "Margem (estimada)" : "Margem"} value={kpis.marginRatio == null ? "Desconhecida" : pct(kpis.marginRatio)} hint={<><Delta cur={kpis.marginRatio} prev={kPrev.marginRatio} kind="ratio" /><span className="mt-1 block">lucro ÷ faturamento</span>{kpis.marginRatio != null && pendenciaLucro && <span className="mt-1 block text-ad-warning">{pendenciaLucro}</span>}</>} />
      </div>
      <p className="mt-2 text-xs text-ad-muted">{periodo.inProgress ? <>Período em andamento (até agora): comparado com o mesmo tempo decorrido logo antes, {fmtDay(prev.from)} a {fmtDay(prev.to)}</> : <>Comparado com {fmtDay(prev.from)} a {fmtDay(prev.to)} — mesma duração, logo antes</>}{channel !== "all" ? `, ${CHANNEL[channel]}` : ""}.</p>
    </section>

    {/* ===== para onde vai o faturamento ===== */}
    <Section landmark title="Para onde vai o faturamento" description="Cada real faturado no período, dividido entre o que sai e o que sobra.">
      {partes.length > 1 && <div className="mb-4 rounded-lg border border-ad-line bg-ad-subtle p-3">
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-ad-muted">De onde vem o faturamento</h3>
        <dl className="grid gap-x-6 text-sm sm:grid-cols-2">{partes.map((p) => (<div key={p.key} className="flex items-baseline justify-between gap-3 py-1">
          <dt>{p.label}</dt><dd className="shrink-0 tabular-nums">{p.sign < 0 ? "− " : ""}{money(p.cents)}</dd></div>))}
          <div className="flex items-baseline justify-between gap-3 border-t border-ad-line py-1 font-semibold sm:col-span-2"><dt>Faturamento</dt><dd className="shrink-0 tabular-nums">{money(kpis.revenueCents)}</dd></div></dl>
        <p className="mt-1 text-xs text-ad-muted">Estorno só entra quando é confirmado (pelo Mercado Pago ou pela equipe, no estorno manual); estorno sem resultado confirmado não é abatido. Um estorno confirmado depois reduz o faturamento da semana do pedido.</p>
      </div>}
      {bar && <div className="mb-4 flex h-3 overflow-hidden rounded-full bg-ad-subtle" role="img" aria-label={bar.map((p) => `${p.label} ${pct(p.share)}`).join(", ")}>
        {bar.map((p) => <div key={p.key} style={{ width: `${(p.cents! / kpis.revenueCents) * 100}%`, background: PART_COLOR[p.key] }} />)}</div>}
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{b.parts.map((p) => (
        <div key={p.key} className="flex items-baseline justify-between gap-3 border-b border-ad-line py-1.5 last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0">
          <dt className="inline-flex items-start gap-2"><span aria-hidden className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PART_COLOR[p.key] }} /><span>{p.label}
            {p.key === "tax" && <span className="text-xs text-ad-muted"> (alíquota {kpis.taxRatePercent}%)</span>}
            {p.key === "shipping" && pendenciaFrete && <span className="block text-xs text-ad-warning">{pendenciaFrete}</span>}
            {p.key === "profit" && pendenciaLucro && p.cents != null && <span className="block text-xs text-ad-warning">{pendenciaLucro}</span>}</span></dt>
          <dd className={cn("shrink-0 tabular-nums", p.key === "profit" && b.loss && "font-semibold text-ad-danger")}>
            {p.cents == null ? <span className="text-ad-warning">desconhecido</span> : money(p.cents)}
            {p.share != null && <span className="ml-1 text-xs text-ad-muted">· {pct(p.share)}</span>}{p.key === "profit" && b.loss && <span className="ml-1 text-xs">(prejuízo)</span>}</dd>
        </div>))}</dl>
      {!bar && kpis.revenueCents > 0 && <p className="mt-3 text-xs text-ad-muted">{b.costUnknown ? "A barra só aparece quando todo o custo é conhecido." : "A barra não aparece com prejuízo ou com abatimento de frete (valor negativo): a lista mostra cada parte."}</p>}
    </Section>

    {/* ===== faturamento no tempo ===== */}
    <Section landmark title={granularity === "week" ? "Faturamento por semana (segunda a domingo)" : "Faturamento por dia"} description="Dia sem venda aparece como zero. A tabela completa fica logo abaixo do gráfico.">
      {omitidos > 0 && <p className="mb-2 text-xs text-ad-muted">O gráfico mostra só {granularity === "week" ? `as ${plural(pontos.length, "semana", "semanas")}` : `os ${plural(pontos.length, "dia", "dias")}`} mais recentes; {omitidos} ficaram de fora. A tabela abaixo é completa.</p>}
      <BarChart title="Faturamento" points={pontos} format={reais} color="var(--ad-c-revenue)" />
      <div className="mt-4">
        <DataTable caption={granularity === "week" ? "Resultado por semana" : "Resultado por dia"}>
          <THead><TH>Período</TH><TH>Pedidos</TH><TH>Faturamento</TH><TH>Custo</TH><TH>Taxas</TH><TH>Frete</TH><TH>Lucro</TH><TH>Margem</TH></THead>
          <TBody>
            {serie.map((s) => (<TR key={s.bucket}><TD m="title">{fmtDay(new Date(`${s.bucket}T12:00:00Z`))}</TD><TD label="Pedidos">{s.ordersCount}</TD><TD label="Faturamento">{money(s.revenueCents)}</TD>
              <TD label="Custo">{s.costCents == null ? "desconhecido" : money(s.costCents)}</TD><TD label="Taxas">{money(s.feeCents)}</TD><TD label="Frete">{money(s.shippingCents)}</TD>
              <TD label="Lucro" className={s.profitCents != null && s.profitCents < 0 ? "text-ad-danger" : undefined}>{s.profitCents == null ? "desconhecido" : money(s.profitCents)}{s.profitCents != null && s.estimatedOrders > 0 && <span className="block text-xs text-ad-warning">estimado</span>}</TD><TD label="Margem">{pct(s.marginRatio)}</TD></TR>))}
            {serie.length === 0 && <TR><TD m="wide">Sem vendas no período.</TD></TR>}
          </TBody>
        </DataTable>
      </div>
    </Section>

    <div className="grid gap-x-6 2xl:grid-cols-2">
      {/* ===== frete da loja própria ===== */}
      <Section landmark title="Frete da loja própria" description="O que o cliente pagou de frete × o que a loja pagou para enviar. O frete cobrado entra no faturamento; aqui ele aparece ao lado do que a loja gastou.">
        {freteCobrado && saldo ? (<>
          <dl>
          <Linha rotulo="Frete cobrado do cliente" valor={money(freteCobrado.chargedCents)} nota={plural(freteCobrado.ordersCount, "pedido", "pedidos")} />
          <Linha rotulo="Frete pago pela loja" valor={money(fretePagoSite)} nota={pendencia ? <span className="text-ad-warning">só com o custo registrado · {pendencia}</span> : "custo registrado em “Salvar expedição”"} />
          <Linha rotulo="Resultado do frete" valor={money(saldo.shownCents)} nota={saldo.sentence} className={TOM_SALDO[saldo.kind]} />
          </dl>
          <p className="mt-3 text-xs text-ad-muted"><b>Como o lucro é calculado:</b> faturamento (vendas dos itens − descontos + frete cobrado do cliente − estornos confirmados) − custo dos produtos − tarifa do canal − taxa do meio de pagamento − frete pago pela loja − imposto. Por isso o resultado do frete acima já está dentro do lucro.</p>
          <p className="mt-2 text-xs text-ad-muted">“Frete pago pela loja” é o custo informado em “Salvar expedição”. Pedido sem esse registro tem custo desconhecido: este bloco avisa; o lucro, a margem e a divisão do faturamento contam esse custo como R$ 0 e por isso aparecem como estimados (a tela diz quantos pedidos faltam).</p>
        </>) : <p className="text-sm text-ad-muted">Com o filtro “Mercado Livre” não há frete cobrado pela loja própria: o frete do Mercado Livre vem nas vendas importadas e entra em “Frete pago pela loja”, na divisão do faturamento.</p>}
      </Section>

      {/* ===== canais e taxas ===== */}
      <Section landmark title="Canais e taxas" description="Faturamento de cada canal e o que cada um cobra (tarifa do canal + meio de pagamento).">
        {totalCanais > 0 && <div className="mb-3"><SplitBar parts={canais.map((c) => ({ key: c.channel, label: CHANNEL[c.channel] ?? c.channel, value: c.revenueCents, color: c.channel === "site" ? "var(--ad-c-site)" : "var(--ad-c-ml)" }))} format={money} /></div>}
        <DataTable caption="Comparação entre canais">
          <THead><TH>Canal</TH><TH>Pedidos</TH><TH>Faturamento</TH><TH>Taxas</TH><TH>Lucro</TH><TH>Margem</TH><TH>Ticket</TH></THead>
          <TBody>
            {canais.map((c) => (<TR key={c.channel}><TD m="title">{CHANNEL[c.channel] ?? c.channel}</TD><TD label="Pedidos">{c.ordersCount}</TD><TD label="Faturamento">{money(c.revenueCents)}</TD><TD label="Taxas">{money(c.feeCents)}</TD>
              <TD label="Lucro">{c.profitCents == null ? "desconhecido" : money(c.profitCents)}{c.profitCents != null && c.estimatedOrders > 0 && <span className="block text-xs text-ad-warning">estimado</span>}</TD><TD label="Margem">{pct(c.marginRatio)}</TD><TD label="Ticket">{money(c.avgTicketCents)}</TD></TR>))}
            {canais.length === 0 && <TR><TD m="wide">Sem vendas no período.</TD></TR>}
          </TBody>
        </DataTable>
      </Section>
    </div>

    {/* ===== produtos ===== */}
    <div className="grid gap-x-6 2xl:grid-cols-2">
      <Section landmark title="Mais vendidos" description="Por faturamento dos itens no período (sem o frete, que é do pedido).">
        <RankBars items={perf.topByRevenue.map((p) => ({ key: p.productId, label: p.name, value: p.revenueCents, sub: `${p.sku} · ${plural(p.itemsCount, "item", "itens")} · ${plural(p.ordersCount, "pedido", "pedidos")}`, href: `/admin/produtos/${p.productId}` }))}
          format={money} empty="Sem vendas no período." />
      </Section>
      <Section landmark title="Margem por produto" description="Lucro ÷ faturamento dos itens de cada produto no período (o frete fica no resultado do pedido).">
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
