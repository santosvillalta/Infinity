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
import { createAfterSalesRequestFromOrderLink } from "@/modules/after-sales/after-sales.service";
import { afterSalesNextStep } from "@/modules/after-sales/after-sales-model";
import { storeContact } from "@/modules/catalog/catalog.service";
import { recordServerEvent } from "@/modules/analytics/collect";
import type { AfterSalesState } from "@/app/(storefront)/minha-conta/pedidos/[numero]/actions";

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
    if (e instanceof DomainError) {
      // R-89 (revisão do PR #49, B-2): recusa por cobrança em andamento → a página passa a mostrar esse estado (sem link)
      if (/^[0-9a-f-]{36}$/i.test(orderId)) revalidatePath(`/pedido/${orderId}`);
      return { error: e.message };
    }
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

/**
 * R-87 (lei: CDC art. 49; Decreto 7.962 art. 5º §§1º e 4º) — quem comprou SEM conta pede cancelamento, troca ou devolução
 * pela página do pedido. Acesso: a permissão DESTE pedido (navegador da compra ou consulta com código) ou a conta dona de
 * pedido feito com ela. Só tipo, motivo e texto curto vêm do formulário. Confirmação imediata: "recebida" + próximo passo.
 */
export async function requestOrderAfterSalesAction(orderId: string, input: { orderNumber: string; type: string; reason: string; details?: string }): Promise<AfterSalesState> {
  try {
    const owned = parseOwnedOrders((await cookies()).get(ORDERS_COOKIE)?.value);
    const customer = await currentCustomer();
    const r = await createAfterSalesRequestFromOrderLink({ ownedOrderIds: owned, customerId: customer?.id ?? null }, orderId, { type: input.type, reason: input.reason, ...(input.details ? { details: input.details } : {}) });
    if (r.status === "created") {
      try { await recordServerEvent(await analyticsContext({ create: false }), { type: "after_sales_submitted", meta: { type: String(input.type), reason: String(input.reason) } }); } catch { /* não bloqueia */ }
    }
    revalidatePath(`/pedido/${orderId}`);
    // R-103: desistência com o pedido a caminho → o texto definido ("Registramos sua desistência…") + onde chega a confirmação
    if (r.beforeDelivery) return { ok: true, existing: r.status === "existing", message: r.status === "existing"
      ? `Você já tinha uma desistência registrada — ela continua valendo. ${afterSalesNextStep("return", { whatsappUrl: null, email: null, supportUrl: "" }, false, true).next}`
      : `${afterSalesNextStep("return", { whatsappUrl: null, email: null, supportUrl: "" }, false, true).next} A confirmação vai para o e-mail da compra.` };
    const contact = await storeContact().catch(() => null);
    const ns = afterSalesNextStep(String(input.type), { whatsappUrl: contact?.whatsappUrl ?? null, email: contact?.email ?? null, supportUrl: "/institucional/contato" }, false);
    const head = r.status === "existing" ? "Você já tinha uma solicitação em andamento — ela continua valendo." : "Solicitação recebida. A confirmação vai para o e-mail da compra.";
    return { ok: true, existing: r.status === "existing", message: [head, ns.next, ns.photos].filter(Boolean).join(" ") };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, error: "Confira as opções escolhidas." };
    if (e instanceof DomainError) return { ok: false, error: e.message };
    console.error("[pós-venda] solicitação pela página do pedido", (e as Error)?.name ?? "erro");   // sem dados do pedido/cliente no log
    return { ok: false, error: "Não foi possível registrar agora. Nada foi alterado — tente de novo em instantes." };
  }
}
