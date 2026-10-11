import { cookies } from "next/headers";
import { currentCustomer } from "@/lib/customer-session";
import { privateFile, privateNotFound } from "@/lib/private-file-response";
import { parseOwnedOrders, ORDERS_COOKIE } from "@/modules/orders/order-access";
import { readReturnLabelForOrder } from "@/modules/returns/returns.service";

export const dynamic = "force-dynamic";

/**
 * Etiqueta de devolução pela PÁGINA PÚBLICA do pedido (R-87, revisão do PR #38, M-2): permissão deste pedido (navegador da
 * compra ou consulta com código) ou a conta dona de pedido feito com ela. Etiqueta de outro pedido, sem acesso ou cancelada →
 * 404 genérico (nada revela se existe). Arquivo do armazenamento PRIVADO.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; sid: string }> }) {
  const { id, sid } = await params;
  const owned = parseOwnedOrders((await cookies()).get(ORDERS_COOKIE)?.value);
  const me = await currentCustomer();
  const l = await readReturnLabelForOrder({ ownedOrderIds: owned, customerId: me?.id ?? null }, id, sid);
  if (!l) return privateNotFound();
  return privateFile(l.body, l.contentType, { filename: l.filename });
}
