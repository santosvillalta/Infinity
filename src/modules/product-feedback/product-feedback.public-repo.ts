/**
 * Leitura PÚBLICA das perguntas (loja). Só com o interruptor ligado, só de produto publicado, só `published`. Devolve APENAS
 * pergunta, resposta e data — nunca quem perguntou, quem respondeu, número, motivo ou ids (desenho §3.2; teste fixa as chaves).
 */
import { db } from "@/lib/db";
import { publicWhere } from "@/modules/products/products.public-repo";
import { productQuestions as cfg } from "@config/product-feedback";
import { productQuestionsEnabled } from "./questions.service";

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
