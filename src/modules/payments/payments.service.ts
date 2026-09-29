/**
 * PAGAMENTOS — Etapa 14.
 * Regras:
 *  - valor cobrado vem SEMPRE do pedido no banco (`orders.totalCents`); o navegador manda só método, token e parcelas;
 *  - nenhum dado sensível de cartão é recebido ou guardado: só o token do gateway, bandeira e últimos 4 dígitos;
 *  - todo evento externo passa por `webhook_inbox` (assinatura + idempotência) e é confirmado consultando o gateway;
 *  - a transição de status do pedido respeita `config/order-status.ts`; estoque é consumido em `approved`
 *    e liberado em `rejected/cancelled` usando `inventory.consumeOrder/releaseOrder/cancelOrderStock` (Etapa 8);
 *  - cada mudança gera `payment_transactions` + `audit_logs`.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { canTransition } from "@config/order-status";
import { paymentsConfig } from "@config/payments";
import { consumeOrder, releaseOrder, cancelOrderStock, reserve, InsufficientStockError } from "@/modules/inventory/inventory.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { FixturePaymentGateway } from "@/integrations/payments/fixture/fixture-gateway";
import { env } from "@config/env";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { randomUUID } from "node:crypto";
import { reconcileRefundsForPayment, requestRefund } from "./refunds.service";
import { sendOrderEmail } from "@/modules/notifications/notifications.service";
import { canAccessOrder, type OrderAccess } from "@/modules/orders/order-access";
import type { PaymentGateway } from "./ports/payment-gateway";
import type { OrderStatus, PaymentStatus } from "@/generated/prisma/enums";
import { recordPurchase } from "@/modules/analytics/collect";
import { isSafeResourceId, parseWebhookBody } from "./webhook-guard";

let gatewayOverride: PaymentGateway | null = null;
/** Só para testes/desenvolvimento: injeta um gateway. Em produção o registro vem de config/payments.ts. */
export function setGatewayForTests(g: PaymentGateway | null) { gatewayOverride = g; }
export function getGateway(id: string = paymentsConfig.gateways[0]): PaymentGateway {
  if (gatewayOverride) return gatewayOverride;
  if (id === "mercadopago") return new MercadoPagoGateway();
  // Etapa 25: gateway de TESTE — só para pagamentos de fixture (gateway = "fixture") e nunca em produção
  if (id === "fixture") {
    if (env.PAYMENT_GATEWAY_MODE !== "fixture" || isProductionRuntime()) throw new ValidationError("Gateway de teste indisponível neste ambiente.", "gateway");
    return new FixturePaymentGateway();
  }
  throw new ValidationError(`Gateway não configurado: ${id}`, "gateway");
}

export class PaymentUnavailableError extends ValidationError {
  constructor() { super("Pagamento online indisponível no momento. Fale conosco para concluir o pedido.", "payment"); this.name = "PaymentUnavailableError"; }
}

export const payInputSchema = z.object({
  orderId: z.string().uuid(),
  method: z.enum(["pix", "credit_card", "boleto"]),
  /** Token do SDK do gateway (cartão). Nunca número de cartão ou CVV. */
  cardToken: z.string().trim().max(200).optional(),
  paymentMethodId: z.string().trim().max(40).optional(),
  issuerId: z.string().trim().max(40).optional(),
  installments: z.coerce.number().int().min(1).max(paymentsConfig.maxInstallmentsFallback).default(1),
});

/** Status do pagamento → status do pedido. Só o que a máquina de estados permite. */
function targetOrderStatus(payment: PaymentStatus): OrderStatus | null {
  if (payment === "approved") return "paid";
  if (payment === "rejected" || payment === "cancelled") return "cancelled";
  if (payment === "refunded" || payment === "chargeback") return "refunded";
  return null;
}

/**
 * Aplica um status de pagamento ao pedido: grava transação, atualiza pagamento, move o pedido e mexe no estoque.
 * Idempotente: repetir o mesmo status não duplica movimento nem transição.
 */
