import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { db } from "@/lib/db";
import { getInsights, insightsInput, INSIGHT_TYPES, INSIGHT_TYPE_LABEL } from "@/modules/insights/engine.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { PageHeader, Section, Card, Feedback, EmptyState } from "@/components/admin/ui";
import { PeriodFilter, qs } from "@/components/admin/insights-ui";
import { InsightCard } from "@/components/admin/insight-card";
import { AiPanel } from "@/components/admin/ai-panel";
import { PageFeedback } from "@/components/admin/page-feedback";
import { getStoredInterpretations, aiAvailable } from "@/modules/ai/ai-insights.service";
import { generateAiAction } from "./actions";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";

export default async function InsightsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  let f = insightsInput.parse(sp); let erro: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = insightsInput.parse({}); }
  const [r, categories] = await Promise.all([getInsights(user, f), db.category.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  const [stored, available] = [await getStoredInterpretations(user, r.insights), aiAvailable()];
  const hidden = { periodo: f.periodo, de: f.de, ate: f.ate, canal: f.canal === "all" ? undefined : f.canal, produto: f.produto, categoria: f.categoria, severidade: f.severidade, tipo: f.tipo };
  const produto = f.produto ? await db.product.findUnique({ where: { id: f.produto }, select: { name: true } }) : null;
  const keep = { periodo: f.periodo, de: f.de, ate: f.ate, produto: f.produto };
  const sel = "h-8 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950";
  return (<div>
    <PageHeader title="Insights" description={`${r.range.label}${produto ? ` · ${produto.name}` : ""}. Leituras automáticas dos números — nada é alterado sozinho; cada item mostra a evidência e leva ao dado.`} />
    {erro && <Feedback kind="error">{erro}</Feedback>}
    <PageFeedback sp={sp} />
    <PeriodFilter base="/admin/insights" f={f} />
    <form action="/admin/insights" method="get" className="mb-4 flex flex-wrap items-end gap-2 text-xs" aria-label="Filtros dos insights">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label><span className="block text-slate-500">Severidade</span><select name="severidade" defaultValue={f.severidade ?? ""} className={sel}><option value="">Todas</option><option value="importante">Importante</option><option value="atencao">Atenção</option><option value="informacao">Informação</option></select></label>
      <label><span className="block text-slate-500">Tipo</span><select name="tipo" defaultValue={f.tipo ?? ""} className={sel}><option value="">Todos</option>{INSIGHT_TYPES.map((t) => <option key={t} value={t}>{INSIGHT_TYPE_LABEL[t]}</option>)}</select></label>
      <label><span className="block text-slate-500">Canal</span><select name="canal" defaultValue={f.canal} className={sel}><option value="all">Todos</option><option value="site">{`Site ${brand.name}`}</option><option value="mercado_livre">Mercado Livre</option></select></label>
      <label><span className="block text-slate-500">Categoria</span><select name="categoria" defaultValue={f.categoria ?? ""} className={sel}><option value="">Todas</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <button type="submit" className="h-8 rounded-md border border-slate-300 px-3 text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-700">Filtrar</button>
      {produto && <Link className="ui-link self-center" href={`/admin/insights${qs({ ...f, produto: undefined })}`}>remover filtro de produto</Link>}
    </form>
    <section aria-label="Resumo dos insights" className="mb-4 grid gap-3 sm:grid-cols-4">
      {([["Total", r.counts.total, undefined], ["Importantes", r.counts.importante, "importante"], ["Atenção", r.counts.atencao, "atencao"], ["Informação", r.counts.informacao, "informacao"]] as const).map(([l, n, sev]) => (
        <Link key={l} href={`/admin/insights${qs({ ...f, pagina: 1 })}${sev ? `${qs(f) ? "&" : "?"}severidade=${sev}` : ""}`} className="block rounded-lg border border-slate-200 bg-white p-3 hover:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{n}</p></Link>))}
    </section>
    {r.insights.length === 0
      ? <EmptyState title="Nenhum insight com evidência suficiente neste período" description="Isso não quer dizer que está tudo bem nem mal: pode faltar volume. Veja abaixo o que não pôde ser concluído." />
      : <div className="grid gap-3 lg:grid-cols-2">{r.insights.map((i) => <InsightCard key={i.id} i={i}>
          <AiPanel insightId={i.id} stored={stored.get(i.id)} available={available} hidden={hidden} action={generateAiAction} />
        </InsightCard>)}</div>}
    {r.insufficient.length > 0 && <Section title="Dados insuficientes para conclusão" description="Situações avaliadas, mas sem volume para afirmar nada. Nenhuma delas vira destaque.">
      <ul className="space-y-1 text-sm">{r.insufficient.map((x, k) => <li key={k}><span className="text-slate-500">{INSIGHT_TYPE_LABEL[x.type]} · {x.subject}:</span> {x.reason}</li>)}</ul>
    </Section>}
    <Card className="mt-6 p-3 text-xs text-slate-500">Critérios: amostra mínima de {r.thresholds.minSessions} sessões para taxas; confiança combina tamanho da amostra, tamanho da diferença e se outra métrica aponta na mesma direção. Associação não é causa.</Card>
  </div>);
}
