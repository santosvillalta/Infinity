/**
 * CENTRO DE ATENÇÃO — Etapa 23D.3A. INSIGHTS (23D.1) → IMPACTO → URGÊNCIA → ESFORÇO → PRIORIDADE.
 * Determinístico, calculado no servidor; a IA não participa (a análise da 23D.2 só é anexada, se existir).
 * Sem costs.read, margem/lucro não entram no cálculo nem nos motivos. Somente leitura.
 */
import { z } from "zod";
import { createHash } from "node:crypto";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { getInsights, insightsInput, INSIGHT_TYPES, type Insight, type Confidence, type Evidence } from "@/modules/insights/engine.service";
import { getStoredInterpretations, type StoredInterpretation } from "@/modules/ai/ai-insights.service";
import { ATTENTION as A, EFFORT_BY_TYPE, FAMILY_BY_ID_PREFIX, ATTENTION_STATES, ACTIVE_STATES, TRACKING, type Level, type AttentionState } from "@config/attention";
import { db } from "@/lib/db";
import { syncDetections, durationOf } from "./tracking.service";
import { brand } from "@config/brand-text";

export type Priority = "alta" | "media" | "baixa";
export const PRIORITY_LABEL: Record<Priority, string> = { alta: "Prioridade alta", media: "Prioridade média", baixa: "Prioridade baixa" };
export const LEVEL_LABEL: Record<Level, string> = { alto: "alto", medio: "médio", baixo: "baixo" };

export type AttentionItem = {
  id: string; title: string; family: string; familyLabel: string;
  priority: Priority; impact: Level; urgency: Level; effort: Level; reasons: string[];
  product?: { id: string; name: string; sku: string }; channel?: string; period: string;
  insights: { id: string; type: Insight["type"]; title: string }[];
  evidence: (Evidence & { from: string })[];
  confidence: Confidence; nextAction: string; href: string;
  ai?: StoredInterpretation;
  /** acompanhamento humano (23D.3B); ausente = ainda não registrado (tratado como "aberto") */
  state: AttentionState;
  tracking?: { version: number; firstDetectedAt: Date; observedDays: number; updatedAt: Date; updatedBy: string | null; newEvidenceAt: Date | null; resolvedAt: Date | null; ignoredAt: Date | null };
  duration: string;
};

export const attentionInput = insightsInput.extend({
  prioridade: z.enum(["alta", "media", "baixa"]).optional().catch(undefined),
  estado: z.enum(["ativos", "todos", ...ATTENTION_STATES]).catch("ativos"),
});

const pts: Record<Level, number> = { alto: 3, medio: 2, baixo: 1 };
const CONF_RANK: Record<Confidence, number> = { alta: 2, media: 1, baixa: 0 };
const PRIO_RANK: Record<Priority, number> = { alta: 0, media: 1, baixa: 2 };
const pctTxt = (r: number) => `${Math.round(r * 100)}%`;

