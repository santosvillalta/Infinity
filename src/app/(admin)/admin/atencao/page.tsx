import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { db } from "@/lib/db";
import { getAttentionItems, attentionInput } from "@/modules/attention/attention.service";
import { INSIGHT_TYPE_LABEL } from "@/modules/insights/engine.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { PageHeader, Feedback, EmptyState, Card } from "@/components/admin/ui";
import { PeriodFilter, qs } from "@/components/admin/insights-ui";
import { AttentionCard } from "@/components/admin/attention-card";
import { AttentionActions } from "@/components/admin/attention-actions";
import { PageFeedback } from "@/components/admin/page-feedback";
import { ATTENTION_STATES, STATE_LABEL } from "@config/attention";
import { changeStateAction } from "./actions";
import { chatEnabled } from "@/modules/ai/agent/chat.service";
import { proactiveAlerts } from "@/modules/ai/proactive/alerts";
import { AiAlerts } from "@/components/admin/ai-alerts";

export const dynamic = "force-dynamic";

export default async function AttentionPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  let f = attentionInput.parse(sp); let erro: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = attentionInput.parse({}); }
  const r = await getAttentionItems(user, f);
  const canWrite = user.permissions.includes("attention.write");
  const produto = f.produto ? await db.product.findUnique({ where: { id: f.produto }, select: { name: true } }) : null;
  const sel = "h-8 rounded-md border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-slate-950";
  const keep = { periodo: f.periodo, de: f.de, ate: f.ate, produto: f.produto, ...(f.estado !== "ativos" ? { estado: f.estado } : {}) };
  // AI-09: alertas proativos do Infinity AI (determinísticos, sem IA) — só para quem usa a IA, com ela ligada
  const aiAlerts = user.permissions.includes("ai.query") && (await chatEnabled()) ? await proactiveAlerts(user).catch(() => []) : null;
  return (<div>
    <PageHeader title="Centro de atenção" description={`${r.range.label}${produto ? ` · ${produto.name}` : ""}. O que olhar primeiro, com o motivo de cada prioridade. Nada é alterado automaticamente.`} />
    {erro && <Feedback kind="error">{erro}</Feedback>}
    <PageFeedback sp={sp} />
    {aiAlerts && aiAlerts.length > 0 && <AiAlerts alerts={aiAlerts} title="Alertas do Infinity AI" compact />}
    <PeriodFilter base="/admin/atencao" f={f} />
    <form action="/admin/atencao" method="get" className="mb-4 flex flex-wrap items-end gap-2 text-xs" aria-label="Filtros do centro de atenção">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label><span className="block text-slate-500">Estado</span><select name="estado" defaultValue={f.estado} className={sel}><option value="ativos">Em aberto (padrão)</option>{ATTENTION_STATES.map((st) => <option key={st} value={st}>{STATE_LABEL[st]}</option>)}<option value="todos">Todos</option></select></label>
      <label><span className="block text-slate-500">Prioridade</span><select name="prioridade" defaultValue={f.prioridade ?? ""} className={sel}><option value="">Todas</option><option value="alta">Alta</option><option value="media">Média</option><option value="baixa">Baixa</option></select></label>
      <label><span className="block text-slate-500">Canal</span><select name="canal" defaultValue={f.canal} className={sel}><option value="all">Todos</option><option value="site">Site Infinity</option><option value="mercado_livre">Mercado Livre</option></select></label>
      <label><span className="block text-slate-500">Tipo</span><select name="tipo" defaultValue={f.tipo ?? ""} className={sel}><option value="">Todos</option>{r.types.map((t) => <option key={t} value={t}>{INSIGHT_TYPE_LABEL[t]}</option>)}</select></label>
      <button type="submit" className="h-8 rounded-md border border-slate-300 px-3 text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-700">Filtrar</button>
      {produto && <Link className="self-center underline" href={`/admin/atencao${qs({ ...f, produto: undefined })}`}>remover filtro de produto</Link>}
    </form>
    <section aria-label="Itens por prioridade" className="mb-4 grid gap-3 sm:grid-cols-3">
      {([["alta", "Prioridade alta"], ["media", "Prioridade média"], ["baixa", "Prioridade baixa"]] as const).map(([k, l]) => (
        <Link key={k} href={`/admin/atencao${qs(keep)}${qs(keep) ? "&" : "?"}prioridade=${k}`} className="block rounded-lg border border-slate-200 bg-white p-3 hover:border-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{r.counts[k]}</p></Link>))}
    </section>
    {r.items.length === 0
      ? <EmptyState title="Nada pedindo atenção neste recorte" description="Sem evidência suficiente para destacar algo. Veja também a seção “Dados insuficientes” em Insights." />
      : <div className="grid gap-3 lg:grid-cols-2">{r.items.map((i) => <AttentionCard key={i.id} item={i}
          actions={canWrite ? <AttentionActions attentionId={i.id} state={i.state} version={i.tracking?.version} newEvidence={!!i.tracking?.newEvidenceAt} back={`/admin/atencao${qs(keep)}`} action={changeStateAction} /> : undefined} />)}</div>}
    <Card className="mt-6 p-3 text-xs text-slate-500">Prioridade = impacto + urgência, ajustada pelo esforço; confiança baixa nunca passa de média. Calculada no servidor, sem IA. <Link className="underline" href={`/admin/insights${qs(keep)}`}>Ver todos os insights</Link>.</Card>
  </div>);
}
