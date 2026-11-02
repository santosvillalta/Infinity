/**
 * Retirada expressa — leituras com banco (parte B): fatos do carrinho para a cotação, a linha do pedido e o cartão da página do pedido. O CHAMADOR já provou o acesso ao
 * pedido (R-71/R-87). Revelar é sempre uma leitura calculada (`pickupGateOpen`), nunca um campo ligado; qualquer falha de leitura = fechado (§3.2).
 */
import { db } from "@/lib/db";
import { env } from "@config/env";
import { PICKUP_EXPRESS_PROVIDER, pickupExpressConfig as cfg } from "@config/pickup-express";
import type { Prisma } from "@/generated/prisma/client";
import { getSetting } from "@/modules/settings/settings.service";
import { getStock, physicalNeeds } from "@/modules/inventory/inventory.service";
import { pickupCode, pickupGateOpen, pickupSchedule, pickupWhatsappText, usableSecret, type PickupFacts } from "./model";

/** Endereço de retirada: o mesmo campo do "Retirar na loja" (§10.10). Placeholder ou vazio = sem endereço. */
export async function pickupAddress(): Promise<string | null> {
  const a = await getSetting<string>("store.pickup_address", "");
  return a && !a.startsWith("[CONFIGURAR") ? a : null;
}

/** O que a cotação não sabe sozinha: todo item tem medidas e estoque físico (mesma fonte do checkout; encomenda não sai em 60 min). */
export async function pickupFactsForCart(cartToken: string): Promise<PickupFacts> {
  const items = await db.cartItem.findMany({ where: { cart: { sessionToken: cartToken } }, select: { quantity: true, offer: { select: { packQty: true, productId: true, product: { select: { name: true, weightGrams: true, heightMm: true, widthMm: true, lengthMm: true } } } } } });
  const missing = items.find((i) => { const p = i.offer.product; return !p.weightGrams || !p.heightMm || !p.widthMm || !p.lengthMm; });
  let stockItem: string | null = null; let inStock = items.length > 0;
  try {
    const needs = await physicalNeeds(db as unknown as Prisma.TransactionClient, items.map((i) => ({ productId: i.offer.productId, baseUnits: i.quantity * i.offer.packQty })));
    for (const [productId, quantity] of needs) {
      if (quantity <= (await getStock(productId)).available) continue;
      inStock = false; stockItem = items.find((i) => i.offer.productId === productId)?.offer.product.name ?? null;
      break;
    }
  } catch { inStock = false; }   // kit sem composição, leitura que falhou: fica de fora (o checkout recusa o kit com o motivo)
  return { complete: !missing, inStock, missingItem: missing?.offer.product.name ?? null, stockItem };
}

/** Linha da retirada, na transação do pedido (§7.1): pedido e linha nascem juntos ou nenhum dos dois existe. */
export function createPickupHandoff(tx: Prisma.TransactionClient, orderId: string, termsAcceptedAt: Date) {
  return tx.pickupHandoff.create({ data: { orderId, termsAcceptedAt } });
}

const ORDER_SELECT = { number: true, status: true, paidAt: true, settledPaymentId: true, shippingSelected: true, settledPayment: { select: { status: true } }, pickupHandoff: { select: { status: true, codeVersion: true, collectedAt: true } } } as const;
type GateOrder = { status: string; settledPaymentId: string | null; settledPayment: { status: string } | null };

/** §3.2, com o que barra a expedição hoje (R-37, R-38, disputa do Checkout Pro, cancelamento pedido). Linha presa ou leitura que falhou → fechado. */
async function gateOpenFor(orderId: string, o: GateOrder): Promise<boolean> {
  try {
    const { orderFulfillmentBlocks, shippingHold } = await import("@/modules/orders/orders.service");
    return await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;   // SET não aceita parâmetro: texto fixo, sem entrada externa
      const blocks = await orderFulfillmentBlocks(tx, orderId);
      const hold = await shippingHold(tx, orderId);
      const openExceptions = await tx.paymentException.count({ where: { orderId, status: "open" } });
      return pickupGateOpen({ status: o.status, settledPaymentId: o.settledPaymentId, settledPaymentStatus: o.settledPayment?.status ?? null, refundBlock: blocks.refund, chargeBlock: blocks.checkoutCharge, cancelRequested: !!hold, openExceptions });
    }, { timeout: 10_000, maxWait: 5_000 });
  } catch { return false; }
}

export type PickupCard =
  | { state: "awaiting" }
  /** Pago, mas algo pede conferência humana: nem código nem endereço. */
  | { state: "review" }
  | { state: "ready"; orderNumber: string; code: string; address: string; arrivalNote: string | null; schedule: ReturnType<typeof pickupSchedule>; staleDays: number | null; whatsappText: string }
  | { state: "collected"; collectedAt: Date };

/** Cartão da página do pedido; `null` = não é retirada expressa, ou pedido encerrado. Depois do pagamento, a chave desligada não tira o código de quem já pagou (§7.4). */
export async function pickupCardForOrder(orderId: string, now = new Date()): Promise<PickupCard | null> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: ORDER_SELECT });
  const h = o?.pickupHandoff;
  if (!o || !h || (o.shippingSelected as { provider?: unknown } | null)?.provider !== PICKUP_EXPRESS_PROVIDER) return null;
  if (h.status === "collected" && h.collectedAt) return { state: "collected", collectedAt: h.collectedAt };
  if (o.status === "awaiting_payment") return { state: "awaiting" };
  if (o.status !== "paid" && o.status !== "preparing") return null;
  const secret = env.PICKUP_CODE_SECRET;
  const open = await gateOpenFor(orderId, o);
  const address = await pickupAddress();
  if (!open || !usableSecret(secret) || !address || !o.paidAt) return { state: "review" };
  const days = Math.floor((now.getTime() - o.paidAt.getTime()) / 86_400_000);
  const note = await getSetting<string>("pickup.express.arrival_note", "");
  return { state: "ready", orderNumber: String(o.number), code: pickupCode(secret, orderId, h.codeVersion), address, arrivalNote: note || null, schedule: pickupSchedule(o.paidAt, now), staleDays: days >= cfg.staleDays ? days : null, whatsappText: pickupWhatsappText(String(o.number)) };
}

/** "Retirar na loja" antigo (§10.11): o endereço, sem código, com a mesma regra. `null` = outra entrega, ou ainda não aprovado. `shipped`: o painel antigo usa enviado para "pode retirar". */
export async function pickupAddressForOrder(orderId: string): Promise<string | null> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: ORDER_SELECT });
  if (!o || (o.shippingSelected as { provider?: unknown } | null)?.provider !== "pickup") return null;
  const open = await gateOpenFor(orderId, o.status === "shipped" ? { ...o, status: "preparing" } : o);
  return open ? pickupAddress() : null;
}
