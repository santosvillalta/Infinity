import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { getStepBreakdown, analyticsInput, FUNNEL_STEPS } from "@/modules/analytics/analytics.service";
import { PageHeader, Section, EmptyState, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";
import { PeriodFilter, qs } from "@/components/admin/insights-ui";

export const dynamic = "force-dynamic";

export default async function StepPage({ params, searchParams }: { params: Promise<{ etapa: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const { etapa } = await params;
  if (!FUNNEL_STEPS.some((s) => s.key === etapa)) notFound();
  const f = analyticsInput.parse(await searchParams);
  const d = await getStepBreakdown(user, etapa, f);
  const Lista = ({ titulo, itens }: { titulo: string; itens: { label: string; sessions: number }[] }) => (
    <Section title={titulo} className="mt-0">
      {itens.length === 0 ? <EmptyState title="Sem sessões nesta etapa no período" /> :
        <ul className="space-y-1 text-sm">{itens.map((x) => <li key={x.label} className="flex justify-between"><span>{x.label}</span><b className="tabular-nums">{x.sessions}</b></li>)}</ul>}
    </Section>);
  return (<div>
    <PageHeader title={d.step.label} breadcrumbs={[{ label: "Funil de compra", href: `/admin/analytics${qs(f)}` }, { label: d.step.label }]}
      description={`${d.totalSessions} sessão(ões) · ${d.range.label}. Dados agregados — nenhuma sessão individual é exibida.`} />
    <PeriodFilter base={`/admin/analytics/etapa/${etapa}`} f={f} />
    <Section title="Por produto">
      <DataTable caption={`Sessões por produto na etapa ${d.step.label}`}>
        <THead><TH>Produto</TH><TH>Sessões</TH><TH>Eventos</TH><TH><span className="sr-only">Ações</span></TH></THead>
        <TBody>{d.byProduct.map((p) => (<TR key={p.productId}>
          <TD label="Produto"><Link className="text-sky-800 underline-offset-2 hover:underline dark:text-sky-300" href={`/admin/produtos/${p.productId}?aba=desempenho`}>{p.name}</Link> <span className="font-mono text-xs text-slate-500">{p.sku}</span></TD>
          <TD label="Sessões">{p.sessions}</TD><TD label="Eventos">{p.events}</TD>
          <TD label="Ações"><Link className="text-xs underline" href={`/admin/analytics${qs({ ...f, produto: p.productId })}`}>funil deste produto</Link></TD></TR>))}</TBody>
      </DataTable>
      {d.byProduct.length === 0 && <EmptyState title="Sem sessões nesta etapa no período" />}
    </Section>
    <div className="mt-6 grid gap-4 md:grid-cols-3">
      <Lista titulo="Por dispositivo" itens={d.byDevice} />
      <Lista titulo="Por origem" itens={d.bySource} />
      <Lista titulo="Por dia" itens={d.byDay.map((x) => ({ label: new Date(x.day).toLocaleDateString("pt-BR", { timeZone: "UTC" }), sessions: x.sessions }))} />
    </div>
  </div>);
}
