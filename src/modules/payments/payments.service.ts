/**
 * PAGAMENTOS — Etapa 14.
 * Regras:
 *  - valor cobrado vem SEMPRE do pedido no banco (`orders.totalCents`); o navegador manda só método, token e parcelas;
 *  - nenhum dado sensível de cartão é recebido ou guardado: só o token do gateway, bandeira e últimos 4 dígitos;
 *  - todo evento externo passa por `webhook_inbox` (assinatura + idempotência) e é confirmado consultando o gateway;
 *  - a transição de status do pedido respeita `config/order-status.ts`; `approved` liquida pedido + estoque numa transação
 *    só (`settleApprovedPayment`, R-37); recusa/expiração no gateway encerra a TENTATIVA (o pedido segue aguardando e
 *    a reserva expira pelo prazo); cancelar o pedido é ação explícita; estorno usa `cancelOrderStock` (Etapa 8/23B);
 *  - cada mudança gera `payment_transactions` + `audit_logs`.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { canTransition } from "@config/order-status";
import { paymentsConfig, UNCONFIRMED_CREATION } from "@config/payments";
import { releaseOrder, cancelOrderStock, allocateOrderStock } from "@/modules/inventory/inventory.service";
import { auditGuestHoldRefusal, guestReacquireExceeded, type GuestHoldOver } from "@/modules/checkout/guest-hold";
import { openPaymentException, resolveExceptionsForRefundedPayment } from "./payment-exceptions.service";
import { MercadoPagoGateway } from "@/integrations/payments/mercadopago/mercadopago-gateway";
import { FixturePaymentGateway } from "@/integrations/payments/fixture/fixture-gateway";
import { env } from "@config/env";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { randomUUID } from "node:crypto";
import { completeApprovedCancellations, reconcileRefundsForPayment, requestRefund } from "./refunds.service";
import { nextCreationReconcileAt, reconcilePaymentCreation, reconcilePendingCreations } from "./payment-creation.service";
import { deliverOrderPaidNotices, enqueueOrderPaidNotices } from "@/modules/notifications/order-notices";
import { canAccessOrder, type OrderAccess } from "@/modules/orders/order-access";
import { assertOrderPayable } from "@/modules/orders/order-tombstone";
import { GatewayCallError, type PaymentGateway, type PaymentResult, type PaymentStatusResult } from "./ports/payment-gateway";
import type { OrderStatus, PaymentStatus } from "@/generated/prisma/enums";
import { recordPurchase } from "@/modules/analytics/collect";
import { attentionOf } from "@/modules/customers/order-view";
import { isSafeResourceId, parseWebhookBody } from "./webhook-guard";
import { CUSTOMER_PAYMENT_SELECT, customerFacingPayment, isPayableInstrument } from "./payment-identity";

let gatewayOverride: PaymentGateway | null = null;
let directChargeOverride: boolean | null = null;
/** Testes: liga/desliga a cobrança direta sem depender do ambiente (null = volta ao `PAYMENT_DIRECT_CHARGE_ENABLED`). */
export function setDirectChargeForTests(v: boolean | null) {
  if (v != null && isProductionRuntime()) throw new Error("setDirectChargeForTests é só para testes");
  directChargeOverride = v;
}
/** Cobrança direta permitida? Decisão do dono: DESLIGADA por padrão — o pagamento é só pelo Checkout Pro. */
export function directChargeEnabled(): boolean { return directChargeOverride ?? env.PAYMENT_DIRECT_CHARGE_ENABLED; }
/** As telas podem OFERECER a cobrança direta agora? (interruptor ligado E gateway configurado) */
export function directChargeReady(): boolean {
  if (!directChargeEnabled()) return false;
  try { return getGateway().isConfigured(); } catch { return false; }
}

