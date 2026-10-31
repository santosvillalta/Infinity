/**
 * Leitura PÚBLICA das perguntas (loja). Só com o interruptor ligado, só de produto publicado, só `published`. Devolve APENAS
 * pergunta, resposta e data — nunca quem perguntou, quem respondeu, número, motivo ou ids (desenho §3.2; teste fixa as chaves).
 */
import { db } from "@/lib/db";
import { publicWhere } from "@/modules/products/products.public-repo";
import { productQuestions as cfg, productReviews as rcfg, hideReasonPublic } from "@config/product-feedback";
import { REMOVED_TEXT } from "@/lib/anonymized-email";
import { productQuestionsEnabled, productReviewsEnabled } from "./flags";

export type PublicQuestion = { question: string; answer: string | null; answeredAt: Date | null };

export async function publicQuestions(slug: string, o: { all?: boolean; page?: number } = {}): Promise<{ items: PublicQuestion[]; total: number; enabled: boolean }> {
  if (!(await productQuestionsEnabled())) return { items: [], total: 0, enabled: false };
  const where = { status: "published", product: { slug, ...publicWhere } };
  const take = o.all ? cfg.pageSize : cfg.showFirst;
  const page = Math.max(1, Math.min(500, o.page ?? 1));
  const [total, rows] = await Promise.all([
    db.productQuestion.count({ where }),
    db.productQuestion.findMany({ where, orderBy: [{ publishedAt: "desc" }, { number: "desc" }], skip: o.all ? (page - 1) * take : 0, take,
      select: { body: true, answerBody: true, answeredAt: true } }),
  ]);
  return { items: rows.map((r) => ({ question: r.body, answer: r.answerBody, answeredAt: r.answeredAt })), total, enabled: true };
}

// ================================================================================================ AVALIAÇÕES (PR 3)
export type ReviewSummary = { enabled: boolean; count: number; average: number | null; distribution: Record<1 | 2 | 3 | 4 | 5, number> };
const EMPTY = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;

/**
 * Resumo (média com 1 casa, total e barras) — a MESMA conta para a página e para os dados do Google (§7). Conta TODAS as notas
 * publicadas, inclusive as de texto oculto (a nota sempre vale — decisão C).
 */
export async function reviewSummary(slug: string): Promise<ReviewSummary> {
  if (!(await productReviewsEnabled())) return { enabled: false, count: 0, average: null, distribution: { ...EMPTY } };
  const rows = await db.productReview.groupBy({ by: ["rating"], where: { status: "published", product: { slug, ...publicWhere } }, _count: { _all: true } });
  const distribution = { ...EMPTY };
  for (const r of rows) distribution[r.rating as 1 | 2 | 3 | 4 | 5] = r._count._all;
  const count = rows.reduce((n, r) => n + r._count._all, 0);
  const sum = rows.reduce((n, r) => n + r.rating * r._count._all, 0);
  return { enabled: true, count, average: count ? Math.round((sum / count) * 10) / 10 : null, distribution };
}

export type PublicReview = { rating: number; body: string | null; hiddenReason: string | null; displayName: string; createdAt: Date; edited: boolean; reply: string | null; replyAt: Date | null };

/**
 * Avaliações para a loja: só publicadas, de produto publicado, com o interruptor ligado. Texto oculto → `body: null` + o motivo curto.
 * Nunca e-mail, id, pedido ou quem ocultou/respondeu. Filtro por nota opcional (as notas baixas são fáceis de achar).
 */
export async function publicReviews(slug: string, o: { stars?: number; all?: boolean; page?: number } = {}): Promise<{ items: PublicReview[]; total: number; enabled: boolean }> {
  if (!(await productReviewsEnabled())) return { items: [], total: 0, enabled: false };
  const stars = o.stars && Number.isInteger(o.stars) && o.stars >= 1 && o.stars <= 5 ? o.stars : undefined;
  const where = { status: "published", product: { slug, ...publicWhere }, ...(stars ? { rating: stars } : {}) };
  const take = o.all ? rcfg.pageSize : rcfg.showFirst;
  const page = Math.max(1, Math.min(500, o.page ?? 1));
  const [total, rows] = await Promise.all([
    db.productReview.count({ where }),
    db.productReview.findMany({ where, orderBy: [{ createdAt: "desc" }, { number: "desc" }], skip: o.all ? (page - 1) * take : 0, take,
      select: { rating: true, body: true, textHiddenReason: true, displayName: true, createdAt: true, editedAt: true, replyBody: true, replyAt: true } }),
  ]);
  return { total, enabled: true, items: rows.map((r) => ({ rating: r.rating, body: r.textHiddenReason || r.body === REMOVED_TEXT ? null : r.body, hiddenReason: r.body && r.body !== REMOVED_TEXT ? hideReasonPublic(r.textHiddenReason) : null,   // M-2 r180: sem texto, sem motivo
    displayName: r.displayName, createdAt: r.createdAt, edited: !!(r.editedAt && r.replyAt && r.editedAt > r.replyAt), reply: r.replyBody, replyAt: r.replyAt })) };
}