export async function applyPaymentStatus(paymentId: string, next: PaymentStatus, ctx: { source: "create" | "webhook" | "poll" | "manual" | "refund"; externalEventId?: string | null; feeCents?: number | null; netCents?: number | null; raw?: unknown }) {
  const result = await db.$transaction(async (tx) => {
    const [p] = await tx.$queryRaw<{ id: string; status: PaymentStatus; order_id: string }[]>`SELECT id, status, order_id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
    if (!p) throw new NotFoundError("Pagamento");
    if (p.status === next) return { changed: false, orderId: p.order_id, previous: p.status };
    // 26C.3: estorno parcial no Mercado Pago mantém o PAGAMENTO "approved" lá; o webhook/polling seguinte não pode
    // desfazer aqui um estorno já confirmado pelo ledger (partially_refunded/refunded → approved seria regressão)
    if ((ctx.source === "webhook" || ctx.source === "poll") && next === "approved" && (p.status === "partially_refunded" || p.status === "refunded"))
      return { changed: false, orderId: p.order_id, previous: p.status };
    await tx.payment.update({ where: { id: p.id }, data: { status: next, ...(ctx.feeCents != null ? { gatewayFeeCents: ctx.feeCents } : {}), ...(ctx.netCents != null ? { netCents: ctx.netCents } : {}) } });
    await tx.paymentTransaction.create({ data: { paymentId: p.id, kind: ctx.source === "create" ? "create" : ctx.source === "webhook" ? "webhook" : ctx.source === "poll" ? "poll" : ctx.source === "refund" ? "refund" : "cancel", externalEventId: ctx.externalEventId ?? null, statusBefore: p.status, statusAfter: next, raw: (ctx.raw ?? null) as never } });
    return { changed: true, orderId: p.order_id, previous: p.status };
  });
  // Reconcilia SEMPRE (mesmo quando o status não mudou): se o processo caiu entre a transação do pagamento
  // e o efeito no pedido, a próxima chamada — webhook repetido, polling ou conciliação — conserta.
  await reconcileOrderForPayment(result.orderId, next, ctx.source);
  return result;
}

/**
 * Alinha o pedido ao status do pagamento. Idempotente: só age quando o pedido ainda não está no alvo
 * e a transição é permitida por `config/order-status.ts`; as operações de estoque já são idempotentes (Etapa 8).
 */
export async function reconcileOrderForPayment(orderId: string, paymentStatus: PaymentStatus, source: string) {
  const target = targetOrderStatus(paymentStatus);
  if (!target) return { reconciled: false };
  const current = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
  if (current.status === target || !canTransition(current.status, target)) return { reconciled: false };
  // efeitos de estoque primeiro: todos idempotentes (Etapa 8), seguros mesmo com chamadas concorrentes
  if (target === "paid") { await reReserveExpired(orderId); await consumeOrder(orderId); }
  if (target === "cancelled") await releaseOrder(orderId, "rejected");
  if (target === "refunded") await stockOnRefund(orderId);
  // transição sob FOR UPDATE do pedido, rechecando o status: com webhook + polling + retry simultâneos,
  // só UMA chamada move o pedido, audita e dispara o e-mail (Etapa 21)
  const moved = await db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT status FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (!row || row.status === target || !canTransition(row.status, target)) return false;
    await tx.order.update({ where: { id: orderId }, data: { status: target, ...(target === "paid" ? { paidAt: new Date() } : {}), ...(target === "cancelled" ? { cancelledAt: new Date() } : {}) } });
    await audit({ actorType: "system", action: `order.status.${target}`, entityType: "order", entityId: orderId, before: { status: row.status }, after: { status: target, paymentStatus, source } }, tx);
    return true;
  });
  if (moved && target === "paid") {
    await sendOrderEmail(orderId, "payment_approved").catch(() => undefined);
    await recordPurchase(orderId);                     // analytics: compra confirmada pelo servidor, nunca pelo navegador
  }
  return { reconciled: moved };
}

/** Situações de envio em que a mercadoria JÁ SAIU fisicamente da operação. */
const LEFT_THE_BUILDING = ["posted", "in_transit", "delivered", "returned", "lost"] as const;

/** A mercadoria deste pedido já saiu? (pedido enviado/entregue, data de envio ou envio postado em diante) */
export async function orderHasLeftStock(orderId: string) {
  const o = await db.order.findUnique({ where: { id: orderId }, select: { status: true, shippedAt: true, deliveredAt: true } });
  if (!o) return false;
  if (o.status === "shipped" || o.status === "delivered" || o.shippedAt || o.deliveredAt) return true;
  return (await db.shipment.count({ where: { orderId, OR: [{ status: { in: [...LEFT_THE_BUILDING] } }, { postedAt: { not: null } }] } })) > 0;
}

/**
 * Estoque no ESTORNO (correção final da 23B):
 *  - mercadoria ainda na loja → mesmo fluxo seguro de sempre (`cancelOrderStock`: libera reserva e repõe a venda);
 *  - mercadoria já saiu (postada/enviada/entregue) → estorno é só dinheiro: NADA volta a ser vendável.
 *    O retorno ao estoque dependerá do futuro fluxo de devolução (recebimento + inspeção).
 * Idempotente: a decisão é auditada uma única vez, sob lock do pedido.
 */
async function stockOnRefund(orderId: string) {
  if (!(await orderHasLeftStock(orderId))) { await cancelOrderStock(orderId); return; }
  await releaseOrder(orderId, "cancelled"); // só reservas ainda ATIVAS; vendas consumidas não são revertidas
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const ja = await tx.auditLog.findFirst({ where: { action: "order.refunded.stock_not_restored", entityId: orderId } });
    if (ja) return;
    await audit({ actorType: "system", action: "order.refunded.stock_not_restored", entityType: "order", entityId: orderId,
      after: { reason: "mercadoria já expedida — reposição só após devolução, recebimento e inspeção" } }, tx);
  });
}

/**
 * Pagamento aprovado depois que a reserva expirou (Etapa 21): sem isso o pedido virava `paid` sem baixa de
 * estoque. Para cada produto cuja reserva foi liberada (e sem reserva ativa/consumida), tenta reservar de novo
 * a MESMA quantidade — usando `inventory.reserve` (FOR UPDATE, idempotente por pedido). Sem saldo, o pedido
 * continua pago (o dinheiro entrou), nada fica negativo e a falta é auditada para ação humana.
 */
async function reReserveExpired(orderId: string) {
  const all = await db.stockReservation.findMany({ where: { orderId }, select: { productId: true, quantity: true, status: true, customerId: true } });
  const vivos = new Set(all.filter((r) => r.status === "active" || r.status === "consumed").map((r) => r.productId));
  const faltando = new Map<string, { quantity: number; customerId: string | null }>();
  for (const r of all) if (r.status === "released" && !vivos.has(r.productId) && !faltando.has(r.productId)) faltando.set(r.productId, { quantity: r.quantity, customerId: r.customerId });
  const semSaldo: { productId: string; quantity: number; available: number }[] = [];
  for (const [productId, { quantity, customerId }] of faltando) {
    try { await reserve({ productId, quantity, orderId, customerId: customerId ?? undefined }); }
    catch (e) {
      if (e instanceof InsufficientStockError) { semSaldo.push({ productId, quantity, available: e.available }); continue; }
      throw e;
    }
  }
  if (semSaldo.length) await audit({ actorType: "system", action: "order.paid.stock_unavailable", entityType: "order", entityId: orderId, after: { items: semSaldo } });
}

/** Entrada pública: só paga quem tem acesso ao pedido (criou nesta sessão ou informou o e-mail). */
export async function payOrderAs(access: OrderAccess, raw: unknown) {
  const orderId = z.object({ orderId: z.string().uuid() }).passthrough().parse(raw).orderId;
  if (!(await canAccessOrder(orderId, access))) throw new NotFoundError("Pedido");
  return payOrder(raw);
}

/** Cria a cobrança para um pedido em `awaiting_payment`. O valor vem do pedido, nunca do navegador. */
export async function payOrder(raw: unknown) {
  const input = payInputSchema.parse(raw);
  const order = await db.order.findUnique({ where: { id: input.orderId }, select: { id: true, number: true, status: true, totalCents: true, customerSnapshot: true } });
  if (!order) throw new NotFoundError("Pedido");
  if (order.status !== "awaiting_payment") throw new ConflictError("Este pedido não está aguardando pagamento.", "status");
  if (input.method === "credit_card" && !input.cardToken) throw new ValidationError("Dados do cartão não foram enviados corretamente.", "cardToken");

  const gateway = getGateway();
  if (!gateway.isConfigured()) throw new PaymentUnavailableError();

  // Idempotência + concorrência (Etapa 21): a verificação da cobrança existente e a criação do registro
  // acontecem sob `FOR UPDATE` do pedido. Uma segunda chamada simultânea espera o lock e reaproveita.
  const snap = order.customerSnapshot as { name?: string; email?: string; document?: string | null; phone?: string | null };
  const claimed = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id}::uuid FOR UPDATE`;
    const existing = await tx.payment.findFirst({ where: { orderId: order.id, status: { in: ["pending", "in_analysis", "approved"] } } });
    if (existing) return { existing, payment: null };
    const payment = await tx.payment.create({ data: { orderId: order.id, gateway: gateway.id, method: input.method, status: "pending", amountCents: order.totalCents, installments: input.installments } });
    return { existing: null, payment };
  });
  if (claimed.existing) {
    const e = claimed.existing;
    return { paymentId: e.id, status: e.status, reused: true, pixQrCode: e.pixQrCode, pixQrBase64: e.pixQrBase64, boletoUrl: e.boletoUrl, externalId: e.externalId };
  }
  const payment = claimed.payment!;

  let res;
  try {
    res = await gateway.createPayment({
      orderId: order.id, orderNumber: String(order.number), amountCents: order.totalCents, method: input.method, installments: input.installments,
      cardToken: input.cardToken, paymentMethodId: input.paymentMethodId, issuerId: input.issuerId,
      payer: { name: snap.name ?? "Cliente", email: snap.email ?? "", document: snap.document ?? null, phone: snap.phone ?? null },
      description: `Pedido ${order.number}`, idempotencyKey: `order-${order.id}-${input.method}`,
    });
  } catch (e) {
    // não deixa cobrança fantasma: remove o registro (e suas transações) e audita a falha
    await db.$transaction(async (tx) => {
      await tx.paymentTransaction.deleteMany({ where: { paymentId: payment.id } });
      await tx.payment.delete({ where: { id: payment.id } });
    }).catch(() => undefined);
    await audit({ actorType: "system", action: "payment.create.failed", entityType: "order", entityId: order.id, after: { method: input.method, error: String(e).slice(0, 300) } });
    throw new PaymentUnavailableError();
  }

  await db.payment.update({ where: { id: payment.id }, data: {
    externalId: res.externalId, pixQrCode: res.pixQrCode ?? null, pixQrBase64: res.pixQrBase64 ?? null, pixExpiresAt: res.pixExpiresAt ?? null,
    boletoUrl: res.boletoUrl ?? null, boletoBarcode: res.boletoBarcode ?? null, cardBrand: res.cardBrand ?? null, cardLast4: res.cardLast4 ?? null } });
  await audit({ actorType: "customer", action: "payment.created", entityType: "payment", entityId: payment.id, after: { orderId: order.id, method: input.method, amountCents: order.totalCents, gateway: gateway.id, externalId: res.externalId } });
  await applyPaymentStatus(payment.id, res.status, { source: "create", feeCents: res.feeCents, netCents: res.netCents, raw: res.raw });

  const fresh = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
  return { paymentId: fresh.id, status: fresh.status, reused: false, pixQrCode: fresh.pixQrCode, pixQrBase64: fresh.pixQrBase64, boletoUrl: fresh.boletoUrl, externalId: fresh.externalId };
}

