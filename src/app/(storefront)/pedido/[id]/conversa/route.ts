import { cookies } from "next/headers";
import { currentCustomer } from "@/lib/customer-session";
import { entityReplyRoute } from "@/lib/entity-conversation-route";
import { ORDERS_COOKIE, parseOwnedOrders } from "@/modules/orders/order-access";
import { addEntityCustomerMessage } from "@/modules/support/support.service";

export const dynamic = "force-dynamic";

/** "Falar com o cliente": resposta pela página do pedido — o mesmo acesso da página (cookie assinado deste navegador ou conta dona; R-71). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return entityReplyRoute(req, async (f) => {
    const [jar, me] = await Promise.all([cookies(), currentCustomer().catch(() => null)]);
    return addEntityCustomerMessage({ kind: "order", orderId: id }, { order: { ownedOrderIds: parseOwnedOrders(jar.get(ORDERS_COOKIE)?.value), customerId: me?.id ?? null } },
      { message: f.message, clientKey: f.clientKey });
  });
}
