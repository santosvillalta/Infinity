/**
 * R-231 (docs/03-funcionalidades/R-231_CARRINHO_ENVIADO_DUAS_VEZES.md): o carrinho já virou pedido e chega outro envio dele. Devolve o
 * pedido criado só quando é o MESMO envio, do mesmo dono e o pedido ainda vale. Na dúvida, `null`: fica a resposta de sempre
 * ("carrinho vazio"). Só lê: nunca cria nem altera nada.
 */
import { db, type Prisma } from "@/lib/db";
import { checkoutConfig } from "@config/checkout";
import { OrderStatus, ReservationStatus } from "@/generated/prisma/enums";
import { PROVISIONAL_OPTION } from "@/modules/shipping/shipping.service";
import type { CheckoutInput, CheckoutResult } from "./checkout.service";

/** Cancelado e estornado ficam de fora. */
const STILL_VALID: OrderStatus[] = [OrderStatus.awaiting_payment, OrderStatus.paid, OrderStatus.preparing, OrderStatus.shipped, OrderStatus.delivered];

const ORDER = {
  id: true, number: true, status: true, customerId: true, placedWithoutAccount: true, totalCents: true, shippingCents: true, couponCode: true, partnerDiscount: true,
  shippingAddress: true, shippingSelected: true, customerSnapshot: true, notesCustomer: true,
  items: { select: { offerId: true, quantity: true, unitPriceCents: true } },
  reservations: { select: { status: true, expiresAt: true } },
} satisfies Prisma.OrderSelect;
type Made = Prisma.OrderGetPayload<{ select: typeof ORDER }>;
type Saved = Record<string, unknown>;

const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((v, i) => (v ?? null) === (b[i] ?? null));
const lines = (l: { offerId: string | null; quantity: number; unitPriceCents: number }[]) => l.map((x) => `${x.offerId}:${x.quantity}:${x.unitPriceCents}`).sort().join("|");

/** O que a segunda tela mandou é o que o pedido gravou? Itens, valores, cupom, entrega, contato e observação. */
function sameSubmission(input: CheckoutInput, o: Made): boolean {
  const e = input.expected;
  if (!e || e.couponCode === undefined) return false;
  const a = input.address;
  const addr = o.shippingAddress as Saved; const ship = o.shippingSelected as Saved; const who = o.customerSnapshot as Saved;
  // o código que a caixa do cupom mostrava quando o pedido foi criado: o do parceiro nunca aparece nela
  const shownCoupon = o.partnerDiscount ? null : o.couponCode ?? (ship.couponNotApplied as { code?: string } | undefined)?.code ?? null;
  const service = input.shippingOptionId ? input.shippingOptionId === `${ship.provider}:${ship.serviceCode}` : ship.provider === PROVISIONAL_OPTION.providerId;
  return service && lines(e.lines) === lines(o.items)
    && same([e.totalCents, e.shippingCents, e.partnerDiscount ?? false, e.couponCode], [o.totalCents, o.shippingCents, o.partnerDiscount, shownCoupon])
    && same([a.recipient ?? input.name, a.zip, a.street, a.number, a.complement, a.district, a.city, a.state],
      [addr.recipient, addr.zip, addr.street, addr.number, addr.complement, addr.district, addr.city, addr.state])
    && same([input.name, input.email, input.phone, input.document, input.notes], [who.name, who.email, who.phone, who.document, o.notesCustomer]);
}

export async function orderFromEmptiedCart(client: Prisma.TransactionClient | typeof db, cartToken: string, customerId: string | null, input: CheckoutInput): Promise<CheckoutResult | null> {
  const cart = await client.cart.findUnique({ where: { sessionToken: cartToken }, select: { couponCode: true, lastOrderId: true, _count: { select: { items: true } } } });
  if (!cart?.lastOrderId || cart._count.items > 0 || cart.couponCode) return null;
  const now = new Date();
  const o = await client.order.findFirst({ where: { id: cart.lastOrderId, status: { in: STILL_VALID }, placedAt: { gt: new Date(now.getTime() - checkoutConfig.reservationTtlMinutes * 60_000) } }, select: ORDER });
  if (!o) return null;
  // dono: pedido com conta só para a sessão dela; pedido sem conta só sem sessão
  if (o.placedWithoutAccount ? customerId !== null : customerId !== o.customerId) return null;
  // aguardando pagamento sem a reserva valendo = pedido vencido
  if (o.status === OrderStatus.awaiting_payment && !(o.reservations.length && o.reservations.every((r) => r.status === ReservationStatus.active && r.expiresAt > now))) return null;
  if (!sameSubmission(input, o)) return null;
  return { orderId: o.id, orderNumber: String(o.number), totalCents: o.totalCents, reused: true, withoutAccount: o.placedWithoutAccount };
}
