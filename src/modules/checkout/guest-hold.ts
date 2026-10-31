/**
 * R-180 — teto de prateleira para pedido SEM CONTA não pago (docs/03-funcionalidades/R-180_R-181_RESERVA_VISITANTE_TOTAL_ZERO.md). Fonte
 * única do checkout (`placeOrder`) e da realocação de reserva vencida ao abrir o pagamento (`openCheckoutSession`, `payOrder`).
 */
import type { Prisma } from "@/lib/db";
import { ReservationStatus } from "@/generated/prisma/enums";
import { getStock, physicalNeeds } from "@/modules/inventory/inventory.service";
import { checkoutConfig } from "@config/checkout";

type Tx = Prisma.TransactionClient;
export type GuestHoldLine = { productId: string; minQty: number; packQty: number };

/**
 * Produtos de prateleira em que os pedidos do site SEM CONTA e não pagos seguram, juntos, mais que `guestShelfHoldShare` do físico — ou
 * mais que uma unidade de venda das `lines` (quantidade mínima × pacote), se for maior: item com 1 peça ou 1 pacote continua vendável sem
 * conta. Quem chama já reservou e travou os produtos: a soma inclui a reserva dele e a de toda compra já confirmada. Sob encomenda não
 * tem teto (não bloqueia ninguém). `only`: confere só estes produtos físicos.
 */
export async function guestShelfHoldExceeded(tx: Tx, lines: readonly GuestHoldLine[], only?: ReadonlySet<string>): Promise<{ productId: string; name: string }[]> {
  const minSaleUnits = new Map<string, number>();
  for (const l of lines)
    for (const [pid, q] of await physicalNeeds(tx, [{ productId: l.productId, baseUnits: l.minQty * l.packQty }]))
      if (!only || only.has(pid)) minSaleUnits.set(pid, Math.min(minSaleUnits.get(pid) ?? q, q));
  const over: { productId: string; name: string }[] = [];
  for (const [productId, minUnit] of [...minSaleUnits].sort(([a], [b]) => a.localeCompare(b))) {
    const p = await tx.product.findUnique({ where: { id: productId }, select: { name: true, allowBackorder: true } });
    if (!p || p.allowBackorder) continue;
    const { onHand } = await getStock(productId, tx);
    const held = await tx.stockReservation.aggregate({ where: { productId, status: ReservationStatus.active, order: { source: "site", placedWithoutAccount: true, status: "awaiting_payment" } }, _sum: { quantity: true } });
    if ((held._sum.quantity ?? 0) > Math.max(Math.floor(onHand * checkoutConfig.guestShelfHoldShare), minUnit)) over.push({ productId, name: p.name });
  }
  return over;
}

/**
 * Reserva VENCIDA realocada ao abrir o pagamento (`allocateOrderStock` "reserve") de pedido do site sem conta: a mesma regra do checkout,
 * senão um visitante passaria do teto deixando a reserva vencer e reabrindo o pagamento. Nunca na aprovação (dinheiro já comprovado).
 */
export async function guestReacquireExceeded(tx: Tx, orderId: string, reacquired: readonly { productId: string }[]): Promise<boolean> {
  if (!reacquired.length) return false;
  const o = await tx.order.findUnique({ where: { id: orderId }, select: { source: true, placedWithoutAccount: true,
    items: { select: { productId: true, packQtySnapshot: true, offer: { select: { minQty: true } } } } } });
  if (!o || o.source !== "site" || !o.placedWithoutAccount) return false;
  const lines = o.items.map((i) => ({ productId: i.productId, minQty: i.offer?.minQty ?? 1, packQty: i.packQtySnapshot }));
  return (await guestShelfHoldExceeded(tx, lines, new Set(reacquired.map((r) => r.productId)))).length > 0;
}
