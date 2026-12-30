import Link from "next/link";
import { plural } from "@/lib/pt-format";
import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { getAttentionItems, PRIORITY_LABEL, LEVEL_LABEL } from "@/modules/attention/attention.service";
import { getAttentionDetail } from "@/modules/attention/tracking.service";
import { ACTION_LABEL } from "@/modules/ai/interpretation";
import { STATE_LABEL, FAMILY_BY_ID_PREFIX, type AttentionState } from "@config/attention";
import { PageHeader, Section, Card, Feedback, EmptyState } from "@/components/admin/ui";
import { PageFeedback } from "@/components/admin/page-feedback";
import { AttentionActions } from "@/components/admin/attention-actions";
import { changeStateAction } from "../actions";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
const dt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const EVENT: Record<string, string> = { detectado: "Detectado", em_analise: "Entrou em análise", acompanhado: "Passou a ser acompanhado", resolvido: "Marcado como resolvido", ignorado: "Ignorado", reaberto: "Reaberto", nova_evidencia: "Nova evidência detectada" };

export default async function AttentionDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const { id } = await params; const sp = await searchParams;
  let d; try { d = await getAttentionDetail(user, id, getAttentionItems); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  const c = d.current; const t = d.tracking;
  const state = (t?.state ?? "aberto") as AttentionState;
  const familyLabel = c?.familyLabel ?? FAMILY_BY_ID_PREFIX.find((x) => x.family === t?.family)?.label ?? "Item";
  const onde = c?.product?.name ?? d.product?.name ?? (t?.channel === "site" || c?.channel === "site" ? `Site ${brand.name}` : "Loja");
  const canWrite = user.permissions.includes("attention.write");
  return (<div>
    <PageHeader title={c?.title ?? `${onde}: ${familyLabel.toLowerCase()}`} breadcrumbs={[{ label: "Centro de atenção", href: "/admin/atencao" }, { label: familyLabel }]}
      description={`${onde} · Estado: ${STATE_LABEL[state]}${t?.newEvidenceAt ? " · nova evidência" : ""}`} />
    <PageFeedback sp={sp} />
    {!c && <Feedback kind="info">Não detectado no recorte atual (últimos 30 dias). O acompanhamento e o histórico continuam abaixo.</Feedback>}

    {c && <div className="grid gap-3 sm:grid-cols-4">
      {[["Prioridade", PRIORITY_LABEL[c.priority].replace("Prioridade ", "")], ["Impacto", LEVEL_LABEL[c.impact]], ["Urgência", LEVEL_LABEL[c.urgency]], ["Esforço", LEVEL_LABEL[c.effort]]].map(([l, v]) => (
        <Card key={l} className="p-3"><p className="text-xs text-slate-500">{l}</p><p className="mt-1 text-lg font-semibold">{v}</p></Card>))}
    </div>}

    {c && <Section title="Por que merece atenção"><ul className="ml-5 list-disc space-y-1 text-sm">{c.reasons.map((r, k) => <li key={k}>{r}</li>)}</ul>
      <p className="mt-2 text-xs text-slate-500">Confiança dos dados: {c.confidence === "media" ? "média" : c.confidence}.</p></Section>}

    {c && <Section title="Evidências">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {c.evidence.map((e, k) => (<div key={k}><dt className="text-xs text-slate-500">{e.label} <span className="text-slate-400">· {e.from}</span></dt><dd className="font-medium tabular-nums">{e.value}{e.previous != null && <span className="font-normal text-slate-500"> (antes: {e.previous})</span>}</dd></div>))}
      </dl>
      <p className="mt-3 text-sm"><span className="font-medium">Próxima ação sugerida:</span> {c.nextAction}</p>
      <p className="mt-2 text-sm"><Link className="ui-link" href={c.href}>Ver os dados</Link>
        {(c.product ?? d.product) && <> · <Link className="ui-link" href={`/admin/produtos/${(c.product ?? d.product)!.id}?aba=desempenho`}>Desempenho do produto</Link>
          · <Link className="ui-link" href={`/admin/produtos/${(c.product ?? d.product)!.id}?aba=estoque`}>Estoque</Link></>}</p>
    </Section>}

    {c && c.insights.length > 1 && <Section title="Sinais agrupados"><ul className="ml-5 list-disc text-sm">{c.insights.map((i) => <li key={i.id}>{i.title}</li>)}</ul></Section>}

    <Section title={`Análise ${brand.of}`} description="Interpretação por IA, sempre depois dos dados acima.">
      {c?.ai ? <div className="text-sm">
        {c.ai.status === "stale" && <p className="text-xs text-amber-800 dark:text-amber-300">Os números mudaram desde esta análise.</p>}
        <p>{c.ai.interpretation.summary}</p><p className="mt-2 text-slate-700 dark:text-slate-300">{c.ai.interpretation.interpretation}</p>
        <ol className="ml-5 mt-2 list-decimal">{c.ai.interpretation.recommended_actions.map((a, k) => <li key={k}><span className="text-xs text-slate-500">{ACTION_LABEL[a.category]}:</span> {a.text}</li>)}</ol>
      </div> : <p className="text-sm text-slate-500">Nenhuma análise gerada. Gere em <Link className="ui-link" href="/admin/insights">Insights</Link> (se a IA estiver configurada).</p>}
    </Section>

    <Section title="Acompanhamento" description="“Resolvido” = você considera tratado; não significa que os números melhoraram. Se o problema reaparecer com nova evidência, o item volta.">
      {t ? <>
        <p className="mb-3 text-sm">Estado: <b>{STATE_LABEL[state]}</b> · detectado desde {dt(t.firstDetectedAt)} · {plural(t.observedDays, "dia", "dias")} de observação{t.updatedBy ? "" : ""}</p>
        {canWrite ? <AttentionActions attentionId={d.attentionId} state={state} version={t.version} newEvidence={!!t.newEvidenceAt} back={`/admin/atencao/${id}`} action={changeStateAction} withNote /> : <p className="text-xs text-slate-500">Você pode ver, mas não alterar o acompanhamento.</p>}
      </> : <p className="text-sm text-slate-500">Ainda sem registro: o acompanhamento começa na primeira observação do recorte “Últimos 30 dias”.</p>}
    </Section>

    <Section title="Histórico">
      {d.history.length === 0 ? <EmptyState title="Sem histórico ainda" /> :
        <ol className="space-y-2 text-sm">{d.history.map((h) => (
          <li key={h.id} className="border-l-2 border-slate-200 pl-3 dark:border-slate-700">
            <p><b>{EVENT[h.type] ?? h.type}</b>{h.fromState && h.toState && h.fromState !== h.toState ? <span className="text-slate-500"> ({STATE_LABEL[h.fromState as AttentionState]} → {STATE_LABEL[h.toState as AttentionState]})</span> : null}</p>
            <p className="text-xs text-slate-500">{dt(h.at)} · {h.actor}</p>
            {h.note && <p className="mt-1 whitespace-pre-line text-sm">{h.note}</p>}
          </li>))}</ol>}
    </Section>
  </div>);
}
