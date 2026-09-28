/**
 * SEARCH INSIGHTS (24B.2.5) — CAMADA B, determinística (sem IA). eventos → agregação → detector → evidência estruturada.
 * Entram no MESMO motor de insights (23D.1): Centro de Atenção, estados, deduplicação e interpretação por IA reaproveitados.
 *
 * Anti-poisoning / honestidade:
 *  - conta SESSÕES distintas e DIAS distintos, nunca eventos; bots fora; sessão que busca demais no período é suspeita e sai;
 *  - consulta com dado pessoal redigido ("[email]"…) não vira insight de termo;
 *  - candidato a alias exige reformulação SEGUIDA de clique no mesmo destino — e é só SUGESTÃO (nunca aprovado sozinho);
 *  - termo que já é nome de OUTRA categoria vira hipótese de relação/confusão, não sinônimo;
 *  - abaixo do volume mínimo → "dados insuficientes", nunca insight; anomalia compara com linha de base de semanas cheias
 *    e exige o outro segmento estável; "possível problema", nunca "bug confirmado"; sem metadado de deploy, não se atribui causa.
 */
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { SEARCH, SEARCH_INSIGHTS as T } from "@config/search";
import type { Range } from "@/modules/insights/insights.service";
import type { Confidence, Evidence, Insight, Insufficient, Severity } from "@/modules/insights/engine.service";
import { searchText } from "./normalize";
import { stem } from "./rank";
import { searchProducts } from "./search.service";