export type WebhookOutcome = { accepted: boolean; duplicated: boolean; processed: boolean; reason?: string; changed?: boolean; paymentId?: string; httpStatus: 200 | 400 | 401 | 413 | 415 };

/**
 * Webhook (endurecido na 26A.7). Ordem: estrutura do corpo → ASSINATURA → identificador → tipo do evento →
 * inbox (idempotência) → consulta ao gateway → efeito. NADA é gravado antes da assinatura válida (antes, qualquer
 * requisição anônima virava uma linha com corpo e cabeçalhos inteiros). O corpo NUNCA decide status nem valor:
 * isso vem da consulta ao gateway, e o valor precisa bater com o pagamento gravado.
 * Replay/duplicado: mesmo evento = mesma chave na inbox → um único efeito. Evento gravado mas NÃO processado (queda
 * do gateway no meio) é reprocessado no reenvio — o efeito continua único porque `applyPaymentStatus` é idempotente
 * sob lock e a transição do pedido também.
 */
export async function handleWebhook(provider: string, headers: Record<string, string | null | undefined>, rawBody: string, query: Record<string, string | undefined>): Promise<WebhookOutcome> {
  const reject = (httpStatus: WebhookOutcome["httpStatus"], reason: string): WebhookOutcome => ({ accepted: false, duplicated: false, processed: false, reason, httpStatus });
  const parsed = parseWebhookBody(rawBody);
  if (!parsed.ok) return reject(parsed.reason === "payload acima do limite" ? 413 : 400, parsed.reason);

  const gateway = getGateway(provider);
  const check = gateway.verifyWebhook(headers, rawBody, query);
  if (!check.valid) return reject(401, check.reason ?? "assinatura inválida");
  // defesa em profundidade: mesmo assinado, o id só segue se tiver formato seguro (o adapter já valida o formato próprio)
  if (!isSafeResourceId(check.resourceId) || !check.externalEventId || check.externalEventId.length > 128) return reject(400, "identificador inválido");
  if (parsed.dataId != null && parsed.dataId !== check.resourceId) return reject(400, "identificador do corpo diverge do assinado");
  // outros tópicos (merchant_order, etc.): recebidos e ignorados, sem consulta e sem gravação
  if (parsed.type != null && parsed.type !== "payment") return { accepted: true, duplicated: false, processed: false, reason: "tipo de evento ignorado", httpStatus: 200 };

  const externalId = check.externalEventId;
  const key = { provider_externalId: { provider, externalId } };
  // só o necessário: tipo/ação/id e o request-id (nunca a assinatura nem o corpo bruto)
  const minimalBody = { type: parsed.type, action: parsed.action, dataId: check.resourceId };
  const minimalHeaders = { "x-request-id": (headers["x-request-id"] ?? null)?.slice(0, 128) ?? null };
  let duplicated = false;
  try {
    await db.webhookInbox.create({ data: { provider, externalId, headers: minimalHeaders as never, body: minimalBody as never, signatureValid: true } });
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    const prev = await db.webhookInbox.findUnique({ where: key, select: { processedAt: true } });
    if (prev?.processedAt) return { accepted: true, duplicated: true, processed: false, httpStatus: 200 }; // já tratado: nenhum efeito novo
    duplicated = true;                                                                                     // gravado e não concluído: reprocessa
  }

  try {
    const remote = await gateway.getPayment(check.resourceId);
    const payment = await db.payment.findFirst({ where: { externalId: remote.externalId } });
    if (!payment) {
      await db.webhookInbox.update({ where: key, data: { processedAt: new Date(), error: "pagamento desconhecido" } });
      return { accepted: true, duplicated, processed: false, reason: "pagamento desconhecido", httpStatus: 200 };
    }
    // proteção extra: valor divergente do pedido não muda nada
    if (remote.amountCents != null && remote.amountCents !== payment.amountCents) {
      await db.webhookInbox.update({ where: key, data: { processedAt: new Date(), error: "valor divergente" } });
      await audit({ actorType: "system", action: "payment.webhook.amount_mismatch", entityType: "payment", entityId: payment.id, after: { expected: payment.amountCents, received: remote.amountCents } });
      return { accepted: true, duplicated, processed: false, reason: "valor divergente", httpStatus: 200 };
    }
    const applied = await applyPaymentStatus(payment.id, remote.status, { source: "webhook", externalEventId: externalId, feeCents: remote.feeCents, netCents: remote.netCents, raw: remote.raw });
    // 26C.3: o Mercado Pago avisa o PAGAMENTO quando um estorno acontece — evidência nova para estornos sem resultado final.
    // Só consulta (nunca cria estorno); falha aqui não derruba o webhook (o job concilia depois).
    await reconcileRefundsForPayment(payment.id).catch(() => undefined);
    await db.webhookInbox.update({ where: key, data: { processedAt: new Date(), error: null } });
    return { accepted: true, duplicated, processed: true, changed: applied.changed, paymentId: payment.id, httpStatus: 200 };
  } catch (e) {
    // fica SEM processedAt → o reenvio do gateway (ou a conciliação) tenta de novo; o erro guardado é genérico
    await db.webhookInbox.update({ where: key, data: { error: "falha ao consultar/aplicar — será tentado de novo" } }).catch(() => undefined);
    throw e;
  }
}

