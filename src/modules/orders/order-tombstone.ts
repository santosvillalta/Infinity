/**
 * LGPD, PR-L2 (R-08 §14.5): pedido com LÁPIDE — o cadastro foi excluído (anonimizado) ou a foto do pedido tem o e-mail anonimizado.
 * Uma regra só para o acesso (`canAccessOrder`) e para o pagamento (`payOrder`, `openCheckoutSession`, sob o `FOR UPDATE` do pedido —
 * A-M2 da revisão do #99: o "Pagar" no instante da anonimização nunca abre cobrança para um titular removido).
 */
import { db, type Prisma } from "@/lib/db";
import { isAnonymizedEmail } from "@/lib/anonymized-email";

export type TombstoneProbe = { customerSnapshot: unknown; customer: { deletedAt: Date | null } };
export const TOMBSTONE_SELECT = { customerSnapshot: true, customer: { select: { deletedAt: true } } } as const;

export const hasTombstone = (o: TombstoneProbe) => !!o.customer.deletedAt || isAnonymizedEmail((o.customerSnapshot as { email?: unknown } | null)?.email);

/** O pedido tem lápide? (Pedido inexistente → `true`: do lado seguro.) */
export async function isOrderTombstoned(orderId: string, client: Prisma.TransactionClient | typeof db = db) {
  const o = await client.order.findUnique({ where: { id: orderId }, select: TOMBSTONE_SELECT });
  return !o || hasTombstone(o);
}