const DAY = 86_400_000;
export const queryHash = (q: string) => createHash("sha256").update(q).digest("hex").slice(0, 12);
const pct = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(1).replace(".", ",")}%`);
const fmtDay = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
export const termHref = (q: string, periodo?: string) => `/admin/busca/termo?q=${encodeURIComponent(q)}${periodo && periodo !== "30d" ? `&periodo=${periodo}` : ""}`;

/** Confiança a partir dos DADOS: amostra (0–2) + duração (0–1) + tamanho do efeito (0–1) + concordância de sinais (0–1). */
export function searchConfidence(i: { sessions: number; days: number; strongEffect: boolean; agreeing: boolean }): { level: Confidence; reason: string } {
  const amostra = i.sessions >= 50 ? 2 : i.sessions >= 20 ? 1 : 0;
  const pts = amostra + (i.days >= 7 ? 1 : 0) + (i.strongEffect ? 1 : 0) + (i.agreeing ? 1 : 0);
  const reason = [`${i.sessions} sessão(ões) distintas${amostra === 2 ? " (amostra grande)" : amostra === 1 ? " (amostra moderada)" : " (amostra pequena)"}`,
    `${i.days} dia(s) com ocorrência`, i.strongEffect ? "efeito bem acima do limite" : "efeito perto do limite", i.agreeing ? "sinais concordam" : "sinais não se confirmam entre si"].join("; ");
  return { level: pts >= 4 ? "alta" : pts === 3 ? "media" : "baixa", reason };
}

type QueryRow = { q: string; sessions: number; days: number; zero_sessions: number; result_sessions: number; clicked_sessions: number };
type ChainRow = { f: string; t: string; session_id: string; day: string; clicked: string | null; carted: boolean; purchased: boolean };

/** Base comum: buscas humanas do período, sem sessões suspeitas. */
const baseCte = (from: Date, to: Date) => Prisma.sql`
  s AS (SELECT session_id, occurred_at, device, meta->>'sc' AS sc, meta->>'q' AS q, (meta->>'n')::int AS n, meta->>'v' AS v
          FROM analytics_events WHERE type = 'search_submitted' AND NOT is_bot AND session_id IS NOT NULL AND occurred_at >= ${from} AND occurred_at <= ${to}),
  sus AS (SELECT session_id FROM s GROUP BY session_id HAVING count(*) > ${T.suspiciousSearchesPerSession}),
  ok AS (SELECT * FROM s WHERE session_id NOT IN (SELECT session_id FROM sus)),
  clk AS (SELECT DISTINCT meta->>'sc' AS sc FROM analytics_events WHERE type = 'search_result_clicked' AND NOT is_bot AND occurred_at >= ${from} AND occurred_at <= ${to}::timestamptz + interval '1 hour')`;

export async function queryStats(r: Range, minSessions = 1): Promise<QueryRow[]> {
  const rows = await db.$queryRaw<(QueryRow & { sessions: bigint; days: bigint; zero_sessions: bigint; result_sessions: bigint; clicked_sessions: bigint })[]>`
    WITH ${baseCte(r.from, r.to)}
    SELECT q, count(DISTINCT session_id) AS sessions, count(DISTINCT (occurred_at AT TIME ZONE 'America/Sao_Paulo')::date) AS days,
           count(DISTINCT session_id) FILTER (WHERE n = 0) AS zero_sessions, count(DISTINCT session_id) FILTER (WHERE n > 0) AS result_sessions,
           count(DISTINCT session_id) FILTER (WHERE n > 0 AND sc IN (SELECT sc FROM clk)) AS clicked_sessions
      FROM ok WHERE q IS NOT NULL AND q NOT LIKE '%[%' GROUP BY q HAVING count(DISTINCT session_id) >= ${minSessions}
     ORDER BY sessions DESC LIMIT 300`;
  return rows.map((x) => ({ q: x.q, sessions: Number(x.sessions), days: Number(x.days), zero_sessions: Number(x.zero_sessions), result_sessions: Number(x.result_sessions), clicked_sessions: Number(x.clicked_sessions) }));
}

/** Reformulações do período (de → para) com o primeiro clique da busca "para" e o que aconteceu depois. */
async function chains(r: Range): Promise<ChainRow[]> {
  return db.$queryRaw<ChainRow[]>`
    WITH ${baseCte(r.from, r.to)}
    SELECT rf.meta->>'from' AS f, rf.meta->>'to' AS t, rf.session_id::text, ((rf.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date)::text AS day, c.product_id::text AS clicked,
           COALESCE(EXISTS (SELECT 1 FROM analytics_events a WHERE a.type = 'add_to_cart' AND a.session_id = rf.session_id AND a.product_id = c.product_id
                             AND a.occurred_at BETWEEN c.occurred_at AND c.occurred_at + ${`${SEARCH.attribution.cartAfterClickMs / 60_000} minutes`}::interval), false) AS carted,
           COALESCE(EXISTS (SELECT 1 FROM analytics_events a WHERE a.type = 'purchase_completed' AND a.session_id = rf.session_id AND a.product_id = c.product_id
                             AND a.occurred_at BETWEEN c.occurred_at AND c.occurred_at + ${`${SEARCH.attribution.purchaseAfterClickMs / 3_600_000} hours`}::interval), false) AS purchased
      FROM analytics_events rf
      LEFT JOIN LATERAL (SELECT product_id, occurred_at FROM analytics_events c WHERE c.type = 'search_result_clicked' AND c.meta->>'sc' = rf.meta->>'sc' ORDER BY occurred_at LIMIT 1) c ON true
     WHERE rf.type = 'search_reformulated' AND NOT rf.is_bot AND rf.occurred_at >= ${r.from} AND rf.occurred_at <= ${r.to}
       AND rf.session_id NOT IN (SELECT session_id FROM sus) AND rf.meta->>'from' NOT LIKE '%[%'`;
}

export type SearchEvidence = {
  query: string; sessions: number; days: number; zeroSessions: number; resultSessions: number; clickedSessions: number;
  reformulatedTo?: { q: string; sessions: number }[];
  clickedAfter?: { productId: string; name: string; category: string | null; sessions: number }[];
  target?: { type: "product" | "category"; id: string; name: string; categoryName?: string | null };
  cartSessions?: number; purchaseSessions?: number;
  termIsOtherCategory?: string | null; currentResults?: number; draftMatches?: string[]; emptyCategory?: string | null;
};
export type SearchInsight = Insight & { subject: string; search?: SearchEvidence };

function insight(p: { id: string; type: Insight["type"]; severity: Severity; title: string; description: string; evidence: Evidence[]; conf: { level: Confidence; reason: string };
  action: string; href: string; subject: string; sessions: number; period: string; search?: SearchEvidence }): SearchInsight {
  return { id: p.id, type: p.type, title: p.title, description: p.description, severity: p.severity, channel: "site", period: p.period, evidence: p.evidence,
    confidence: p.conf.level, confidenceReason: p.conf.reason, suggestedAction: p.action, href: p.href, metrics: { sessions: p.sessions }, subject: p.subject, search: p.search };
}

/** Detectores de termo: sem resultado, candidato a alias, oportunidade de catálogo, poucos cliques. */
async function termInsights(r: Range, periodo: string | undefined, out: SearchInsight[], ins: Insufficient[]) {
  const [stats, ch, cats, aliases] = await Promise.all([
    queryStats(r, 1), chains(r),
    db.category.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, name: true, _count: { select: { products: { where: { status: "active", deletedAt: null } } } } } }),
    db.searchAlias.findMany({ where: { isActive: true }, select: { termNormalized: true } }),
  ]);
  const aliasTerms = new Set(aliases.map((a) => a.termNormalized));
  const catByStem = new Map(cats.map((c) => [searchText(c.name).split(" ").map(stem).join(" "), c]));
  const byFrom = new Map<string, ChainRow[]>();
  for (const c of ch) byFrom.set(c.f, [...(byFrom.get(c.f) ?? []), c]);
  const clickedIds = [...new Set(ch.map((c) => c.clicked).filter((x): x is string => !!x))];
  const prods = new Map((await db.product.findMany({ where: { id: { in: clickedIds } }, select: { id: true, name: true, categoryId: true, category: { select: { name: true } } } })).map((p) => [p.id, p]));
  const counts = { zero: 0, alias: 0, opp: 0, ctr: 0 };

  for (const s of stats) {
    const zeroShare = s.sessions ? s.zero_sessions / s.sessions : 0;
    const link = termHref(s.q, periodo);
    const base: Evidence[] = [{ label: "Sessões que buscaram", value: String(s.sessions) }, { label: "Dias com a busca", value: String(s.days) }];
    // ---------- sem resultado (maioria das sessões sem nada)
    if (zeroShare >= 0.5) {
      if (s.zero_sessions < T.zeroMinSessions || s.days < T.zeroMinDays) {
        if (s.zero_sessions >= 3) ins.push({ type: "busca_sem_resultado", subject: `“${s.q}”`, reason: `${s.zero_sessions} sessão(ões) sem resultado em ${s.days} dia(s) — mínimo ${T.zeroMinSessions} sessões em ${T.zeroMinDays} dias.` });
        continue;
      }
      const rf = byFrom.get(s.q) ?? [];
      const clickedSessions = new Map<string, Set<string>>();          // produto → sessões que clicaram depois de reformular
      for (const c of rf) if (c.clicked) clickedSessions.set(c.clicked, (clickedSessions.get(c.clicked) ?? new Set()).add(c.session_id));
      const reformSessions = new Set(rf.map((c) => c.session_id)).size;
      const clickSessionsAll = new Set(rf.filter((c) => c.clicked).map((c) => c.session_id));
      const clickDays = new Set(rf.filter((c) => c.clicked).map((c) => c.day)).size;
      const toQueries = [...rf.reduce((m, c) => m.set(c.t, (m.get(c.t) ?? new Set()).add(c.session_id)), new Map<string, Set<string>>())]
        .map(([q, ss]) => ({ q, sessions: ss.size })).filter((x) => x.sessions >= 2).sort((a, b) => b.sessions - a.sessions).slice(0, 5);
      const clickedAfter = [...clickedSessions].map(([pid, ss]) => { const p = prods.get(pid); return { productId: pid, name: p?.name ?? "produto removido", category: p?.category?.name ?? null, categoryId: p?.categoryId ?? null, sessions: ss.size }; })
        .sort((a, b) => b.sessions - a.sessions);
      const current = await searchProducts(s.q, { limit: 10 });
      const hasAlias = aliasTerms.has(s.q);
      const ev: SearchEvidence = { query: s.q, sessions: s.sessions, days: s.days, zeroSessions: s.zero_sessions, resultSessions: s.result_sessions, clickedSessions: s.clicked_sessions,
        reformulatedTo: toQueries, clickedAfter: clickedAfter.map((x) => ({ productId: x.productId, name: x.name, category: x.category, sessions: x.sessions })), currentResults: current.ids.length };
      const otherCat = catByStem.get(s.q.split(" ").map(stem).join(" "));

      // ---------- candidato a alias: reformularam e clicaram no MESMO destino
      const clickShare = s.zero_sessions ? clickSessionsAll.size / s.zero_sessions : 0;
      if (clickSessionsAll.size >= T.aliasMinSessions && clickDays >= T.aliasMinDays && clickShare >= T.aliasMinClickShare && counts.alias < T.maxPerType) {
        const top = clickedAfter[0];
        const sameCat = clickedAfter.filter((c) => c.categoryId && c.categoryId === top.categoryId).reduce((a, c) => a + c.sessions, 0);
        const total = clickedAfter.reduce((a, c) => a + c.sessions, 0);
        const toCategory = top.sessions / total < 0.8 && sameCat / total >= 0.8 && !!top.categoryId;
        const target = toCategory ? { type: "category" as const, id: top.categoryId!, name: top.category ?? "?" } : { type: "product" as const, id: top.productId, name: top.name, categoryName: top.category };
        // "já resolvido" = a busca de HOJE já leva a todos os destinos relevantes (produto: no top 3; categoria: cada produto
        // clicado com 20%+ dos cliques aparece nos resultados). Resolvido parcialmente continua sugestão.
        const relevant = clickedAfter.filter((c) => c.sessions / total >= 0.2).map((c) => c.productId);
        const solved = target.type === "product" ? current.ids.slice(0, 3).includes(target.id) : relevant.every((pid) => current.ids.includes(pid));
        if (solved || hasAlias) continue;                                 // a busca já leva ao destino hoje: nada a sugerir (e nada a alertar)
        const carted = new Set(rf.filter((c) => c.carted).map((c) => c.session_id)).size;
        const bought = new Set(rf.filter((c) => c.purchased).map((c) => c.session_id)).size;
        const related = otherCat && otherCat.id !== (target.type === "category" ? target.id : prods.get(target.id)?.categoryId) ? otherCat.name : null;
        const conf = searchConfidence({ sessions: clickSessionsAll.size, days: clickDays, strongEffect: clickShare >= T.aliasMinClickShare * 1.5, agreeing: carted > 0 || total === top.sessions || toCategory });
        out.push(insight({ id: `alias_candidato:${queryHash(s.q)}`, type: "alias_candidato", severity: "atencao", subject: s.q, sessions: s.sessions, period: r.label, href: link,
          title: related ? `“${s.q}” leva a ${target.name}, mas é o nome de outra categoria` : `Possível alias: “${s.q}” → ${target.type === "category" ? "categoria " : ""}${target.name}`,
          description: `${s.zero_sessions} sessões buscaram “${s.q}” sem resultado; ${clickSessionsAll.size} reformularam e clicaram em ${target.type === "category" ? `produtos da categoria ${target.name}` : target.name}.`
            + (related ? ` “${s.q}” também é o nome da categoria ${related}: pode ser confusão de nomes ou produtos relacionados, não necessariamente sinônimo.` : ""),
          evidence: [...base, { label: "Sem resultado (sessões)", value: String(s.zero_sessions) }, { label: "Reformularam", value: String(reformSessions) },
            { label: "Clicaram no destino depois", value: `${clickSessionsAll.size} (${pct(clickShare)})` }, { label: "Adicionaram ao carrinho", value: String(carted) }, { label: "Compraram", value: String(bought) }],
          conf, action: related ? "Revise antes: se for só relação, use “termo relacionado” (não iguala) ou melhore o nome/descrição das categorias." : "Revise as evidências e, se fizer sentido, adicione o termo ao vocabulário da busca.",
          search: { ...ev, target, cartSessions: carted, purchaseSessions: bought, termIsOtherCategory: related } }));
        counts.alias++; continue;
      }
      if (hasAlias && current.ids.length > 0) continue;                    // tratado (vocabulário novo já traz resultado)
      // ---------- oportunidade de catálogo: procura recorrente, ninguém achou alternativa
      if (s.zero_sessions >= T.opportunityMinSessions && clickShare < T.aliasMinClickShare && counts.opp < T.maxPerType) {
        const drafts = await db.$queryRaw<{ name: string }[]>`SELECT name FROM products WHERE status <> 'active' AND deleted_at IS NULL AND word_similarity(${s.q}, unaccent(lower(name))) > 0.45 LIMIT 3`;
        const emptyCat = otherCat && otherCat._count.products === 0 ? otherCat.name : null;
        const conf = searchConfidence({ sessions: s.zero_sessions, days: s.days, strongEffect: zeroShare >= 0.9, agreeing: clickShare < 0.1 });
        out.push(insight({ id: `oportunidade_catalogo:${queryHash(s.q)}`, type: "oportunidade_catalogo", severity: "informacao", subject: s.q, sessions: s.sessions, period: r.label, href: link,
          title: `Possível oportunidade: “${s.q}” (${s.zero_sessions} sessões sem resultado)`,
          description: `Buscas recorrentes sem nenhum produto publicado relevante${drafts.length ? `; há produto NÃO publicado com nome parecido (${drafts.map((d) => d.name).join(", ")})` : ""}${emptyCat ? `; a categoria ${emptyCat} existe mas não tem produto publicado` : ""}. Pode ser lacuna de catálogo, produto oculto, problema de publicação ou vocabulário — não indica sozinho que vale comprar.`,
          evidence: [...base, { label: "Sem resultado (sessões)", value: `${s.zero_sessions} (${pct(zeroShare)})` }, { label: "Acharam alternativa", value: `${clickSessionsAll.size} sessão(ões)` },
            ...(drafts.length ? [{ label: "Não publicado parecido", value: drafts.map((d) => d.name).join(" · ").slice(0, 80) }] : [])],
          conf, action: "Confira se há produto oculto/rascunho, categoria vazia ou nome diferente; decisão de compra depende de margem, fornecedor e estoque (fora deste sinal).",
          search: { ...ev, draftMatches: drafts.map((d) => d.name), emptyCategory: emptyCat } }));
        counts.opp++; continue;
      }
      if (counts.zero < T.maxPerType) {
        const conf = searchConfidence({ sessions: s.zero_sessions, days: s.days, strongEffect: zeroShare >= 0.9, agreeing: reformSessions > 0 });
        out.push(insight({ id: `busca_sem_resultado:${queryHash(s.q)}`, type: "busca_sem_resultado", severity: "atencao", subject: s.q, sessions: s.sessions, period: r.label, href: link,
          title: `“${s.q}” não encontra nada (${s.zero_sessions} sessões)`,
          description: `${pct(zeroShare)} das sessões que buscaram “${s.q}” ficaram sem resultado${current.ids.length ? `; hoje a busca já retorna ${current.ids.length} produto(s)` : ""}.`,
          evidence: [...base, { label: "Sem resultado (sessões)", value: `${s.zero_sessions} (${pct(zeroShare)})` }, { label: "Reformularam", value: String(reformSessions) }],
          conf, action: "Veja para onde as pessoas foram depois (drill-down) antes de decidir: vocabulário, cadastro ou nada.", search: ev }));
        counts.zero++;
      }
      continue;
    }
    // ---------- poucos cliques: há resultado, quase ninguém clica
    if (s.result_sessions >= T.lowCtrMinSessions && counts.ctr < T.maxPerType) {
      const ctr = s.clicked_sessions / s.result_sessions;
      if (ctr <= T.lowCtrMax) {
        const conf = searchConfidence({ sessions: s.result_sessions, days: s.days, strongEffect: ctr <= T.lowCtrMax / 2, agreeing: s.days >= 3 });
        out.push(insight({ id: `busca_pouco_clique:${queryHash(s.q)}`, type: "busca_pouco_clique", severity: "informacao", subject: s.q, sessions: s.sessions, period: r.label, href: termHref(s.q, periodo),
          title: `“${s.q}”: resultados com poucos cliques (${pct(ctr)})`,
          description: `${s.result_sessions} sessões viram resultados para “${s.q}” e ${s.clicked_sessions} clicaram. Pode indicar resultado pouco relevante, falta do produto certo ou só pesquisa de preço.`,
          evidence: [...base, { label: "Com resultado (sessões)", value: String(s.result_sessions) }, { label: "Clicaram", value: `${s.clicked_sessions} (${pct(ctr)})` }],
          conf, action: "Abra a busca e compare com o que o cliente procura; ajuste vocabulário ou cadastro se o produto certo não aparece no topo.",
          search: { query: s.q, sessions: s.sessions, days: s.days, zeroSessions: s.zero_sessions, resultSessions: s.result_sessions, clickedSessions: s.clicked_sessions } }));
        counts.ctr++;
      }
    } else if (s.result_sessions >= 5 && s.result_sessions < T.lowCtrMinSessions && s.clicked_sessions === 0) {
      ins.push({ type: "busca_pouco_clique", subject: `“${s.q}”`, reason: `${s.result_sessions} sessão(ões) com resultado e nenhum clique — mínimo ${T.lowCtrMinSessions} para concluir.` });
    }
  }
}

type SegRow = { device: string; recent: boolean; contexts: bigint; res: bigint; clicked: bigint; zero: bigint; versions: string[] };

/** Anomalias: CTR por dispositivo (um cai, o outro fica estável) e pico de "sem resultado". Janela recente × base de semanas cheias. */
async function anomalyInsights(r: Range, out: SearchInsight[], ins: Insufficient[]) {
  const to = r.to; const recentFrom = new Date(to.getTime() - T.recentDays * DAY); const baseFrom = new Date(recentFrom.getTime() - T.baselineDays * DAY);
  const rows = await db.$queryRaw<SegRow[]>`
    WITH ${baseCte(baseFrom, to)}
    SELECT device, occurred_at >= ${recentFrom} AS recent, count(DISTINCT sc) AS contexts, count(DISTINCT sc) FILTER (WHERE n > 0) AS res,
           count(DISTINCT sc) FILTER (WHERE n > 0 AND sc IN (SELECT sc FROM clk)) AS clicked, count(DISTINCT sc) FILTER (WHERE n = 0) AS zero,
           array_agg(DISTINCT v) FILTER (WHERE v IS NOT NULL) AS versions
      FROM ok GROUP BY 1, 2`;
  const seg = (device: string, recent: boolean) => rows.filter((x) => (device === "all" || x.device === device) && x.recent === recent)
    .reduce((a, x) => ({ contexts: a.contexts + Number(x.contexts), res: a.res + Number(x.res), clicked: a.clicked + Number(x.clicked), zero: a.zero + Number(x.zero), versions: [...new Set([...a.versions, ...(x.versions ?? [])])] }),
      { contexts: 0, res: 0, clicked: 0, zero: 0, versions: [] as string[] });
  const periodLabel = `últimos ${T.recentDays} dias × ${T.baselineDays} dias anteriores`;
  const versionNote = (b: string[], c: string[]) => { const nova = c.filter((v) => !b.includes(v)); return nova.length ? `a versão do algoritmo de busca registrada nos eventos mudou (${b.join(", ") || "—"} → ${c.join(", ")})` : null; };

  // ---- CTR por dispositivo
  for (const [dev, other, label] of [["mobile", "desktop", "no celular"], ["desktop", "mobile", "no computador"]] as const) {
    const cur = seg(dev, true), base = seg(dev, false), oCur = seg(other, true), oBase = seg(other, false);
    if (cur.res < T.anomalyMinRecent || base.res < T.anomalyMinBaseline) {
      if (cur.res + base.res >= 10) ins.push({ type: "anomalia_busca", subject: `CTR da busca ${label}`, reason: `${cur.res} buscas com resultado na janela recente e ${base.res} na base — mínimo ${T.anomalyMinRecent}/${T.anomalyMinBaseline}.` });
      continue;
    }
    const ctrCur = cur.clicked / cur.res, ctrBase = base.clicked / base.res;
    const drop = ctrBase > 0 ? (ctrBase - ctrCur) / ctrBase : 0;
    const oStable = oCur.res >= T.anomalyMinRecent && oBase.res >= T.anomalyMinBaseline && oBase.clicked > 0
      && Math.abs(oCur.clicked / oCur.res - oBase.clicked / oBase.res) / (oBase.clicked / oBase.res) <= T.stableBand;
    if (drop < T.ctrDropRel || !oStable) continue;
    const onset = await onsetDay(dev, recentFrom, to, (ctrCur + ctrBase) / 2);
    const vn = versionNote(base.versions, cur.versions);
    const conf = searchConfidence({ sessions: cur.res, days: T.recentDays, strongEffect: drop >= T.ctrDropRel * 1.4, agreeing: oStable });
    out.push(insight({ id: `anomalia_busca:ctr:${dev}`, type: "anomalia_busca", severity: "importante", subject: `ctr:${dev}`, sessions: cur.res, period: periodLabel, href: "/admin/busca#anomalias",
      title: `Possível problema na busca ${label}: cliques nos resultados caíram de ${pct(ctrBase)} para ${pct(ctrCur)}`,
      description: `Nos últimos ${T.recentDays} dias, a taxa de clique ${label} caiu ${Math.round(drop * 100)}% em relação às ${T.baselineDays / 7} semanas anteriores, enquanto no ${other === "desktop" ? "computador" : "celular"} ficou estável.`
        + (onset ? ` A mudança começou aproximadamente em ${fmtDay(onset)}.` : "") + (vn ? ` No período, ${vn} — coincidência de tempo, não prova de causa.` : " Não há registro de versão/alteração que explique a mudança."),
      evidence: [{ label: `CTR ${label}`, value: pct(ctrCur), previous: pct(ctrBase) }, { label: `Buscas com resultado ${label}`, value: String(cur.res), previous: String(base.res) },
        { label: `CTR no ${other === "desktop" ? "computador" : "celular"}`, value: pct(oCur.clicked / oCur.res), previous: pct(oBase.clicked / oBase.res) },
        ...(onset ? [{ label: "Início aproximado", value: fmtDay(onset) }] : [])],
      conf, action: `Teste a busca ${label} (resultado, toque no card, rolagem) e compare com o computador antes de concluir; pode ser problema de interface, de tráfego ou de instrumentação.` }));
  }
  // ---- pico de "sem resultado" (todos os dispositivos)
  const cur = seg("all", true), base = seg("all", false);
  if (cur.contexts >= T.zeroSpikeMinSearches && base.contexts >= T.zeroSpikeMinSearches) {
    const zc = cur.zero / cur.contexts, zb = base.zero / base.contexts;
    if (zc >= zb * T.zeroSpikeFactor && zc - zb >= T.zeroSpikeMinPp) {
      const vn = versionNote(base.versions, cur.versions);
      const conf = searchConfidence({ sessions: cur.contexts, days: T.recentDays, strongEffect: zc >= zb * T.zeroSpikeFactor * 1.5, agreeing: !!vn });
      out.push(insight({ id: "anomalia_busca:zero", type: "anomalia_busca", severity: "importante", subject: "zero", sessions: cur.contexts, period: periodLabel, href: "/admin/busca#anomalias",
        title: `Buscas sem resultado subiram de ${pct(zb)} para ${pct(zc)}`,
        description: `Nos últimos ${T.recentDays} dias, mais buscas terminaram sem nenhum produto.${vn ? ` No período, ${vn}.` : ""} Pode ser produto despublicado, mudança de catálogo, novo público ou falha — verifique antes de concluir.`,
        evidence: [{ label: "Sem resultado", value: pct(zc), previous: pct(zb) }, { label: "Buscas", value: String(cur.contexts), previous: String(base.contexts) }],
        conf, action: "Veja as consultas sem resultado da semana e confira publicações recentes." }));
    }
  } else if (cur.contexts > 0) ins.push({ type: "anomalia_busca", subject: "Sem resultado (site)", reason: `${cur.contexts} busca(s) na semana e ${base.contexts} na base — mínimo ${T.zeroSpikeMinSearches} em cada.` });
}

/** Primeiro dia do trecho final em que a CTR diária do dispositivo ficou abaixo do ponto médio. */
async function onsetDay(device: string, from: Date, to: Date, mid: number): Promise<Date | null> {
  const days = await db.$queryRaw<{ day: Date; res: bigint; clicked: bigint }[]>`
    WITH ${baseCte(new Date(from.getTime() - 7 * DAY), to)}
    SELECT date_trunc('day', occurred_at AT TIME ZONE 'America/Sao_Paulo') AS day, count(DISTINCT sc) FILTER (WHERE n > 0) AS res,
           count(DISTINCT sc) FILTER (WHERE n > 0 AND sc IN (SELECT sc FROM clk)) AS clicked
      FROM ok WHERE device = ${device} GROUP BY 1 ORDER BY 1`;
  let start: Date | null = null;
  for (const d of days) { const res = Number(d.res); if (!res) continue; if (Number(d.clicked) / res < mid) start ??= d.day; else start = null; }
  return start;
}

/** Todos os search insights do período (lista + "dados insuficientes"). Nunca lança para a loja: é só painel. */
export async function computeSearchInsights(r: Range, periodo?: string): Promise<{ insights: SearchInsight[]; insufficient: Insufficient[] }> {
  const out: SearchInsight[] = []; const ins: Insufficient[] = [];
  await termInsights(r, periodo, out, ins);
  await anomalyInsights(r, out, ins);
  return { insights: out, insufficient: ins.slice(0, 20) };
}
