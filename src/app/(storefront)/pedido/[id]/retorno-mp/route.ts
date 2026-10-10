import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { canAccessOrder, parseOwnedOrders, ORDERS_COOKIE } from "@/modules/orders/order-access";
import { currentCustomer } from "@/lib/customer-session";
import { customerActionAllowed, handleCheckoutProReturn } from "@/modules/payments/checkout-charges.service";
import { siteUrl } from "@/modules/payments/checkout-sessions.service";

export const dynamic = "force-dynamic";

/**
 * Checkout Pro — RETORNO do navegador (`back_urls` da preferência). NUNCA confirma pagamento: `status`, `collection_status` e
 * `external_reference` da URL são IGNORADOS; `payment_id`/`preference_id` são só dicas para uma CONSULTA por id, validada
 * contra a sessão deste pedido. Só para quem acessa o pedido; com limite por pedido. Sempre volta para a página do pedido
 * (destino fixo, montado a partir do id validado — sem redirecionamento aberto) NO SITE CONFIGURADO: a URL da requisição é a
 * interna atrás de proxy/túnel (A-1 da homologação local).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return NextResponse.redirect(siteUrl("/meus-pedidos"));
  const owned = parseOwnedOrders((await cookies()).get(ORDERS_COOKIE)?.value);
  const me = await currentCustomer();
  if (!(await canAccessOrder(id, { ownedOrderIds: owned, customerId: me?.id ?? null }))) return NextResponse.redirect(siteUrl("/meus-pedidos"));
  const q = req.nextUrl.searchParams;
  const hint = { paymentId: q.get("payment_id") ?? q.get("collection_id"), preferenceId: q.get("preference_id") };
  if (customerActionAllowed(id)) {
    await handleCheckoutProReturn(id, { paymentId: hint.paymentId?.slice(0, 20) ?? null, preferenceId: hint.preferenceId?.slice(0, 120) ?? null })
      .catch((e: unknown) => console.error("[pagamento:checkout-pro:retorno]", (e as Error).name));
  }
  return NextResponse.redirect(siteUrl(`/pedido/${id}?retorno=mp`), 303);
}