/** Só para testes/desenvolvimento: injeta um gateway. Em produção o registro vem de config/payments.ts. */
export function setGatewayForTests(g: PaymentGateway | null) { gatewayOverride = g; }
/** Barreira determinística para testes de corrida do webhook (nunca em produção). */
let webhookBarrier: ((stage: "reference_resolved" | "attach_locked") => Promise<void>) | null = null;
export function setWebhookBarrierForTests(fn: typeof webhookBarrier) {
  if (fn && isProductionRuntime()) throw new ValidationError("Indisponível em produção.", "test");
  webhookBarrier = fn;
}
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
/** R-37: nova cobrança recusada porque o estoque do pedido já não existe — nada foi cobrado. */
export class StockUnavailableForPaymentError extends ConflictError {
  constructor() { super("Um item deste pedido não está mais disponível no estoque. Nada foi cobrado — fale conosco para ajustar o pedido.", "stock"); this.name = "StockUnavailableForPaymentError"; }
}
/** R-37: limite de tentativas de cobrança por pedido (anti-abuso da realocação de estoque). */
export class TooManyPaymentAttemptsError extends ConflictError {
  constructor() { super("Muitas tentativas de pagamento para este pedido. Fale conosco para concluir a compra.", "payment"); this.name = "TooManyPaymentAttemptsError"; }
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

/**
 * Status do pagamento → status do pedido. Só o que a máquina de estados permite.
 * R-37: recusa/cancelamento NO GATEWAY (cartão recusado, Pix/boleto expirado) encerra a TENTATIVA, não o pedido — o pedido
 * continua aguardando pagamento e aceita uma NOVA tentativa (nova chave; estoque revalidado antes de cobrar). Cancelar o
 * PEDIDO é decisão explícita (`cancelOrderPayment`). A aprovação é liquidada por `settleApprovedPayment` (transação única).
 */
function targetOrderStatus(payment: PaymentStatus): OrderStatus | null {
  if (payment === "refunded" || payment === "chargeback") return "refunded";
  return null;
}

type Tx = Prisma.TransactionClient;
type Settlement = { moved: boolean; stockMissing: boolean };

/**
 * Liquidação de um pagamento APROVADO — na MESMA transação que gravou o status (ORDEM DE LOCK orders → payments → products
 * → reservas; o pedido já está travado). Nunca existe "pagamento aprovado + pedido/estoque decididos depois sem estado":
 *  - pedido aguardando pagamento → aloca o estoque (reserva ativa, ou REALOCA a liberada se ainda houver saldo) e dá baixa;
 *    vira `paid`. Faltou estoque → continua `paid` (o dinheiro entrou) SEM estoque inventado nem negativo, e abre a
 *    exceção `paid_without_stock`, que bloqueia preparação/envio até a resolução (nada de estorno automático);
 *  - pedido cancelado → NÃO reabre nem mexe em estoque: exceção `paid_on_cancelled_order` (dinheiro preservado, visível);
 *  - pedido já pago/adiante → nada (idempotente: webhook repetido, polling e conciliação convergem); se ESTE pagamento
 *    acabou de ser aprovado e OUTRO já liquidou o pedido → exceção `unmatched_provider_payment` (dinheiro a mais, visível).
 */
async function settleApprovedPayment(tx: Tx, orderId: string, paymentId: string, source: string, justApproved: boolean): Promise<Settlement> {
  const [o] = await tx.$queryRaw<{ status: OrderStatus; cancelled_at: Date | null }[]>`SELECT status::text AS status, cancelled_at FROM orders WHERE id = ${orderId}::uuid`;
  if (o.status === "cancelled") {
    await openPaymentException(tx, { orderId, paymentId, kind: "paid_on_cancelled_order", detail: { cancelledAt: o.cancelled_at?.toISOString() ?? null, source } });
    return { moved: false, stockMissing: false };
  }
  if (o.status !== "awaiting_payment") {
    // pedido já liquidado por OUTRO pagamento e ESTE acaba de ser aprovado (ex.: cobrança tardia de tentativa encerrada
    // quando a outra já não estava viva): dinheiro a mais — nunca só auditoria, sempre visível para devolução
    const other = justApproved ? await tx.payment.findFirst({ where: { orderId, id: { not: paymentId }, status: { in: ["approved", "partially_refunded", "refunded", "chargeback"] } }, select: { id: true } }) : null;
    if (other) {
      const [me] = await tx.$queryRaw<{ external_id: string | null; amount_cents: number }[]>`SELECT external_id, amount_cents FROM payments WHERE id = ${paymentId}::uuid`;
      await openPaymentException(tx, { orderId, paymentId, kind: "unmatched_provider_payment", detail: { externalId: me.external_id, amountCents: me.amount_cents, status: "approved", reason: "order_already_paid", orderStatus: o.status, paidBy: other.id } });
    }
    return { moved: false, stockMissing: false };
  }
  const a = await allocateOrderStock(tx, orderId, "consume");
  // R-38: a IDENTIDADE do pagamento que liquidou o pedido fica gravada — estorno, cancelamento e polling seguem ESTE pagamento
  await tx.order.update({ where: { id: orderId }, data: { status: "paid", paidAt: new Date(), settledPaymentId: paymentId } });
  await audit({ actorType: "system", action: "order.status.paid", entityType: "order", entityId: orderId, before: { status: o.status }, after: { status: "paid", paymentStatus: "approved", source } }, tx);
  if (a.shortfall.length) {
    const items = a.shortfall.map(({ productId, sku, quantity, available }) => ({ productId, sku, quantity, available }));
    await audit({ actorType: "system", action: "order.paid.stock_unavailable", entityType: "order", entityId: orderId, after: { items } }, tx);
    await openPaymentException(tx, { orderId, paymentId, kind: "paid_without_stock", detail: { items: a.shortfall.map(({ sku, name, quantity, available }) => ({ sku, name, quantity, available })) } });
  } else if (a.reacquired.length) {
    // Pix/boleto pago depois de a reserva expirar, com estoque ainda disponível: realocado atomicamente (visível no histórico)
    await audit({ actorType: "system", action: "order.paid.stock_reacquired", entityType: "order", entityId: orderId, after: { items: a.reacquired } }, tx);
  }
  // R-241 B-2: o aviso de "pagamento aprovado" (cliente) e o de venda (dono/parceiro) NASCEM aqui, junto com o dinheiro, só quando o pedido
  // pode ser atendido; o envio vem depois do commit e, se falhar ou o processo cair, o job cumpre. Chave repetida = ignora (sem erro na transação).
  if (!a.shortfall.length) await enqueueOrderPaidNotices(tx, orderId);
  return { moved: true, stockMissing: a.shortfall.length > 0 };
}

/**
 * Aplica um status de pagamento: grava transação, atualiza o pagamento e — se aprovado — liquida pedido e estoque NA MESMA
 * transação (pedido travado antes do pagamento). Idempotente: repetir o mesmo status não duplica movimento nem transição.
 */
/**
 * R-38 (6ª revisão) — o que o GATEWAY efetivamente respondeu numa CONSULTA real (GET do pagamento: webhook → consulta, polling,
 * verificação de exceção, conciliação da criação). Só quem consultou passa isto; status local, `source` nominal e corpo de
 * webhook nunca são confirmação.
 */
export type ProviderConfirmation = { externalId: string; status: PaymentStatus; amountCents: number | null | undefined; via: "webhook_query" | "poll_query" | "exception_verify" | "creation_reconcile" };
const TERMINAL_REFUND = ["refunded", "chargeback"] as const;
/**
 * Incorpora a confirmação recebida como PROVA durável (`payment_provider_confirmations`), sob o lock pedido → pagamento do
 * chamador e MESMO SEM mudança de status: só se for da MESMA cobrança (id externo revalidado), do MESMO valor e com o status
 * terminal que o pagamento tem agora. Idempotente (replay = nada novo, sem auditoria repetida).
 */
async function recordProviderConfirmation(tx: Tx, p: { id: string; order_id: string; external_id: string | null; amount_cents: number }, status: PaymentStatus, c: ProviderConfirmation) {
  if (!(TERMINAL_REFUND as readonly string[]).includes(c.status) || c.status !== status) return "not_terminal_or_divergent";
  if (!p.external_id || c.externalId !== p.external_id) return "other_charge";
  if (c.amountCents == null || c.amountCents !== p.amount_cents) return "amount_divergent";
  const rows = await tx.$queryRaw<{ id: string }[]>`INSERT INTO payment_provider_confirmations (payment_id, external_id, status, amount_cents, via)
    VALUES (${p.id}::uuid, ${c.externalId}, ${c.status}, ${c.amountCents}, ${c.via}) ON CONFLICT (payment_id, external_id, status) DO NOTHING RETURNING id`;
  if (rows.length) await audit({ actorType: "system", action: "payment.provider_confirmation.recorded", entityType: "payment", entityId: p.id,
    after: { orderId: p.order_id, externalId: c.externalId, status: c.status, amountCents: c.amountCents, via: c.via } }, tx);
  return rows.length ? "recorded" : "already";
}

/**
 * Checkout Pro — guarda MONOTÔNICA das cobranças da sessão (vale só para `checkout_session_id` preenchido; a cobrança direta
 * segue a regra histórica acima). Status desconhecido/disputa já não chegam aqui (`translateProviderStatus`); mesmo assim:
 * estado financeiro conhecido (aprovado, estornado, contestado) nunca volta para pendente/análise/recusado/cancelado por
 * webhook/consulta, e `chargeback` nunca é aplicado sem contrato comprovado (K4) — só o ledger de estorno muda o agregado.
 */
function checkoutChargeRegression(current: PaymentStatus, next: PaymentStatus, source: string) {
  if (source === "refund") return false;
  if (next === "chargeback") return true;
  return ["approved", "partially_refunded", "refunded", "chargeback"].includes(current) && ["pending", "in_analysis", "rejected", "cancelled"].includes(next);
}

export async function applyPaymentStatus(paymentId: string, requested: PaymentStatus, ctx: { source: "create" | "webhook" | "poll" | "manual" | "refund"; externalEventId?: string | null; feeCents?: number | null; netCents?: number | null; raw?: unknown; confirmation?: ProviderConfirmation;
  /** Checkout Pro: a observação que motivou esta aplicação (id externo + versão gravada). Outra mais nova no meio = descartada. */
  checkoutObservation?: { externalId: string; version: number } }) {
  const head = await db.payment.findUnique({ where: { id: paymentId }, select: { orderId: true } });
  if (!head) throw new NotFoundError("Pagamento");
  const result = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${head.orderId}::uuid FOR UPDATE`;
    const [p] = await tx.$queryRaw<{ id: string; status: PaymentStatus; order_id: string; amount_cents: number; external_id: string | null; checkout_session_id: string | null }[]>`SELECT id, status, order_id, amount_cents, external_id, checkout_session_id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
    let changed = false;
    // Checkout Pro (revisão do PR #9): cobrança da sessão só recebe status de webhook/consulta se a ÚLTIMA observação dela, lida
    // sob este lock (pedido → pagamento → observação), ainda está "ligada" e — quando informada — é a MESMA versão que motivou a
    // aplicação. Retenção, disputa ou consulta mais nova gravada no meio vencem o trabalhador antigo; nada é aplicado (nem
    // liquidação, nem confirmação de estorno). O ledger de estorno (`refund`) não depende da observação.
    if (p.checkout_session_id != null && ctx.source !== "refund") {
      const [ob] = await tx.$queryRaw<{ version: number; verdict: string; external_id: string }[]>`
        SELECT version, verdict, external_id FROM checkout_charge_observations WHERE payment_id = ${p.id}::uuid FOR UPDATE`;
      const superseded = !ob || ob.verdict !== "linked" || (ctx.checkoutObservation != null && (ob.version !== ctx.checkoutObservation.version || ob.external_id !== ctx.checkoutObservation.externalId));
      if (superseded) {
        await audit({ actorType: "system", action: "payment.status.superseded_observation", entityType: "payment", entityId: p.id,
          after: { requested, current: p.status, source: ctx.source, verdict: ob?.verdict ?? null, version: ob?.version ?? null, expectedVersion: ctx.checkoutObservation?.version ?? null } }, tx);
        return { changed: false, orderId: p.order_id, previous: p.status, settlement: null, next: p.status, confirmation: null, superseded: true };
      }
    }
    // R-38: efeito de ESTORNO = agregado do ledger recalculado SOB O LOCK que aplica o estado (dois estornos concluindo juntos
    // nunca gravam um cálculo antigo) e monotônico (estornado por inteiro/contestado nunca regride para parcial)
    const next = ctx.source === "refund" ? await refundAggregateStatus(tx, p) : requested;
    // 26C.3: estorno parcial no Mercado Pago mantém o PAGAMENTO "approved" lá; o webhook/polling seguinte não pode
    // desfazer aqui um estorno já confirmado pelo ledger (partially_refunded/refunded → approved seria regressão)
    const regression = ((ctx.source === "webhook" || ctx.source === "poll") && next === "approved" && (p.status === "partially_refunded" || p.status === "refunded"))
      || (p.checkout_session_id != null && checkoutChargeRegression(p.status, next, ctx.source));
    if (regression && p.checkout_session_id != null && p.status !== next)
      await audit({ actorType: "system", action: "payment.status.regression_ignored", entityType: "payment", entityId: p.id, after: { current: p.status, requested: next, source: ctx.source } }, tx);
    if (p.status !== next && !regression) {
      await tx.payment.update({ where: { id: p.id }, data: { status: next, ...(ctx.feeCents != null ? { gatewayFeeCents: ctx.feeCents } : {}), ...(ctx.netCents != null ? { netCents: ctx.netCents } : {}) } });
      await tx.paymentTransaction.create({ data: { paymentId: p.id, kind: ctx.source === "create" ? "create" : ctx.source === "webhook" ? "webhook" : ctx.source === "poll" ? "poll" : ctx.source === "refund" ? "refund" : "cancel", externalEventId: ctx.externalEventId ?? null, statusBefore: p.status, statusAfter: next, raw: (ctx.raw ?? null) as never } });
      changed = true;
    }
    // liquida SEMPRE que o pagamento está aprovado (mesmo sem mudança): repara uma queda anterior, sem duplicar nada
    const settlement = (changed ? next : p.status) === "approved" ? await settleApprovedPayment(tx, p.order_id, p.id, ctx.source, changed) : null;
    // R-38 (6ª revisão): a confirmação REAL do gateway vira prova durável mesmo sem mudança de status (revalidada sob este lock)
    const confirmation = ctx.confirmation ? await recordProviderConfirmation(tx, p, changed ? next : p.status, ctx.confirmation) : null;
    return { changed, orderId: p.order_id, previous: p.status, settlement, next, confirmation, superseded: false };
  });
  const next = result.next;
  if (result.superseded) return { changed: false, orderId: result.orderId, previous: result.previous, status: result.previous, confirmation: null, superseded: true };
  if (result.settlement?.moved) {
    // e-mail "pagamento aprovado — já vamos preparar o envio" e aviso de venda ao dono (AVISO_DE_VENDA.md): só quando o pedido PODE ser
    // atendido. Já estão na fila (gravados na transação acima); aqui só se tenta enviar na hora — falha não afeta nada, o job cumpre.
    if (!result.settlement.stockMissing) await deliverOrderPaidNotices(result.orderId).catch(() => undefined);
    await recordPurchase(result.orderId);              // analytics: compra confirmada pelo servidor, nunca pelo navegador
  }
  // R-38 (4ª revisão): o banco gravou a OBRIGAÇÃO DURÁVEL (trigger) na mesma transação que estornou o pagamento; os efeitos
  // são cumpridos aqui e, se o processo cair no meio, pelo job (`completePendingPaymentRefundEffects`)
  if (next === "refunded" || next === "chargeback" || result.confirmation === "recorded") await completePaymentRefundEffects(paymentId, ctx.source, result.changed);
  return { changed: result.changed, orderId: result.orderId, previous: result.previous, status: result.changed ? next : result.previous, confirmation: result.confirmation, superseded: result.superseded };
}

