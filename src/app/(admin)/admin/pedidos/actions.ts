"use server";
import { verifyCheckoutSessionAsAdmin } from "@/modules/payments/checkout-charges.service";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAdminAction } from "@/lib/admin-action";
import { requireStepUp } from "@/modules/auth/step-up";
import { fromDecimal } from "@/lib/money";
import { changeOrderStatus, registerShipment, cancelOrder, refundOrder, setInternalNote } from "@/modules/orders/orders.service";
import { verifyPaymentCreation } from "@/modules/payments/payment-creation.service";
import { acknowledgeException, allocateStockForException, verifyExceptionAtGateway } from "@/modules/payments/payment-exceptions.service";
import { collectPickup, markPickupReady, resetPickupCode } from "@/modules/pickup-express";
import { pickupExpressConfig } from "@config/pickup-express";
import { createRateLimiter } from "@/lib/rate-limit";
import { quoteLabelPrice, type LabelPriceResult } from "@/modules/shipping/label-price.service";
import type { BoxFields } from "@/modules/shipping/label-price";
import type { OrderStatus } from "@/generated/prisma/enums";
import { brand } from "@config/brand-text";

const done = (id: string, r: { error?: string }, warning?: string) => { revalidatePath(`/admin/pedidos/${id}`); revalidatePath("/admin/pedidos");
  redirect(`/admin/pedidos/${id}${r.error ? `?erro=${encodeURIComponent(r.error)}` : warning ? `?aviso=${encodeURIComponent(warning)}` : "?ok=1"}`); };

/** R-237 P3: só consulta (nada muda, por isso não revalida a página). Permissão e pedido são conferidos no serviço. */
export async function labelPriceAction(orderId: string, boxes: BoxFields[]): Promise<LabelPriceResult> {
  let result: LabelPriceResult | undefined;
  const r = await runAdminAction(async (u) => { result = await quoteLabelPrice(u, orderId, boxes); });
  return result ?? { ok: false, message: r.error ?? "Não foi possível consultar. Tente de novo." };
}

export async function changeStatusAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await changeOrderStatus(u, id, String(fd.get("status")) as OrderStatus); }));
}
export async function shipmentAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => {
    const cost = String(fd.get("costCents") ?? "").trim();
    await registerShipment(u, id, { provider: fd.get("provider"), serviceName: fd.get("serviceName"), trackingCode: fd.get("trackingCode") || null, costCents: cost ? fromDecimal(cost) : null,
      markShipped: fd.get("markShipped") === "on", trackingProvider: fd.get("trackingProvider") ? String(fd.get("trackingProvider")) : null });
  }));
}
/** Retirada expressa: limite por usuário do painel, além das 5 tentativas por pedido (plano §3.1). O texto digitado nunca vai para log nem URL. */
const pickupLimiter = createRateLimiter({ max: 30, windowMs: 10 * 60_000 });
export async function collectPickupAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  let warning: string | undefined;
  done(id, await runAdminAction(async (u) => {
    if (!pickupLimiter.hit(`retirada:${u.id}`).allowed) return { error: "Muitas conferências seguidas. Aguarde alguns minutos." };
    const r = await collectPickup(u, id, String(fd.get("code") ?? ""), { highValueConfirmed: fd.get("highValueConfirmed") === "on" });
    if (r.outcome === "wrong") return { error: r.locked ? `Bloqueado por ${pickupExpressConfig.maxCodeAttempts} tentativas erradas. Pode ser alguém tentando adivinhar. Fale com o cliente pelo WhatsApp do pedido e, se ele confirmar, gere um código novo.`
      : `Código não confere. Tentativa ${r.attempts} de ${pickupExpressConfig.maxCodeAttempts}. Não entregue. Peça para o motorista confirmar o código com o cliente.` };
    if (r.outcome === "locked") return { error: "Pedido bloqueado por tentativas erradas. Fale com o cliente e gere um código novo." };
    if (r.outcome === "already") warning = "Este pedido já estava entregue. Nada foi alterado.";
  }), warning);
}
export async function resetPickupCodeAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "order.pickup_code_reset");
    await resetPickupCode(u, id);
  }));
}
export async function markPickupReadyAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await markPickupReady(u, id); }));
}
export async function cancelAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await cancelOrder(u, id, String(fd.get("reason") ?? "cancelado pelo administrador")); }));
}
export async function refundAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  let warning: string | undefined;
  done(id, await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "refund.execute");                                      // B1: estorno = ação crítica (código do aplicativo de novo)
    const partial = String(fd.get("amount") ?? "").trim();
    const r = await refundOrder(u, id, partial ? fromDecimal(partial) : undefined, fd.get("k") ? String(fd.get("k")) : undefined);   // chave do formulário: clique duplo = 1 estorno
    if (r.status === "failed") return { error: "O meio de pagamento recusou o estorno. Nada foi devolvido." };
    if (r.status === "manual_pending") return { error: "Sem gateway ativo: o estorno ficou PENDENTE (manual). Devolva pelo meio de pagamento e confirme no pós-venda do pedido." };
    // resultado desconhecido: ATENÇÃO (nem sucesso, nem "não foi possível")
    if (r.status === "unknown") warning = `O Mercado Pago não confirmou o resultado do estorno. NÃO faça outro estorno: o valor ficou reservado e ${brand.the} vai verificar se a devolução foi processada (use “Verificar situação no Mercado Pago”).`;
  }), warning);
}
export async function noteAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await setInternalNote(u, id, String(fd.get("note") ?? "")); }));
}