/** Conciliação: consulta o gateway para pagamentos pendentes (webhook que não chegou). Job/uso administrativo. */
export async function pollPendingPayments(olderThanMinutes: number = paymentsConfig.pollingIntervalMinutes) {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000);
  const pending = await db.payment.findMany({ where: { status: { in: ["pending", "in_analysis"] }, externalId: { not: null }, updatedAt: { lt: cutoff } }, take: 50 });
  let changed = 0;
  // pagamentos já finalizados cujo pedido ficou dessincronizado (queda entre a gravação e o efeito)
  let reconciled = 0;
  const orphans = await db.payment.findMany({ where: { status: { in: ["approved", "rejected", "cancelled", "refunded", "chargeback"] }, order: { status: "awaiting_payment" } }, select: { orderId: true, status: true }, take: 50 });
  for (const o of orphans) { const r = await reconcileOrderForPayment(o.orderId, o.status, "poll"); if (r.reconciled) reconciled += 1; }
  for (const p of pending) {
    const gateway = getGateway(p.gateway);
    if (!gateway.isConfigured()) continue;
    try {
      const remote = await gateway.getPayment(p.externalId!);
      const r = await applyPaymentStatus(p.id, remote.status, { source: "poll", feeCents: remote.feeCents, netCents: remote.netCents, raw: remote.raw });
      if (r.changed) changed += 1;
    } catch { /* gateway indisponível: tenta na próxima rodada */ }
  }
  return { checked: pending.length, changed, reconciled };
}

