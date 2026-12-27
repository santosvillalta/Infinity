import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { getChannelDetail, analyticsInput, CHANNELS } from "@/modules/analytics/analytics.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { formatBRL } from "@/lib/money";
import { PageHeader, Section, Card, Feedback, EmptyState } from "@/components/admin/ui";
import { PeriodFilter, Delta, qs } from "@/components/admin/insights-ui";
import { FunnelView, pct1 } from "@/components/admin/analytics-ui";

export const dynamic = "force-dynamic";

export default async function ChannelPage({ params, searchParams }: { params: Promise<{ canal: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const { canal } = await params;
  if (!CHANNELS.includes(canal as (typeof CHANNELS)[number])) notFound();
  let f = analyticsInput.parse(await searchParams); let erro: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = analyticsInput.parse({}); }
  const d = await getChannelDetail(user, canal, f);
  const base = { periodo: f.periodo, de: f.de, ate: f.ate, canal: canal as (typeof CHANNELS)[number] };
  const K = ({ label, value, href, children }: { label: string; value: string; href?: string; children?: React.ReactNode }) => {
    const body = <><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>{children}</>;
    return href ? <Link href={href} className="block rounded-lg border border-slate-200 bg-white p-3 hover:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-800 dark:bg-slate-900">{body}</Link> : <Card className="p-3">{body}</Card>;
  };
  const m = d.money, p = d.moneyPrevious;
  return (<div>
    <PageHeader title={d.label} breadcrumbs={[{ label: "Por canal", href: `/admin/canais${qs({ periodo: f.periodo, de: f.de, ate: f.ate })}` }, { label: d.label }]} description={d.range.label} />
    {erro && <Feedback kind="error">{erro}</Feedback>}
    <PeriodFilter base={`/admin/canais/${canal}`} f={f} />
    <section aria-label="Resultado do canal" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <K label="Faturamento" value={formatBRL(m.revenueCents)} href={`/admin/indicadores/faturamento${qs(base)}`}><Delta cur={m.revenueCents} prev={p.revenueCents} /></K>
      <K label="Pedidos" value={String(m.orders)} href={`/admin/indicadores/pedidos${qs(base)}`}><Delta cur={m.orders} prev={p.orders} /></K>
      <K label="Unidades" value={String(m.units)} href={`/admin/indicadores/itens${qs(base)}`} />
      <K label="Ticket médio" value={m.avgTicketCents == null ? "—" : formatBRL(m.avgTicketCents)} href={`/admin/indicadores/ticket${qs(base)}`} />
      <K label={canal === "site" ? "Taxas do meio de pagamento" : "Tarifas do Mercado Livre"} value={formatBRL(m.feesCents)} />
      <K label="Frete (custo)" value={formatBRL(m.shippingCostCents)} />
      {d.showCost && <K label={m.costEstimated && m.profitCents != null ? "Lucro (estimado)" : "Lucro"} value={m.profitCents == null ? "indisponível" : formatBRL(m.profitCents)} href={`/admin/indicadores/lucro${qs(base)}`} />}
      {d.showCost && <K label="Margem" value={pct1(m.marginRatio)} href={`/admin/indicadores/margem${qs(base)}`} />}
    </section>

    {d.site && <>
      <Section title="Funil de compra" description="Comportamento na loja própria." actions={<Link className="ui-link text-sm" href={`/admin/analytics${qs({ periodo: f.periodo, de: f.de, ate: f.ate })}`}>abrir funil completo</Link>}>
        <FunnelView funnel={d.site.funnel} stepHref={(s) => `/admin/analytics/etapa/${s}${qs({ periodo: f.periodo, de: f.de, ate: f.ate })}`} />
      </Section>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <Section title="Descontos e frete cobrado" className="mt-0"><p className="text-sm">Descontos concedidos: <b>{formatBRL(d.site.discountsCents)}</b></p><p className="text-sm">Frete cobrado dos clientes: <b>{formatBRL(d.site.shippingChargedCents)}</b></p></Section>
        <Section title="Dispositivo (sessões)" className="mt-0">{d.site.devices.length ? <ul className="text-sm">{d.site.devices.map((x) => <li key={x.key} className="flex justify-between"><span>{x.label}</span><b>{x.sessions}</b></li>)}</ul> : <EmptyState title="Sem visitas registradas" />}</Section>
        <Section title="Origem do tráfego (sessões)" className="mt-0">{d.site.sources.length ? <ul className="text-sm">{d.site.sources.map((x) => <li key={x.key} className="flex justify-between"><span>{x.label}</span><b>{x.sessions}</b></li>)}</ul> : <EmptyState title="Sem visitas registradas" />}</Section>
      </div>
    </>}

    {d.mercadoLivre && <>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Section title="Anúncios" className="mt-0" description="Anúncio é a publicação no Mercado Livre — diferente do produto e da oferta da loja.">
          <p className="text-sm">{plural(d.mercadoLivre.listings.total, "anúncio", "anúncios")} · {plural(d.mercadoLivre.listings.linkedToProduct, "vinculado", "vinculados")} a produto · {d.mercadoLivre.listings.needsReview} para revisar · {d.mercadoLivre.listings.skuMismatch} com código divergente</p>
          <ul className="mt-2 text-sm">{d.mercadoLivre.listings.byStatus.map((s) => <li key={s.label} className="flex justify-between"><span>{s.label}</span><b>{s.count}</b></li>)}</ul>
          <p className="mt-2 text-xs"><Link className="ui-link" href="/admin/integracoes">Ver integração</Link></p>
        </Section>
        <Section title="Pedidos importados por situação" className="mt-0">
          {d.mercadoLivre.ordersByStatus.length ? <ul className="text-sm">{d.mercadoLivre.ordersByStatus.map((s) => <li key={s.label} className="flex justify-between"><span>{s.label}</span><b>{s.count}</b></li>)}</ul> : <EmptyState title="Nenhum pedido importado no período" action={<Link className="ui-link" href="/admin/importacao">Importar vendas</Link>} />}
        </Section>
      </div>
      <Section title="Dados ainda não disponíveis nesta integração">
        <ul className="grid gap-1 text-sm sm:grid-cols-2">{d.unavailable.map((u) => <li key={u}><span aria-hidden="true">— </span>{u}</li>)}</ul>
        <p className="mt-2 text-xs text-slate-500">A importação atual traz vendas e anúncios. Visitas, conversão, perguntas e reputação não são estimadas.</p>
      </Section>
    </>}

    <Section title="Produtos que mais faturaram no canal">
      {d.topProducts.length ? <ul className="text-sm">{d.topProducts.map((t) => (<li key={t.productId} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 py-1 dark:border-slate-800">
        <Link className="ui-link" href={`/admin/produtos/${t.productId}?aba=desempenho`}>{t.name}</Link>
        <span className="tabular-nums">{t.units} un. · {formatBRL(t.revenueCents)}{d.showCost && ` · lucro ${t.profitCents == null ? "indisponível" : formatBRL(t.profitCents)}${t.costEstimated && t.profitCents != null ? " (estimado)" : ""}`}</span></li>))}</ul>
        : <EmptyState title="Sem vendas no período" />}
    </Section>
  </div>);
}
