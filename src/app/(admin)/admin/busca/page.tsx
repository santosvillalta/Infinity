import { requireCurrentUser } from "@/lib/auth";
import { plural } from "@/lib/pt-format";
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { hasPermission } from "@/modules/auth/rbac";
import { getInsights, insightsInput, type Insight, type InsightType } from "@/modules/insights/engine.service";
import { resolveRange } from "@/modules/insights/insights.service";
import { attentionIdOf } from "@/modules/attention/attention.service";
import { searchFunnel, topQueries, aliasImpact } from "@/modules/search/search-analytics.service";
import { listSearchAliases, ALIAS_KIND_LABEL } from "@/modules/search/search-aliases.service";
import { SEARCH_INSIGHTS } from "@config/search";
import type { AttentionState } from "@config/attention";
import { PageHeader, Section, Card, Feedback, FilterTabs, DataTable, THead, TH, TBody, TR, TD, Button } from "@/components/admin/ui";
import { PeriodFilter } from "@/components/admin/insights-ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { InsightCard } from "@/components/admin/insight-card";
import { PageFeedback } from "@/components/admin/page-feedback";
import { AliasForm, SearchKpis, StateBadge, TermLink } from "@/components/admin/search-intel";
import { addAliasAction, deactivateAliasAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Busca inteligente" };

const GROUPS: { type: InsightType; title: string; description: string; id?: string }[] = [
  { type: "anomalia_busca", id: "anomalias", title: "Precisa de atenção", description: "Mudanças fortes em relação às semanas anteriores. São possíveis problemas — confirme testando antes de concluir." },
  { type: "alias_candidato", title: "Possíveis termos para a busca", description: "Pessoas buscam um termo, não acham nada, reformulam e clicam no mesmo destino. Nada é adicionado sem você revisar." },
  { type: "busca_sem_resultado", title: "Buscas sem resultado", description: "Termos recorrentes que terminam em página vazia." },
  { type: "oportunidade_catalogo", title: "Possíveis oportunidades", description: "Procura recorrente sem alternativa encontrada. Não é recomendação de compra." },
  { type: "busca_pouco_clique", title: "Resultados com poucos cliques", description: "Há resultado, mas quase ninguém clica." },
];
const DEVICES = [{ v: "all", l: "Todos" }, { v: "mobile", l: "Celular" }, { v: "desktop", l: "Computador" }, { v: "tablet", l: "Tablet" }];

export default async function SearchIntelligencePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser();
  const sp = await searchParams;
  let f = insightsInput.parse({ periodo: sp.periodo, de: sp.de, ate: sp.ate }); let erro: string | null = null;
  try { resolveRange(f); } catch (e) { if (!(e instanceof ValidationError)) throw e; erro = e.message; f = insightsInput.parse({}); }
  const r = resolveRange(f);
  const device = DEVICES.some((d) => d.v === sp.dispositivo) ? sp.dispositivo! : "all";
  const canWrite = hasPermission(user, "products.write");
  const [ins, funnel, top, aliases, categories, products] = await Promise.all([
    getInsights(user, { periodo: f.periodo, de: f.de, ate: f.ate }), searchFunnel(user, r, { device }), topQueries(user, r),
    listSearchAliases(user, { includeInactive: sp.inativos === "1" }),
    canWrite ? db.category.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    canWrite ? db.product.findMany({ where: { status: "active", deletedAt: null }, select: { id: true, name: true, sku: true }, orderBy: { name: "asc" }, take: 300 }) : [],
  ]);
  const types = new Set(GROUPS.map((g) => g.type));
  const search = ins.insights.filter((i) => types.has(i.type));
  const tracked = new Map((await db.attentionItem.findMany({ where: { attentionId: { in: search.map(attentionIdOf) } }, select: { attentionId: true, state: true } })).map((t) => [t.attentionId, t.state as AttentionState]));
  const impacts = new Map(await Promise.all(aliases.filter((a) => a.isActive).slice(0, 20).map(async (a) => [a.id, await aliasImpact(user, { termNormalized: a.termNormalized, createdAt: a.createdAt })] as const)));
  const periodoQs = f.periodo !== "30d" ? `&periodo=${f.periodo}` : "";
  const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);

  return (<div>
    <PageHeader title="Busca inteligente" description={`${r.label}. O que as pessoas procuram na loja, onde não encontram e o que dá para melhorar — com evidência. Nada muda sozinho.`} />
    {erro && <Feedback kind="error">{erro}</Feedback>}
    <PageFeedback sp={sp} />
    <PeriodFilter base="/admin/busca" f={f} />
    <div className="mb-3"><FilterTabs current={device} items={DEVICES.map((d) => ({ label: d.l, value: d.v, href: `/admin/busca?dispositivo=${d.v}${periodoQs}` }))} /></div>
    <SearchKpis f={funnel} />
    <p className="mb-6 text-xs text-slate-500">Robôs e {plural(funnel.suspiciousSessions, "sessão", "sessões")} com volume suspeito (mais de {SEARCH_INSIGHTS.suspiciousSearchesPerSession} buscas no período) ficam fora de todos os números.</p>

    {GROUPS.map((g) => { const list = search.filter((i) => i.type === g.type);
      return (<Section key={g.type} title={g.title} description={g.description}>
        <div id={g.id} className="scroll-mt-20" />
        {list.length === 0 ? <p className="text-sm text-slate-500">Nada com evidência suficiente neste período.</p>
          : <div className="grid gap-3 lg:grid-cols-2">{list.map((i: Insight) => (<InsightCard key={i.id} i={i}>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span className="text-slate-500">Acompanhamento:</span><StateBadge state={tracked.get(attentionIdOf(i)) ?? null} /></div>
          </InsightCard>))}</div>}
      </Section>); })}

    {ins.insufficient.filter((x) => types.has(x.type)).length > 0 && <Section title="Dados insuficientes para conclusão" description="Avaliado, mas sem volume para afirmar nada — nenhum destes vira destaque.">
      <ul className="space-y-1 text-sm">{ins.insufficient.filter((x) => types.has(x.type)).map((x, k) => <li key={k}><span className="text-slate-500">{x.subject}:</span> {x.reason}</li>)}</ul>
    </Section>}

    <Section title="Termos mais buscados" description="Só termos com 3 ou mais sessões distintas (consulta rara de uma pessoa não aparece aqui).">
      {top.length === 0 ? <p className="text-sm text-slate-500">Sem buscas suficientes no período.</p> : <DataTable caption="Termos mais buscados">
        <THead><TH>Termo</TH><TH>Sessões</TH><TH>Sem resultado</TH><TH>Clicaram (com resultado)</TH></THead>
        <TBody>{top.map((t) => (<TR key={t.q}><TD label="Termo"><TermLink q={t.q} periodo={f.periodo} /></TD><TD label="Sessões">{t.sessions}</TD>
          <TD label="Sem resultado">{t.zero_sessions}</TD><TD label="Clicaram">{t.result_sessions ? `${t.clicked_sessions} de ${t.result_sessions}` : "—"}</TD></TR>))}</TBody>
      </DataTable>}
    </Section>

    <Section title="Vocabulário da busca" description="Termos aprovados que a busca entende. Efeito = mesma busca 14 dias antes × depois (associação, não causa).">
      {aliases.length === 0 ? <p className="text-sm text-slate-500">Nenhum termo cadastrado.</p> : <DataTable caption="Vocabulário da busca">
        <THead><TH>Termo</TH><TH>Tipo</TH><TH>Destino</TH><TH>Origem</TH><TH>Efeito (sem resultado / cliques)</TH><TH> </TH></THead>
        <TBody>{aliases.map((a) => { const im = impacts.get(a.id);
          return (<TR key={a.id}><TD label="Termo"><span className={a.isActive ? "" : "text-slate-400 line-through"}>{a.term}</span></TD><TD label="Tipo">{ALIAS_KIND_LABEL[a.kind]}</TD>
            <TD label="Destino">{a.target}</TD><TD label="Origem">{a.source === "insight" ? "sugestão aprovada" : a.source === "test_fixture" ? "teste" : "manual"}{a.createdBy ? ` · ${a.createdBy}` : ""}</TD>
            <TD label="Efeito">{!im ? "—" : !im.enough ? "poucas buscas para comparar" : `${pct(im.before.rates.zero)} → ${pct(im.after.rates.zero)} / ${pct(im.before.rates.ctr)} → ${pct(im.after.rates.ctr)}`}</TD>
            <TD label="">{a.isActive && canWrite && <form action={deactivateAliasAction}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="back" value="/admin/busca" />
              <Button type="submit" variant="secondary" size="sm">Desativar</Button></form>}</TD></TR>); })}</TBody>
      </DataTable>}
      <p className="mt-2 text-xs"><a className="ui-link" href={sp.inativos === "1" ? "/admin/busca" : "/admin/busca?inativos=1"}>{sp.inativos === "1" ? "Ocultar desativados" : "Mostrar desativados (histórico)"}</a></p>
      {canWrite && <Card className="mt-4 p-4"><h3 className="mb-3 text-sm font-semibold">Adicionar termo manualmente</h3>
        <div className="mb-3"><ImpactPanel action="search.alias" compact /></div>
        <AliasForm action={addAliasAction} term="" back="/admin/busca"
          targets={[...categories.map((c) => ({ value: `category:${c.id}`, label: `Categoria: ${c.name}` })), ...products.map((p) => ({ value: `product:${p.id}`, label: `Produto: ${p.name} (${p.sku})` }))]} /></Card>}
    </Section>
    <Card className="mt-6 p-3 text-xs text-slate-500">Critérios: sessões DISTINTAS e dias distintos (mínimo {SEARCH_INSIGHTS.zeroMinSessions} sessões em {SEARCH_INSIGHTS.zeroMinDays} dias para “sem resultado”; {SEARCH_INSIGHTS.aliasMinSessions} sessões que reformularam e clicaram para “possível termo”). Anomalias comparam os últimos {SEARCH_INSIGHTS.recentDays} dias com as {SEARCH_INSIGHTS.baselineDays / 7} semanas anteriores. Correlação não é sinônimo; associação não é causa.</Card>
  </div>);
}