/** Retenção da obrigação de efeitos (pendente, visível; nunca confundida com conclusão ou descarte legítimo). */
export type RefundEffectsHold = "unproven_refund" | "ambiguous_identity" | "status_changed" | "order_blocked";
export type RefundEffectsOutcome = { outcome: "done" | "discarded" | "held" | "none"; reason?: string; done: boolean };
/** Ponto de pausa determinístico (só testes): depois de LER a obrigação, antes dos efeitos. */
let refundEffectsBarrier: ((stage: "effects_read") => Promise<void>) | null = null;
export function setRefundEffectsBarrierForTests(fn: typeof refundEffectsBarrier) {
  if (isProductionRuntime()) throw new Error("setRefundEffectsBarrierForTests é só para testes");
  refundEffectsBarrier = fn;
}

/**
 * EFEITOS de um pagamento ESTORNADO/CONTESTADO — cumpre a obrigação durável `refund_effects_due_at` (R-38, 4ª/5ª revisões),
 * gravada pelo trigger do banco a cada mudança para refunded/chargeback (versão nova a cada mudança/reabertura). Idempotente e
 * sem operação financeira. Decide pelo que LEU (status + versão) e só encerra a obrigação com a MESMA versão e o MESMO status:
 *   · sem PROVA de que o dinheiro saiu por inteiro (`payment_refund_effects_proven`: saída confirmada por identidade ≥ pago, ou
 *     o gateway informou a situação terminal) → RETIDA (`unproven_refund`): pedido, estoque, exceções e cancelamento intactos;
 *     o pagamento não regride e nada aplicado antes é desfeito (estornado só pelo agregado antigo = revisão humana);
 *   · cobrança ADICIONAL (`order_already_paid`), evento fora de ordem, pedido liquidado por OUTRO pagamento ou pedido
 *     cancelado → DESCARTE legítimo (auditado): só as exceções do pagamento são encerradas;
 *   · pedido estornado + estoque convergido (mercadoria expedida nunca volta) + cancelamento → CONCLUÍDA;
 *   · identidade ambígua, status alterado desde a leitura ou pedido em estado incompatível → RETIDA (o job tenta de novo).
 * Uma queda em qualquer ponto deixa a obrigação pendente para o job.
 */
export async function completePaymentRefundEffects(paymentId: string, source: string, justChanged = false): Promise<RefundEffectsOutcome> {
  const [p] = await db.$queryRaw<{ orderId: string; status: PaymentStatus; v: string; due: boolean; hold: string | null; proven: boolean }[]>`
    SELECT order_id AS "orderId", status, refund_effects_version::text AS v, refund_effects_due_at IS NOT NULL AS due, refund_effects_hold AS hold,
      payment_refund_effects_proven(id) AS proven FROM payments WHERE id = ${paymentId}::uuid`;
  if (!p) return { outcome: "none", done: false };
  await refundEffectsBarrier?.("effects_read");
  // encerra/retém SÓ a obrigação lida (mesma versão e status): um trabalhador antigo nunca confirma a obrigação atual
  const close = async (reason: string | null): Promise<RefundEffectsOutcome> => {
    const n = await db.$executeRaw`UPDATE payments SET refund_effects_due_at = NULL, refund_effects_hold = NULL
      WHERE id = ${paymentId}::uuid AND refund_effects_due_at IS NOT NULL AND refund_effects_version = ${p.v}::int AND status = ${p.status}::"PaymentStatus"`;
    if (n && reason) await audit({ actorType: "system", action: "payment.refund_effects_discarded", entityType: "payment", entityId: paymentId, after: { orderId: p.orderId, status: p.status, reason, source } });
    return { outcome: reason ? "discarded" : "done", reason: reason ?? undefined, done: n > 0 };
  };
  const hold = async (reason: RefundEffectsHold): Promise<RefundEffectsOutcome> => {
    const n = await db.$executeRaw`UPDATE payments SET refund_effects_hold = ${reason}
      WHERE id = ${paymentId}::uuid AND refund_effects_due_at IS NOT NULL AND refund_effects_version = ${p.v}::int AND refund_effects_hold IS DISTINCT FROM ${reason}`;
    if (n) await audit({ actorType: "system", action: "payment.refund_effects_held", entityType: "payment", entityId: paymentId, after: { orderId: p.orderId, status: p.status, reason, source } });
    return { outcome: "held", reason, done: false };
  };
  if (p.status !== "refunded" && p.status !== "chargeback") return p.due ? hold("status_changed") : { outcome: "none", done: false };
  if (!p.proven) return hold("unproven_refund");
  // cobrança DUPLICADA (aprovada depois de outro pagamento liquidar o pedido — exceção `order_already_paid`): devolvê-la
  // encerra só a exceção; o pedido segue o pagamento que o liquidou (nunca "estornado" nem estoque devolvido por ela)
  const duplicate = await db.paymentException.findFirst({ where: { paymentId, kind: "unmatched_provider_payment", detail: { path: ["reason"], equals: "order_already_paid" } }, select: { id: true } });
  // evento fora de ordem: cobrança que chegou JÁ estornada/contestada sem nunca ter sido aprovada aqui (ex.: cobrança
  // adicional aprovada e devolvida no gateway antes de a Infinity vê-la) nunca liquidou o pedido — não o estorna
  const approvedHere = await db.paymentTransaction.count({ where: { paymentId, statusAfter: { in: ["approved", "partially_refunded"] } } });
  const jumpedToRefund = approvedHere === 0 && (await db.paymentTransaction.count({ where: { paymentId, statusAfter: { in: ["refunded", "chargeback"] }, statusBefore: { in: ["pending", "in_analysis", "rejected", "cancelled"] } } })) > 0;
  if (jumpedToRefund && justChanged) await audit({ actorType: "system", action: "payment.refunded.without_settlement", entityType: "payment", entityId: paymentId, after: { orderId: p.orderId, status: p.status, source } });
  if (duplicate || jumpedToRefund) {
    await resolveExceptionsForRefundedPayment(paymentId);
    return close(duplicate ? "additional_charge" : "out_of_order");
  }
  const r = await reconcileOrderForPayment(p.orderId, p.status, source, paymentId);
  if (r.outcome === "settled_other" || r.outcome === "order_cancelled") {
    await resolveExceptionsForRefundedPayment(paymentId);
    return close(r.outcome);
  }
  if (r.outcome === "ambiguous") return hold("ambiguous_identity");
  if (r.outcome === "status_changed") return hold("status_changed");
  if (r.outcome === "blocked") return hold("order_blocked");
  await resolveExceptionsForRefundedPayment(paymentId);
  // R-38: cancelamento aprovado cujo dinheiro voltou por inteiro (ex.: parte no painel + parte pelo ledger) conclui aqui
  await completeApprovedCancellations(p.orderId);
  return close(null);
}

