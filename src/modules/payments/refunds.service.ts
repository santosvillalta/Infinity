/**
 * ESTORNO (Etapa 25) — ledger `payment_refunds`. Estorno = DINHEIRO; não é devolução nem estoque.
 *  - teto calculado NO SERVIDOR sob FOR UPDATE (pedido → pagamento): pago − estornos vivos (processando/concluído/manual);
 *    devolução: também ≤ valor líquido dos itens RECEBIDOS (snapshot do pedido, desconto rateado, frete fora — NEEDS_REVIEW);
 *  - idempotência: `idempotency_key` única (clique duplo/retry = o mesmo estorno); gateway recebe a chave do estorno;
 *  - trigger `payment_refunds_within_paid` como 2ª barreira;
 *  - sem gateway configurado → `manual_pending` (alguém devolve fora do sistema e confirma) — sucesso nunca é inventado;
 *  - falha do gateway → `failed` (libera o teto; nada devolvido);
 *  - status do PAGAMENTO só muda quando o estorno CONCLUI (parcial/total) — pelo `applyPaymentStatus` de sempre, que mantém a
 *    regra da 23B: pedido que já saiu não repõe estoque; retorno físico só por devolução → recebimento → inspeção.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { recordServerEvent } from "@/modules/analytics/collect";
import { sendRefundEmail } from "@/modules/notifications/notifications.service";
import { applyPaymentStatus, getGateway } from "./payments.service";

type Tx = Prisma.TransactionClient;
export const ACTIVE_REFUND_STATUSES = ["processing", "succeeded", "manual_pending"] as const;
export const REFUND_REASONS = ["cancellation", "return", "adjustment"] as const;

type LockedPayment = { id: string; status: string; amount_cents: number; gateway: string; external_id: string | null };
/** Trava pedido → pagamento reembolsável mais recente (ORDEM DE LOCK). */
async function lockOrderPayment(tx: Tx, orderId: string): Promise<LockedPayment | null> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  const [p] = await tx.$queryRaw<LockedPayment[]>`SELECT id, status::text AS status, amount_cents, gateway, external_id FROM payments
    WHERE order_id = ${orderId}::uuid AND status IN ('approved','partially_refunded') ORDER BY created_at DESC LIMIT 1 FOR UPDATE`;
  return p ?? null;
}

async function sums(tx: Tx | typeof db, where: Prisma.PaymentRefundWhereInput) {
  const rows = await tx.paymentRefund.groupBy({ by: ["status"], where, _sum: { amountCents: true } });
  const by = (s: string) => rows.find((r) => r.status === s)?._sum.amountCents ?? 0;
  return { succeeded: by("succeeded"), processing: by("processing"), manual: by("manual_pending"), active: by("succeeded") + by("processing") + by("manual_pending") };
}

/**
 * Teto de estorno de uma DEVOLUÇÃO: valor líquido pago pelos itens RECEBIDOS (quantidade recebida × preço do snapshot,
 * com o desconto do pedido rateado pelo valor do item). Frete fora (política não definida — NEEDS_REVIEW).
 */
export async function returnRefundCeiling(returnCaseId: string, tx: Tx | typeof db = db) {
  const rc = await tx.returnCase.findUnique({ where: { id: returnCaseId }, select: { status: true, order: { select: { subtotalCents: true, discountCents: true } },
    items: { select: { quantityReceived: true, orderItem: { select: { quantity: true, totalCents: true } } } } } });
  if (!rc) throw new NotFoundError("Devolução");
  let cents = 0;
  for (const it of rc.items) {
    const received = it.quantityReceived ?? 0;
    if (!received || !it.orderItem.quantity) continue;
    const discountShare = rc.order.subtotalCents > 0 ? Math.floor((rc.order.discountCents * it.orderItem.totalCents) / rc.order.subtotalCents) : 0;
    const netItem = Math.max(0, it.orderItem.totalCents - discountShare);
    cents += Math.floor((netItem * Math.min(received, it.orderItem.quantity)) / it.orderItem.quantity);
  }
  return { cents, status: rc.status };
}

