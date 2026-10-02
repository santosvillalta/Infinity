"use server";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { payOrderAs, verifyPaymentAsCustomer } from "@/modules/payments/payments.service";
import { openCheckoutSessionAs, verifyCheckoutProAsCustomer } from "@/modules/payments/checkout-charges.service";
import { cookies } from "next/headers";
import { parseOwnedOrders, ORDERS_COOKIE } from "@/modules/orders/order-access";
import { analyticsContext } from "@/modules/analytics/session";
import { recordOrderEvents } from "@/modules/analytics/collect";
import { currentCustomer } from "@/lib/customer-session";

export type PayState = { error?: string; ok?: boolean };

/** O navegador envia método, parcelas e (para cartão) o token do gateway. Nunca valor nem número de cartão.
 *  Acesso: pedido criado/comprovado neste navegador ou conta dona (24B.2) — e-mail sozinho não basta. */
export async function payOrderAction(_prev: PayState, fd: FormData): Promise<PayState> {
  try {
    const owned = parseOwnedOrders((await cookies()).get(ORDERS_COOKIE)?.value);
    const customer = await currentCustomer();
    await payOrderAs({ ownedOrderIds: owned, customerId: customer?.id ?? null },
      { orderId: fd.get("orderId"), method: fd.get("method"), installments: Number(fd.get("installments") ?? 1), cardToken: fd.get("cardToken") || undefined });
    await recordOrderEvents(await analyticsContext({ create: false }), "payment_started", String(fd.get("orderId")));
    revalidatePath(`/pedido/${fd.get("orderId")}`);
    return { ok: true };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    if (e instanceof ZodError) return { error: "Escolha uma forma de pagamento válida." };
    console.error("[pagamento]", (e as Error).name);   // sem dados do cliente/cartão no log
    return { error: "Não foi possível concluir o pagamento. Tente novamente ou escolha outra forma." };
  }
}

/**
 * R-37 — "Verificar agora" de uma cobrança com resultado ainda não confirmado: só CONSULTA o gateway (intervalo mínimo entre
 * consultas); nunca cria cobrança. Mesmo acesso do pagamento (pedido deste navegador ou conta dona).
 */
export async function verifyPaymentAction(_prev: PayState, fd: FormData): Promise<PayState> {
  try {
    const owned = parseOwnedOrders((await cookies()).get(ORDERS_COOKIE)?.value);
    const customer = await currentCustomer();
    await verifyPaymentAsCustomer({ ownedOrderIds: owned, customerId: customer?.id ?? null }, String(fd.get("orderId") ?? ""));
    revalidatePath(`/pedido/${fd.get("orderId")}`);
    return { ok: true };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[pagamento:verificar]", (e as Error).name);
    return { error: "Não foi possível verificar agora. Seu pagamento continua sendo confirmado — tente de novo em instantes." };
  }
}

export type CheckoutProState = { error?: string; url?: string | null; state?: string };

/**
 * Checkout Pro — "Pagar com Mercado Pago": abre (ou reaproveita) a sessão do pedido e devolve o link do Mercado Pago, que o
 * navegador abre por NAVEGAÇÃO (não por envio de formulário — a CSP `form-action 'self'` continua mínima). Nunca recebe
 * valor nem dado de cartão: o pagamento acontece na página do Mercado Pago. Mesmo acesso do pagamento (24B.2) + limite.
 *
 * Mensagens (revisão do PR #9): "nada foi cobrado" só quando o serviço PROVA que nada saiu (as próprias mensagens dos erros de
 * domínio dizem isso quando é o caso). Resultado incerto (falha depois de gravar a sessão, erro inesperado) preserva a sessão
 * e orienta a aguardar/verificar — nunca a pagar de novo. Analytics é acessório: falha nele nunca vira erro do pagamento.
 */
export async function openCheckoutProAction(_prev: CheckoutProState, fd: FormData): Promise<CheckoutProState> {
  const orderId = String(fd.get("orderId") ?? "");
  try {
    const owned = parseOwnedOrders((await cookies()).get(ORDERS_COOKIE)?.value);
    const customer = await currentCustomer();
    const v = await openCheckoutSessionAs({ ownedOrderIds: owned, customerId: customer?.id ?? null }, orderId);
    try { await recordOrderEvents(await analyticsContext({ create: false }), "payment_started", orderId); }
    catch (e) { console.error("[pagamento:checkout-pro:analytics]", (e as Error).name); }
    revalidatePath(`/pedido/${orderId}`);
    return { url: v.checkoutUrl, state: v.state };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[pagamento:checkout-pro]", (e as Error).name);   // sem dados do cliente no log
    if (/^[0-9a-f-]{36}$/i.test(orderId)) revalidatePath(`/pedido/${orderId}`);   // a página passa a mostrar a sessão, se ela existir
    return { error: CHECKOUT_PRO_UNCERTAIN };
  }
}

/** Resultado incerto ao abrir o pagamento: nunca afirma que nada foi cobrado; nunca incentiva pagar de novo. */
const CHECKOUT_PRO_UNCERTAIN = "Não conseguimos confirmar agora a abertura do pagamento. Se você já pagou no Mercado Pago, não pague de novo — a confirmação chega automaticamente. Atualize esta página em instantes ou use “Verificar agora”.";

/** Checkout Pro — "Verificar agora": só CONSULTA o Mercado Pago (intervalo mínimo + limite); nunca cria preferência/cobrança. */
export async function verifyCheckoutProAction(_prev: CheckoutProState, fd: FormData): Promise<CheckoutProState> {
  try {
    const owned = parseOwnedOrders((await cookies()).get(ORDERS_COOKIE)?.value);
    const customer = await currentCustomer();
    const orderId = String(fd.get("orderId") ?? "");
    await verifyCheckoutProAsCustomer({ ownedOrderIds: owned, customerId: customer?.id ?? null }, orderId);
    revalidatePath(`/pedido/${orderId}`);
    return {};
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    console.error("[pagamento:checkout-pro:verificar]", (e as Error).name);
    return { error: "Não foi possível verificar agora. Seu pagamento continua sendo confirmado — tente de novo em instantes." };
  }
}
