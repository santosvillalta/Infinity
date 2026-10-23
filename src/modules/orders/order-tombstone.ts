/**
 * LGPD, PR-L2 (R-08 §14.5): pedido com LÁPIDE — o cadastro foi excluído (anonimizado) ou a foto do pedido tem o e-mail anonimizado.
 * Uma regra só para o acesso (`canAccessOrder`) e para o pagamento (`payOrder`, `openCheckoutSession`, sob o `FOR UPDATE` do pedido —
 * A-M2 da revisão do #99: o "Pagar" no instante da anonimização nunca abre cobrança para um titular removido).
 */
import { db, type Prisma } from "@/lib/db";
import { isAnonymizedEmail } from "@/lib/anonymized-email";
import { ConflictError, NotFoundError } from "@/lib/errors";

export type TombstoneProbe = { customerSnapshot: unknown; customer: { deletedAt: Date | null } };
export const TOMBSTONE_SELECT = { customerSnapshot: true, customer: { select: { deletedAt: true } } } as const;

export const hasTombstone = (o: TombstoneProbe) => !!o.customer.deletedAt || isAnonymizedEmail((o.customerSnapshot as { email?: unknown } | null)?.email);

/** O pedido tem lápide? (Pedido inexistente → `true`: do lado seguro.) */
export async function isOrderTombstoned(orderId: string, client: Prisma.TransactionClient | typeof db = db) {
  const o = await client.order.findUnique({ where: { id: orderId }, select: TOMBSTONE_SELECT });
  return !o || hasTombstone(o);
}

/**
 * Para o pagamento, sob o `FOR UPDATE` do pedido: cadastro excluído → "pedido não encontrado" (a mesma resposta do acesso). Foto do pedido
 * anonimizada num cadastro VIVO (o pedido de outra conta tinha o e-mail do titular; a sessão dela ainda abre a página) → recusa dizendo o
 * motivo, em vez de "não encontrado" (baixa 4 da conferência do delta do #99).
 */
export async function assertOrderPayable(orderId: string, client: Prisma.TransactionClient | typeof db = db) {
  const o = await client.order.findUnique({ where: { id: orderId }, select: TOMBSTONE_SELECT });
  if (!o || o.customer.deletedAt) throw new NotFoundError("Pedido");
  if (hasTombstone(o)) throw new ConflictError("Este pedido não pode ser pago pelo site. Fale conosco pelo Atendimento.", "payment");
}
