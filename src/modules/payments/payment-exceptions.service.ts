/**
 * R-37 — EXCEÇÕES FINANCEIRO-OPERACIONAIS. Dinheiro recebido que NÃO pode seguir o fluxo normal:
 *   paid_without_stock        pagamento aprovado (em geral tardio: Pix pago depois da reserva, cobrança desconhecida) e o
 *                             estoque do pedido já não existe → pedido PAGO, porém SEM expedição (serviço + trigger no banco);
 *   paid_on_cancelled_order   pagamento aprovado depois do cancelamento → o pedido continua cancelado, o dinheiro continua lá;
 *   unmatched_provider_payment cobrança do gateway que não pôde ser ligada à tentativa dona (outra tentativa viva).
 * Política: preservar a verdade financeira. NADA de estorno, reabertura ou cancelamento automático. Três coisas distintas
 * (revisão do PR #4 — antes, uma decisão TEXTUAL encerrava a exceção e liberava a expedição sem baixa do item faltante):
 *   RECONHECER  — "Registrar ciência": quem viu e o que foi combinado (auditoria). NÃO encerra, NÃO libera nada;
 *   RESOLVER    — só com evidência verificável: estoque alocado e baixado (paid_without_stock) · valor devolvido, confirmado
 *                 pelo estorno total do ledger/webhook ou pela CONSULTA ao gateway da cobrança da exceção;
 *   LIBERAR ENVIO — `paid_without_stock` só libera preparação/envio quando resolvida por alocação (ou estorno total). O banco
 *                 repete as regras (migration 20261009: resolução só verificável; expedição e reabertura bloqueadas).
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

/**
 * Abre a exceção. Idempotente por (pagamento, tipo, COBRANÇA externa `detail.externalId`) — R-38: duas cobranças adicionais
 * distintas da mesma tentativa são DUAS exceções (resolver uma nunca oculta a outra); o mesmo evento repetido é uma só.
 * Chamar dentro da transação que decidiu o efeito.
 */
export async function openPaymentException(tx: Tx, e: { orderId: string; paymentId: string; kind: PaymentExceptionKind; detail: Record<string, unknown> }) {
  const rows = await tx.$queryRaw<{ id: string }[]>`INSERT INTO payment_exceptions (order_id, payment_id, kind, detail)
    VALUES (${e.orderId}::uuid, ${e.paymentId}::uuid, ${e.kind}, ${JSON.stringify(e.detail)}::jsonb)
    ON CONFLICT (payment_id, kind, (COALESCE(detail->>'externalId', ''))) DO NOTHING RETURNING id`;
  if (rows.length) await audit({ actorType: "system", action: `payment.exception.opened.${e.kind}`, entityType: "order", entityId: e.orderId,
    after: { exceptionId: rows[0].id, paymentId: e.paymentId, ...e.detail } }, tx);
  return rows[0]?.id ?? null;
}

/**
 * Pedido com pagamento recebido SEM estoque alocado? Bloqueia preparação/envio enquanto a exceção não foi resolvida por
 * alocação ou estorno total (o trigger no banco é a 2ª barreira, com a mesma regra).
 */
export async function openStockExceptionFor(tx: Tx | typeof db, orderId: string) {
  return tx.paymentException.findFirst({ where: { orderId, kind: "paid_without_stock",
    OR: [{ status: "open" }, { resolution: { notIn: ["stock_allocated", "refunded"] } }, { resolution: null }] }, select: { id: true } });
}

