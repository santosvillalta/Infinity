import Link from "next/link";
import { num, plural } from "@/lib/pt-format";
import { requireCurrentUser } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { db } from "@/lib/db";
import { compareProducts, analyticsInput, MIN_SAMPLE } from "@/modules/analytics/analytics.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { formatBRL } from "@/lib/money";
import { PageHeader, Section, Feedback, EmptyState, ButtonLink, Badge, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";
import { PeriodFilter, qs } from "@/components/admin/insights-ui";
import { AnalyticsExtraFilters, pct1 } from "@/components/admin/analytics-ui";

export const dynamic = "force-dynamic";
const ORDENS = [["visualizacoes", "Mais visualizados"], ["carrinho", "Mais adicionados ao carrinho"], ["vendidos", "Mais vendidos"], ["conversao", "Maior conversão"],
  ["abandono", "Maior abandono"], ["receita", "Maior receita"], ["lucro", "Maior lucro"], ["cobertura", "Menos dias de estoque"]] as const;

export default async function ComparePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  let f = analyticsInput.parse(await searchParams); let erro: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = analyticsInput.parse({}); }
  const canCost = user.permissions.includes("costs.read");
  if (f.ordem === "lucro" && !canCost) f = { ...f, ordem: "visualizacoes" };
  const [r, categories] = await Promise.all([compareProducts(user, f), db.category.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  return (<div>
    <PageHeader title="Comparar produtos" breadcrumbs={[{ label: "Funil de compra", href: `/admin/analytics${qs(f)}` }, { label: "Comparar produtos" }]}
      description={`${r.range.label} · ${plural(r.total, "produto", "produtos")} com atividade. Taxas ao lado do volume; com menos de ${MIN_SAMPLE} sessões a taxa é só um indício.`} />
    {erro && <Feedback kind="error">{erro}</Feedback>}
    <PeriodFilter base="/admin/analytics/produtos" f={f} />
    <AnalyticsExtraFilters base="/admin/analytics/produtos" f={f} categories={categories} keep={{ periodo: f.periodo, de: f.de, ate: f.ate, ordem: f.ordem, canal: f.canal === "all" ? undefined : f.canal }} />
    <nav aria-label="Ordenar por" className="mb-3 flex flex-wrap gap-1 text-sm">
      {ORDENS.filter(([k]) => k !== "lucro" || canCost).map(([k, l]) => (
        <Link key={k} href={`/admin/analytics/produtos${qs({ ...f, ordem: k, pagina: 1 })}`} aria-current={f.ordem === k ? "page" : undefined}
          className={`rounded-full px-3 py-1 ${f.ordem === k ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>{l}</Link>))}
    </nav>
    <Section title="Produtos" className="mt-0">
      <DataTable caption="Comparação entre produtos">
        <THead><TH>Produto</TH><TH>Sessões que viram</TH><TH>Carrinho</TH><TH>Conversão</TH><TH>Abandono</TH><TH>Vendidos</TH><TH>Receita</TH>{canCost && <TH>Lucro</TH>}<TH>Estoque</TH></THead>
        <TBody>{r.rows.map((p) => (<TR key={p.productId}>
          <TD label="Produto"><Link className="ui-link" href={`/admin/produtos/${p.productId}?aba=desempenho${qs({ periodo: f.periodo, de: f.de, ate: f.ate }).replace("?", "&")}`}>{p.name}</Link>
            {p.lowSample && <Badge tone="neutral" title={`Menos de ${MIN_SAMPLE} sessões`}>amostra pequena</Badge>}</TD>
          <TD label="Sessões que viram"><Link className="ui-link" href={`/admin/analytics${qs({ ...f, produto: p.productId })}`}>{p.viewSessions}</Link> <span className="text-xs text-slate-500">({p.views} visualiz.)</span></TD>
          <TD label="Carrinho">{p.cartSessions} <span className="text-xs text-slate-500">{pct1(p.cartRate)}</span></TD>
          <TD label="Conversão">{pct1(p.conversion)}</TD>
          <TD label="Abandono">{pct1(p.abandonment)}</TD>
          <TD label="Vendidos"><Link className="ui-link" href={`/admin/indicadores/itens${qs({ periodo: f.periodo, de: f.de, ate: f.ate, produto: p.productId })}`}>{p.unitsSold}</Link></TD>
          <TD label="Receita"><Link className="ui-link" href={`/admin/indicadores/faturamento${qs({ periodo: f.periodo, de: f.de, ate: f.ate, produto: p.productId })}`}>{formatBRL(p.revenueCents)}</Link></TD>
          {canCost && <TD label="Lucro">{p.profitCents == null ? <span className="text-xs text-slate-500">indisponível</span> : <>{formatBRL(p.profitCents)}{p.costEstimated && <span className="ml-1 text-xs text-ad-muted">estimado</span>}</>}</TD>}
          <TD label="Estoque">{num(p.available)}{p.daysOfCover != null && <span className="block text-xs text-slate-500">≈ {plural(p.daysOfCover, "dia", "dias")} no ritmo atual</span>}</TD>
        </TR>))}</TBody>
      </DataTable>
      {r.rows.length === 0 && <EmptyState title="Nenhum produto com atividade no período" description="Visualizações passam a ser registradas quando a loja recebe visitas." />}
      <div className="mt-3 flex gap-2">
        {r.page > 1 && <ButtonLink size="sm" variant="secondary" href={`/admin/analytics/produtos${qs({ ...f, pagina: r.page - 1 })}`}>← Anteriores</ButtonLink>}
        {r.page * r.pageSize < r.total && <ButtonLink size="sm" variant="secondary" href={`/admin/analytics/produtos${qs({ ...f, pagina: r.page + 1 })}`}>Próximos →</ButtonLink>}
      </div>
    </Section>
  </div>);
}
