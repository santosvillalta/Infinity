/**
 * R-180 — teto de prateleira para pedido SEM CONTA não pago (docs/03-funcionalidades/R-180_R-181_RESERVA_VISITANTE_TOTAL_ZERO.md). Fonte
 * única do checkout (revisão e `placeOrder`) e da realocação de reserva vencida ao abrir o pagamento (`openCheckoutSession`, `payOrder`).
 */
import { db, type Prisma } from "@/lib/db";
import { ReservationStatus } from "@/generated/prisma/enums";
import { audit } from "@/modules/audit/audit.service";
import { getStock, physicalNeeds } from "@/modules/inventory/inventory.service";
import { checkoutConfig } from "@config/checkout";

type Tx = Prisma.TransactionClient;
export type GuestHoldLine = { productId: string; minQty: number; packQty: number };
/** Produto acima do teto: `allowedUnits` = quanto ESTE pedido ainda pode segurar sem conta (0 = outros pedidos já ocupam a parte sem conta). */
export type GuestHoldOver = { productId: string; name: string; allowedUnits: number; heldUnits: number; onHand: number; ceiling: number };

/**
 * Produtos de prateleira em que os pedidos do site SEM CONTA e não pagos seguram, juntos, mais que `guestShelfHoldShare` do físico — ou
 * mais que uma unidade de venda das `lines` (quantidade mínima × pacote), se for maior: item com 1 peça ou 1 pacote continua vendável sem
 * conta. Sob encomenda não tem teto (não bloqueia ninguém).
 *  - `own`: unidades DESTE pedido que já estão na soma do banco (o `placeOrder`, que reserva e trava antes de conferir);
 *  - `pending`: unidades deste carrinho que AINDA não estão no banco (a revisão do checkout, só leitura, sem trava — M-1 da revisão do #189;
 *    a decisão final continua no `placeOrder`);
 *  - `only`: confere só estes produtos físicos.
 */
export async function guestShelfHold(tx: Tx | typeof db, lines: readonly GuestHoldLine[],
  o: { own?: ReadonlyMap<string, number>; pending?: ReadonlyMap<string, number>; only?: ReadonlySet<string> } = {}): Promise<GuestHoldOver[]> {
  const minSaleUnits = new Map<string, number>();
  for (const l of lines)
    for (const [pid, q] of await physicalNeeds(tx as Tx, [{ productId: l.productId, baseUnits: l.minQty * l.packQty }]))
      if (!o.only || o.only.has(pid)) minSaleUnits.set(pid, Math.min(minSaleUnits.get(pid) ?? q, q));
  const over: GuestHoldOver[] = [];
  for (const [productId, minUnit] of [...minSaleUnits].sort(([a], [b]) => a.localeCompare(b))) {
    const p = await tx.product.findUnique({ where: { id: productId }, select: { name: true, allowBackorder: true } });
    if (!p || p.allowBackorder) continue;
    const { onHand } = await getStock(productId, tx as Tx);
    // B-1 da revisão do #198: reserva com a marca de encomenda (R-178) fica fora da soma — foi vendida sob encomenda e não ocupa a parte sem
    // conta dos outros visitantes (a mesma regra que `guestReacquireExceeded` já aplica ao próprio pedido)
    const inDb = (await tx.stockReservation.aggregate({ where: { productId, status: ReservationStatus.active, allowBackorder: false, order: { source: "site", placedWithoutAccount: true, status: "awaiting_payment" } }, _sum: { quantity: true } }))._sum.quantity ?? 0;
    const mine = (o.own?.get(productId) ?? 0) + (o.pending?.get(productId) ?? 0);
    const others = inDb - (o.own?.get(productId) ?? 0);
    const ceiling = Math.max(Math.floor(onHand * checkoutConfig.guestShelfHoldShare), minUnit);
    if (others + mine > ceiling) over.push({ productId, name: p.name, allowedUnits: Math.max(0, ceiling - others), heldUnits: others, onHand, ceiling });
  }
  return over;
}

