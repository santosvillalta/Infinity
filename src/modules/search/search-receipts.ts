/**
 * RECIBOS DE BUSCA (24B.2.5) — anti-poisoning. Ao renderizar /buscar, o SERVIDOR registra o que mostrou (consulta
 * saneada, quantos resultados, quais produtos) e entrega ao navegador só um id aleatório. O evento "busca feita" e o
 * "clique no resultado" só são aceitos com um recibo válido, e os DADOS gravados vêm do recibo — não do navegador.
 * Assim um script não inventa consultas, contagens nem cliques em produtos que não estavam na tela.
 * Em memória, por processo (como os rate limits): com várias instâncias, trocar por Redis/Postgres com o mesmo contrato.
 */
import { randomUUID } from "node:crypto";
import { SEARCH } from "@config/search";

export type SearchReceipt = {
  id: string; query: string; redacted: boolean; results: number; productIds: string[];
  engine: string; ms: number; page: number; didYouMean: boolean; problemLike: boolean;
  createdAt: number; submitted: boolean;
};

const store = new Map<string, SearchReceipt>();

function sweep(now: number) {
  for (const [k, r] of store) { if (now - r.createdAt > SEARCH.receipts.ttlMs) store.delete(k); else break; }   // Map preserva a ordem de inserção
  while (store.size >= SEARCH.receipts.max) store.delete(store.keys().next().value!);
}

export function issueSearchReceipt(r: Omit<SearchReceipt, "id" | "createdAt" | "submitted">): string {
  const now = Date.now(); sweep(now);
  const id = randomUUID();
  store.set(id, { ...r, productIds: r.productIds.slice(0, 60), id, createdAt: now, submitted: false });
  return id;
}

/** Recibo válido (não expirado) ou null. */
export function readReceipt(id: string | undefined | null): SearchReceipt | null {
  if (!id) return null;
  const r = store.get(id);
  if (!r || Date.now() - r.createdAt > SEARCH.receipts.ttlMs) return null;
  return r;
}

/** "Busca feita" vale UMA vez por recibo (re-render/refresh do mesmo recibo não duplica). */
export function claimSubmission(id: string): SearchReceipt | null {
  const r = readReceipt(id);
  if (!r || r.submitted) return null;
  r.submitted = true;
  return r;
}

export function resetReceiptsForTests() { store.clear(); }
