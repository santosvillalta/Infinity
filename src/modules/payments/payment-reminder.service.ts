/**
 * Lembrete de pagamento — job do worker (docs/04-pagamentos/LEMBRETE_PAGAMENTO.md). Busca os pedidos cuja reserva vence na
 * janela, decide cada um SOB A TRAVA DO PEDIDO (a mesma sob a qual a cobrança nova nasce — R-37), grava a marca e só DEPOIS do
 * commit envia: no máximo um e-mail por pedido. Só lê e grava auditoria — nada muda em pedido, pagamento, estoque ou sessão.
 */
import { db, type Prisma } from "@/lib/db";
import { env } from "@config/env";
import { checkoutConfig } from "@config/checkout";
import type { CheckoutSessionState } from "@config/checkout-pro";
import { audit } from "@/modules/audit/audit.service";
import { sendPaymentReminderEmail } from "@/modules/notifications/notifications.service";
import { chargeInProgress, checkoutProOffered, deliverableUrl } from "./checkout-sessions.service";
import { directChargeReady } from "./payments.service";
import { reminderDecision, reminderWindow, type ReminderSkip } from "./payment-reminder";

/** Marca do lembrete (idempotência por pedido): gravada ANTES do envio. */
export const REMINDER_CLAIM = "payment_reminder.claimed";

/** Decide sob `FOR UPDATE` do pedido; com "envia", grava a marca na mesma transação. */
async function decideAndClaim(orderId: string, now: Date, paymentOffered: boolean) {
  return db.$transaction(async (tx) => {
    const [o] = await tx.$queryRaw<{ status: string; placed_at: Date; customer_snapshot: Prisma.JsonValue; deleted_at: Date | null }[]>`
      SELECT o.status::text AS status, o.placed_at, o.customer_snapshot, c.deleted_at
      FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = ${orderId}::uuid FOR UPDATE OF o`;
    if (!o) return { send: false as const, reason: "not_awaiting_payment" as ReminderSkip };
    const reservation = await tx.stockReservation.findFirst({ where: { orderId, status: "active" }, orderBy: { expiresAt: "asc" }, select: { expiresAt: true } });
    const claimed = await tx.auditLog.findFirst({ where: { entityType: "order", entityId: orderId, action: REMINDER_CLAIM }, select: { id: true } });
    const inProgress = await chargeInProgress(orderId, tx);
    const s = await tx.checkoutSession.findFirst({ where: { orderId, state: { not: "failed" } }, orderBy: { createdAt: "desc" } });
    const d = reminderDecision({
      enabled: env.PAYMENT_REMINDER_EMAIL !== "off", orderStatus: o.status, placedAt: o.placed_at, reservationEndsAt: reservation?.expiresAt ?? null,
      chargeInProgress: inProgress, session: s ? { state: s.state as CheckoutSessionState, deliverable: !!deliverableUrl(s, now) } : null,
      paymentOffered, alreadyClaimed: !!claimed, hasEmail: !!(o.customer_snapshot as { email?: string } | null)?.email, customerDeleted: !!o.deleted_at,
    }, now);
    if (!d.send) return d;
    if (!reservation) return { send: false as const, reason: "no_active_reservation" as ReminderSkip };   // inalcançável: a decisão exige a reserva
    await audit({ actorType: "system", action: REMINDER_CLAIM, entityType: "order", entityId: orderId, after: { endsAt: reservation.expiresAt.toISOString() } }, tx);
    return { send: true as const, endsAt: reservation.expiresAt };
  });
}

/** Uma rodada do job. Devolve só contagens (vão para o log do worker; nada pessoal). */
export async function runPaymentReminders(now: Date = new Date()) {
  const out = { candidates: 0, sent: 0, failed: 0, errors: 0, skipped: {} as Partial<Record<ReminderSkip, number>> };
  if (env.PAYMENT_REMINDER_EMAIL === "off") return { ...out, disabled: true };
  const w = reminderWindow(now);
  // reserva ATIVA mais próxima do pedido na janela; o limite superior no WHERE não muda o mínimo e usa o índice (status, expires_at)
  const rows = await db.$queryRaw<{ order_id: string }[]>`
    SELECT r.order_id::text AS order_id FROM stock_reservations r JOIN orders o ON o.id = r.order_id
    WHERE r.status = 'active' AND r.expires_at <= ${w.to} AND o.status = 'awaiting_payment'
      AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_type = 'order' AND a.entity_id = r.order_id::text AND a.action = ${REMINDER_CLAIM})
    GROUP BY r.order_id HAVING min(r.expires_at) >= ${w.from}
    ORDER BY min(r.expires_at) LIMIT ${checkoutConfig.paymentReminder.batch}`;
  out.candidates = rows.length;
  if (!rows.length) return out;
  const paymentOffered = checkoutProOffered() || directChargeReady();
  for (const { order_id } of rows) {
    let d: Awaited<ReturnType<typeof decideAndClaim>>;
    try { d = await decideAndClaim(order_id, now, paymentOffered); } catch { out.errors += 1; continue; }   // nada marcado: a próxima rodada decide de novo
    if (!d.send) { out.skipped[d.reason] = (out.skipped[d.reason] ?? 0) + 1; continue; }
    const r = await sendPaymentReminderEmail(order_id, d.endsAt).catch(() => ({ sent: false }));
    if (r.sent) out.sent += 1; else out.failed += 1;
  }
  return out;
}