/** Resumo para as telas (painel e cliente). */
export async function refundSummary(orderId: string) {
  const p = await db.payment.findFirst({ where: { orderId, status: { in: ["approved", "partially_refunded", "refunded"] } }, orderBy: { createdAt: "desc" }, select: { id: true, amountCents: true, gateway: true, status: true } });
  if (!p) return null;
  const s = await sums(db, { paymentId: p.id });
  return { paymentId: p.id, paidCents: p.amountCents, ...s, availableCents: Math.max(0, p.amountCents - s.active), gateway: p.gateway, paymentStatus: p.status };
}

export const refundRequestSchema = z.object({
  orderId: z.string().uuid(),
  /** vazio = o máximo permitido (calculado no servidor) */
  amountCents: z.coerce.number().int().positive().optional(),
  reason: z.enum(REFUND_REASONS),
  afterSalesRequestId: z.string().uuid().optional(),
  returnCaseId: z.string().uuid().optional(),
  /** gerada no servidor ao renderizar o formulário; repetir = o mesmo estorno */
  idempotencyKey: z.string().min(8).max(80),
}).strict();

export type RefundOutcome = { refundId: string; status: "succeeded" | "failed" | "manual_pending" | "processing"; amountCents: number; reused: boolean };

export async function requestRefund(user: SessionUser, raw: unknown): Promise<RefundOutcome> {
  requirePermission(user, "refunds.execute");
  const i = refundRequestSchema.parse(raw);
  if (i.reason === "return" && !i.returnCaseId) throw new ValidationError("Estorno de devolução precisa da devolução.", "returnCaseId");
  const prepared = await db.$transaction(async (tx) => {
    // pedido travado ANTES de olhar a chave: o 2º clique simultâneo espera e reencontra o estorno do 1º
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${i.orderId}::uuid FOR UPDATE`;
    const again = await tx.paymentRefund.findUnique({ where: { idempotencyKey: i.idempotencyKey } });
    if (again) {
      if (again.orderId !== i.orderId) throw new ConflictError("Chave de estorno já usada em outro pedido.", "idempotencyKey");
      return { refund: again, reused: true, externalId: null as string | null, gatewayId: "" };
    }
    const p = await lockOrderPayment(tx, i.orderId);
    if (!p) throw new ConflictError("Não há pagamento aprovado para estornar.", "payment");
    const s = await sums(tx, { paymentId: p.id });
    let ceiling = p.amount_cents - s.active;
    if (i.reason === "return") {
      const rc = await tx.returnCase.findUnique({ where: { id: i.returnCaseId! }, select: { orderId: true, status: true } });
      if (!rc || rc.orderId !== i.orderId) throw new NotFoundError("Devolução");
      // preferência aprovada: estorno de devolução só depois do RECEBIMENTO (inspeção pode estar em curso)
      if (!["received", "inspecting", "resolved"].includes(rc.status)) throw new ConflictError("Registre o recebimento da devolução antes de estornar.", "returnCaseId");
      const c = await returnRefundCeiling(i.returnCaseId!, tx);
      const already = await sums(tx, { returnCaseId: i.returnCaseId! });
      ceiling = Math.min(ceiling, c.cents - already.active);
    }
    if (ceiling <= 0) throw new ConflictError("Não há valor disponível para estornar.", "amountCents");
    const amount = i.amountCents ?? ceiling;
    if (amount > ceiling) throw new ValidationError(`Valor acima do máximo permitido (${(ceiling / 100).toFixed(2).replace(".", ",")}).`, "amountCents");
    const gateway = getGateway(p.gateway);
    const mode = gateway.isConfigured() && p.external_id ? "gateway" : "manual";
    const refund = await tx.paymentRefund.create({ data: { paymentId: p.id, orderId: i.orderId, afterSalesRequestId: i.afterSalesRequestId ?? null, returnCaseId: i.returnCaseId ?? null,
      amountCents: amount, status: mode === "gateway" ? "processing" : "manual_pending", mode, reason: i.reason, idempotencyKey: i.idempotencyKey, requestedBy: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "refund.requested", entityType: "order", entityId: i.orderId,
      before: { paidCents: p.amount_cents, refundedActiveCents: s.active, availableCents: p.amount_cents - s.active },
      after: { refundId: refund.id, amountCents: amount, mode, reason: i.reason, returnCaseId: i.returnCaseId ?? null, afterSalesRequestId: i.afterSalesRequestId ?? null } }, tx);
    return { refund, reused: false, externalId: p.external_id, gatewayId: p.gateway };
  }).catch(async (e) => {
    // 2ª barreira: a mesma chave em pedido já travado por outra rota → devolve o existente, nunca um segundo estorno
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ex = await db.paymentRefund.findUnique({ where: { idempotencyKey: i.idempotencyKey } });
      if (ex && ex.orderId === i.orderId) return { refund: ex, reused: true, externalId: null as string | null, gatewayId: "" };
    }
    throw e;
  });
  const r = prepared.refund;
  if (prepared.reused) return { refundId: r.id, status: r.status as RefundOutcome["status"], amountCents: r.amountCents, reused: true };
  await recordServerEvent({}, { type: "refund_requested", meta: { reason: i.reason, mode: r.mode } });
  await sendRefundEmail(r.id, "requested").catch(() => undefined);
  if (r.mode === "manual") return { refundId: r.id, status: "manual_pending", amountCents: r.amountCents, reused: false };

  // chamada EXTERNA fora da transação (sem segurar lock); chave = id do estorno → retry não duplica no gateway
  try {
    const g = await getGateway(prepared.gatewayId).refund(prepared.externalId!, r.amountCents, `refund-${r.id}`);
    await db.paymentRefund.update({ where: { id: r.id }, data: { status: "succeeded", externalId: g.externalId ?? null, completedAt: new Date(), updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "refund.succeeded", entityType: "order", entityId: r.orderId, after: { refundId: r.id, amountCents: r.amountCents } });
    await afterRefundCompleted(r.id, user);
    return { refundId: r.id, status: "succeeded", amountCents: r.amountCents, reused: false };
  } catch (e) {
    await db.paymentRefund.update({ where: { id: r.id }, data: { status: "failed", failureCode: "gateway_error", updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "refund.failed", entityType: "order", entityId: r.orderId, after: { refundId: r.id, error: (e as Error)?.name ?? "erro" } });
    return { refundId: r.id, status: "failed", amountCents: r.amountCents, reused: false };
  }
}

/** Efeitos de um estorno CONCLUÍDO: status do pagamento (parcial/total) pelo fluxo de sempre; aviso; fecha cancelamento. */
async function afterRefundCompleted(refundId: string, user: SessionUser | null) {
  const r = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, select: { paymentId: true, orderId: true, afterSalesRequestId: true, reason: true, amountCents: true, payment: { select: { amountCents: true, status: true } } } });
  const s = await sums(db, { paymentId: r.paymentId });
  const next = s.succeeded >= r.payment.amountCents ? "refunded" : "partially_refunded";
  // contrato de auditoria existente (Etapa 14): todo estorno CONCLUÍDO continua gerando `payment.refunded` no pagamento
  await audit({ actorType: user ? "user" : "system", actorId: user?.id ?? null, action: "payment.refunded", entityType: "payment", entityId: r.paymentId,
    after: { refundId, refundedCents: r.amountCents, partial: next === "partially_refunded" } });
  if (r.payment.status !== next) await applyPaymentStatus(r.paymentId, next, { source: "refund", raw: { refundId } });
  await recordServerEvent({}, { type: "refund_completed", meta: { reason: r.reason } });
  await sendRefundEmail(refundId, "completed").catch(() => undefined);
  // cancelamento aprovado cujo efeito (estorno total) concluiu → a solicitação é concluída pelo sistema
  if (r.reason === "cancellation" && r.afterSalesRequestId && next === "refunded") {
    await db.$transaction(async (tx) => {
      const moved = await tx.afterSalesRequest.updateMany({ where: { id: r.afterSalesRequestId!, type: "cancel", status: "approved" }, data: { status: "completed", resolvedAt: new Date(), updatedAt: new Date(), version: { increment: 1 } } });
      if (moved.count) await audit({ actorType: user ? "user" : "system", actorId: user?.id ?? null, action: "after_sales.status.completed", entityType: "after_sales_request", entityId: r.afterSalesRequestId!,
        before: { status: "approved" }, after: { status: "completed", orderId: r.orderId, cause: "refund_completed" } }, tx);
    });
  }
}

/** Estorno MANUAL: alguém devolveu o dinheiro fora do sistema e confirma aqui. Idempotente. */
export async function confirmManualRefund(user: SessionUser, refundId: string) {
  requirePermission(user, "refunds.execute");
  if (!z.string().uuid().safeParse(refundId).success) throw new NotFoundError("Estorno");
  const r0 = await db.paymentRefund.findUnique({ where: { id: refundId }, select: { orderId: true } });
  if (!r0) throw new NotFoundError("Estorno");
  const changed = await db.$transaction(async (tx) => {
    await lockOrderPaymentAny(tx, r0.orderId);
    const [r] = await tx.$queryRaw<{ status: string; amount_cents: number }[]>`SELECT status, amount_cents FROM payment_refunds WHERE id = ${refundId}::uuid FOR UPDATE`;
    if (r.status === "succeeded") return false;
    if (r.status !== "manual_pending") throw new ConflictError("Este estorno não está pendente de confirmação manual.", "status");
    await tx.paymentRefund.update({ where: { id: refundId }, data: { status: "succeeded", confirmedBy: user.id, completedAt: new Date(), updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "refund.manual_confirmed", entityType: "order", entityId: r0.orderId, after: { refundId, amountCents: r.amount_cents } }, tx);
    return true;
  });
  if (changed) await afterRefundCompleted(refundId, user);
  return { changed };
}

/** Desiste de um estorno manual ainda não feito (libera o teto). */
export async function cancelManualRefund(user: SessionUser, refundId: string) {
  requirePermission(user, "refunds.execute");
  if (!z.string().uuid().safeParse(refundId).success) throw new NotFoundError("Estorno");
  const r0 = await db.paymentRefund.findUnique({ where: { id: refundId }, select: { orderId: true } });
  if (!r0) throw new NotFoundError("Estorno");
  return db.$transaction(async (tx) => {
    await lockOrderPaymentAny(tx, r0.orderId);
    const [r] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM payment_refunds WHERE id = ${refundId}::uuid FOR UPDATE`;
    if (r.status === "failed") return { changed: false };
    if (r.status !== "manual_pending") throw new ConflictError("Só estorno manual pendente pode ser cancelado.", "status");
    await tx.paymentRefund.update({ where: { id: refundId }, data: { status: "failed", failureCode: "cancelled_by_operator", updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "refund.manual_cancelled", entityType: "order", entityId: r0.orderId, after: { refundId } }, tx);
    return { changed: true };
  });
}

/** Pedido → pagamento (qualquer situação) na ordem de lock — usado quando o estorno já existe. */
async function lockOrderPaymentAny(tx: Tx, orderId: string) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM payments WHERE order_id = ${orderId}::uuid ORDER BY created_at FOR UPDATE`;
}

/** Estornos do pedido (painel; o cliente recebe só situação + valor pelo DTO próprio). */
export async function listRefunds(orderId: string) {
  return db.paymentRefund.findMany({ where: { orderId }, orderBy: { createdAt: "desc" },
    select: { id: true, amountCents: true, status: true, mode: true, reason: true, returnCaseId: true, afterSalesRequestId: true, failureCode: true, createdAt: true, completedAt: true } });
}
