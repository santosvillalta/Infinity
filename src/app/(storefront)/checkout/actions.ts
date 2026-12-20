"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { ORDERS_COOKIE, addOwnedOrder, grantsOrderCookie, ordersCookieOptions } from "@/modules/orders/order-access";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { trustedRequestIp } from "@/lib/request-ip";
import { readCartToken } from "@/modules/cart/cart.session";
import { placeOrder, CheckoutBlockedError, CheckoutChangedError, getCheckoutSummary, getCheckoutReview, type CheckoutReview } from "@/modules/checkout/checkout.service";
import { InsufficientStockError } from "@/modules/inventory/inventory.service";
import { allowUnquotedShipping, ShippingUnavailableError, zipSchema } from "@/modules/shipping/shipping.service";
import { checkoutRequestSchema, stepForField, toCheckoutInput, type CheckoutStep } from "@/modules/checkout/checkout-request";
import { currentCustomer } from "@/lib/customer-session";
import { currentPartner } from "@/modules/partners/partner.session";
import { analyticsContext } from "@/modules/analytics/session";
import { recordOrderEvents } from "@/modules/analytics/collect";

export type CheckoutState = {
  error?: string; field?: string | null; step?: CheckoutStep; issues?: string[];
  /** "price" | "shipping" | "cart": a tela recarrega a revisão/entrega e destaca o que mudou */
  changed?: "price" | "shipping" | "cart"; changedOfferIds?: string[];
};

/** Cotação e revisão podem chamar a transportadora; pedido cria reserva de estoque. Limites por IP (instância única — ver lib/rate-limit). */
const quoteLimiter = createRateLimiter({ max: 30, windowMs: 60_000 });
const orderLimiter = createRateLimiter({ max: 10, windowMs: 10 * 60_000 });
/** R-33: chave por IP só de origem CONFIÁVEL; sem política (null) o limite por IP é pulado (chave comum trancaria todos). */
const underIpLimit = async (limiter: typeof quoteLimiter, prefix: string) => { const ip = await trustedRequestIp(); return !ip || limiter.hit(`${prefix}:${ip}`).allowed; };
const LIMIT = "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.";

export type ShippingOptionView = { id: string; name: string; priceCents: number; priceStatus: "quoted" | "free" | "not_quoted"; etaDays: number | null; estimated: boolean; note: string | null; pickupClosed: boolean; priceLabel: string | null };
export type ShippingQuoteState =
  | { ok: true; zip: string; options: ShippingOptionView[]; unavailableReason: string | null; unquotedAllowed: boolean; dispatchDays: number | null; pickupNotice: string | null }
  | { ok: false; field: "zip" | "limit" | "cart" | "server"; message: string };

/** Etapa "Entrega": só o CEP vem do navegador; volumes, subtotal e opções são do servidor (mesmo caminho do pedido). */
export async function checkoutShippingAction(rawZip: string): Promise<ShippingQuoteState> {
  const zip = zipSchema.safeParse(String(rawZip ?? ""));
  if (!zip.success) return { ok: false, field: "zip", message: "Informe um CEP com 8 dígitos." };
  if (!(await underIpLimit(quoteLimiter, "frete-checkout"))) return { ok: false, field: "limit", message: LIMIT };
  const token = await readCartToken();
  if (!token) return { ok: false, field: "cart", message: "Seu carrinho está vazio." };
  try {
    const s = await getCheckoutSummary(token, (await currentCustomer())?.id ?? null, zip.data, await currentPartner());
    if (s.empty) return { ok: false, field: "cart", message: "Seu carrinho está vazio." };
    return { ok: true, zip: zip.data, unavailableReason: s.shippingUnavailableReason, dispatchDays: s.dispatchDays, pickupNotice: s.pickupNotice, unquotedAllowed: s.shippingOptions.length === 0 && (await allowUnquotedShipping()),
      options: s.shippingOptions.map((o) => ({ id: o.id, name: o.displayName, priceCents: o.priceCents, priceStatus: o.priceStatus, etaDays: o.etaDays, estimated: o.estimated, note: o.note ?? null, pickupClosed: o.pickupClosed ?? false, priceLabel: o.priceLabel ?? null })) };
  } catch (e) {
    console.error("[checkout] frete", (e as Error).name);
    return { ok: false, field: "server", message: "Não foi possível calcular o frete agora. Tente de novo em instantes." };
  }
}

export type ReviewState = { ok: true; review: CheckoutReview } | { ok: false; field: string | null; step: CheckoutStep; message: string; issues?: string[] };

