/**
 * R-37 — EXCEÇÕES FINANCEIRO-OPERACIONAIS. Dinheiro recebido que NÃO pode seguir o fluxo normal:
 *   paid_without_stock        pagamento aprovado (em geral tardio: Pix pago depois da reserva, cobrança desconhecida) e o
 *                             estoque do pedido já não existe → pedido PAGO, porém SEM expedição (serviço + trigger no banco);
 *   paid_on_cancelled_order   pagamento aprovado depois do cancelamento → o pedido continua cancelado, o dinheiro continua lá;
 *   unmatched_provider_payment cobrança do gateway que não pôde ser ligada à tentativa dona (outra tentativa viva).
 * Política: preservar a verdade financeira. NADA de estorno, reabertura ou cancelamento automático. Resolução só por domínio:
 *   estoque alocado (paid_without_stock) · pagamento estornado por completo (automático ao concluir o estorno) · decisão
 *   registrada com justificativa por quem move dinheiro (`refunds.execute`). Tudo auditado.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { allocateOrderStock } from "@/modules/inventory/inventory.service";
import { sendOrderEmail } from "@/modules/notifications/notifications.service";
import type { PaymentExceptionKind } from "@config/payments";

type Tx = Prisma.TransactionClient;

/** Abre a exceção (idempotente: uma por pagamento+tipo). Chamar dentro da transação que decidiu o efeito. */
export async function openPaymentException(tx: Tx, e: { orderId: string; paymentId: string; kind: PaymentExceptionKind; detail: Record<string, unknown> }) {
  const rows = await tx.$queryRaw<{ id: string }[]>`INSERT INTO payment_exceptions (order_id, payment_id, kind, detail)
    VALUES (${e.orderId}::uuid, ${e.paymentId}::uuid, ${e.kind}, ${JSON.stringify(e.detail)}::jsonb)
    ON CONFLICT (payment_id, kind) DO NOTHING RETURNING id`;
  if (rows.length) await audit({ actorType: "system", action: `payment.exception.opened.${e.kind}`, entityType: "order", entityId: e.orderId,
    after: { exceptionId: rows[0].id, paymentId: e.paymentId, ...e.detail } }, tx);
  return rows[0]?.id ?? null;
}

/** Pedido tem exceção de estoque aberta? (bloqueia preparação/envio — o trigger no banco é a 2ª barreira) */
export async function openStockExceptionFor(tx: Tx | typeof db, orderId: string) {
  return tx.paymentException.findFirst({ where: { orderId, status: "open", kind: "paid_without_stock" }, select: { id: true } });
}

/** Pagamento concluído como estornado/contestado por inteiro: as exceções dele estão resolvidas (dinheiro devolvido). */
export async function resolveExceptionsForRefundedPayment(paymentId: string) {
  const open = await db.paymentException.findMany({ where: { paymentId, status: "open", kind: { in: ["paid_without_stock", "paid_on_cancelled_order"] } }, select: { id: true, orderId: true, kind: true } });
  for (const e of open) {
    const moved = await db.paymentException.updateMany({ where: { id: e.id, status: "open" }, data: { status: "resolved", resolution: "refunded", resolvedAt: new Date() } });
    if (moved.count) await audit({ actorType: "system", action: `payment.exception.resolved.${e.kind}`, entityType: "order", entityId: e.orderId, after: { exceptionId: e.id, resolution: "refunded" } });
  }
}

/**
 * "Alocar estoque agora" (pedido pago sem estoque, depois de repor): mesma alocação atômica da aprovação. Só resolve se TODO
 * o estoque faltante existir agora; senão nada muda (nenhuma alocação parcial nova é deixada para trás).
 */
