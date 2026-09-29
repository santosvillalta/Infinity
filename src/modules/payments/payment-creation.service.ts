/**
 * R-37 — CONCILIAÇÃO da criação de cobrança. Uma tentativa `unknown` (resposta perdida) ou `requesting` antiga (processo caiu
 * entre a gravação e a resposta) é resolvida CONSULTANDO o gateway pela referência EXCLUSIVA da tentativa
 * (`findPaymentsByReference`) — nunca por valor, nunca criando outra cobrança:
 *   1 cobrança com a referência → anexa (id do gateway + QR/boleto) e aplica a situação pelo fluxo de sempre;
 *   mais de 1 → não escolhe: continua desconhecida, auditado para revisão humana;
 *   nenhuma → continua desconhecida (`not_found_yet`) — SEM prazo que a transforme em `failed`: a busca do gateway não tem
 *     garantia documentada de consistência/indexação, então "não aparece" NÃO prova "não foi criada" (revisão do PR #4:
 *     a regra antiga "10 min sem resultado ⇒ failed" liberava uma 2ª cobrança enquanto a 1ª existia). A tentativa continua
 *     VIVA (bloqueia nova cobrança, inclusive com outra forma) e visível ("Cobrança sem confirmação") até a cobrança aparecer
 *     — por busca, webhook ou verificação manual; o estoque segue seu próprio prazo (liberar a reserva não encerra a tentativa);
 *   consulta falhou → nada muda.
 * Claim atômico com intervalo mínimo: cliente, painel, webhook e job simultâneos = UMA consulta. Backoff no job.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { paymentsConfig } from "@config/payments";
import { GatewayCallError, type PaymentStatusResult } from "./ports/payment-gateway";
import { attachProviderPayment, getGateway } from "./payments.service";

export type CreationReconcileResult = { status: "created" | "failed" | "unknown" | "requesting" | "skipped"; code: string | null; changed: boolean };
type Trigger = "job" | "manual" | "customer" | "webhook";

/**
 * Próxima verificação automática: base × 2^tentativas, com teto. Depois de `maxAutoAttempts` o job NÃO para (a tentativa nunca
 * encerra sozinha): passa a consultar a cada `reviewBackoffMinutes` — e segue visível para revisão no painel/readiness.
 */
export function nextCreationReconcileAt(now: Date, attempts: number) {
  const c = paymentsConfig.creationReconcile;
  const minutes = attempts >= c.maxAutoAttempts ? c.reviewBackoffMinutes : Math.min(c.baseBackoffMinutes * 2 ** attempts, c.maxBackoffMinutes);
  return new Date(now.getTime() + minutes * 60_000);
}

/** Painel: "Verificar situação no Mercado Pago" — só CONSULTA. */
export async function verifyPaymentCreation(user: SessionUser, paymentId: string) {
  requirePermission(user, "orders.read");
  if (!z.string().uuid().safeParse(paymentId).success) throw new NotFoundError("Pagamento");
  return reconcilePaymentCreation(paymentId, { trigger: "manual", actor: user });
}