/** Etapa "Revisão": valores recalculados no servidor, com o frete RECOTADO a partir do id escolhido. */
export async function checkoutReviewAction(rawZip: string, shippingOptionId: string | null): Promise<ReviewState> {
  if (!(await underIpLimit(quoteLimiter, "frete-checkout"))) return { ok: false, field: null, step: 4, message: LIMIT };
  const token = await readCartToken();
  if (!token) return { ok: false, field: "cart", step: 4, message: "Seu carrinho está vazio." };
  try {
    const review = await getCheckoutReview(token, (await currentCustomer())?.id ?? null, String(rawZip ?? ""), typeof shippingOptionId === "string" ? shippingOptionId.slice(0, 120) : null, await currentPartner());
    if (review.empty) return { ok: false, field: "cart", step: 4, message: "Seu carrinho está vazio." };
    if (!review.ready) return { ok: false, field: "cart", step: 4, message: "Revise seu carrinho antes de continuar.", issues: review.issues };
    return { ok: true, review };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, field: "zip", step: 2, message: "Informe um CEP com 8 dígitos." };
    if (e instanceof ShippingUnavailableError) return { ok: false, field: "shipping", step: 2, message: e.message };
    if (e instanceof DomainError && e.field === "shipping") return { ok: false, field: "shipping", step: 2, message: "Calcule novamente as opções de entrega." };
    if (e instanceof DomainError) return { ok: false, field: e.field ?? null, step: 4, message: e.message };
    console.error("[checkout] revisão", (e as Error).name);
    return { ok: false, field: null, step: 4, message: "Não foi possível atualizar a revisão agora. Tente de novo em instantes." };
  }
}

/**
 * Finalizar pedido. Entrada = objeto validado por schema ESTRITO (campo extra → recusado). Nenhum valor monetário
 * é usado para cobrar: `placeOrder` recalcula tudo, recota o frete e recusa se divergir do que foi revisado.
 * Idempotente pela chave gerada na abertura da tela (retry/duplo clique devolvem o mesmo pedido).
 */
export async function placeOrderAction(raw: unknown): Promise<CheckoutState> {
  const parsed = checkoutRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path ?? [];
    const field = String(path[0] === "contact" || path[0] === "address" ? path[1] ?? path[0] : path[0] ?? "");
    return { error: "Confira os dados informados.", field, step: stepForField(field) };
  }
  if (!(await underIpLimit(orderLimiter, "pedido"))) return { error: LIMIT, step: 4 };
  const token = await readCartToken();
  if (!token) return { error: "Seu carrinho está vazio.", step: 4, changed: "cart" };

  let orderId = ""; let loggedIn = false; let grant = false;
  try {
    // conta logada (24B.2): o pedido é da conta e vai para o e-mail COMPROVADO dela (não o digitado); preço/frete seguem do servidor
    const customer = await currentCustomer();
    loggedIn = !!customer;
    const input = toCheckoutInput(parsed.data);
    // Arq 51: o parceiro do cookie (conferido de novo aqui e revalidado sob a trava no pedido)
    const placed = await placeOrder(token, customer?.id ?? null, customer ? { ...input, email: customer.email } : input, await currentPartner());
    orderId = placed.orderId;
    grant = grantsOrderCookie({ loggedIn, reused: placed.reused, withoutAccount: placed.withoutAccount });
  } catch (e) {
    if (e instanceof CheckoutChangedError) return { error: e.message, field: e.field, step: e.reason === "shipping" ? 2 : 4, changed: e.reason, changedOfferIds: e.changedOfferIds };
    if (e instanceof CheckoutBlockedError) return { error: "Revise seu carrinho antes de continuar.", issues: e.issues, step: 4, changed: "cart" };
    if (e instanceof InsufficientStockError) return { error: "Esta quantidade não está mais disponível. Ajuste no carrinho.", step: 4, changed: "cart" };
    if (e instanceof ShippingUnavailableError) return { error: e.message, field: "shipping", step: 2 };
    if (e instanceof DomainError && e.field === "shipping") return { error: "Calcule novamente as opções de entrega.", field: "shipping", step: 2, changed: "shipping" };
    if (e instanceof DomainError) return { error: e.message, field: e.field ?? null, step: stepForField(e.field) };
    if (e instanceof ZodError) {
      const path = e.issues[0]?.path ?? []; const field = String(path[0] === "address" ? path[1] : path[0] ?? "");
      return { error: "Confira os dados informados.", field, step: stepForField(field) };
    }
    console.error("[checkout] pedido", (e as Error).name);   // sem dados do cliente no log
    return { error: "Não foi possível concluir o pedido agora. Tente novamente — se o pedido já tiver sido criado, ele não será duplicado.", step: 4 };
  }
  await recordOrderEvents(await analyticsContext(), "order_placed", orderId);   // idempotente por pedido+item
  // o navegador que criou o pedido pode abrir a página dele; um link vazado sozinho não abre (Etapa 21). R-96: com a conta, a
  // sessão dela já dá o acesso — nenhuma permissão portadora que sobreviveria ao "Sair"; exceção: pedido repetido feito sem
  // conta (achado 6 da revisão dos baixos — `grantsOrderCookie`)
  if (grant) {
    const jar = await cookies();
    jar.set(ORDERS_COOKIE, addOwnedOrder(jar.get(ORDERS_COOKIE)?.value, orderId), ordersCookieOptions());
  }
  redirect(`/pedido/${orderId}${parsed.data.paymentMethod ? `?pagamento=${parsed.data.paymentMethod}` : ""}`);
}
