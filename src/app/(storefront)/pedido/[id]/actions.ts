"use server";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { payOrderAs, verifyPaymentAsCustomer } from "@/modules/payments/payments.service";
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
