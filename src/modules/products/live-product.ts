/**
 * R-227, B1 — a trava do produto excluído (docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md §3).
 *
 * TODA escrita ligada a um produto passa por aqui DENTRO da própria transação, antes de gravar. Conferir `deletedAt` antes da transação não
 * basta: uma tela velha que já passou pela conferência gravaria depois da exclusão. A exclusão TEM de travar a mesma linha com `FOR UPDATE`
 * antes de marcar `deleted_at`: aí ou a escrita termina antes dela, ou espera e enxerga o produto excluído.
 *
 * Ordem das travas, a mesma do checkout e do orçamento convertido: (carrinho, orçamento ou importação) → produtos, por id → linhas filhas.
 * Quem escreve linhas de VÁRIOS produtos toma todos de uma vez, nesta ordem (não um de cada vez, na ordem em que vieram).
 */
import { db, Prisma } from "@/lib/db";
import { ConflictError } from "@/lib/errors";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
/**
 * `ref`: só grava algo ligado ao produto — `FOR KEY SHARE`, a trava que o banco já toma ao gravar uma linha filha: só espera quem usa
 * `FOR UPDATE` (a exclusão, a compra, o estoque). Não segura a atualização do estoque em cache nem a edição do produto.
 * `write`: vai mudar a linha do produto, ou pedir uma trava mais forte depois — `FOR NO KEY UPDATE` já na entrada (subir de compartilhada
 * faria duas transações esperarem uma pela outra para sempre).
 */
export type ProductLockMode = "ref" | "write";

export const DELETED_PRODUCT_MESSAGE = "Este produto foi excluído e não pode mais ser alterado.";

/** Trava as linhas dos produtos e devolve quais estão excluídos (para quem pula o item em vez de recusar tudo). */
export async function deletedProductIds(tx: Tx, ids: Iterable<string | null | undefined>, mode: ProductLockMode = "ref"): Promise<Set<string>> {
  const sorted = [...new Set([...ids].filter((i): i is string => !!i))].sort();
  if (!sorted.length) return new Set();
  const rows = await tx.$queryRaw<{ id: string; deleted: boolean }[]>`SELECT id::text AS id, (deleted_at IS NOT NULL) AS deleted FROM products
    WHERE id IN (${Prisma.join(sorted.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id ${mode === "write" ? Prisma.sql`FOR NO KEY UPDATE` : Prisma.sql`FOR KEY SHARE`}`;
  return new Set(rows.filter((r) => r.deleted).map((r) => r.id));
}

/** Trava e recusa se algum estiver excluído. */
export async function assertProductsAlive(tx: Tx, ids: Iterable<string | null | undefined>, mode: ProductLockMode = "ref"): Promise<void> {
  if ((await deletedProductIds(tx, ids, mode)).size) throw new ConflictError(DELETED_PRODUCT_MESSAGE);
}
