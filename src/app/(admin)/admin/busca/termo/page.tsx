import Link from "next/link";
import { requireCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { hasPermission } from "@/modules/auth/rbac";
import { getInsights, insightsInput } from "@/modules/insights/engine.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { attentionIdOf } from "@/modules/attention/attention.service";
import { termDetail } from "@/modules/search/search-analytics.service";
import { normalizeQuery } from "@/modules/search/normalize";
import { ALIAS_KIND_LABEL, type AliasKind } from "@/modules/search/search-aliases.service";
import { getStoredInterpretations, aiAvailable } from "@/modules/ai/ai-insights.service";
import type { AttentionState } from "@config/attention";
import { PageHeader, Section, Card, BackLink, Button, Select, FieldLabel, DataTable, THead, TH, TBody, TR, TD } from "@/components/admin/ui";
import { InsightCard } from "@/components/admin/insight-card";
import { AiPanel } from "@/components/admin/ai-panel";
import { PageFeedback } from "@/components/admin/page-feedback";
import { AliasForm, MiniBars, SearchKpis, StateBadge, TermLink, type TargetOption } from "@/components/admin/search-intel";
import { addAliasAction, discardAction, generateSearchAiAction } from "../actions";
import { ImpactPanel } from "@/components/admin/impact-panel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Busca — termo" };
const DEV: Record<string, string> = { mobile: "Celular", desktop: "Computador", tablet: "Tablet", unknown: "Desconhecido" };

