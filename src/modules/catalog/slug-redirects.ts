/**
 * Endereços antigos (slug) de produto e categoria (Revisor Geral RG-9 / R-184). Trocar o endereço de um produto publicado quebrava todo link
 * antigo (Google, WhatsApp, Mercado Livre, convite de avaliação): 404. Agora o endereço antigo fica guardado (`slug_redirects`) e a loja
 * redireciona (permanente) para o ATUAL — sempre direto, sem corrente: a linha guarda quem é a entidade, não o próximo endereço.
 *
 * Regras:
 *  - `recordSlugChange` roda na MESMA transação da troca (painel e planilha usam `updateProductTx`): guarda o antigo e apaga a linha cujo antigo
 *    é o novo (voltar a um endereço antigo, ou um produto novo assumir um endereço que era antigo de outro).
 *  - `resolveSlugRedirect` só responde para entidade NA LOJA (produto ativo e não excluído; categoria ativa e não excluída): o redirecionamento
 *    não revela nada que o endereço atual não revele. Maiúsculas viram minúsculas (o slug é sempre minúsculo).
 *  - Só leitura nas páginas; nenhuma regra de preço, estoque ou pedido.
 */
import { db } from "@/lib/db";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
export type SlugKind = "product" | "category";

/** Guarda `oldSlug` como endereço antigo de `entityId` (se o slug mudou) e libera `newSlug` de qualquer redirecionamento do mesmo tipo. */
export async function recordSlugChange(tx: Tx, kind: SlugKind, entityId: string, oldSlug: string | null | undefined, newSlug: string | null | undefined) {
  if (!oldSlug || !newSlug || oldSlug === newSlug) return;
  if (kind === "product") {
    await tx.slugRedirect.deleteMany({ where: { productId: { not: null }, oldSlug: newSlug } });         // o novo endereço é "atual", não "antigo"
    const existing = await tx.slugRedirect.findFirst({ where: { productId: { not: null }, oldSlug } });
    if (!existing) await tx.slugRedirect.create({ data: { oldSlug, productId: entityId } });
    else if (existing.productId !== entityId) await tx.slugRedirect.update({ where: { id: existing.id }, data: { productId: entityId } });   // o endereço passa a ser desta entidade
  } else {
    await tx.slugRedirect.deleteMany({ where: { categoryId: { not: null }, oldSlug: newSlug } });
    const existing = await tx.slugRedirect.findFirst({ where: { categoryId: { not: null }, oldSlug } });
    if (!existing) await tx.slugRedirect.create({ data: { oldSlug, categoryId: entityId } });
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
    if (lower !== wanted) { const p = await db.product.findFirst({ where: { slug: lower, status: "active", deletedAt: null }, select: { slug: true } }); if (p) return p.slug; }
    const r = await db.slugRedirect.findFirst({ where: { productId: { not: null }, oldSlug: lower }, select: { product: { select: { slug: true, status: true, deletedAt: true } } } });
    const t = r?.product;
    return t && t.status === "active" && !t.deletedAt && t.slug !== wanted ? t.slug : null;
  }
  if (lower !== wanted) { const c = await db.category.findFirst({ where: { slug: lower, isActive: true, deletedAt: null }, select: { slug: true } }); if (c) return c.slug; }
  const r = await db.slugRedirect.findFirst({ where: { categoryId: { not: null }, oldSlug: lower }, select: { category: { select: { slug: true, isActive: true, deletedAt: true } } } });
  const t = r?.category;
  return t && t.isActive && !t.deletedAt && t.slug !== wanted ? t.slug : null;
}
