/**
 * Endereços antigos (slug) de produto e categoria (Revisor Geral RG-9 / R-184). Trocar o endereço de um produto publicado quebrava todo link
 * antigo (Google, WhatsApp, Mercado Livre, convite de avaliação): 404. Agora o endereço antigo fica guardado (`slug_redirects`) e a loja
 * redireciona (permanente) para o ATUAL — sempre direto, sem corrente: a linha guarda quem é a entidade, não o próximo endereço.
 *
 * Regras:
 *  - `recordSlugChange` roda na MESMA transação da troca (`updateProductTx`, usada pelo painel; `updateCategory`): guarda o antigo e apaga a linha
 *    cujo antigo é o novo (voltar a um endereço antigo, ou um item novo assumir um endereço que era antigo de outro). A troca de slug NUNCA depende
 *    do histórico: slug legado fora do padrão (maiúscula, sublinhado — dado anterior à validação) é normalizado para minúsculas ou, se ainda assim
 *    não servir, simplesmente não é guardado (a tabela só aceita `^[a-z0-9-]+$`).
 *  - `resolveSlugRedirect` só responde para entidade NA LOJA, pela MESMA regra de publicação da loja (`publicWhere` / `publicCategoryWhere`): o
 *    redirecionamento não revela nada que o endereço atual não revele. Maiúsculas viram minúsculas (o slug é sempre minúsculo).
 *  - Só leitura nas páginas; nenhuma regra de preço, estoque ou pedido.
 */
import { db } from "@/lib/db";
import { publicWhere } from "@/modules/products/products.public-repo";
import { publicCategoryWhere } from "./public-where";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
export type SlugKind = "product" | "category";

/** Formato aceito pela tabela (CHECK do banco): o mesmo que o zod exige ao gravar slug de produto/categoria. */
const HISTORY_FORMAT = /^[a-z0-9-]+$/;
/** O slug antigo como o histórico aceita: minúsculas; null se ainda assim não servir (nesse caso a troca segue sem guardar histórico). */
export function historySlug(slug: string): string | null {
  const s = slug.trim().toLowerCase();
  return s && s.length <= 120 && HISTORY_FORMAT.test(s) ? s : null;
}

/** A query da URL para o redirecionamento, com parâmetro repetido preservado (`?marca=a&marca=b`). */
export function queryString(sp: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v]) q.append(k, x);
  return q.toString();
}

/** Guarda `oldSlug` como endereço antigo de `entityId` (se o slug mudou) e libera `newSlug` de qualquer redirecionamento do mesmo tipo. */
export async function recordSlugChange(tx: Tx, kind: SlugKind, entityId: string, oldSlug: string | null | undefined, newSlug: string | null | undefined) {
  if (!oldSlug || !newSlug || oldSlug === newSlug) return;
  const old = historySlug(oldSlug);
  const fresh = historySlug(newSlug) ?? newSlug;
  if (kind === "product") {
    await tx.slugRedirect.deleteMany({ where: { productId: { not: null }, oldSlug: fresh } });            // o novo endereço é "atual", não "antigo"
    if (!old) return;                                                                                       // legado fora do padrão: a troca segue, sem histórico
    const existing = await tx.slugRedirect.findFirst({ where: { productId: { not: null }, oldSlug: old } });
    if (!existing) await tx.slugRedirect.create({ data: { oldSlug: old, productId: entityId } });
    else if (existing.productId !== entityId) await tx.slugRedirect.update({ where: { id: existing.id }, data: { productId: entityId } });   // o endereço passa a ser desta entidade
  } else {
    await tx.slugRedirect.deleteMany({ where: { categoryId: { not: null }, oldSlug: fresh } });
    if (!old) return;
    const existing = await tx.slugRedirect.findFirst({ where: { categoryId: { not: null }, oldSlug: old } });
    if (!existing) await tx.slugRedirect.create({ data: { oldSlug: old, categoryId: entityId } });
    else if (existing.categoryId !== entityId) await tx.slugRedirect.update({ where: { id: existing.id }, data: { categoryId: entityId } });
  }
}

/**
 * Para onde o endereço `slug` redireciona (o slug ATUAL de uma entidade na loja), ou null (= 404 como sempre). Só deve ser chamado quando a
 * página não achou a entidade pelo endereço pedido.
 */
export async function resolveSlugRedirect(kind: SlugKind, slug: string): Promise<string | null> {
  const wanted = slug.trim();
  if (!wanted || wanted.length > 120) return null;
  const lower = wanted.toLowerCase();
  if (kind === "product") {
    if (lower !== wanted) { const p = await db.product.findFirst({ where: { slug: lower, ...publicWhere }, select: { slug: true } }); if (p) return p.slug; }
    const r = await db.slugRedirect.findFirst({ where: { productId: { not: null }, oldSlug: lower }, select: { product: { select: { id: true, slug: true } } } });
    if (!r?.product || r.product.slug === wanted) return null;
    // a MESMA regra de publicação da loja (uma só), aplicada ao alvo
    const live = await db.product.findFirst({ where: { id: r.product.id, ...publicWhere }, select: { slug: true } });
    return live?.slug ?? null;
  }
  if (lower !== wanted) { const c = await db.category.findFirst({ where: { slug: lower, ...publicCategoryWhere }, select: { slug: true } }); if (c) return c.slug; }
  const r = await db.slugRedirect.findFirst({ where: { categoryId: { not: null }, oldSlug: lower }, select: { category: { select: { id: true, slug: true } } } });
  if (!r?.category || r.category.slug === wanted) return null;
  const live = await db.category.findFirst({ where: { id: r.category.id, ...publicCategoryWhere }, select: { slug: true } });
  return live?.slug ?? null;
}