/**
 * Mensagem ao visitante (B-1 da revisão do #189): quanto ainda dá para reservar sem conta, ou que a parte sem conta está ocupada — sem
 * dizer quanto os outros seguram. Em unidades do produto (a unidade base; o pacote de 100 conta 100).
 */
export function guestHoldMessage(x: Pick<GuestHoldOver, "name" | "allowedUnits">) {
  return x.allowedUnits > 0
    ? `${x.name}: sem entrar na conta, dá para reservar até ${x.allowedUnits} ${x.allowedUnits === 1 ? "unidade" : "unidades"} deste item até o pagamento. Diminua a quantidade ou entre na sua conta para comprar mais.`
    : `${x.name}: a parte deste item que pode ser reservada sem conta está ocupada por outros pedidos aguardando pagamento. Entre na sua conta para comprar agora, ou tente de novo mais tarde.`;
}

/**
 * Rastro da recusa (B-4 da revisão do #189): uma linha de auditoria por produto a cada 10 min (um robô não enche a tabela), FORA da
 * transação do pedido (que é desfeita). Sem dado pessoal: só produto, físico, teto e quanto estava segurado sem conta.
 * B-3 da revisão do #198: a janela é da MEMÓRIA do processo — cada instância (web, worker, réplica) grava a sua linha e um reinício zera a
 * janela. Serve para calibrar `guestShelfHoldShare`; não leia "1 linha = 1 recusa".
 */
const lastAudit = new Map<string, number>();
export async function auditGuestHoldRefusal(over: readonly GuestHoldOver[], via: "checkout" | "payment_start") {
  const now = Date.now();
  for (const x of over) {
    if (now - (lastAudit.get(x.productId) ?? 0) < 10 * 60_000) continue;
    lastAudit.set(x.productId, now);
    await audit({ actorType: "system", action: "checkout.guest_hold.refused", entityType: "product", entityId: x.productId,
      after: { via, onHand: x.onHand, ceiling: x.ceiling, heldWithoutAccount: x.heldUnits, share: checkoutConfig.guestShelfHoldShare } }).catch(() => undefined);
  }
}

/**
 * Reserva VENCIDA realocada ao abrir o pagamento (`allocateOrderStock` "reserve") de pedido do site sem conta: a mesma regra do checkout,
 * senão um visitante passaria do teto deixando a reserva vencer e reabrindo o pagamento. Nunca na aprovação (dinheiro já comprovado).
 * B-3 da revisão do #189: a reserva realocada COM a marca de encomenda (R-178) fica fora do teto — foi vendida sob encomenda e não segura a
 * prateleira de ninguém, mesmo que a encomenda tenha sido desligada depois.
 */
export async function guestReacquireExceeded(tx: Tx, orderId: string, reacquired: readonly { productId: string }[]): Promise<GuestHoldOver[]> {
  if (!reacquired.length) return [];
  const o = await tx.order.findUnique({ where: { id: orderId }, select: { source: true, placedWithoutAccount: true,
    items: { select: { productId: true, packQtySnapshot: true, offer: { select: { minQty: true } } } } } });
  if (!o || o.source !== "site" || !o.placedWithoutAccount) return [];
  const backorder = new Set((await tx.stockReservation.findMany({ where: { orderId, status: ReservationStatus.active, allowBackorder: true }, select: { productId: true } })).map((r) => r.productId));
  const only = new Set(reacquired.map((r) => r.productId).filter((id) => !backorder.has(id)));
  if (!only.size) return [];
  const own = new Map((await tx.stockReservation.groupBy({ by: ["productId"], where: { orderId, status: ReservationStatus.active }, _sum: { quantity: true } })).map((r) => [r.productId, r._sum.quantity ?? 0]));
  const lines = o.items.map((i) => ({ productId: i.productId, minQty: i.offer?.minQty ?? 1, packQty: i.packQtySnapshot }));
  return guestShelfHold(tx, lines, { only, own });
}
