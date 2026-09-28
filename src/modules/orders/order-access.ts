/**
 * Controle de acesso às páginas PÚBLICAS de pedido (Etapa 21; endurecido na 24B.2).
 * O UUID do pedido sozinho NÃO dá acesso. Vale uma destas provas:
 *  - o pedido foi criado NESTE navegador, ou o cliente comprovou o e-mail com código na consulta sem conta
 *    (cookie httpOnly com os ids);
 *  - a sessão da conta do cliente é DONA do pedido.
 * Desde a 24B.2, saber o e-mail da compra NÃO basta (antes `?email=` abria nome, endereço e pagamento de outra pessoa).
 */
import { db } from "@/lib/db";

export type OrderAccess = { ownedOrderIds?: string[]; customerId?: string | null };
export const ORDERS_COOKIE = "infinity_orders";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function canAccessOrder(orderId: string, access: OrderAccess): Promise<boolean> {
  if (!UUID.test(orderId)) return false;
  if (access.ownedOrderIds?.includes(orderId)) {
    return !!(await db.order.findUnique({ where: { id: orderId }, select: { id: true } }));
  }
  if (access.customerId) return !!(await db.order.findFirst({ where: { id: orderId, customerId: access.customerId }, select: { id: true } }));
  return false;
}

/** Lista de pedidos criados/comprovados por este navegador (máx. 20), guardada em cookie httpOnly. */
export function parseOwnedOrders(raw: string | undefined | null): string[] {
  return (raw ?? "").split(",").map((s) => s.trim()).filter((s) => UUID.test(s)).slice(-20);
}
export function addOwnedOrder(raw: string | undefined | null, orderId: string): string {
  return [...new Set([...parseOwnedOrders(raw), orderId])].slice(-20).join(",");
}