/** Status do pagamento pelo LEDGER de estornos (sob o lock do chamador): total → refunded; parcial → partially_refunded. */
async function refundAggregateStatus(tx: Tx, p: { id: string; status: PaymentStatus; amount_cents: number }): Promise<PaymentStatus> {
  if (p.status === "refunded" || p.status === "chargeback") return p.status;               // monotônico: nunca regride
  // R-38 (3ª revisão): saída CONFIRMADA = ledger concluído + estornos APROVADOS observados no gateway por id (mesma função do
  // banco usada pela barreira) — ex.: R$ 60 no painel + R$ 40 pelo sistema = estornado por inteiro, sem estorno inventado
  const [{ s }] = await tx.$queryRaw<{ s: number }[]>`SELECT payment_refunded_out(${p.id}::uuid)::int AS s`;
  if (s >= p.amount_cents) return "refunded";
  return s > 0 ? "partially_refunded" : p.status;
}

/**
 * Alinha o pedido a um pagamento ESTORNADO/contestado (a aprovação é liquidada em `settleApprovedPayment`). Idempotente.
 * R-38 — IDENTIDADE: só o pagamento que LIQUIDOU o pedido (`orders.settled_payment_id`) move o pedido; a situação é a desse
 * pagamento, relida SOB LOCK (pedido → pagamento) — nunca "orderId + status" vindos de quem chamou (polling que selecionou
 * uma tentativa antiga já estornada enquanto OUTRA liquidava o pedido não estorna o pedido nem devolve o estoque dele).
 * Legado sem identidade gravada: só com UM candidato inequívoco; ambíguo = nada muda (revisão humana).
 * Ordem: transição sob lock e DEPOIS o estoque (idempotente) — uma queda entre os dois é reparada na próxima chamada.
 */