export async function allocateStockForException(user: SessionUser, exceptionId: string) {
  requirePermission(user, "orders.status");
  if (!z.string().uuid().safeParse(exceptionId).success) throw new NotFoundError("Exceção");
  const head = await db.paymentException.findUnique({ where: { id: exceptionId }, select: { orderId: true } });
  if (!head) throw new NotFoundError("Exceção");
  const r = await db.$transaction(async (tx) => {
    const [o] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM orders WHERE id = ${head.orderId}::uuid FOR UPDATE`;
    const [e] = await tx.$queryRaw<{ status: string; kind: string }[]>`SELECT status, kind FROM payment_exceptions WHERE id = ${exceptionId}::uuid FOR UPDATE`;
    if (!e || e.kind !== "paid_without_stock") throw new ValidationError("Esta exceção não é de estoque.", "exception");
    if (e.status !== "open") return { resolved: false, already: true, missing: [] as unknown[] };
    if (o.status !== "paid") throw new ConflictError("O pedido não está mais pago — use o estorno ou registre a decisão.", "status");
    const a = await allocateOrderStock(tx, head.orderId, "consume");
    if (a.shortfall.length) throw new StockStillMissingError(a.shortfall);   // desfaz qualquer realocação parcial desta tentativa
    await tx.paymentException.update({ where: { id: exceptionId }, data: { status: "resolved", resolution: "stock_allocated", resolvedBy: user.id, resolvedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "payment.exception.resolved.paid_without_stock", entityType: "order", entityId: head.orderId,
      after: { exceptionId, resolution: "stock_allocated", reacquired: a.reacquired } }, tx);
    return { resolved: true, already: false, missing: [] };
  });
  // agora sim o pedido pode ser atendido: o aviso de pagamento aprovado (que foi segurado) sai uma única vez
  if (r.resolved) await sendOrderEmail(head.orderId, "payment_approved").catch(() => undefined);
  return r;
}
export class StockStillMissingError extends ConflictError {
  constructor(public readonly missing: { sku: string; quantity: number; available: number }[]) {
    super(`Ainda falta estoque: ${missing.map((m) => `${m.sku} (precisa ${m.quantity}, disponível ${m.available})`).join(", ")}. Nada foi alterado.`, "stock");
    this.name = "StockStillMissingError";
  }
}

/** Decisão registrada (ex.: estorno parcial combinado com o cliente, valor devolvido no painel do gateway). Exige justificativa. */
export async function resolveExceptionManually(user: SessionUser, exceptionId: string, note: string) {
  requirePermission(user, "refunds.execute");
  if (!z.string().uuid().safeParse(exceptionId).success) throw new NotFoundError("Exceção");
  const text = z.string().trim().min(10, "Descreva a decisão tomada (mínimo 10 caracteres).").max(500).parse(note);
  const e = await db.paymentException.findUnique({ where: { id: exceptionId }, select: { orderId: true, kind: true } });
  if (!e) throw new NotFoundError("Exceção");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${e.orderId}::uuid FOR UPDATE`;
    const moved = await tx.paymentException.updateMany({ where: { id: exceptionId, status: "open" }, data: { status: "resolved", resolution: "manual", resolutionNote: text, resolvedBy: user.id, resolvedAt: new Date() } });
    if (moved.count) await audit({ actorType: "user", actorId: user.id, action: `payment.exception.resolved.${e.kind}`, entityType: "order", entityId: e.orderId, after: { exceptionId, resolution: "manual", note: text } }, tx);
    return { resolved: moved.count > 0 };
  });
}

// ------------------------------------------------------------------ leitura (painel, readiness, cliente)
export const openPaymentExceptionWhere = { status: "open" } satisfies Prisma.PaymentExceptionWhereInput;
export async function openPaymentExceptionCount() { return db.paymentException.count({ where: openPaymentExceptionWhere }); }
export async function paymentExceptionsForOrder(orderId: string) {
  return db.paymentException.findMany({ where: { orderId }, orderBy: { openedAt: "desc" } });
}
/** Para a LOJA: só o tipo de situação aberta (nenhum detalhe interno). */
export async function publicPaymentAttention(orderId: string): Promise<{ stockReview: boolean; paidOnCancelled: boolean }> {
  const open = await db.paymentException.findMany({ where: { orderId, status: "open" }, select: { kind: true } });
  return { stockReview: open.some((e) => e.kind === "paid_without_stock"), paidOnCancelled: open.some((e) => e.kind === "paid_on_cancelled_order") };
}
