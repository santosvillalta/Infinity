/**
 * EXECUTAR CANCELAMENTO (Etapa 25) — ação SEPARADA da aprovação. Aprovar a solicitação só decide; aqui acontece o efeito,
 * pelos fluxos que já existem (nada de regra duplicada):
 *  - pedido NÃO pago → `cancelOrderPayment` (cancela cobrança pendente, libera reserva, pedido cancelado);
 *  - pedido pago e NÃO expedido → estorno TOTAL pelo ledger (`requestRefund`, motivo cancelamento). Quando o dinheiro volta,
 *    o fluxo de pagamento move o pedido para "estornado" e — como a mercadoria não saiu — devolve a venda ao estoque
 *    (regra 23B). Sem gateway: estorno fica PENDENTE (manual) e a solicitação continua aprovada (o HOLD segue valendo);
 *  - mercadoria JÁ saiu → recusado: o caminho é devolução (retorno → recebimento → inspeção → estoque).
 * Revalida tudo sob FOR UPDATE do pedido e da solicitação. Idempotente: repetir não cancela/estorna duas vezes.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { recordServerEvent } from "@/modules/analytics/collect";
import { sendAfterSalesEmail, sendOrderEmail } from "@/modules/notifications/notifications.service";
import { cancelOrderPayment, orderHasLeftStock } from "@/modules/payments/payments.service";
import { completeApprovedCancellations, requestRefund, type RefundOutcome } from "@/modules/payments/refunds.service";

const schema = z.object({ requestId: z.string().uuid(), idempotencyKey: z.string().min(8).max(80) }).strict();

export type CancellationOutcome =
  | { kind: "cancelled" }                       // pedido não pago: cancelado
  | { kind: "refund"; refund: RefundOutcome }   // pedido pago: estorno total (concluído, pendente manual ou falhou)
  | { kind: "already_done" };

/**
 * `beforeRefund` (B1 — revisão do #69, B-7/B-8): a reautenticação do estorno, chamada DEPOIS de decidido o plano sob a trava e de
 * conferida a permissão do efeito, e ANTES de qualquer efeito. Cancelamento não pago não a chama (é operação, como em Pedidos).
 */
export async function executeCancellation(user: SessionUser, raw: unknown, opts: { beforeRefund: () => Promise<void> }): Promise<CancellationOutcome> {
  // 2ª revisão do #69 (N-5): OBRIGATÓRIO — quem chama diz o que roda antes do estorno (no painel, a reautenticação). Sem isso, recusa
  // antes de ler qualquer coisa (lado seguro também para chamada sem tipos)
  if (typeof opts?.beforeRefund !== "function") throw new Error("Cancelamento: a reautenticação antes do estorno não foi informada.");
  // 26A.0: a permissão é a do EFEITO. Pedido não pago = operação (orders.status); pago = dinheiro (refunds.execute,
  // revalidada dentro de requestRefund). Sem nenhuma das duas, falha antes de ler qualquer coisa (fail closed).
  if (!hasPermission(user, "orders.status") && !hasPermission(user, "refunds.execute")) requirePermission(user, "refunds.execute");
  const i = schema.parse(raw);
  const r0 = await db.afterSalesRequest.findUnique({ where: { id: i.requestId }, select: { orderId: true } });
  if (!r0) throw new NotFoundError("Solicitação");
  const plan = await db.$transaction(async (tx) => {
    const [o] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM orders WHERE id = ${r0.orderId}::uuid FOR UPDATE`;
    const [r] = await tx.$queryRaw<{ type: string; status: string }[]>`SELECT type, status FROM after_sales_requests WHERE id = ${i.requestId}::uuid FOR UPDATE`;
    if (r.type !== "cancel") throw new ConflictError("Esta solicitação não é de cancelamento.", "requestId");
    if (r.status === "completed" || o.status === "cancelled" || o.status === "refunded") return "done" as const;
    if (r.status !== "approved") throw new ConflictError("Aprove a solicitação antes de executar o cancelamento.", "requestId");
    // a expedição não acontece com o hold ativo, mas revalida mesmo assim (defesa em profundidade)
    const left = await tx.shipment.count({ where: { orderId: r0.orderId, OR: [{ status: { in: ["posted", "in_transit", "delivered", "returned", "lost"] } }, { postedAt: { not: null } }] } });
    if (left || o.status === "shipped" || o.status === "delivered") throw new ConflictError("A mercadoria já saiu: use o fluxo de devolução (retorno, recebimento e inspeção).", "requestId");
    return o.status === "awaiting_payment" ? "cancel" as const : "refund" as const;
  });
  if (plan === "done") {
    // R-38: pedido já estornado (ex.: parte no painel do gateway + parte pelo ledger, confirmado por webhook) — o retry converge
    // a solicitação aprovada pelas mesmas regras da conclusão (sem POST novo, sem associação inventada)
    await completeApprovedCancellations(r0.orderId, user);
    return { kind: "already_done" };
  }
  requirePermission(user, plan === "cancel" ? "orders.status" : "refunds.execute");
  if (plan === "refund") await opts.beforeRefund();
  if (await orderHasLeftStock(r0.orderId)) throw new ConflictError("A mercadoria já saiu: use o fluxo de devolução.", "requestId");

  if (plan === "cancel") {
    await cancelOrderPayment(user, r0.orderId, "cancelamento solicitado pelo cliente e aprovado");
    await db.$transaction(async (tx) => {
      const moved = await tx.afterSalesRequest.updateMany({ where: { id: i.requestId, status: "approved" }, data: { status: "completed", resolvedAt: new Date(), updatedAt: new Date(), version: { increment: 1 } } });
      if (moved.count) await audit({ actorType: "user", actorId: user.id, action: "after_sales.status.completed", entityType: "after_sales_request", entityId: i.requestId,
        before: { status: "approved" }, after: { status: "completed", orderId: r0.orderId, cause: "order_cancelled" } }, tx);
    });
    await sendOrderEmail(r0.orderId, "order_cancelled").catch(() => undefined);
    await sendAfterSalesEmail(i.requestId).catch(() => undefined);
    await recordServerEvent({}, { type: "cancellation_executed", meta: { path: "unpaid" } });
    return { kind: "cancelled" };
  }
  // pago e não expedido: estorno TOTAL pelo ledger (teto = pago − estornos anteriores); o resto é o fluxo de pagamento
  const refund = await requestRefund(user, { orderId: r0.orderId, reason: "cancellation", afterSalesRequestId: i.requestId, idempotencyKey: i.idempotencyKey });
  if (refund.status === "succeeded") {
    await sendOrderEmail(r0.orderId, "order_refunded").catch(() => undefined);
    await sendAfterSalesEmail(i.requestId).catch(() => undefined);
  }
  await recordServerEvent({}, { type: "cancellation_executed", meta: { path: "paid", refund: refund.status } });
  return { kind: "refund", refund };
}