export type OrderRefundOutcome = "moved" | "already" | "settled_other" | "order_cancelled" | "ambiguous" | "status_changed" | "blocked" | "not_terminal";
export async function reconcileOrderForPayment(orderId: string, paymentStatus: PaymentStatus, source: string, paymentId?: string): Promise<{ reconciled: boolean; outcome: OrderRefundOutcome }> {
  const target = targetOrderStatus(paymentStatus);
  if (!target) return { reconciled: false, outcome: "not_terminal" };
  // transição sob FOR UPDATE do pedido, rechecando o status: com webhook + polling + retry simultâneos,
  // só UMA chamada move o pedido, audita e dispara o e-mail (Etapa 21)
  const r = await db.$transaction(async (tx): Promise<{ moved: boolean; responsible: boolean; outcome: OrderRefundOutcome }> => {
    const [row] = await tx.$queryRaw<{ status: OrderStatus; settled_payment_id: string | null }[]>`SELECT status, settled_payment_id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (!row) return { moved: false, responsible: false, outcome: "ambiguous" };
    const resp = await responsiblePayment(tx, orderId, row.status, row.settled_payment_id);
    // R-38 (5ª revisão): o MOTIVO de não mover é classificado — descarte legítimo (outro pagamento liquidou, pedido cancelado)
    // nunca se confunde com pendência (identidade ambígua, status alterado desde a leitura, pedido em estado incompatível)
    if (!resp) return { moved: false, responsible: false, outcome: row.status === "cancelled" ? "order_cancelled" : "ambiguous" };
    if (paymentId && resp.id !== paymentId) return { moved: false, responsible: false, outcome: row.settled_payment_id ? "settled_other" : "ambiguous" };
    if (resp.status !== paymentStatus) return { moved: false, responsible: false, outcome: "status_changed" };
    if (row.status === target) return { moved: false, responsible: true, outcome: "already" };
    if (!canTransition(row.status, target)) return { moved: false, responsible: false, outcome: row.status === "cancelled" ? "order_cancelled" : "blocked" };
    await tx.order.update({ where: { id: orderId }, data: { status: target } });
    await audit({ actorType: "system", action: `order.status.${target}`, entityType: "order", entityId: orderId, before: { status: row.status }, after: { status: target, paymentStatus, paymentId: resp.id, source } }, tx);
    return { moved: true, responsible: true, outcome: "moved" };
  });
  if (target === "refunded" && r.responsible) await stockOnRefund(orderId);
  return { reconciled: r.moved, outcome: r.outcome };
}

/**
 * Pagamento RESPONSÁVEL pelo pedido, travado (ORDEM DE LOCK: o pedido já está travado). Com identidade gravada, é ela. Sem
 * (legado): pedido nunca liquidado não tem responsável; senão, só se houver EXATAMENTE um pagamento aprovado aqui (fora as
 * cobranças adicionais e o pagamento em pedido cancelado).
 */
async function responsiblePayment(tx: Tx, orderId: string, orderStatus: OrderStatus, settledId: string | null) {
  if (settledId) {
    const [p] = await tx.$queryRaw<{ id: string; status: PaymentStatus }[]>`SELECT id, status FROM payments WHERE id = ${settledId}::uuid FOR UPDATE`;
    return p ?? null;
  }
  if (orderStatus === "awaiting_payment" || orderStatus === "cancelled") return null;
  const c = await tx.$queryRaw<{ id: string; status: PaymentStatus }[]>`SELECT p.id, p.status FROM payments p WHERE p.order_id = ${orderId}::uuid
    AND (p.status IN ('approved','partially_refunded') OR EXISTS (SELECT 1 FROM payment_transactions t WHERE t.payment_id = p.id AND t.status_after IN ('approved','partially_refunded')))
    AND NOT EXISTS (SELECT 1 FROM payment_exceptions e WHERE e.payment_id = p.id AND ((e.kind = 'unmatched_provider_payment' AND e.detail->>'reason' = 'order_already_paid') OR e.kind = 'paid_on_cancelled_order'))
    ORDER BY p.id FOR UPDATE OF p`;
  return c.length === 1 ? c[0] : null;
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

/** Entrada pública: só paga quem tem acesso ao pedido (criou nesta sessão ou informou o e-mail). */
export async function payOrderAs(access: OrderAccess, raw: unknown) {
  const orderId = z.object({ orderId: z.string().uuid() }).passthrough().parse(raw).orderId;
  if (!(await canAccessOrder(orderId, access))) throw new NotFoundError("Pedido");
  return payOrder(raw);
}

/**
 * Tentativa de cobrança VIVA (R-37): em curso/desconhecida, ou criada com pagamento ativo. No máximo UMA por pedido (serviço
 * sob lock + índice único `payments_one_live_attempt_uq`). Tentativa `failed` ou pagamento recusado/cancelado libera outra.
 */
export const LIVE_ATTEMPT: Prisma.PaymentWhereInput = { OR: [
  { creationStatus: { in: ["requesting", "unknown"] } },
  { creationStatus: "created", status: { in: ["pending", "in_analysis", "approved"] } },
] };

export type PayOutcome = { paymentId: string; status: PaymentStatus; reused: boolean; confirming: boolean; pixQrCode: string | null; pixQrBase64: string | null; boletoUrl: string | null; externalId: string | null };
const outcome = (p: { id: string; status: PaymentStatus; creationStatus: string; pixQrCode: string | null; pixQrBase64: string | null; boletoUrl: string | null; externalId: string | null }, reused: boolean): PayOutcome =>
  ({ paymentId: p.id, status: p.status, reused, confirming: p.creationStatus === "requesting" || p.creationStatus === "unknown", pixQrCode: p.pixQrCode, pixQrBase64: p.pixQrBase64, boletoUrl: p.boletoUrl, externalId: p.externalId });

/**
 * Cria a cobrança de um pedido em `awaiting_payment` (R-37). O valor vem do pedido, nunca do navegador.
 *  1. sob FOR UPDATE do pedido: se já existe tentativa VIVA, devolve ESSA (clique duplo, duas abas, refresh, retry do
 *     cliente) — em curso/desconhecida nunca gera outra cobrança (só consulta o gateway, com intervalo mínimo);
 *  2. NOVA tentativa (a anterior terminou: `failed`, recusada ou expirada no gateway) — na MESMA transação: limite de
 *     tentativas por pedido, REVALIDA o estoque (reserva ativa, ou realocada agora; faltou → nada é cobrado) e PERSISTE a
 *     tentativa ANTES da chamada: `requesting`, chave `pay-<id>` e referência exclusiva `INF-<nº>-<id>`;
 *  3. UMA chamada ao gateway (timeout + falha classificada): criada → anexa; evidência de não criação → `failed` (o cliente
 *     pode tentar de novo = nova tentativa, nova chave); QUALQUER outra falha → `unknown` (pode ter cobrado) → conciliação.
 * Ciclo da chave: MESMA tentativa lógica (refresh, timeout, retry técnico, abas, queda, conciliação, webhook) = mesma linha =
 * mesma chave; NOVA chave só nasce aqui, quando nenhuma tentativa está viva. Nada é apagado.
 */
export async function payOrder(raw: unknown): Promise<PayOutcome> {
  const input = payInputSchema.parse(raw);
  const order = await db.order.findUnique({ where: { id: input.orderId }, select: { id: true, number: true, status: true, totalCents: true, customerSnapshot: true } });
  if (!order) throw new NotFoundError("Pedido");
  if (order.status !== "awaiting_payment") throw new ConflictError("Este pedido não está aguardando pagamento.", "status");
  if (input.method === "credit_card" && !input.cardToken) throw new ValidationError("Dados do cartão não foram enviados corretamente.", "cardToken");
  // cobrança direta DESLIGADA (padrão; decisão do dono): recusa no servidor, antes de qualquer gravação ou chamada externa
  if (!directChargeEnabled()) throw new PaymentUnavailableError();
  // Checkout Pro LIGADO: a cobrança direta fica indisponível — nunca dois caminhos de cobrança para o mesmo pedido e nenhum
  // fallback silencioso que possa gerar outra cobrança (a exclusão mútua também é garantida no banco)
  const { checkoutProSetup } = await import("./checkout-sessions.service");
  if (checkoutProSetup().enabled) throw new PaymentUnavailableError();

  const gateway = getGateway();
  if (!gateway.isConfigured()) throw new PaymentUnavailableError();

  const snap = order.customerSnapshot as { name?: string; email?: string; document?: string | null; phone?: string | null };
  let recusadas: GuestHoldOver[] = [];   // R-230: o rastro da recusa é gravado depois da transação, sem pedir outra conexão com ela aberta
  const claimed = await db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT status::text AS status FROM orders WHERE id = ${order.id}::uuid FOR UPDATE`;
    // LGPD, PR-L2 (A-M2 da revisão do #99): sob a trava do pedido — titular removido nunca recebe cobrança nova
    await assertOrderPayable(order.id, tx);
    const existing = await tx.payment.findFirst({ where: { orderId: order.id, ...LIVE_ATTEMPT }, orderBy: { createdAt: "desc" } });
    if (existing) return { existing, payment: null };
    if (locked.status !== "awaiting_payment") throw new ConflictError("Este pedido não está aguardando pagamento.", "status");
    if ((await tx.payment.count({ where: { orderId: order.id } })) >= paymentsConfig.creationReconcile.maxAttemptsPerOrder) throw new TooManyPaymentAttemptsError();
    // estoque revalidado ANTES de cobrar: a reserva pode ter expirado desde o checkout (ou desde a tentativa recusada)
    const stock = await allocateOrderStock(tx, order.id, "reserve");
    if (stock.shortfall.length) throw new StockUnavailableForPaymentError();
    // R-180: a mesma regra da abertura do Checkout Pro — reserva vencida realocada de pedido sem conta respeita o teto do checkout
    const overHold = await guestReacquireExceeded(tx, order.id, stock.reacquired);
    if (overHold.length) { recusadas = overHold; throw new StockUnavailableForPaymentError(); }
    if (stock.reacquired.length) await audit({ actorType: "system", action: "order.stock.reacquired_for_payment", entityType: "order", entityId: order.id, after: { items: stock.reacquired } }, tx);
    const id = randomUUID();
    const payment = await tx.payment.create({ data: { id, orderId: order.id, gateway: gateway.id, method: input.method, status: "pending", amountCents: order.totalCents,
      installments: input.installments, creationStatus: "requesting", attemptKey: `pay-${id}`, externalReference: `INF-${order.number}-${id}` } });
    await audit({ actorType: "customer", action: "payment.create.requested", entityType: "payment", entityId: id,
      after: { orderId: order.id, method: input.method, amountCents: order.totalCents, gateway: gateway.id, externalReference: payment.externalReference } }, tx);
    return { existing: null, payment };
  }).finally(async () => { if (recusadas.length) await auditGuestHoldRefusal(recusadas, "payment_start"); });
  if (claimed.existing) {
    const e = claimed.existing;
    // mesma tentativa lógica: NUNCA outra cobrança; com resultado desconhecido, aproveita para consultar o gateway
    if (e.creationStatus === "unknown") await reconcilePaymentCreation(e.id, { trigger: "customer" }).catch(() => undefined);
    return outcome(await db.payment.findUniqueOrThrow({ where: { id: e.id } }), true);
  }
  const payment = claimed.payment!;

  let res: PaymentResult | null = null; let error: unknown = null;
  try {
    res = await gateway.createPayment({
      orderId: order.id, orderNumber: String(order.number), amountCents: order.totalCents, method: input.method, installments: input.installments,
      cardToken: input.cardToken, paymentMethodId: input.paymentMethodId, issuerId: input.issuerId,
      payer: { name: snap.name ?? "Cliente", email: snap.email ?? "", document: snap.document ?? null, phone: snap.phone ?? null },
      description: `Pedido ${order.number}`, idempotencyKey: payment.attemptKey!, externalReference: payment.externalReference!,
    });
  } catch (e) { error = e; }

  if (res) await attachProviderPayment(payment.id, { ...res, externalReference: payment.externalReference }, "create");
  else {
    const definitive = error instanceof GatewayCallError && error.outcome === "not_executed";
    const code = error instanceof GatewayCallError ? error.code : "unexpected_error";
    const moved = await db.payment.updateMany({ where: { id: payment.id, creationStatus: "requesting" },
      data: definitive ? { creationStatus: "failed", failureCode: code } : { creationStatus: "unknown", failureCode: code, nextReconcileAt: nextCreationReconcileAt(new Date(), 0) } });
    if (moved.count) await audit({ actorType: "system", action: definitive ? "payment.create.failed" : "payment.create.unknown", entityType: "payment", entityId: payment.id,
      after: { orderId: order.id, method: input.method, amountCents: order.totalCents, code, externalReference: payment.externalReference } });
    if (definitive && moved.count) throw new PaymentUnavailableError();
  }
  return outcome(await db.payment.findUniqueOrThrow({ where: { id: payment.id } }), false);
}

/**
 * Anexa a cobrança do GATEWAY à tentativa local (R-37) — resposta da criação, webhook que chegou antes dela ou conciliação.
 * Idempotente e sob lock da tentativa: o mesmo id do gateway só completa dados; id DIFERENTE ou valor divergente nunca são
 * aceitos (auditados, tentativa segue desconhecida). Depois aplica a situação pelo fluxo de sempre (`applyPaymentStatus`).
 */