export async function reconcilePaymentCreation(paymentId: string, o: { trigger: Trigger; actor?: SessionUser | null; now?: Date }): Promise<CreationReconcileResult> {
  const now = o.now ?? new Date();
  const c = paymentsConfig.creationReconcile;
  const cooldown = new Date(now.getTime() - c.cooldownSeconds * 1000);
  const stale = new Date(now.getTime() - c.staleRequestingMinutes * 60_000);
  const claimed = o.trigger === "job"
    ? await db.$queryRaw<{ reconcile_attempts: number }[]>`UPDATE payments SET last_reconciled_at = ${now}, reconcile_attempts = reconcile_attempts + 1
        WHERE id = ${paymentId}::uuid AND external_id IS NULL AND creation_status IN ('requesting','unknown')
          AND (last_reconciled_at IS NULL OR last_reconciled_at < ${cooldown})
          AND ((creation_status = 'unknown' AND next_reconcile_at IS NOT NULL AND next_reconcile_at <= ${now}) OR (creation_status = 'requesting' AND created_at < ${stale}))
        RETURNING reconcile_attempts`
    : await db.$queryRaw<{ reconcile_attempts: number }[]>`UPDATE payments SET last_reconciled_at = ${now}, reconcile_attempts = reconcile_attempts + 1
        WHERE id = ${paymentId}::uuid AND external_id IS NULL AND creation_status IN ('requesting','unknown')
          AND (last_reconciled_at IS NULL OR last_reconciled_at < ${cooldown})
        RETURNING reconcile_attempts`;
  const p = await db.payment.findUnique({ where: { id: paymentId }, select: { orderId: true, gateway: true, amountCents: true, creationStatus: true, externalReference: true, createdAt: true, order: { select: { number: true } } } });
  if (!p) throw new NotFoundError("Pagamento");
  if (!claimed.length) return { status: "skipped", code: ["requesting", "unknown"].includes(p.creationStatus) ? "cooldown" : "already_final", changed: false };
  const attempts = claimed[0].reconcile_attempts;
  const legacy = !p.externalReference;                             // antes da R-37 a referência era o nº do pedido
  const ref = p.externalReference ?? String(p.order.number);

  let found: PaymentStatusResult[] | null = null; let code: string | null = null;
  const gw = getGateway(p.gateway);
  if (!gw.isConfigured()) code = "gateway_unavailable";
  else {
    try { found = (await gw.findPaymentsByReference(ref)).filter((x) => x.externalReference === ref); }
    catch (e) { code = e instanceof GatewayCallError ? `query_${e.code}` : "query_failed"; }
  }
  // referência antiga (nº do pedido) é compartilhada por tentativas: só serve se houver EXATAMENTE uma do mesmo valor
  if (found && legacy) found = found.filter((x) => x.amountCents == null || x.amountCents === p.amountCents);

  const keep = async (why: string) => {
    await db.payment.updateMany({ where: { id: paymentId, creationStatus: { in: ["requesting", "unknown"] } },
      data: { creationStatus: "unknown", lastReconcileCode: why, nextReconcileAt: nextCreationReconcileAt(now, attempts) } });
    if (o.trigger === "manual" || why === "multiple_found")
      await audit({ actorType: o.actor ? "user" : "system", actorId: o.actor?.id ?? null, action: "payment.reconcile.checked", entityType: "payment", entityId: paymentId,
        after: { orderId: p.orderId, result: "inconclusive", code: why, trigger: o.trigger } });
    return { status: "unknown" as const, code: why, changed: false };
  };
  if (!found) return keep(code ?? "query_failed");
  if (found.length > 1) return keep("multiple_found");
  if (found.length === 1) {
    let remote = found[0];
    // a busca pode não trazer QR/boleto: completa pela consulta do pagamento (mesmo id)
    if (!remote.pixQrCode && !remote.boletoUrl && remote.status === "pending") remote = { ...(await gw.getPayment(remote.externalId).catch(() => remote)), externalReference: ref };
    const a = await attachProviderPayment(paymentId, remote, "reconcile");
    if (!a.ok) return keep("attach_refused");
    await db.payment.update({ where: { id: paymentId }, data: { lastReconcileCode: "found" } });
    await audit({ actorType: o.actor ? "user" : "system", actorId: o.actor?.id ?? null, action: "payment.reconciled.created", entityType: "payment", entityId: paymentId,
      after: { orderId: p.orderId, externalId: remote.externalId, status: remote.status, trigger: o.trigger } });
    return { status: "created", code: "found", changed: true };
  }
  // nenhuma cobrança com a referência: NÃO prova "não criada" (busca sem garantia de consistência) — continua desconhecida
  return keep(legacy ? "legacy_not_found" : "not_found_yet");
}

/** Job (dentro do `poll-payments`): tentativas desconhecidas agendadas + `requesting` antigas. Lote limitado. */
export async function reconcilePendingCreations(now = new Date()) {
  const c = paymentsConfig.creationReconcile;
  const stale = new Date(now.getTime() - c.staleRequestingMinutes * 60_000);
  const due = await db.payment.findMany({ where: { externalId: null, OR: [
      { creationStatus: "unknown", nextReconcileAt: { lte: now } },
      { creationStatus: "requesting", createdAt: { lt: stale } },
    ] }, orderBy: [{ nextReconcileAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }], take: c.batch, select: { id: true } });
  const counts = { checked: 0, created: 0, failed: 0, pending: 0, skipped: 0, errors: 0 };
  for (const { id } of due) {
    const r = await reconcilePaymentCreation(id, { trigger: "job", now }).catch(() => null);
    if (!r) { counts.errors += 1; continue; }
    if (r.status === "skipped") { counts.skipped += 1; continue; }
    counts.checked += 1;
    if (r.status === "created") counts.created += 1; else if (r.status === "failed") counts.failed += 1; else counts.pending += 1;
  }
  return counts;
}

/** Cobranças sem resultado confirmado (indicador do painel / readiness): `unknown` + `requesting` antigo. */
export function unconfirmedPaymentWhere(now = new Date()) {
  const stale = new Date(now.getTime() - paymentsConfig.creationReconcile.staleRequestingMinutes * 60_000);
  return { OR: [{ creationStatus: "unknown" }, { creationStatus: "requesting", createdAt: { lt: stale } }] };
}
export async function unconfirmedPaymentCount() { return db.payment.count({ where: unconfirmedPaymentWhere() }); }
