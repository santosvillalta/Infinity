/**
 * BUSCA DE PRODUTOS (24B.2.5) — CAMADA OPERACIONAL. Rápida, determinística, sem IA.
 * consulta → normalização → vocabulário aprovado → candidatos (backend) → ranking explicável → ids na ordem.
 * Liga/desliga por setting `search.engine` ("v2" padrão | "legacy" = busca antiga, rollback imediato sem deploy).
 * Se a v2 falhar, cai na antiga (loga só o tipo do erro, nunca a consulta).
 * "Você quis dizer" SÓ sugere (link); nunca troca o resultado em silêncio — muito menos de um código/modelo.
 */
import { SEARCH } from "@config/search";
import { getSetting } from "@/modules/settings/settings.service";
import { damerau, modelTokens, normalizeQuery, type NormalizedQuery } from "./normalize";
import { rankCandidates, stem, type RankedHit, type VocabMatch } from "./rank";
import { postgresSearchBackend } from "./postgres-backend";
import { legacySearchIds } from "./legacy-search";
import type { SearchBackend } from "./search-backend";

export type SearchOutcome = {
  query: NormalizedQuery;
  /** ids de produto na ordem de relevância (UM por produto — packs não viram resultados separados) */
  ids: string[];
  /** motivos por produto — só para teste/depuração interna; nunca vai para a loja */
  hits: RankedHit[];
  /** quando a consulta era de um código de pack (ex.: SKU antigo do pack de 1000), a oferta correspondente */
  offerByProduct: Record<string, string>;
  didYouMean: string | null;
  relatedCategories: { name: string; slug: string }[];
  engine: "v2" | "legacy" | "legacy_fallback";
  ms: number;
};

let engineCache: { v: string; at: number } | null = null;
async function engineSetting(): Promise<string> {
  if (engineCache && Date.now() - engineCache.at < 30_000) return engineCache.v;
  const v = await getSetting<string>("search.engine", "v2").catch(() => "v2");
  engineCache = { v, at: Date.now() };
  return v;
}
export function resetSearchEngineCacheForTests() { engineCache = null; }

async function runV2(q: NormalizedQuery, backend: SearchBackend) {
  const vocab = await backend.vocabulary(q);
  const cands = await backend.candidates(q, vocab, SEARCH.candidateLimit);
  return { vocab, hits: rankCandidates(q, cands, vocab) };
}

/** "Você quis dizer": código → modelo publicado a 1 edição de distância; texto → palavra do catálogo parecida (só se trouxer resultado). */
async function suggestCorrection(q: NormalizedQuery, backend: SearchBackend): Promise<string | null> {
  if (q.codeLike) {
    const rows = await backend.similarCodes(q.code, 10);
    let best: { token: string; d: number } | null = null;
    for (const r of rows) for (const m of [...modelTokens(r.sku), ...modelTokens(r.name)]) {
      for (const cand of [m, m.slice(0, q.code.length)]) {
        const d = damerau(q.code, cand);
        if (d > 0 && d <= SEARCH.didYouMean.codeMaxDistance && (!best || d < best.d)) best = { token: m, d };
      }
    }
    return best?.token ?? null;
  }
  if (q.tokens.length === 0 || q.tokens.length > 5) return null;
  const fixed: string[] = []; let changed = false;
  for (const t of q.tokens) {
    if (t.length < 4 || /\d/.test(t)) { fixed.push(t); continue; }
    const [w] = await backend.similarWords(t, 1);
    if (w && w.similarity >= SEARCH.didYouMean.textMinSimilarity && stem(w.word) !== stem(t)) { fixed.push(w.word); changed = true; } else fixed.push(t);
  }
  if (!changed) return null;
  const corrected = normalizeQuery(fixed.join(" "));
  const { hits } = await runV2(corrected, backend);
  return hits.length ? corrected.display : null;
}

export async function searchProducts(raw: string, opts: { backend?: SearchBackend; limit?: number } = {}): Promise<SearchOutcome> {
  const t0 = performance.now();
  const q = normalizeQuery(raw, SEARCH.maxQueryLength);
  const backend = opts.backend ?? postgresSearchBackend;
  const limit = opts.limit ?? SEARCH.candidateLimit;
  const empty = { offerByProduct: {}, didYouMean: null, relatedCategories: [] as { name: string; slug: string }[] };
  if (!q.tokens.length && !q.code) return { query: q, ids: [], hits: [], ...empty, engine: "v2", ms: 0 };

  if ((await engineSetting()) === "legacy") {
    const ids = await legacySearchIds(q.display, limit);
    return { query: q, ids, hits: [], ...empty, engine: "legacy", ms: Math.round(performance.now() - t0) };
  }
  try {
    const { vocab, hits } = await runV2(q, backend);
    const top = hits.slice(0, limit);
    const weak = !top.length || top[0].score < SEARCH.weights.nameAllTokens;
    const [didYouMean, relatedCategories] = await Promise.all([
      weak ? suggestCorrection(q, backend) : Promise.resolve(null),
      top.length ? Promise.resolve([]) : backend.relatedCategories(q, vocab as VocabMatch[], 4),
    ]);
    const offerByProduct = Object.fromEntries(top.filter((h) => h.offerId).map((h) => [h.productId, h.offerId!]));
    return { query: q, ids: top.map((h) => h.productId), hits: top, offerByProduct, didYouMean, relatedCategories, engine: "v2", ms: Math.round(performance.now() - t0) };
  } catch (e) {
    console.error("[busca] v2 falhou, usando a busca antiga:", (e as Error)?.name ?? "erro");   // sem a consulta no log
    const ids = await legacySearchIds(q.display, limit);
    return { query: q, ids, hits: [], ...empty, engine: "legacy_fallback", ms: Math.round(performance.now() - t0) };
  }
}

/** A consulta canônica usada nas agregações de analytics (mesma função da busca). */
export const canonicalQuery = (raw: string) => normalizeQuery(raw).normalized;