/** Pagamento concluído como estornado/contestado por inteiro: as exceções dele estão resolvidas (dinheiro devolvido). */
export async function resolveExceptionsForRefundedPayment(paymentId: string) {
  const pay = await db.payment.findUnique({ where: { id: paymentId }, select: { externalId: true } });
  const candidates = await db.paymentException.findMany({ where: { paymentId, status: "open" }, select: { id: true, orderId: true, kind: true, detail: true } });
  // `unmatched_provider_payment` só quando a cobrança da exceção é ESTA (cobrança duplicada estornada) — nunca a de outra
  const open = candidates.filter((e) => e.kind !== "unmatched_provider_payment" || (!!pay?.externalId && (e.detail as { externalId?: string | null }).externalId === pay.externalId));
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

/**
 * "Registrar ciência" (ex.: "cliente avisado; estorno parcial combinado"): RECONHECE a ocorrência — auditoria nominal com
 * justificativa. NÃO encerra a exceção, NÃO libera expedição, NÃO substitui estoque nem devolução (revisão do PR #4).
 */
export async function acknowledgeException(user: SessionUser, exceptionId: string, note: string) {
  requirePermission(user, "refunds.execute");
  if (!z.string().uuid().safeParse(exceptionId).success) throw new NotFoundError("Exceção");
  const text = z.string().trim().min(10, "Descreva o que foi verificado/combinado (mínimo 10 caracteres).").max(500).parse(note);
  const e = await db.paymentException.findUnique({ where: { id: exceptionId }, select: { orderId: true, kind: true, status: true } });
  if (!e) throw new NotFoundError("Exceção");
  await audit({ actorType: "user", actorId: user.id, action: `payment.exception.acknowledged.${e.kind}`, entityType: "order", entityId: e.orderId,
    after: { exceptionId, note: text, status: e.status } });
  return { acknowledged: true, stillOpen: e.status === "open" };
}


/**
 * "Verificar devolução no Mercado Pago": só CONSULTA (nunca executa estorno). Resolve a exceção apenas se o gateway provar,
 * para a MESMA cobrança da exceção (id conferido na resposta), que o valor não está mais retido:
 *   estornada → a soma dos estornos APROVADOS listados cobre o valor INTEGRAL da cobrança (parcial não quita);
 *   cancelada/recusada (nunca capturada) ou contestada (revertida ao pagador).
 * Cobrança com linha local → a situação entra pelo fluxo de sempre (`applyPaymentStatus`, que resolve as exceções dela);
 * cobrança sem linha local → encerra com a evidência auditada. Falha/timeout/resposta ambígua ⇒ lança ou devolve "não
 * confirmado" — nada muda.
 */
export async function verifyExceptionAtGateway(user: SessionUser, exceptionId: string) {
  requirePermission(user, "refunds.execute");
  if (!z.string().uuid().safeParse(exceptionId).success) throw new NotFoundError("Exceção");
  const e = await db.paymentException.findUnique({ where: { id: exceptionId }, include: { payment: { select: { id: true, gateway: true, externalId: true } } } });
  if (!e) throw new NotFoundError("Exceção");
  if (e.status !== "open") return { resolved: false, already: true, providerStatus: null as string | null, code: "already_resolved" };
  const chargeId = (e.detail as { externalId?: string | null }).externalId ?? e.payment.externalId;
  if (!chargeId) throw new ConflictError("Esta exceção não tem cobrança identificada no gateway para verificar.", "exception");
  const { getGateway, applyPaymentStatus } = await import("./payments.service");
  const { incorporateProviderRefunds } = await import("./refunds.service");
  const gw = getGateway(e.payment.gateway);
  const remote = await gw.getPayment(chargeId);                          // falha/timeout: propaga — nada é alterado
  let code = "still_held"; let refundedCents: number | null = null;
  const own = chargeId === e.payment.externalId;                         // a cobrança da exceção é a do pagamento local
  if (remote.externalId !== chargeId) code = "provider_id_mismatch";
  else if (remote.status === "refunded") {
    const refunds = await gw.listRefunds(chargeId);
    // R-38 (6ª revisão): a lista REAL entra pelo caminho comum de evidência (por id, revalidando a cobrança sob lock) — antes
    // era descartada e um pagamento já "refunded" sem prova continuava retido com a exceção aberta
    if (own) await incorporateProviderRefunds(e.payment.id, chargeId, refunds, "exception_verify");
    refundedCents = refunds.filter((r) => r.status === "approved").reduce((sum, r) => sum + r.amountCents, 0);
    code = remote.amountCents != null && refundedCents >= remote.amountCents ? "refund_confirmed" : "refund_amount_unconfirmed";
  } else if (remote.status === "cancelled" || remote.status === "rejected" || remote.status === "chargeback") code = `provider_${remote.status}`;
  const confirmed = code === "refund_confirmed" || code.startsWith("provider_") && code !== "provider_id_mismatch";
  if (confirmed && own) {
    // a cobrança é a do pagamento local: a situação real entra pelo fluxo de sempre (resolve as exceções dela), com a
    // CONFIRMAÇÃO desta consulta (prova durável mesmo sem mudança de status; revalidada sob lock)
    await applyPaymentStatus(e.payment.id, remote.status, { source: "poll", raw: remote.raw,
      confirmation: { externalId: remote.externalId, status: remote.status, amountCents: remote.amountCents, via: "exception_verify" } });
  } else if (confirmed) {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${e.orderId}::uuid FOR UPDATE`;
      const moved = await tx.paymentException.updateMany({ where: { id: exceptionId, status: "open" }, data: { status: "resolved", resolution: "refunded", resolvedBy: user.id, resolvedAt: new Date() } });
      if (moved.count) await audit({ actorType: "user", actorId: user.id, action: `payment.exception.resolved.${e.kind}`, entityType: "order", entityId: e.orderId,
        after: { exceptionId, resolution: "refunded", evidence: { externalId: chargeId, providerStatus: remote.status, refundedCents, amountCents: remote.amountCents ?? null } } }, tx);
    });
  }
  const now = await db.paymentException.findUniqueOrThrow({ where: { id: exceptionId }, select: { status: true } });
  await audit({ actorType: "user", actorId: user.id, action: "payment.exception.verified", entityType: "order", entityId: e.orderId,
    after: { exceptionId, externalId: chargeId, providerStatus: remote.status, refundedCents, code, resolved: now.status === "resolved" } });
  return { resolved: now.status === "resolved", already: false, providerStatus: remote.status as string | null, code };
}

// ------------------------------------------------------------------ leitura (painel, readiness, cliente)
export const openPaymentExceptionWhere = { status: "open" } satisfies Prisma.PaymentExceptionWhereInput;
export async function openPaymentExceptionCount() { return db.paymentException.count({ where: openPaymentExceptionWhere }); }
/**
 * Infinity AI R1 — exceções ABERTAS por tipo, com a mais antiga e os números dos pedidos (sem valores, sem detalhe do
 * provedor, sem cliente). Só leitura: NÃO consulta o Mercado Pago nem resolve nada (isso é das telas próprias).
 */
export async function openPaymentExceptionSummary(limit = 20) {
  const [byKind, rows] = await Promise.all([
    db.paymentException.groupBy({ by: ["kind"], where: openPaymentExceptionWhere, _count: { _all: true }, _min: { openedAt: true } }),
    db.paymentException.findMany({ where: openPaymentExceptionWhere, orderBy: { openedAt: "asc" }, take: Math.max(0, Math.min(limit, 50)),
      select: { kind: true, openedAt: true, order: { select: { number: true } } } }),
  ]);
  return { byKind: byKind.map((k) => ({ kind: k.kind, count: k._count._all, oldestOpenedAt: k._min.openedAt })),
    total: byKind.reduce((s, k) => s + k._count._all, 0),
    items: rows.map((r) => ({ kind: r.kind, openedAt: r.openedAt, orderNumber: String(r.order.number) })) };
}
export async function paymentExceptionsForOrder(orderId: string) {
  return db.paymentException.findMany({ where: { orderId }, orderBy: { openedAt: "desc" } });
}
/** Para a LOJA: só o tipo de situação aberta (nenhum detalhe interno). */
export async function publicPaymentAttention(orderId: string): Promise<{ stockReview: boolean; paidOnCancelled: boolean }> {
  const open = await db.paymentException.findMany({ where: { orderId, status: "open" }, select: { kind: true } });
  return { stockReview: open.some((e) => e.kind === "paid_without_stock"), paidOnCancelled: open.some((e) => e.kind === "paid_on_cancelled_order") };
}