/** Drill-down de UMA consulta: os números, o caminho das pessoas e o resultado de hoje — não é preciso confiar na IA. */
export default async function SearchTermPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  const q = normalizeQuery(sp.q ?? "").normalized;
  const f = insightsInput.parse({ periodo: sp.periodo });
  const r = resolveRange(f);
  if (!q) return (<div><BackLink href="/admin/busca">Busca inteligente</BackLink><p className="mt-4 text-sm">Informe um termo.</p></div>);
  const [d, ins] = await Promise.all([termDetail(user, q, r), getInsights(user, { periodo: f.periodo })]);
  const mine = ins.insights.filter((i) => i.subject === q);
  const [stored, tracked] = await Promise.all([getStoredInterpretations(user, mine),
    db.attentionItem.findMany({ where: { attentionId: { in: mine.map(attentionIdOf) } }, select: { attentionId: true, state: true, version: true } })]);
  const track = new Map(tracked.map((t) => [t.attentionId, t]));
  const canWrite = hasPermission(user, "products.write"); const canTrack = hasPermission(user, "attention.write");
  const self = `/admin/busca/termo?q=${encodeURIComponent(q)}${f.periodo !== "30d" ? `&periodo=${f.periodo}` : ""}`;
  const candidate = mine.find((i) => i.type === "alias_candidato");
  const targets: TargetOption[] = []; const seen = new Set<string>();
  const push = (value: string, label: string) => { if (!seen.has(value)) { seen.add(value); targets.push({ value, label }); } };
  const t = candidate?.search?.target;
  if (t) push(`${t.type}:${t.id}`, `${t.type === "category" ? "Categoria" : "Produto"}: ${t.name} (sugerido pela evidência)`);
  for (const c of d.clicked) { push(`product:${c.productId}`, `Produto: ${c.name}`); if (c.categoryId && c.category) push(`category:${c.categoryId}`, `Categoria: ${c.category}`); }
  if (canWrite) for (const c of await db.category.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } })) push(`category:${c.id}`, `Categoria: ${c.name}`);
  const suggestedKind: AliasKind | undefined = candidate?.search?.termIsOtherCategory ? "related_term" : candidate ? "synonym" : undefined;

  return (<div>
    <BackLink href={`/admin/busca${f.periodo !== "30d" ? `?periodo=${f.periodo}` : ""}`}>Busca inteligente</BackLink>
    <PageHeader title={`Busca: “${q}”`} description={`${r.label}. Tudo o que aconteceu com esta consulta — sessões distintas, sem robôs nem sessões suspeitas.`} />
    <PageFeedback sp={sp} />

    {mine.map((i) => { const tr = track.get(attentionIdOf(i));
      return (<InsightCard key={i.id} i={i}>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs"><span className="text-slate-500">Acompanhamento:</span><StateBadge state={(tr?.state as AttentionState) ?? null} />
          {tr && <Link className="underline" href="/admin/atencao">abrir no Centro de Atenção</Link>}</div>
        <AiPanel insightId={i.id} stored={stored.get(i.id)} available={aiAvailable()} hidden={{ periodo: f.periodo, back: self }} action={generateSearchAiAction} />
        {tr && canTrack && tr.state !== "ignorado" && <form action={discardAction} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
          <input type="hidden" name="attentionId" value={tr.attentionId} /><input type="hidden" name="version" value={tr.version} /><input type="hidden" name="back" value={self} />
          <FieldLabel label="Descartar porque é"><Select name="motivo" defaultValue="irrelevante">
            <option value="irrelevante">Irrelevante</option><option value="conhecido">Já conhecido</option><option value="falso_positivo">Falso positivo</option>
            <option value="dados_insuficientes">Dados insuficientes</option><option value="outro">Outro</option></Select></FieldLabel>
          <Button type="submit" variant="secondary" size="sm">Descartar</Button></form>}
      </InsightCard>); })}
    {mine.length === 0 && <Card className="mb-4 p-3 text-sm text-slate-600">Nenhum insight para este termo no período (pode faltar volume ou já estar resolvido). Os números abaixo continuam valendo.</Card>}

    <Section title="Funil desta busca"><SearchKpis f={d.funnel} /></Section>

    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="O que a busca mostra hoje" description="Resultado atual, com o vocabulário vigente.">
        {d.currentResults.length === 0 ? <p className="text-sm text-slate-500">Nenhum produto.</p>
          : <ol className="ml-5 list-decimal space-y-1 text-sm">{d.currentResults.map((p) => <li key={p.id}><Link className="underline" href={`/p/${p.slug}`}>{p.name}</Link></li>)}</ol>}
        {d.aliases.length > 0 && <p className="mt-3 text-xs text-slate-500">Vocabulário para este termo: {d.aliases.map((a) => `${a.term} (${ALIAS_KIND_LABEL[a.kind as AliasKind] ?? a.kind}${a.isActive ? "" : ", desativado"})`).join(" · ")}</p>}
      </Section>
      <Section title="Onde clicaram" description="Cliques nesta busca ou na busca seguinte, depois de reformular.">
        {d.clicked.length === 0 ? <p className="text-sm text-slate-500">Nenhum clique.</p>
          : <MiniBars rows={d.clicked.map((c) => ({ label: c.name, value: c.sessions, extra: "sessões" }))} />}
      </Section>
      <Section title="Reformularam para" description="Consultas seguintes na mesma sessão (só com 2+ sessões).">
        {d.reformulatedTo.length === 0 ? <p className="text-sm text-slate-500">—</p>
          : <ul className="space-y-1 text-sm">{d.reformulatedTo.map((x) => <li key={x.q}><TermLink q={x.q} periodo={f.periodo} /> — {x.sessions} sessões</li>)}</ul>}
        {d.reformulatedFrom.length > 0 && <><p className="mt-3 text-xs font-medium text-slate-500">Chegaram aqui vindo de</p>
          <ul className="space-y-1 text-sm">{d.reformulatedFrom.map((x) => <li key={x.q}><TermLink q={x.q} periodo={f.periodo} /> — {x.sessions} sessões</li>)}</ul></>}
      </Section>
      <Section title="Por dispositivo e por dia">
        <MiniBars rows={d.devices.map((x) => ({ label: DEV[x.device] ?? x.device, value: x.searches, extra: `buscas · ${x.clicked} com clique` }))} />
        {d.daily.length > 0 && <div className="mt-4"><DataTable caption="Buscas por dia"><THead><TH>Dia</TH><TH>Buscas</TH><TH>Sem resultado</TH></THead>
          <TBody>{d.daily.map((x) => <TR key={x.day}><TD label="Dia">{x.day.split("-").reverse().join("/")}</TD><TD label="Buscas">{x.searches}</TD><TD label="Sem resultado">{x.zero}</TD></TR>)}</TBody></DataTable></div>}
      </Section>
    </div>

    {canWrite && <Section title="Adicionar ao vocabulário da busca" description={candidate ? "Revise a evidência acima. Se for relação e não sinônimo, escolha “termo relacionado”." : "Sem sugestão automática para este termo — adicione só se a evidência justificar."}>
      <div className="mb-3"><ImpactPanel action="search.alias" compact /></div>
      <AliasForm action={addAliasAction} term={q} targets={targets} insightId={candidate?.id} suggestedKind={suggestedKind} back={self} />
    </Section>}
  </div>);
}
