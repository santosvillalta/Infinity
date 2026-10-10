/**
 * RESOLUÇÃO DE ALVOS — Infinity AI. Um código escrito pelo usuário (ou vindo do contexto da tela) vira UM produto, ou
 * nenhum, ou "ambíguo" — nunca um palpite. Compartilhado pelas leituras (AI-03) e pelas propostas (Bloco 1). Só lê.
 */
import { db } from "@/lib/db";

export type ResolvedProduct = { id: string; sku: string; name: string; status: string; kind: string; bundleStockMode: string; needsReview: boolean };
export type Resolved = { kind: "ok"; via: "sku" | "alias"; product: ResolvedProduct } | { kind: "none" } | { kind: "ambiguous"; candidates: string[] };
const productSelect = { id: true, sku: true, name: true, status: true, kind: true, bundleStockMode: true, needsReview: true, deletedAt: true } as const;

/** SKU exato (maiúsculas) ou alias `resolved`; alias ambíguo ⇒ lista de candidatos; nada ⇒ none. */
export async function resolveSku(raw: string): Promise<Resolved> {
  const code = raw.trim();
  if (!code || code.length > 60) return { kind: "none" };
  const bySku = await db.product.findFirst({ where: { sku: code.toUpperCase(), deletedAt: null }, select: productSelect });
  if (bySku) return { kind: "ok", via: "sku", product: bySku };
  const alias = await db.productAlias.findFirst({ where: { alias: { in: [...new Set([code, code.toUpperCase()])] } }, select: { status: true, productId: true, candidateProductIds: true } });
  if (alias?.status === "ambiguous" || (alias && alias.candidateProductIds.length > 1)) {
    const c = await db.product.findMany({ where: { id: { in: alias.candidateProductIds }, deletedAt: null }, select: { sku: true }, orderBy: { sku: "asc" } });
    return { kind: "ambiguous", candidates: c.map((x) => x.sku) };
  }
  if (alias?.status === "resolved" && alias.productId) {
    const p = await db.product.findFirst({ where: { id: alias.productId, deletedAt: null }, select: productSelect });
    if (p) return { kind: "ok", via: "alias", product: p };
  }
  return { kind: "none" };
}

/** Produto por id (contexto da tela), não excluído. */
export async function productById(id: string): Promise<ResolvedProduct | null> {
  return db.product.findFirst({ where: { id, deletedAt: null }, select: productSelect });
}
