"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import * as Cart from "@/modules/cart/cart.service";
import { ensureCartToken, readCartToken } from "@/modules/cart/cart.session";
import { buyNowCheckoutHref } from "@/modules/cart/buy-now";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";
import { db } from "@/lib/db";
import { currentCustomer } from "@/lib/customer-session";
import { trustedRequestIp } from "@/lib/request-ip";
import { assertBuyNow, assertCartWrite } from "@/modules/cart/write-limit";

export type CartActionState = { error?: string; ok?: boolean };

/** Erros de domínio viram mensagem em português; nada de stack para o cliente. */
async function run(fn: () => Promise<void>): Promise<CartActionState> {
  try { await fn(); revalidatePath("/carrinho"); revalidatePath("/checkout"); return { ok: true }; }
  catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    if (e instanceof ZodError) return { error: "Quantidade inválida." };
    console.error("[carrinho]", (e as Error).name); return { error: "Não foi possível atualizar o carrinho. Tente de novo." };
  }
}

/** Da página do produto: o cliente envia só a oferta e a quantidade. */
export async function addToCartAction(_prev: CartActionState, fd: FormData): Promise<CartActionState> {
  const token = await ensureCartToken();
  const ip = await trustedRequestIp();   // R-236: limite de alterações seguidas, conferido antes de qualquer transação
  const r = await run(async () => { assertCartWrite(token, ip); await Cart.addItem(token, null, fd.get("offerId"), Number(fd.get("quantity"))); });
  if (r.ok) await trackCart("add_to_cart", String(fd.get("offerId") ?? ""), Number(fd.get("quantity")));
  return r;
}
/**
 * "Comprar agora" (R-210/R-211): põe a oferta no carrinho com EXATAMENTE a quantidade escolhida (não soma: clique duplo e reenvio dão o
 * mesmo carrinho) e leva ao checkout de sempre. As outras linhas ficam; o checkout avisa quando o pedido as inclui. Erro = mensagem na
 * página do produto, sem sair dela. Só oferta + quantidade vêm do formulário; o carrinho é o do cookie.
 */
export async function buyNowAction(_prev: CartActionState, fd: FormData): Promise<CartActionState> {
  const token = await ensureCartToken();
  const done: { previousQuantity: number; quantity: number }[] = [];
  const ip = await trustedRequestIp();
  const r = await run(async () => { assertBuyNow(token, ip); done.push(await Cart.setItemForBuyNow(token, null, fd.get("offerId"), Number(fd.get("quantity")))); });
  if (!r.ok || !done[0]) return r;
  // funil: conta só o AUMENTO da linha (o clique repetido não vira outro "adicionou"); o analítico nunca impede a compra
  const { previousQuantity, quantity } = done[0];
  const offerId = String(fd.get("offerId") ?? "");   // já validado (UUID existente) pelo `setItemForBuyNow` que acabou de gravar
  if (quantity > previousQuantity) await trackCart("add_to_cart", offerId, quantity - previousQuantity).catch(() => undefined);
  // M-1 (r218): a mesma opção já estava no carrinho com outra quantidade → o checkout avisa a troca
  redirect(buyNowCheckoutHref({ offerId, previousQuantity, quantity }));
}
/** Evento do servidor a partir da oferta REAL (produto derivado no banco, não do formulário). */
async function trackCart(type: "add_to_cart" | "remove_from_cart", offerId: string, quantity?: number) {
  const offer = await db.productOffer.findUnique({ where: { id: offerId }, select: { id: true, productId: true } }).catch(() => null);
  if (!offer) return;
  await recordServerEvent(await analyticsContext(), { type, productId: offer.productId, offerId: offer.id, quantity: Number.isInteger(quantity) && quantity! > 0 ? quantity : null });
}
/** Quantidade exata de um item JÁ no carrinho (24B.1: devolve o erro para a linha em vez de descartá-lo).
 *  Só oferta + quantidade vêm do cliente; `setQuantity` revalida oferta, mínimo, passo, preço e estoque. */
export async function updateCartQuantityAction(offerId: string, quantity: number): Promise<CartActionState> {
  const token = await readCartToken(); if (!token) return { error: "Seu carrinho expirou. Adicione os itens novamente." };
  if (!Number.isInteger(quantity) || quantity < 1) return { error: "Quantidade inválida." };
  const ip = await trustedRequestIp();
  return run(async () => { assertCartWrite(token, ip); await Cart.setQuantity(token, offerId, quantity); });
}
/** R-243: o estoque caiu em uma ou várias linhas → um ajuste só, contado como UMA alteração no limite. O navegador não manda quantidade. */
export async function adjustCartToStockAction(): Promise<CartActionState> {
  const token = await readCartToken(); if (!token) return { ok: true };
  const ip = await trustedRequestIp();
  return run(async () => { assertCartWrite(token, ip); await Cart.adjustToStock(token); });
}
export async function removeCartLineAction(offerId: string): Promise<CartActionState> {
  const token = await readCartToken(); if (!token) return { ok: true };
  const r = await run(async () => { await Cart.removeItem(token, offerId); });
  if (r.ok) await trackCart("remove_from_cart", String(offerId ?? ""));
  return r;
}
export async function applyCouponAction(_prev: CartActionState, fd: FormData): Promise<CartActionState> {
  const token = await ensureCartToken();
  // R-146: cupom com limite por cliente só para quem está na conta — a sessão diz quem é
  const customerId = (await currentCustomer())?.id ?? null;
  // R-149: limite de tentativas também por IP — só o de origem CONFIÁVEL (R-33); sem política, null → só o limite do carrinho
  const ip = await trustedRequestIp();
  return run(async () => { await Cart.applyCoupon(token, fd.get("code"), customerId, ip); });
}
export async function removeCouponAction() {
  const token = await readCartToken(); if (!token) return;
  await run(async () => { await Cart.removeCoupon(token); });
}
