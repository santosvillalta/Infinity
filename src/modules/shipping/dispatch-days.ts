/**
 * Prazo de DESPACHO de um pedido, em dias úteis (R-183, docs/03-funcionalidades/R-183_PRAZO_DESPACHO_CHECKOUT.md): o MAIOR entre os
 * itens — o do produto ou o padrão da loja (`shipping.default_lead_time_days`), a mesma regra da página do produto ("Envio em até N dias
 * úteis"). Fonte única do checkout (passo "Entrega", revisão e pedido) e dos e-mails. Sem prazo cadastrado → `null` (nada inventado).
 */
import { db, type Prisma } from "@/lib/db";
import { getSetting } from "@/modules/settings/settings.service";

export async function dispatchDaysFor(productIds: readonly string[], client: Prisma.TransactionClient | typeof db = db): Promise<number | null> {
  const ids = [...new Set(productIds)];
  if (!ids.length) return null;
  const [rows, fallback] = await Promise.all([client.product.findMany({ where: { id: { in: ids } }, select: { leadTimeDays: true } }), getSetting<number>("shipping.default_lead_time_days", 0, client)]);
  const d = rows.map((r) => r.leadTimeDays ?? (fallback || null)).filter((x): x is number => typeof x === "number" && x > 0);
  return d.length ? Math.max(...d) : null;
}

/**
 * O mesmo, para os itens do carrinho (pelo token, como `getCart`). B4 da revisão do #190: só os itens que podem virar pedido (produto
 * publicado e oferta ativa) — item que o carrinho já invalidou não empurra o prazo (o checkout o recusa de qualquer forma).
 */
export async function dispatchDaysForCart(cartToken: string): Promise<number | null> {
  const items = await db.cartItem.findMany({ where: { cart: { sessionToken: cartToken }, offer: { isActive: true, product: { status: "active", deletedAt: null } } }, select: { productId: true } });
  return dispatchDaysFor(items.map((i) => i.productId));
}