/** R-37 — "Verificar situação no Mercado Pago" de uma cobrança com resultado não confirmado: só CONSULTA (nunca cobra). */
export async function verifyPaymentCreationAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  let warning: string | undefined;
  done(id, await runAdminAction(async (u) => {
    const r = await verifyPaymentCreation(u, String(fd.get("paymentId") ?? ""));
    if (r.status === "unknown" || r.status === "skipped") warning = r.code === "cooldown" ? "Verificado há poucos segundos — aguarde um instante antes de consultar de novo."
      : "Ainda sem confirmação do Mercado Pago — a ausência na consulta não prova que a cobrança não existe. Não gere outra cobrança; a verificação automática continua.";
  }), warning);
}

/** R-37 — pagamento recebido sem estoque: "Alocar estoque agora" (só com TODO o estoque faltante disponível; senão nada muda). */
export async function allocateExceptionStockAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await allocateStockForException(u, String(fd.get("exceptionId") ?? "")); }));
}

/** R-37 — exceção de pagamento: "Registrar ciência" (auditoria nominal). NÃO encerra a exceção nem libera o envio. */
export async function acknowledgeExceptionAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  done(id, await runAdminAction(async (u) => { await acknowledgeException(u, String(fd.get("exceptionId") ?? ""), String(fd.get("note") ?? "")); }),
    "Ciência registrada. A pendência continua aberta até o estoque ser alocado ou o valor ser devolvido.");
}

/** R-37 — exceção de pagamento: "Verificar devolução no Mercado Pago" — só consulta; encerra apenas com o valor devolvido. */
export async function verifyExceptionAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  let warning: string | undefined;
  done(id, await runAdminAction(async (u) => {
    const r = await verifyExceptionAtGateway(u, String(fd.get("exceptionId") ?? ""));
    if (!r.resolved && !r.already) warning = "O Mercado Pago ainda mostra o valor como recebido. A pendência continua aberta.";
  }), warning);
}

/** Checkout Pro — "Verificar no Mercado Pago" de uma sessão: só CONSULTA (preferência desconhecida + cobranças); nada é criado. */
export async function verifyCheckoutSessionAction(fd: FormData) {
  const id = String(fd.get("orderId"));
  let warning: string | undefined;
  done(id, await runAdminAction(async (u) => {
    const r = await verifyCheckoutSessionAsAdmin(u, String(fd.get("sessionId") ?? ""));
    if (r.charges.status === "skipped") warning = "Verificado há poucos segundos — aguarde um instante antes de consultar de novo.";
    else if (!r.charges.complete) warning = "Consulta inconclusiva (Mercado Pago indisponível ou lista incompleta) — nada foi concluído pela ausência. A verificação automática continua.";
  }), warning);
}