export async function attachProviderPayment(paymentId: string, remote: Omit<PaymentStatusResult, "externalId"> & { externalId: string }, source: "create" | "webhook" | "reconcile", externalEventId?: string | null) {
  const head = await db.payment.findUnique({ where: { id: paymentId }, select: { orderId: true } });
  if (!head) throw new NotFoundError("Pagamento");
  const r = await db.$transaction(async (tx) => {
    // R-38 (3ª revisão, hipótese A CONFIRMADA): ORDEM DE LOCK pedido → pagamento, igual a `applyPaymentStatus`. Antes só o
    // pagamento era travado; a exceção inserida aqui precisa do pedido (FK) e a aprovação concorrente segurava o pedido
    // esperando o pagamento ⇒ deadlock (40P01), reproduzido em r38-review3.test.ts.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${head.orderId}::uuid FOR UPDATE`;
    const [p] = await tx.$queryRaw<{ external_id: string | null; creation_status: string; amount_cents: number; order_id: string; pix_qr_code: string | null }[]>`
      SELECT external_id, creation_status, amount_cents, order_id, pix_qr_code FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
    if (!p) throw new NotFoundError("Pagamento");
    await webhookBarrier?.("attach_locked");
    if (p.external_id && p.external_id !== remote.externalId) {
      await audit({ actorType: "system", action: "payment.attach.conflict", entityType: "payment", entityId: paymentId, after: { source, known: p.external_id, received: remote.externalId } }, tx);
      // uma SEGUNDA cobrança no gateway com a referência desta tentativa: dinheiro possivelmente sem dono → visível no painel
      await openPaymentException(tx, { orderId: p.order_id, paymentId, kind: "unmatched_provider_payment", detail: { externalId: remote.externalId, amountCents: remote.amountCents ?? null, status: remote.status, reason: "attempt_has_other_charge" } });
      return { ok: false as const, reason: "other_charge" as const };
    }
    if (remote.amountCents != null && remote.amountCents !== p.amount_cents) {
      await tx.payment.update({ where: { id: paymentId }, data: { creationStatus: p.creation_status === "created" ? "created" : "unknown", lastReconcileCode: "amount_mismatch" } });
      await audit({ actorType: "system", action: "payment.attach.amount_mismatch", entityType: "payment", entityId: paymentId, after: { source, expected: p.amount_cents, received: remote.amountCents } }, tx);
      return { ok: false as const, reason: "amount_mismatch" as const };
    }
    const keep = <T,>(v: T | null | undefined) => (v === undefined || v === null ? undefined : v);
    await tx.payment.update({ where: { id: paymentId }, data: {
      externalId: remote.externalId, creationStatus: "created", failureCode: null, nextReconcileAt: null,
      pixQrCode: keep(remote.pixQrCode), pixQrBase64: keep(remote.pixQrBase64), pixExpiresAt: keep(remote.pixExpiresAt), boletoUrl: keep(remote.boletoUrl),
      boletoBarcode: keep(remote.boletoBarcode), cardBrand: keep(remote.cardBrand), cardLast4: keep(remote.cardLast4) } });
    if (p.creation_status !== "created" || !p.external_id)
      await audit({ actorType: source === "create" ? "customer" : "system", action: "payment.created", entityType: "payment", entityId: paymentId,
        after: { orderId: p.order_id, externalId: remote.externalId, source, previous: p.creation_status } }, tx);
    return { ok: true as const, reason: null };
  }).catch(async (e) => {
    // violação de unicidade: o mesmo id do gateway já está em OUTRA linha, ou o pedido já tem OUTRA tentativa viva
    // (`payments_one_live_attempt_uq` — cobrança tardia de uma tentativa encerrada). Nada é sobrescrito.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      await audit({ actorType: "system", action: "payment.attach.conflict", entityType: "payment", entityId: paymentId, after: { source, received: remote.externalId, reason: "unique" } });
      const linked = await db.payment.findFirst({ where: { externalId: remote.externalId }, select: { id: true } });
      if (!linked) {
        const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { orderId: true } });
        await db.$transaction((tx) => openPaymentException(tx, { orderId: p.orderId, paymentId, kind: "unmatched_provider_payment",
          detail: { externalId: remote.externalId, amountCents: remote.amountCents ?? null, status: remote.status, reason: "other_live_attempt" } }));
      }
      return { ok: false as const, reason: "other_charge" as const };
    }
    throw e;
  });
  // R-38 (6ª revisão): webhook/conciliação chegam aqui com a resposta de uma CONSULTA real ao gateway; a resposta da criação não
  // traz valor confirmado (nunca é prova de estorno)
  if (r.ok) await applyPaymentStatus(paymentId, remote.status, { source: source === "create" ? "create" : source === "webhook" ? "webhook" : "poll", externalEventId, feeCents: remote.feeCents, netCents: remote.netCents, raw: remote.raw,
    ...(source === "create" ? {} : { confirmation: { externalId: remote.externalId, status: remote.status, amountCents: remote.amountCents, via: source === "webhook" ? "webhook_query" as const : "creation_reconcile" as const } }) });
  return r;
}

/** Tipos de notificação de merchant order (webhooks "merchant_order"/painel "topic_merchant_order_wh"). */
const MERCHANT_ORDER_TYPES = ["merchant_order", "topic_merchant_order_wh"];
/** Há Checkout Pro a observar (ambiente esperado configurado). Independe da flag: sessões existentes continuam seguidas. */
function checkoutProObservable() { return !!env.MP_EXPECTED_ENVIRONMENT || checkoutProTestHook; }
let checkoutProTestHook = false;
/** Testes: marca o Checkout Pro como observável sem configurar o ambiente. */
export function setCheckoutProObservableForTests(v: boolean) {
  if (v && isProductionRuntime()) throw new Error("setCheckoutProObservableForTests é só para testes");
  checkoutProTestHook = v;
}

/** Webhook de cobrança do Checkout Pro: consulta por id e registra pela validação da sessão (`checkout-charges.service`). */
async function viaCheckoutPro(resourceId: string, key: { provider_externalId: { provider: string; externalId: string } }, duplicated: boolean, paymentId: string | null): Promise<WebhookOutcome>;
async function viaCheckoutPro(resourceId: string, key: { provider_externalId: { provider: string; externalId: string } }, duplicated: boolean, paymentId: string | null, onlyIfCheckoutPro: true): Promise<WebhookOutcome | null>;
async function viaCheckoutPro(resourceId: string, key: { provider_externalId: { provider: string; externalId: string } }, duplicated: boolean, paymentId: string | null, onlyIfCheckoutPro = false): Promise<WebhookOutcome | null> {
  const { observeChargeById } = await import("./checkout-charges.service");
  const r = await observeChargeById(resourceId, "webhook");
  // R-92 (a): cobrança que a loja CONHECE (ligada ou observada) com o gateway do Checkout Pro indisponível (token ausente ou
  // trocado, contrato não provado) — não consome a notificação: erro → sem processedAt, o Mercado Pago reenvia
  if (!r.handled && r.reason === "not_configured" && (paymentId || (await db.checkoutChargeObservation.findUnique({ where: { externalId: resourceId }, select: { id: true } }))))
    throw new Error("checkout_pro_gateway_unavailable");
  if (onlyIfCheckoutPro && !r.handled && (r.reason === "not_checkout_pro" || r.reason === "not_configured")) return null;
  await db.webhookInbox.update({ where: key, data: { processedAt: new Date(), error: r.handled ? null : r.reason } });
  if (r.handled) {
    const pid = ("paymentId" in r ? r.paymentId : null) ?? paymentId;
    return { accepted: true, duplicated, processed: true, httpStatus: 200, ...(pid ? { paymentId: pid } : {}) };
  }
  return { accepted: true, duplicated, processed: false, reason: r.reason, httpStatus: 200 };
}

/** A-8: recurso que a loja já conhece — cobrança local ou observação do Checkout Pro (por id da cobrança ou da merchant order). */
async function knownResource(id: string) {
  if (await db.payment.findFirst({ where: { externalId: id }, select: { id: true } })) return true;
  return !!(await db.checkoutChargeObservation.findFirst({ where: { OR: [{ externalId: id }, { merchantOrderId: id }] }, select: { id: true } }));
}
/** Marca (prefixo do `error` da inbox) de consulta que o gateway respondeu 404 — a ÚNICA coisa que o limite conta (A-8). */
const WEBHOOK_NOT_FOUND = "recurso inexistente no gateway (404)";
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
  // Checkout Pro: `merchant_order` ASSINADO vira consulta controlada da merchant order (por id) e descoberta da sessão da
  // preferência. Outros tópicos: recebidos e ignorados, sem consulta e sem gravação. Notificação SEM assinatura válida já foi
  // recusada acima (K3: assinatura de merchant_order/contestação não comprovada — a descoberta periódica cobre)
  const merchantOrder = parsed.type != null && MERCHANT_ORDER_TYPES.includes(parsed.type);
  if (parsed.type != null && parsed.type !== "payment" && !(merchantOrder && checkoutProObservable())) return { accepted: true, duplicated: false, processed: false, reason: "tipo de evento ignorado", httpStatus: 200 };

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
    // A-8: limite de consultas a id que o gateway NÃO conhece. Conta SÓ consultas que deram 404 (marca própria no `error`;
    // consulta bem-sucedida e evento suspenso não contam) e NUNCA se aplica a recurso que a loja já conhece (cobrança local
    // ou observação de cobrança/merchant order do Checkout Pro): pagamento real é processado em TODAS as notificações.
    if (!(await knownResource(check.resourceId))) {
      const nf = paymentsConfig.webhookNotFound;
      const recent404 = await db.webhookInbox.count({ where: { provider, body: { path: ["dataId"], equals: check.resourceId }, error: { startsWith: WEBHOOK_NOT_FOUND },
        receivedAt: { gte: new Date(Date.now() - nf.windowHours * 3_600_000) } } });
      if (recent404 >= nf.maxLookupsPerResource) {
        await db.webhookInbox.update({ where: key, data: { processedAt: new Date(), error: `consulta suspensa — ${nf.maxLookupsPerResource} respostas 404 do gateway para este id em ${nf.windowHours} h` } });
        return { accepted: true, duplicated, processed: false, reason: "pagamento inexistente no gateway", httpStatus: 200 };
      }
    }
    if (merchantOrder) {
      const { observeMerchantOrderById } = await import("./checkout-charges.service");
      const r = await observeMerchantOrderById(check.resourceId);
      // R-92 (b): consulta incompleta (alguma cobrança não consultada) ou gateway indisponível para merchant order conhecida →
      // sem processedAt, erro (o Mercado Pago reenvia; a descoberta periódica também cobre)
      if ((r.handled && !r.complete) || (!r.handled && r.reason === "not_configured" && (await knownResource(check.resourceId))))
        throw new Error("merchant_order_incomplete");
      await db.webhookInbox.update({ where: key, data: { processedAt: new Date(), error: r.handled ? null : r.reason } });
      return { accepted: true, duplicated, processed: r.handled, httpStatus: 200, ...(r.handled ? {} : { reason: r.reason }) };
    }
    // Checkout Pro: cobrança já ligada a uma sessão segue o caminho da sessão (consulta por id + validação + tradução conservadora)
    const local = await db.payment.findUnique({ where: { externalId: check.resourceId }, select: { id: true, checkoutSessionId: true } });
    if (local?.checkoutSessionId) return await viaCheckoutPro(check.resourceId, key, duplicated, local.id);
    // cobrança ainda não registrada com o Checkout Pro configurado: consulta pelo caminho da sessão (referência `INFS-…` ou
    // merchant order da preferência); se não for do Checkout Pro, segue o fluxo da cobrança direta abaixo, sem mudança
    if (!local && checkoutProObservable()) { const r = await viaCheckoutPro(check.resourceId, key, duplicated, null, true); if (r) return r; }
    const remote = await gateway.getPayment(check.resourceId);
    const payment = await db.payment.findFirst({ where: { externalId: remote.externalId } });
    // R-37: o webhook pode chegar ANTES da resposta da criação (ou ela se perdeu): a referência EXCLUSIVA da tentativa liga a
    // cobrança à tentativa local — um pagamento só, nunca um segundo por falta da resposta
    if (!payment && remote.externalReference) {
      // R-38 (2ª revisão): a tentativa é encontrada pela REFERÊNCIA (única), SEM filtrar por ter ou não id do gateway, e a
      // decisão acontece SOB O LOCK da tentativa (`attachProviderPayment`): sem id → liga; mesmo id → só atualiza; OUTRO id →
      // cobrança ADICIONAL ⇒ exceção acionável própria (uma por cobrança; replay = a mesma). Antes eram duas buscas sem lock:
      // se a resposta da criação ligasse a tentativa ENTRE elas, as duas falhavam e o evento era encerrado sem exceção.
      const attempt = await db.payment.findFirst({ where: { externalReference: remote.externalReference }, select: { id: true } });
      if (attempt) {
        await webhookBarrier?.("reference_resolved");
        const a = await attachProviderPayment(attempt.id, remote, "webhook", externalId);
        if (a.ok) await reconcileRefundsForPayment(attempt.id).catch(() => undefined);
        // ligado, ou conflito/valor divergente JÁ registrado na mesma transação do lock (exceção ou tentativa `unknown`)
        await db.webhookInbox.update({ where: key, data: { processedAt: new Date(), error: a.ok ? null : `tentativa: ${a.reason}` } });
        return { accepted: true, duplicated, processed: a.ok, changed: a.ok, paymentId: attempt.id, httpStatus: 200, ...(a.ok ? {} : { reason: a.reason === "other_charge" ? "cobrança adicional" : "conferência pendente" }) };
      }
    }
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
    const applied = await applyPaymentStatus(payment.id, remote.status, { source: "webhook", externalEventId: externalId, feeCents: remote.feeCents, netCents: remote.netCents, raw: remote.raw,
      confirmation: { externalId: remote.externalId, status: remote.status, amountCents: remote.amountCents, via: "webhook_query" } });   // consulta real (o corpo nunca decide)
    // 26C.3: o Mercado Pago avisa o PAGAMENTO quando um estorno acontece — evidência nova para estornos sem resultado final.
    // Só consulta (nunca cria estorno); falha aqui não derruba o webhook (o job concilia depois).
    await reconcileRefundsForPayment(payment.id).catch(() => undefined);
    await db.webhookInbox.update({ where: key, data: { processedAt: new Date(), error: null } });
    return { accepted: true, duplicated, processed: true, changed: applied.changed, paymentId: payment.id, httpStatus: 200 };
  } catch (e) {
    // A-8 (homologação local): o gateway respondeu 404 a um recurso que a LOJA NÃO CONHECE (ex.: simulação do painel). Não é
    // falha nossa: 200 sem efeito, para o gateway não repetir sem fim. O evento continua SEM processedAt (um reenvio reprocessa)
    // e nada é decidido pela ausência — a descoberta/conciliação periódica segue cobrindo o pagamento. O MESMO evento
    // reentregue que volta a dar 404 é ENCERRADO (processedAt): no máximo 2 consultas por evento.
    // Recurso que a loja JÁ CONHECE (cobrança local ou observação do Checkout Pro): 404 é transitório/inesperado — continua
    // 500, SEM a marca de 404 e sem encerrar, para o gateway reenviar (revisão de a89c0e1: um estorno/disputa notificado
    // durante o 404 era encerrado e o reenvio virava "duplicado"). Na dúvida (falha ao conferir), trata como conhecido.
    // Credencial (401/403), 5xx, timeout e qualquer outro erro continuam 500 (o gateway reenvia).
    if (e instanceof GatewayCallError && e.httpStatus === 404 && !(await knownResource(check.resourceId).catch(() => true))) {
      const again = duplicated && (await db.webhookInbox.findUnique({ where: key, select: { error: true } }))?.error?.startsWith(WEBHOOK_NOT_FOUND);
      await db.webhookInbox.update({ where: key, data: { error: `${WEBHOOK_NOT_FOUND} — sem efeito`, ...(again ? { processedAt: new Date() } : {}) } }).catch(() => undefined);
      return { accepted: true, duplicated, processed: false, reason: "pagamento inexistente no gateway", httpStatus: 200 };
    }
    // fica SEM processedAt → o reenvio do gateway (ou a conciliação) tenta de novo; o erro guardado é genérico
    await db.webhookInbox.update({ where: key, data: { error: "falha ao consultar/aplicar — será tentado de novo" } }).catch(() => undefined);
    throw e;
  }
}

/** Conciliação: consulta o gateway para pagamentos pendentes (webhook que não chegou). Job/uso administrativo. */
export async function pollPendingPayments(olderThanMinutes: number = paymentsConfig.pollingIntervalMinutes) {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000);
  // Checkout Pro: cobranças da sessão são seguidas pela descoberta da sessão (job `checkout-pro`, tradução conservadora)
  const pending = await db.payment.findMany({ where: { status: { in: ["pending", "in_analysis"] }, externalId: { not: null }, checkoutSessionId: null, updatedAt: { lt: cutoff } }, take: 50 });
  let changed = 0;
  // pagamentos já finalizados cujo pedido ficou dessincronizado (queda entre a gravação e o efeito)
  let reconciled = 0;
  // (recusado/expirado NÃO entra: com a R-37 isso encerra só a tentativa — o pedido segue aguardando por decisão)
  const orphans = await db.payment.findMany({ where: { status: { in: ["approved", "refunded", "chargeback"] }, order: { status: "awaiting_payment" } }, select: { id: true, orderId: true, status: true }, take: 50 });
  for (const o of orphans) {
    const r = o.status === "approved" ? await applyPaymentStatus(o.id, "approved", { source: "poll" }).then(async () => (await db.order.findUniqueOrThrow({ where: { id: o.orderId }, select: { status: true } })).status !== "awaiting_payment")
      : (await completePaymentRefundEffects(o.id, "poll")).done;   // R-38: identidade + prova (5ª revisão), nunca só orderId + status
    if (r) reconciled += 1;
  }
  for (const p of pending) {
    const gateway = getGateway(p.gateway);
    if (!gateway.isConfigured()) continue;
    try {
      const remote = await gateway.getPayment(p.externalId!);
      const r = await applyPaymentStatus(p.id, remote.status, { source: "poll", feeCents: remote.feeCents, netCents: remote.netCents, raw: remote.raw,
        confirmation: { externalId: remote.externalId, status: remote.status, amountCents: remote.amountCents, via: "poll_query" } });
      if (r.changed) changed += 1;
    } catch { /* gateway indisponível: tenta na próxima rodada */ }
  }
  // R-37: tentativas de cobrança com resultado desconhecido / em curso há tempo demais (só consulta; lote, claim e backoff)
  const creations = await reconcilePendingCreations();
  return { checked: pending.length, changed, reconciled, creations };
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
  // R-38: o pagamento SOLICITADO segue até o gateway, o ledger e a conclusão (nunca trocado pelo "mais recente" do pedido)
  return requestRefund(user, { orderId: payment.orderId, paymentId: payment.id, ...(amountCents != null ? { amountCents } : {}), reason: "adjustment", idempotencyKey: idempotencyKey ?? `adj-${randomUUID()}` });
}

/** R-91: ponto de pausa determinístico (só testes) — depois das leituras fora da trava, antes da transação do cancelamento. */
let cancelOrderBarrier: (() => Promise<void>) | null = null;
export function setCancelOrderBarrierForTests(fn: typeof cancelOrderBarrier) {
  if (fn && isProductionRuntime()) throw new Error("setCancelOrderBarrierForTests é só para testes");
  cancelOrderBarrier = fn;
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
  // R-37: cobrança com resultado desconhecido pode ter sido criada (e paga) no gateway — cancelar agora seria no escuro
  const unconfirmed = await db.payment.findFirst({ where: { orderId, creationStatus: { in: ["requesting", "unknown"] } } });
  if (unconfirmed) throw new ConflictError("O resultado da cobrança deste pedido ainda não foi confirmado pelo Mercado Pago. Use “Verificar situação” antes de cancelar.", "status");
  // Checkout Pro: sessão com criação ainda desconhecida pode ter link pagável — cancelar agora seria no escuro (como a R-37).
  // Sessão com preferência: pede o fim da vigência e o cancelamento das cobranças pendentes (melhor esforço) e CONSULTA de
  // volta — o status só muda pela consulta; nada declara a sessão encerrada (K2). Pagamento posterior = `paid_on_cancelled_order`.
  const sessions = await db.checkoutSession.findMany({ where: { orderId, state: { in: ["creating", "open", "term_elapsed", "unknown", "env_mismatch"] } }, select: { id: true, state: true } });
  if (sessions.some((x) => x.state === "creating" || x.state === "unknown"))
    throw new ConflictError("O resultado do pagamento pelo Mercado Pago deste pedido ainda não foi confirmado. Use “Verificar no Mercado Pago” antes de cancelar.", "status");
  if (sessions.length) {
    const cp = await import("./checkout-sessions.service");
    const charges = await import("./checkout-charges.service");
    const pendingCharges = await db.payment.findMany({ where: { orderId, checkoutSessionId: { not: null }, status: { in: ["pending", "in_analysis"] } }, select: { externalId: true, checkoutSession: { select: { expectedEnvironment: true } } } });
    for (const x of sessions) await cp.requestSessionExpiration(x.id).catch(() => undefined);
    for (const pc of pendingCharges) await cp.checkoutProGatewayFor(pc.checkoutSession!.expectedEnvironment as "homologation" | "production").cancelCharge(pc.externalId!).catch(() => undefined);
    for (const x of sessions) await charges.discoverSessionCharges(x.id, { trigger: "cancel", hintChargeIds: pendingCharges.map((pc) => pc.externalId!) }).catch(() => undefined);
    await audit({ actorType: "user", actorId: user.id, action: "checkout_session.cancel_followed", entityType: "order", entityId: orderId, after: { sessions: sessions.length, pendingCharges: pendingCharges.length } });
  }
  // cobrança pendente (Pix/boleto gerado): encerra no gateway (melhor esforço) e encerra a tentativa. Se o cliente pagar
  // mesmo assim, a aprovação cai em `paid_on_cancelled_order` (dinheiro preservado e visível) — nunca some.
  const payment = await db.payment.findFirst({ where: { orderId, status: { in: ["pending", "in_analysis"] }, creationStatus: "created", checkoutSessionId: null } });
  if (payment?.externalId) { const gateway = getGateway(payment.gateway); await gateway.cancel(payment.externalId).catch(() => undefined); }
  if (payment) await applyPaymentStatus(payment.id, "cancelled", { source: "manual", raw: { reason } });
  if (cancelOrderBarrier) await cancelOrderBarrier();
  // o PEDIDO é cancelado por decisão explícita, revalidada SOB LOCK (uma aprovação concorrente trava o pedido antes de
  // gravar o pagamento: ou ela vence e o cancelamento é recusado, ou o cancelamento vence e ela vira exceção)
  const moved = await db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT status::text AS status FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (row.status === "cancelled") return false;
    if (!canTransition(row.status, "cancelled") || row.status !== "awaiting_payment") throw new ConflictError("Este pedido não pode ser cancelado agora.", "status");
    // R-91: sob a trava, relê as sessões do Checkout Pro — uma aberta no meio (ou de resultado incerto) teria link pagável
    // num pedido cancelado; a abertura também trava o pedido, então ou ela veio antes (recusa aqui) ou depois (ela recusa)
    const seen = new Set(sessions.map((x) => x.id));
    const nowSessions = await tx.checkoutSession.findMany({ where: { orderId, state: { in: ["creating", "open", "term_elapsed", "unknown", "env_mismatch"] } }, select: { id: true, state: true } });
    if (nowSessions.some((x) => x.state === "creating" || x.state === "unknown" || !seen.has(x.id)))
      throw new ConflictError("O pagamento deste pedido mudou enquanto você cancelava. Recarregue a página.", "status");
    if (await tx.payment.findFirst({ where: { orderId, OR: [{ status: { in: ["approved", "partially_refunded"] } }, { creationStatus: { in: [...UNCONFIRMED_CREATION] } }] }, select: { id: true } }))
      throw new ConflictError("O pagamento deste pedido mudou enquanto você cancelava. Recarregue a página.", "status");
    await tx.order.update({ where: { id: orderId }, data: { status: "cancelled", cancelledAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "order.status.cancelled", entityType: "order", entityId: orderId, before: { status: row.status }, after: { status: "cancelled", reason } }, tx);
    return true;
  });
  if (moved) await cancelOrderStock(orderId, { userId: user.id });
}

/** R-37: cliente pede para verificar a cobrança com resultado não confirmado do PRÓPRIO pedido (só consulta). */
export async function verifyPaymentAsCustomer(access: OrderAccess, orderId: string) {
  if (!z.string().uuid().safeParse(orderId).success || !(await canAccessOrder(orderId, access))) throw new NotFoundError("Pedido");
  const p = await db.payment.findFirst({ where: { orderId, creationStatus: { in: ["requesting", "unknown"] } }, orderBy: { createdAt: "desc" }, select: { id: true } });
  if (!p) return { status: "skipped" as const };
  return reconcilePaymentCreation(p.id, { trigger: "customer" });
}

/** Situação do pagamento para a página pública do pedido (sem dados internos). */
export async function getPublicPaymentState(orderId: string) {
  // R-38: o pagamento que o CLIENTE vê é o que liquidou o pedido; a última tentativa só serve ao pedido ainda aguardando
  // pagamento; legado ambíguo não mostra nenhum (nunca escolhe por data)
  const o = await db.order.findUnique({ where: { id: orderId }, select: { status: true, settledPaymentId: true,
    payments: { select: { ...CUSTOMER_PAYMENT_SELECT, method: true, installments: true, pixQrCode: true, pixQrBase64: true, pixExpiresAt: true, boletoUrl: true, boletoBarcode: true, cardBrand: true, cardLast4: true, creationStatus: true } } } });
  const picked = o ? customerFacingPayment(o) : null;
  if (!picked) return null;
  const { id: _id, createdAt: _c, exceptions: _e, ...p } = picked;
  // R-38 (4ª revisão): instrumento encerrado (estornado/contestado/aprovado/recusado…) nunca sai do servidor para o cliente
  const shown = isPayableInstrument(p) ? p : { ...p, pixQrCode: null, pixQrBase64: null, pixExpiresAt: null, boletoUrl: null, boletoBarcode: null };
  // R-37: só o TIPO de exceção aberta (a loja nunca promete envio de pedido pago sem estoque)
  const open = await db.paymentException.findMany({ where: { orderId, status: "open" }, select: { kind: true } });
  return { ...shown, attention: attentionOf(open) };
}