/** Id estável de um item: hash de "família|assunto" (assunto = consulta de busca, produto ou canal). */
export const attentionIdForKey = (key: string) => `atencao:${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
export function attentionIdOf(i: Pick<Insight, "id" | "type" | "subject" | "product" | "channel">) { return attentionIdForKey(`${familyOf(i as Insight).family}|${i.subject ?? i.product?.id ?? i.channel ?? "loja"}`); }

function familyOf(i: Insight) {
  return FAMILY_BY_ID_PREFIX.find((f) => i.id.startsWith(f.prefix)) ?? { prefix: "", family: i.type, label: i.type };
}

/** Impacto a partir de números permitidos a ESTE usuário. */
export function impactOf(insights: Insight[], totalRevenueCents: number, canCost: boolean): { level: Level; reasons: string[] } {
  let score = 0; const reasons: string[] = [];
  const revenue = Math.max(0, ...insights.map((i) => i.metrics?.revenueCents ?? 0));
  const share = totalRevenueCents > 0 ? revenue / totalRevenueCents : 0;
  if (share >= A.revenueShareHigh) { score += 2; reasons.push(`produto responde por ${pctTxt(share)} do faturamento do período`); }
  else if (share >= A.revenueShareMedium) { score += 1; reasons.push(`produto responde por ${pctTxt(share)} do faturamento do período`); }
  const sessions = Math.max(0, ...insights.map((i) => i.metrics?.sessions ?? 0));
  if (sessions >= A.sessionsHigh) { score += 1; reasons.push(`${sessions} sessões envolvidas`); }
  else if (sessions >= A.sessionsMedium) { score += 0.5; reasons.push(`${sessions} sessões envolvidas`); }
  const days = Math.min(Infinity, ...insights.map((i) => i.metrics?.daysOfCover ?? Infinity));
  if (days <= A.stockCriticalDays) { score += 1; reasons.push("risco de perder vendas por falta de estoque"); }
  if (canCost) {
    const pp = Math.max(0, ...insights.map((i) => i.metrics?.marginDiffPp ?? 0));
    if (pp >= A.marginPpRelevant) { score += 1; reasons.push(`margem difere ${Math.round(pp * 100)} p.p. entre canais`); }
  }
  if (!reasons.length) reasons.push("volume envolvido pequeno no período");
  return { level: score >= 3 ? "alto" : score >= 1.5 ? "medio" : "baixo", reasons };
}

/** Urgência pela natureza do problema e pela velocidade da mudança. */
export function urgencyOf(insights: Insight[]): { level: Level; reason: string } {
  let best: { level: Level; reason: string } = { level: "baixo", reason: "situação estável, sem prazo imediato" };
  const up = (l: Level, reason: string) => { if (pts[l] > pts[best.level]) best = { level: l, reason }; };
  for (const i of insights) {
    const m = i.metrics ?? {};
    if (i.type === "risco_estoque" && m.daysOfCover != null) {
      if (m.daysOfCover <= A.stockCriticalDays) up("alto", `estoque acaba em cerca de ${m.daysOfCover} dia(s)`);
      else if (m.daysOfCover <= A.stockSoonDays) up("medio", `estoque para cerca de ${m.daysOfCover} dia(s)`);
    } else if (i.type === "gargalo_checkout") up("alto", "gargalo ativo no checkout, afetando vendas agora");
    else if (i.type === "possivel_frete") up("alto", "clientes sem opção de entrega agora");
    else if (i.type === "queda") up(m.changeRel != null && m.changeRel <= -A.strongChange ? "alto" : "medio", m.changeRel != null ? `queda recente de ${pctTxt(-m.changeRel)}` : "queda recente");
    else if (i.type === "interesse_crescendo") up(m.changeRel != null && m.changeRel >= 1 ? "medio" : "baixo", m.changeRel != null ? `interesse cresceu ${pctTxt(m.changeRel)}` : "interesse crescendo");
    else if (i.type === "interesse_sem_conversao" || i.type === "carrinho_sem_compra") up("medio", "vendas deixando de acontecer no período atual");
    else if (i.type === "anomalia_busca") up("medio", "possível problema recente na busca (a confirmar)");
    else if (i.type === "alias_candidato" || i.type === "busca_sem_resultado") up("baixo", "clientes não encontram pelo termo que usam");
  }
  return best;
}

export function priorityOf(impact: Level, urgency: Level, effort: Level, confidence: Confidence) {
  const effortAdj = effort === "baixo" ? 0.5 : effort === "alto" ? -0.5 : 0;
  const score = pts[impact] + pts[urgency] + effortAdj;
  let p: Priority = score >= A.highAt ? "alta" : score >= A.mediumAt ? "media" : "baixa";
  const capped = confidence === "baixa" && p === "alta";
  if (capped) p = A.lowConfidenceCap;
  return { priority: p, score, capped };
}

/** Itens de atenção do período, agrupados por problema e ordenados por prioridade. */
export async function getAttentionItems(user: SessionUser, raw: unknown) {
  requirePermission(user, "finance.read");
  const f = attentionInput.parse(raw ?? {});
  const canCost = hasPermission(user, "costs.read");
  const r = await getInsights(user, { ...f, severidade: undefined });   // 23D.1 com as permissões DESTE usuário
  let insights = r.insights;
  if (f.tipo) insights = insights.filter((i) => i.type === f.tipo);

  // agrupamento: mesma família + mesmo produto/canal + mesmo período. Famílias diferentes nunca se juntam.
  const groups = new Map<string, Insight[]>();
  for (const i of insights) {
    // identidade ESTÁVEL (23D.3B): família + produto/canal. O período fica fora para o acompanhamento sobreviver ao passar dos dias.
    const key = `${familyOf(i).family}|${i.subject ?? i.product?.id ?? i.channel ?? "loja"}`;   // subject: consulta de busca (24B.2.5)
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  const ai = await getStoredInterpretations(user, insights);

  let items: AttentionItem[] = [...groups.entries()].map(([key, members]) => {
    const fam = familyOf(members[0]);
    const confidence = members.reduce<Confidence>((acc, i) => (CONF_RANK[i.confidence] > CONF_RANK[acc] ? i.confidence : acc), "baixa");
    const impact = impactOf(members, r.totals.revenueCents, canCost);
    const urgency = urgencyOf(members);
    const effort = members.reduce<{ level: Level; why: string }>((acc, i) => (pts[EFFORT_BY_TYPE[i.type].level] > pts[acc.level] ? EFFORT_BY_TYPE[i.type] : acc), EFFORT_BY_TYPE[members[0].type]);
    const p = priorityOf(impact.level, urgency.level, effort.level, confidence);
    const reasons = [`Impacto ${LEVEL_LABEL[impact.level]}: ${impact.reasons.join("; ")}.`, `Urgência ${LEVEL_LABEL[urgency.level]}: ${urgency.reason}.`, `Esforço ${LEVEL_LABEL[effort.level]}: ${effort.why}.`];
    if (members.length > 1) reasons.push(`${members.length} sinais consistentes do mesmo problema foram agrupados.`);
    if (p.capped) reasons.push("Limitada a prioridade média porque a confiança dos dados é baixa.");
    // principal = o de maior severidade/confiança, usado para ação e link
    const primary = [...members].sort((a, b) => (b.severity === "importante" ? 1 : 0) - (a.severity === "importante" ? 1 : 0) || CONF_RANK[b.confidence] - CONF_RANK[a.confidence])[0];
    const onde = primary.product?.name ?? (primary.channel === "site" ? `Site ${brand.name}` : "Loja");
    return {
      id: attentionIdForKey(key), title: members.length > 1 ? `${onde}: ${fam.label.toLowerCase()}` : primary.title,
      family: fam.family, familyLabel: fam.label, priority: p.priority, impact: impact.level, urgency: urgency.level, effort: effort.level, reasons,
      product: primary.product, channel: primary.channel, period: primary.period,
      insights: members.map((i) => ({ id: i.id, type: i.type, title: i.title })),
      evidence: members.flatMap((i) => i.evidence.map((e) => ({ ...e, from: i.title }))),
      confidence, nextAction: primary.suggestedAction, href: primary.href,
      ai: members.map((i) => ai.get(i.id)).find((x) => x?.status === "ready") ?? members.map((i) => ai.get(i.id)).find(Boolean),
      state: "aberto" as AttentionState, duration: "",
      _base: { impact: impact.level, urgency, effort: effort.level, confidence },
    };
  });

  // acompanhamento: só o recorte de observação REGISTRA detecções (janelas diferentes não se misturam); os demais só leem
  const observa = f.periodo === TRACKING.observationPeriod && !f.tipo && f.canal === "all";
  const tracking = observa ? await syncDetections(items) : new Map((await db.attentionItem.findMany({ where: { attentionId: { in: items.map((i) => i.id) } } })).map((t) => [t.attentionId, t]));
  const nomes = new Map((await db.user.findMany({ where: { id: { in: [...tracking.values()].map((t) => t.updatedBy).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  items = items.map((it) => {
    const t = tracking.get(it.id);
    const d = durationOf(t);
    const { _base, ...rest } = it as typeof it & { _base: { impact: Level; urgency: { level: Level; reason: string }; effort: Level; confidence: Confidence } };
    let urg = _base.urgency;
    const extra: string[] = [];
    // duração só vale quando há observações REGISTRADAS e o item está em aberto/acompanhamento
    if (d.known && ACTIVE_STATES.includes((t?.state ?? "aberto") as AttentionState)) {
      if (d.reopened && pts[urg.level] < 2) { urg = { level: "medio", reason: "reapareceu depois de ter sido tratado" }; extra.push("Urgência elevada: o problema reapareceu depois de tratado."); }
      if (d.persistent && pts[urg.level] < 3) { const next: Level = urg.level === "baixo" ? "medio" : "alto"; urg = { level: next, reason: `${urg.reason}; persiste em ${d.observedDays} dias de observação` }; extra.push(`Urgência elevada: persiste em ${d.observedDays} dias de observação.`); }
    }
    const p = priorityOf(_base.impact, urg.level, _base.effort, _base.confidence);
    const reasons = [...it.reasons.map((x) => (x.startsWith("Urgência") ? `Urgência ${LEVEL_LABEL[urg.level]}: ${urg.reason}.` : x)).filter((x) => !x.startsWith("Limitada")), ...extra,
      ...(p.capped ? ["Limitada a prioridade média porque a confiança dos dados é baixa."] : []), `Duração: ${d.text}`];
    return { ...rest, urgency: urg.level, priority: p.priority, reasons, state: (t?.state ?? "aberto") as AttentionState, duration: d.text,
      tracking: t ? { version: t.version, firstDetectedAt: t.firstDetectedAt, observedDays: t.observedDays, updatedAt: t.updatedAt, updatedBy: t.updatedBy ? nomes.get(t.updatedBy) ?? null : null,
        newEvidenceAt: t.newEvidenceAt, resolvedAt: t.resolvedAt, ignoredAt: t.ignoredAt } : undefined };
  });
  const byState = Object.fromEntries(ATTENTION_STATES.map((st) => [st, items.filter((i) => i.state === st).length])) as Record<AttentionState, number>;
  if (f.estado === "ativos") items = items.filter((i) => ACTIVE_STATES.includes(i.state) || (i.state === "ignorado" && !!i.tracking?.newEvidenceAt));
  else if (f.estado !== "todos") items = items.filter((i) => i.state === f.estado);
  if (f.prioridade) items = items.filter((i) => i.priority === f.prioridade);
  items.sort((a, b) => PRIO_RANK[a.priority] - PRIO_RANK[b.priority] || pts[b.impact] - pts[a.impact] || pts[b.urgency] - pts[a.urgency] || CONF_RANK[b.confidence] - CONF_RANK[a.confidence] || a.title.localeCompare(b.title));
  items = items.slice(0, A.maxItems);
  const counts = { total: items.length, alta: items.filter((i) => i.priority === "alta").length, media: items.filter((i) => i.priority === "media").length, baixa: items.filter((i) => i.priority === "baixa").length };
  return { filters: f, range: r.range, items, counts, byState, types: INSIGHT_TYPES };
}

/** Resumo para a Visão Geral: alta prioridade em aberto, em análise, e os N primeiros ativos. */
export async function getAttentionSummary(user: SessionUser, raw: unknown, limit = 3) {
  const r = await getAttentionItems(user, { ...(raw as object ?? {}), estado: "ativos" });
  return { counts: r.counts, altaAtivos: r.items.filter((i) => i.priority === "alta").length, emAnalise: r.byState.em_analise, top: r.items.slice(0, limit), filters: r.filters };
}

/**
 * Observação diária (job): registra as detecções do recorte padrão com um ator de SISTEMA que só lê
 * (finance.read, sem costs.read — margem não entra). Idempotente no mesmo dia.
 */
export async function observeAttention() {
  const sistema: SessionUser = { id: "00000000-0000-0000-0000-000000000000", email: "sistema@local", name: "Sistema", roles: [], permissions: ["finance.read"] };
  const r = await getAttentionItems(sistema, { periodo: TRACKING.observationPeriod, estado: "todos" });
  return { observed: r.items.length };
}
