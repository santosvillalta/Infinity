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
    const access = { order: { ownedOrderIds: parseOwnedOrders(jar.get(ORDERS_COOKIE)?.value), customerId: me?.id ?? null } };
    // parte 2: com `requestId`, a conversa da SOLICITAÇÃO de pós-venda — o serviço confere que ela é deste pedido
    const ref = f.requestId ? { kind: "after_sales" as const, orderId: id, requestId: f.requestId } : { kind: "order" as const, orderId: id };
    return addEntityCustomerMessage(ref, access, { message: f.message, clientKey: f.clientKey });
  });
}