/**
 * Estorno administrativo (total ou parcial) — Etapa 25: passa pelo LEDGER (`refunds.service.requestRefund`): teto =
 * pago − estornos anteriores, idempotente pela chave do formulário, sem gateway → pendente manual. Antes, o teto era só o
 * valor do pagamento e clique duplo gerava dois estornos no gateway.
 */
export async function refundPayment(user: SessionUser, paymentId: string, amountCents?: number, idempotencyKey?: string) {
  requirePermission(user, "refunds.execute");
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { id: true, orderId: true, status: true } });
  if (!payment) throw new NotFoundError("Pagamento");
  if (payment.status !== "approved" && payment.status !== "partially_refunded") throw new ConflictError("Só pagamentos aprovados podem ser estornados.", "status");
  if (amountCents != null && amountCents <= 0) throw new ValidationError("Valor de estorno inválido.", "amountCents");
  return requestRefund(user, { orderId: payment.orderId, ...(amountCents != null ? { amountCents } : {}), reason: "adjustment", idempotencyKey: idempotencyKey ?? `adj-${randomUUID()}` });
}

/** Cancelamento do pedido pelo administrador (antes do pagamento aprovado). */
export async function cancelOrderPayment(user: SessionUser, orderId: string, reason: string) {
  requirePermission(user, "orders.status");
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, status: true }, });
  if (!order) throw new NotFoundError("Pedido");
  if (!canTransition(order.status, "cancelled")) throw new ConflictError("Este pedido não pode ser cancelado agora.", "status");
  // pedido com pagamento aprovado exige estorno (não se cancela dinheiro recebido por aqui)
  const approved = await db.payment.findFirst({ where: { orderId, status: { in: ["approved", "partially_refunded"] } } });
  if (approved) throw new ConflictError("Este pedido já foi pago: faça o estorno do pagamento em vez de cancelar.", "status");
  const payment = await db.payment.findFirst({ where: { orderId, status: { in: ["pending", "in_analysis"] } } });
  if (payment?.externalId) { const gateway = getGateway(payment.gateway); await gateway.cancel(payment.externalId).catch(() => undefined); }
  if (payment) await applyPaymentStatus(payment.id, "cancelled", { source: "manual", raw: { reason } });
  else {
    await cancelOrderStock(orderId, { userId: user.id });
    await db.$transaction(async (tx) => {
      await tx.order.update({ where: { id: orderId }, data: { status: "cancelled", cancelledAt: new Date() } });
      await audit({ actorType: "user", actorId: user.id, action: "order.status.cancelled", entityType: "order", entityId: orderId, before: { status: order.status }, after: { status: "cancelled", reason } }, tx);
    });
  }
}

/** Situação do pagamento para a página pública do pedido (sem dados internos). */
export async function getPublicPaymentState(orderId: string) {
  const p = await db.payment.findFirst({ where: { orderId }, orderBy: { createdAt: "desc" },
    select: { method: true, status: true, installments: true, pixQrCode: true, pixQrBase64: true, pixExpiresAt: true, boletoUrl: true, boletoBarcode: true, cardBrand: true, cardLast4: true } });
  return p;
}
