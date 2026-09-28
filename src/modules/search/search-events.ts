/**
 * EVENTOS DE BUSCA (24B.2.5) — chamados pela coleta de analytics (collect.ts) já com contexto validado
 * (analytics ligado, sem opt-out, rate limit por sessão+IP, bot marcado). Sem IP, sem PII (consulta saneada no recibo).
 *
 *  search_submitted       — 1 por recibo; dados do RECIBO. Mesma consulta de novo na mesma sessão em 10 min = refresh/voltar → ignorada.
 *  search_zero_result     — derivado do recibo (resultados = 0).
 *  search_reformulated    — derivado: outra consulta na MESMA sessão até 5 min depois da anterior (de → para).
 *  search_result_clicked  — só produto que ESTAVA no recibo; posição validada.
 *  search_suggestion_clicked — sugestão do autocomplete: produto publicado ou categoria ativa (o texto digitado não é gravado).
 */
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { SEARCH } from "@config/search";
import { claimSubmission, readReceipt } from "./search-receipts";

const REFRESH_MS = 10 * 60_000;

export type SearchEventInput = { type: "search_submitted" | "search_result_clicked" | "search_suggestion_clicked"; eventId: string; searchId?: string; productId?: string; rank?: number;
  suggestionKind?: "product" | "category" | "term"; categorySlug?: string };
type Base = { origin: string; sessionId: string; channel: string; device: string; source: string; isBot: boolean; occurredAt: Date };

export async function ingestSearchEvent(base: Base, e: SearchEventInput): Promise<"accepted" | "invalid" | "duplicate"> {
  if (e.type === "search_submitted") {
    const r = e.searchId ? claimSubmission(e.searchId) : null;
    if (!r) return "invalid";
    const recente = await db.analyticsEvent.findFirst({ where: { type: "search_submitted", sessionId: base.sessionId, occurredAt: { gte: new Date(Date.now() - REFRESH_MS) }, meta: { path: ["q"], equals: r.query } }, select: { id: true } });
    if (recente || r.page > 1) return "duplicate";                                   // refresh / voltar / página 2 não é nova busca
    const meta = { sc: r.id, q: r.query, n: r.results, eng: r.engine, v: SEARCH.engineVersion, ms: r.ms, ...(r.redacted ? { red: 1 } : {}), ...(r.didYouMean ? { dym: 1 } : {}), ...(r.problemLike ? { prob: 1 } : {}) };
    const prev = await db.analyticsEvent.findFirst({ where: { type: "search_submitted", sessionId: base.sessionId, occurredAt: { gte: new Date(Date.now() - SEARCH.attribution.reformulationWindowMs) } },
      orderBy: { occurredAt: "desc" }, select: { meta: true } });
    const rows = [{ ...base, eventId: `search:${r.id}`, type: "search_submitted", meta }];
    // derivados: gerados AQUI no servidor a partir do recibo → origin "server"
    if (r.results === 0) rows.push({ ...base, origin: "server", eventId: `search_zero:${r.id}`, type: "search_zero_result", meta: { sc: r.id, q: r.query } as never });
    const pm = prev?.meta as { q?: string; n?: number; sc?: string } | null;
    if (pm?.q && pm.q !== r.query) rows.push({ ...base, origin: "server", eventId: `search_ref:${r.id}`, type: "search_reformulated", meta: { sc: r.id, from: pm.q, to: r.query, fromSc: pm.sc ?? null, fromZero: pm.n === 0 ? 1 : 0, toResults: r.results } as never });
    const res = await db.analyticsEvent.createMany({ data: rows, skipDuplicates: true });
    return res.count ? "accepted" : "duplicate";
  }
  if (e.type === "search_result_clicked") {
    const r = readReceipt(e.searchId);
    if (!r || !e.productId || !r.productIds.includes(e.productId)) return "invalid";   // clique só em produto que estava na tela
    const rank = r.productIds.indexOf(e.productId) + 1;
    const res = await db.analyticsEvent.createMany({ skipDuplicates: true, data: [{ ...base, eventId: e.eventId, type: e.type, productId: e.productId, meta: { sc: r.id, q: r.query, rank } }] });
    return res.count ? "accepted" : "duplicate";
  }
  // sugestão do autocomplete
  if (e.suggestionKind === "product" && e.productId) {
    const ok = await db.product.findFirst({ where: { id: e.productId, status: "active", deletedAt: null }, select: { id: true } });
    if (!ok) return "invalid";
    await db.analyticsEvent.createMany({ skipDuplicates: true, data: [{ ...base, eventId: e.eventId, type: e.type, productId: e.productId, meta: { kind: "product" } }] });
    return "accepted";
  }
  if (e.suggestionKind === "category" && e.categorySlug) {
    const ok = await db.category.findFirst({ where: { slug: e.categorySlug, isActive: true, deletedAt: null }, select: { id: true } });
    if (!ok) return "invalid";
    await db.analyticsEvent.createMany({ skipDuplicates: true, data: [{ ...base, eventId: e.eventId, type: e.type, meta: { kind: "category", slug: e.categorySlug } }] });
    return "accepted";
  }
  if (e.suggestionKind === "term") {
    await db.analyticsEvent.createMany({ skipDuplicates: true, data: [{ ...base, eventId: e.eventId || randomUUID(), type: e.type, meta: { kind: "term" } }] });
    return "accepted";
  }
  return "invalid";
}
