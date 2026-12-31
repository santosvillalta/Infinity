/**
 * ESTORNO (Etapa 25) — ledger `payment_refunds`. Estorno = DINHEIRO; não é devolução nem estoque.
 *  - teto calculado NO SERVIDOR sob FOR UPDATE (pedido → pagamento): pago − estornos vivos (processando/concluído/manual);
 *    devolução: também ≤ valor líquido dos itens RECEBIDOS (snapshot do pedido, desconto rateado) + na desistência em 7 dias,
 *    a parte proporcional do frete de ida pago (R-107);
 *  - idempotência: `idempotency_key` única (clique duplo/retry = o mesmo estorno); gateway recebe a chave do estorno;
 *  - trigger `payment_refunds_within_paid` como 2ª barreira;
 *  - sem gateway configurado → `manual_pending` (alguém devolve fora do sistema e confirma) — sucesso nunca é inventado;
 *  - 26C.3 (R-03) + R-38: resultado do gateway CLASSIFICADO. `failed` só com EVIDÊNCIA de que não executou (requisição que
 *    nem saiu, ou o PRÓPRIO estorno — identificado pelo id — recusado/cancelado no gateway). Status HTTP de erro, busca vazia
 *    e prazo NÃO provam nada; timeout/queda/5xx/resposta ilegível → `unknown`: o valor
 *    continua RESERVADO no teto até a conciliação (`reconcileRefund`: só CONSULTA o gateway, nunca cria estorno) provar o
 *    resultado. Não existe "tentar de novo" para `unknown` — o mesmo dinheiro nunca pode ser devolvido duas vezes;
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
import { applyPaymentStatus, completePaymentRefundEffects, getGateway } from "./payments.service";
import { GatewayCallError, type ProviderRefund, type RefundResult } from "./ports/payment-gateway";
import { paymentsConfig } from "@config/payments";
import { checkoutProConfig } from "@config/checkout-pro";
import { returnsConfig } from "@config/returns";
import { knownDeliveryAt, withdrawalWindow } from "@/modules/after-sales/after-sales-model";
import { brand } from "@config/brand-text";

type Tx = Prisma.TransactionClient;

// ============================================================================ A-10 — Checkout Pro: estorno só no painel
export const CHECKOUT_PRO_REFUND_MESSAGE = `Pagamento do Checkout Pro: o estorno é feito só no painel do Mercado Pago. ${brand.The} atualiza ${brand.alone} — nada foi estornado aqui.`;
type RefundChannel = "provider_panel" | "infinity";
let refundChannelOverride: RefundChannel | null = null;
/** Testes: simula a reversão deliberada (`checkoutProConfig.refundChannel = "infinity"`) sem mudar a configuração. Nunca em produção. */
export function setCheckoutProRefundChannelForTests(c: RefundChannel | null) {
  if (process.env.NODE_ENV === "production") throw new Error("setCheckoutProRefundChannelForTests é só para testes");
  refundChannelOverride = c;
}
let refundPrecheckBarrier: (() => Promise<void>) | null = null;
/** Testes: ponto entre a pré-checagem (sem trava) e a transação que decide — prova a barreira sob trava (A-10). */
export function setRefundPrecheckBarrierForTests(fn: typeof refundPrecheckBarrier) {
  if (fn && process.env.NODE_ENV === "production") throw new Error("setRefundPrecheckBarrierForTests é só para testes");
  refundPrecheckBarrier = fn;
}
export const checkoutProRefundChannel = (): RefundChannel => refundChannelOverride ?? checkoutProConfig.refundChannel;
/** Canal de estorno de UM pagamento: cobrança de sessão do Checkout Pro segue a decisão A-10; as demais, a Infinity. */
export function refundChannelFor(p: { checkoutSessionId: string | null }): RefundChannel {
  return p.checkoutSessionId ? checkoutProRefundChannel() : "infinity";
}
/** Estados que CONTAM no teto (dinheiro devolvido ou possivelmente devolvido). `unknown` conta: dúvida = valor reservado. */
export const ACTIVE_REFUND_STATUSES = ["processing", "succeeded", "manual_pending", "unknown"] as const;
/** Sem resultado final no gateway: entram na conciliação. */
export const UNRESOLVED_REFUND_STATUSES = ["processing", "unknown"] as const;
export const REFUND_REASONS = ["cancellation", "return", "adjustment"] as const;
/** Situação de um estorno EXTERNO que prova não execução. Qualquer outra (inclusive ausente/desconhecida) é exposição. */
/** Revisões que bloqueiam estorno novo no pagamento até resolução comprovada (valor possivelmente devolvido e NÃO reservado). */
export const BLOCKING_REVIEW = ["legacy_ambiguous_failed_overcommitted", "provider_amount_divergence"] as const;

/**
 * R-38 (3ª revisão) — grava o que o GATEWAY listou para o pagamento como evidência persistente POR IDENTIDADE (upsert por id;
 * mudança de situação/valor vai para `previous`). Se um id COMPROVADO do ledger aparece com valor diferente do solicitado, o
 * valor informado fica em `provider_amount_cents` (o solicitado não é reescrito) e a linha entra em revisão — a exposição usa
 * o maior e nenhum estorno novo sai no pagamento até a resolução. Nada é associado por valor/data. Chamar dentro da transação
 * que vai decidir (pagamento já travado).
 */
export async function recordProviderRefunds(tx: Tx, paymentId: string, list: ProviderRefund[], source: string) {
  for (const x of list) {
    await tx.$executeRaw`INSERT INTO provider_refund_observations (payment_id, provider_refund_id, amount_cents, status, source)
      VALUES (${paymentId}::uuid, ${x.providerRefundId}, ${x.amountCents}, ${x.status}, ${source})
      ON CONFLICT (payment_id, provider_refund_id) DO UPDATE SET
        previous = CASE WHEN provider_refund_observations.status IS DISTINCT FROM EXCLUDED.status OR provider_refund_observations.amount_cents IS DISTINCT FROM EXCLUDED.amount_cents
          THEN provider_refund_observations.previous || jsonb_build_array(jsonb_build_object('status', provider_refund_observations.status, 'amountCents', provider_refund_observations.amount_cents, 'until', now()))
          ELSE provider_refund_observations.previous END,
        status = EXCLUDED.status, amount_cents = EXCLUDED.amount_cents, source = EXCLUDED.source, last_seen_at = now()`;
    const rows = await tx.$queryRaw<{ id: string; order_id: string; amount_cents: number; provider_amount_cents: number | null }[]>`
      SELECT id, order_id, amount_cents, provider_amount_cents FROM payment_refunds WHERE payment_id = ${paymentId}::uuid AND provider_refund_id = ${x.providerRefundId}`;
    for (const r of rows) {
      if (x.amountCents === r.amount_cents || x.amountCents === r.provider_amount_cents) continue;
      await tx.paymentRefund.update({ where: { id: r.id }, data: { providerAmountCents: x.amountCents, reviewReason: "provider_amount_divergence", updatedAt: new Date() } });
      await audit({ actorType: "system", action: "refund.provider_amount_divergence", entityType: "order", entityId: r.order_id,
        before: { providerAmountCents: r.provider_amount_cents }, after: { refundId: r.id, requestedCents: r.amount_cents, providerAmountCents: x.amountCents, providerRefundId: x.providerRefundId, source } }, tx);
    }
  }
}
/** Exposição (teto/barreira) e saída confirmada (estado do pagamento) — as MESMAS funções do banco para todos. */
export async function paymentExposure(tx: Tx | typeof db, paymentId: string) {
  const [r] = await tx.$queryRaw<{ exposure: number; out: number }[]>`SELECT payment_refund_exposure(${paymentId}::uuid) AS exposure, payment_refunded_out(${paymentId}::uuid) AS out`;
  return { exposure: Number(r.exposure), out: Number(r.out) };
}

/**
 * Vínculo estorno ↔ solicitação de pós-venda (R-38, 2ª revisão): mesma ORDEM, tipo coerente com a finalidade e, para
 * cancelamento, solicitação APROVADA. Trava a solicitação (ordem de lock: pedido → solicitação → pagamento).
 */
async function assertAfterSalesLink(tx: Tx, orderId: string, requestId: string, reason: (typeof REFUND_REASONS)[number], returnCaseId?: string) {
  const [rq] = await tx.$queryRaw<{ order_id: string; type: string; status: string }[]>`SELECT order_id, type, status FROM after_sales_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
  if (!rq || rq.order_id !== orderId) throw new NotFoundError("Solicitação");
  if (reason === "cancellation" && (rq.type !== "cancel" || rq.status !== "approved"))
    throw new ConflictError("O estorno de cancelamento precisa de uma solicitação de cancelamento APROVADA deste pedido.", "afterSalesRequestId");
  if (reason === "return") {
    if (rq.type !== "return") throw new ConflictError("O estorno de devolução precisa da solicitação de devolução deste pedido.", "afterSalesRequestId");
    const rc = returnCaseId ? await tx.returnCase.findUnique({ where: { id: returnCaseId }, select: { afterSalesRequestId: true } }) : null;
    if (!rc || rc.afterSalesRequestId !== requestId) throw new ConflictError("A devolução informada não pertence a esta solicitação.", "returnCaseId");
  }
}

type LockedPayment = { id: string; status: string; amount_cents: number; gateway: string; external_id: string | null; checkout_session_id: string | null };
/**
 * Cobrança adicional do R-37 (`order_already_paid`) ou pagamento em pedido cancelado: nunca é alvo IMPLÍCITO do estorno do
 * pedido (só por identidade explícita — `refundPayment(paymentId)`).
 */
const NOT_ORDER_FINANCING = Prisma.sql`EXISTS (SELECT 1 FROM payment_exceptions e WHERE e.payment_id = payments.id
  AND ((e.kind = 'unmatched_provider_payment' AND e.detail->>'reason' = 'order_already_paid') OR e.kind = 'paid_on_cancelled_order'))`;
/**
 * ALVO do estorno — R-38: por IDENTIDADE, nunca "o pagamento aprovado mais recente":
 *   1. pagamento pedido explicitamente (`refundPayment(paymentId)`), que precisa ser deste pedido;
 *   2. senão, o pagamento que LIQUIDOU o pedido (`orders.settled_payment_id`);
 *   3. legado sem identidade gravada: só se houver UM candidato aprovado (fora adicionais/pedido cancelado); vários = recusa
 *      (o operador escolhe o pagamento) — data de criação nunca decide.
 * Devolve o id (o chamador trava e revalida). Lança quando não há alvo inequívoco.
 */
async function refundTargetId(tx: Tx | typeof db, orderId: string, paymentId?: string): Promise<string | null> {
  if (paymentId) {
    const [p] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM payments WHERE id = ${paymentId}::uuid AND order_id = ${orderId}::uuid`;
    if (!p) throw new NotFoundError("Pagamento");
    return p.id;
  }
  const [o] = await tx.$queryRaw<{ settled_payment_id: string | null }[]>`SELECT settled_payment_id FROM orders WHERE id = ${orderId}::uuid`;
  if (!o) throw new NotFoundError("Pedido");
  if (o.settled_payment_id) return o.settled_payment_id;
  const c = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM payments WHERE order_id = ${orderId}::uuid
    AND status IN ('approved','partially_refunded') AND NOT ${NOT_ORDER_FINANCING}`;
  if (c.length > 1) throw new ConflictError("Este pedido tem mais de um pagamento aprovado e nenhum registrado como o que o liquidou. Estorne pelo pagamento específico.", "payment");
  return c[0]?.id ?? null;
}
/** Pagamento que o estorno de um PEDIDO atinge (o que o liquidou) — para telas/ações por pedido. */
export async function orderRefundTargetId(orderId: string) { return refundTargetId(db, orderId); }
/** Trava pedido → o pagamento ALVO (ORDEM DE LOCK) e revalida que ainda é reembolsável. */
async function lockOrderPayment(tx: Tx, orderId: string, paymentId?: string): Promise<LockedPayment | null> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  const id = await refundTargetId(tx, orderId, paymentId);
  if (!id) return null;
  const [p] = await tx.$queryRaw<LockedPayment[]>`SELECT id, status::text AS status, amount_cents, gateway, external_id, checkout_session_id FROM payments
    WHERE id = ${id}::uuid AND status IN ('approved','partially_refunded') FOR UPDATE`;
  return p ?? null;
}

async function sums(tx: Tx | typeof db, where: Prisma.PaymentRefundWhereInput) {
  const rows = await tx.paymentRefund.groupBy({ by: ["status"], where, _sum: { amountCents: true } });
  const by = (s: string) => rows.find((r) => r.status === s)?._sum.amountCents ?? 0;
  return { succeeded: by("succeeded"), processing: by("processing"), manual: by("manual_pending"), unknown: by("unknown"),
    active: by("succeeded") + by("processing") + by("manual_pending") + by("unknown") };
}

/**
 * Teto de estorno de uma DEVOLUÇÃO: valor líquido pago pelos itens RECEBIDOS (quantidade recebida × preço do snapshot,
 * com o desconto do pedido rateado pelo valor do item). Na desistência em 7 dias, + a parte proporcional do frete de ida (R-107).
 */
export async function returnRefundCeiling(returnCaseId: string, tx: Tx | typeof db = db) {
  const rc = await tx.returnCase.findUnique({ where: { id: returnCaseId }, select: { status: true, orderId: true,
    order: { select: { subtotalCents: true, discountCents: true, shippingCents: true, deliveredAt: true, items: { select: { totalCents: true } }, shipments: { select: { deliveredAt: true } } } },
    request: { select: { type: true, reason: true, createdAt: true } },
    items: { select: { quantityReceived: true, orderItem: { select: { quantity: true, totalCents: true } } } } } });
  if (!rc) throw new NotFoundError("Devolução");
  const o = rc.order;
  const net = (totalCents: number) => Math.max(0, totalCents - (o.subtotalCents > 0 ? Math.floor((o.discountCents * totalCents) / o.subtotalCents) : 0));
  let cents = 0;
  for (const it of rc.items) {
    const received = it.quantityReceived ?? 0;
    if (!received || !it.orderItem.quantity) continue;
    cents += Math.floor((net(it.orderItem.totalCents) * Math.min(received, it.orderItem.quantity)) / it.orderItem.quantity);
  }
  // R-107: na desistência (CDC art. 49 — a MESMA regra do selo do painel) o frete de ida pago também volta, na proporção do
  // valor líquido RECEBIDO sobre o do pedido inteiro (tudo voltou → o frete todo). Troca ou fora do prazo: só os itens.
  //  - prazo contado da 1ª entrega conhecida (`knownDeliveryAt`, fonte única); SEM data de entrega registrada o frete NÃO entra
  //    (falha fechada — a equipe lança como ajuste, se for o caso);
  //  - o frete que entra é o pago MENOS os ajustes já estornados (ou possivelmente estornados) no pedido: ajuste lançado antes
  //    (o frete devolvido à parte) não sai de novo pela devolução. Qualquer ajuste conta — na dúvida, o teto fica menor.
  const orderNet = o.items.reduce((s, i) => s + net(i.totalCents), 0);
  const delivered = knownDeliveryAt(o.deliveredAt, o.shipments);
  if (returnsConfig.refundIncludesShipping === "withdrawal" && o.shippingCents > 0 && orderNet > 0 && delivered
    && withdrawalWindow(rc.request.type, rc.request.createdAt, delivered, rc.request.reason)) {
    const adjusted = (await sums(tx, { orderId: rc.orderId, reason: "adjustment" })).active;
    const pool = Math.max(0, o.shippingCents - adjusted);
    cents += Math.floor((pool * Math.min(cents, orderNet)) / orderNet);
  }
  return { cents, status: rc.status };
}

/** Resumo para as telas (painel e cliente). */
export async function refundSummary(orderId: string) {
  // R-38: o pagamento que liquidou o pedido; legado sem identidade só com um candidato (nunca o "mais recente")
  const o = await db.order.findUnique({ where: { id: orderId }, select: { settledPaymentId: true } });
  const sel = { id: true, amountCents: true, gateway: true, status: true, checkoutSessionId: true } as const;
  let p = o?.settledPaymentId ? await db.payment.findUnique({ where: { id: o.settledPaymentId }, select: sel }) : null;
  if (!p && o && !o.settledPaymentId) {
    const c = await db.payment.findMany({ where: { orderId, status: { in: ["approved", "partially_refunded", "refunded"] },
      NOT: { exceptions: { some: { OR: [{ kind: "unmatched_provider_payment", detail: { path: ["reason"], equals: "order_already_paid" } }, { kind: "paid_on_cancelled_order" }] } } } }, select: sel, take: 2 });
    p = c.length === 1 ? c[0] : null;
  }
  if (!p || !["approved", "partially_refunded", "refunded"].includes(p.status)) return null;
  const s = await sums(db, { paymentId: p.id });
  const ev = await paymentExposure(db, p.id);                // R-38: mesma exposição do teto (ledger + evidência externa)
  return { paymentId: p.id, paidCents: p.amountCents, ...s, externalCents: Math.max(0, ev.exposure - s.active), availableCents: Math.max(0, p.amountCents - ev.exposure), gateway: p.gateway, paymentStatus: p.status,
    refundChannel: refundChannelFor(p) };
}

export const refundRequestSchema = z.object({
  orderId: z.string().uuid(),
  /** R-38: pagamento explícito (estorno por pagamento). Vazio = o pagamento que liquidou o pedido. */
  paymentId: z.string().uuid().optional(),
  /** vazio = o máximo permitido (calculado no servidor) */
  amountCents: z.coerce.number().int().positive().optional(),
  reason: z.enum(REFUND_REASONS),
  afterSalesRequestId: z.string().uuid().optional(),
  returnCaseId: z.string().uuid().optional(),
  /** gerada no servidor ao renderizar o formulário; repetir = o mesmo estorno */
  idempotencyKey: z.string().min(8).max(80),
}).strict();

export type RefundOutcome = { refundId: string; status: "succeeded" | "failed" | "manual_pending" | "processing" | "unknown"; amountCents: number; reused: boolean };

/**
 * Resultado de UMA tentativa de estorno no gateway → estado do ledger (26C.3). Pura (testável sem banco).
 *  - retorno com estorno `approved` e valor igual → `succeeded`;  `in_process` → `processing` (aceito; conciliação conclui);
 *  - estorno `rejected`/`cancelled` ou `GatewayCallError("not_executed")` → `failed` (evidência de que não executou);
 *  - QUALQUER outra coisa (timeout, reset, 5xx, 429, resposta ilegível, situação desconhecida, valor divergente, erro
 *    inesperado) → `unknown`: pode ter executado.
 * Retorno sem `providerStatus` (gateways anteriores à 26C.3): o contrato antigo era "retornou = concluiu" e o valor
 * devolvido não era informado com confiança — por isso a conferência de valor só vale quando há `providerStatus`.
 */
export type AttemptClass = { state: "succeeded" | "processing" | "failed" | "unknown"; code: string | null; providerRefundId: string | null; providerAmountCents?: number | null };
export function classifyRefundAttempt(amountCents: number, result: RefundResult | null, error: unknown): AttemptClass {
  if (error != null || !result) {
    if (error instanceof GatewayCallError) return { state: error.outcome === "not_executed" ? "failed" : "unknown", code: error.code, providerRefundId: null };
    return { state: "unknown", code: "unexpected_error", providerRefundId: null };
  }
  const id = result.providerRefundId ?? null;
  if (result.providerStatus == null) return { state: "succeeded", code: null, providerRefundId: id };
  // R-38 (3ª revisão): o valor que o GATEWAY informou para ESTE id fica guardado separado do solicitado (nunca reescrito)
  const providerAmountCents = id && Number.isInteger(result.refundedCents) && result.refundedCents > 0 ? result.refundedCents : null;
  switch (result.providerStatus) {
    case "approved": return result.refundedCents === amountCents ? { state: "succeeded", code: null, providerRefundId: id, providerAmountCents } : { state: "unknown", code: "amount_mismatch", providerRefundId: id, providerAmountCents };
    case "in_process": return { state: "processing", code: providerAmountCents != null && providerAmountCents !== amountCents ? "amount_mismatch" : "provider_in_process", providerRefundId: id, providerAmountCents };
    case "rejected": return { state: "failed", code: "provider_rejected", providerRefundId: id };
    case "cancelled": return { state: "failed", code: "provider_cancelled", providerRefundId: id };
    default: return { state: "unknown", code: "provider_status_unrecognized", providerRefundId: id, providerAmountCents };
  }
}

/** Próxima verificação automática: base × 2^tentativas, com teto; depois do limite de tentativas o job para (null). */
export function nextReconcileAt(now: Date, attempts: number) {
  const c = paymentsConfig.refundReconcile;
  if (attempts >= c.maxAutoAttempts) return null;
  const minutes = Math.min(c.baseBackoffMinutes * 2 ** attempts, c.maxBackoffMinutes);
  return new Date(now.getTime() + minutes * 60_000);
}

export const REFUND_DISPUTE_BLOCK = "Este pagamento está em disputa no Mercado Pago (mediação ou contestação). Nenhum estorno novo até a disputa ser resolvida — acompanhe no painel do Mercado Pago.";

export async function requestRefund(user: SessionUser, raw: unknown): Promise<RefundOutcome> {
  requirePermission(user, "refunds.execute");
  const i = refundRequestSchema.parse(raw);
  if (i.reason === "return" && !i.returnCaseId) throw new ValidationError("Estorno de devolução precisa da devolução.", "returnCaseId");
  // R-38: estornos que o GATEWAY já registrou para este pagamento e que não têm linha no ledger (feitos no painel do MP, ou
  // de uma tentativa cuja resposta se perdeu) também consomem o teto — sem saber quais são, o teto só pode descontá-los.
  // Consulta FORA da transação (sem segurar lock durante rede); falhou = não dá para provar o teto ⇒ nenhum estorno novo.
  let providerRefunds: ProviderRefund[] | null = null; let target: { id: string; external_id: string } | null = null;
  if (!(await db.paymentRefund.findUnique({ where: { idempotencyKey: i.idempotencyKey }, select: { id: true } }))) {
    const tid = await refundTargetId(db, i.orderId, i.paymentId);
    const fp = tid ? await db.payment.findUnique({ where: { id: tid }, select: { id: true, gateway: true, externalId: true, checkoutSessionId: true } }).then((x) => x && { id: x.id, gateway: x.gateway, external_id: x.externalId, checkoutSessionId: x.checkoutSessionId }) : null;
    // A-10: cobrança do Checkout Pro — recusa ANTES de consultar o gateway (a decisão definitiva é revalidada sob lock abaixo)
    if (fp && refundChannelFor(fp) === "provider_panel") throw new ConflictError(CHECKOUT_PRO_REFUND_MESSAGE, "payment");
    const gw = fp ? getGateway(fp.gateway) : null;
    if (fp && gw?.isConfigured() && fp.external_id) {
      target = { id: fp.id, external_id: fp.external_id };
      try { providerRefunds = await gw.listRefunds(fp.external_id); }
      catch { throw new ConflictError("Não foi possível confirmar no Mercado Pago os estornos já feitos neste pagamento. Nada foi estornado — tente de novo em instantes.", "gateway"); }
      // R-38 (4ª revisão): a consulta vira EVIDÊNCIA numa transação PRÓPRIA, confirmada ANTES da decisão — uma solicitação
      // recusada (teto, divergência, vínculo, pagamento que mudou) nunca desfaz o que o gateway informou. Correlação: a lista
      // é do pagamento CONSULTADO (id + id externo revalidados sob lock); nunca é gravada em outro pagamento.
      // Correlação recusada (o id externo do pagamento mudou entre a consulta e a gravação — só um escritor direto/reparo faz
      // isso; nenhum fluxo HTTP normal troca o id externo de um pagamento aprovado): a lista não é atribuível e a operação
      // inteira é RECUSADA — nada é gravado, reservado ou enviado ao gateway.
      if (!(await recordRequestEvidence(i.orderId, target, providerRefunds)))
        throw new ConflictError("A identificação deste pagamento no Mercado Pago mudou durante a conferência. Nada foi estornado — recarregue a página e confira o pagamento.", "payment");
    }
  }
  await refundPrecheckBarrier?.();
  const prepared = await db.$transaction(async (tx) => {
    // pedido travado ANTES de olhar a chave: o 2º clique simultâneo espera e reencontra o estorno do 1º
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${i.orderId}::uuid FOR UPDATE`;
    const again = await tx.paymentRefund.findUnique({ where: { idempotencyKey: i.idempotencyKey } });
    if (again) {
      if (again.orderId !== i.orderId) throw new ConflictError("Chave de estorno já usada em outro pedido.", "idempotencyKey");
      if (i.paymentId && again.paymentId !== i.paymentId) throw new ConflictError("Chave de estorno já usada em outro pagamento.", "idempotencyKey");
      return { refund: again, reused: true, externalId: null as string | null, gatewayId: "" };
    }
    // R-38 (2ª revisão): a solicitação de pós-venda precisa ser DESTE pedido e servir a ESTA finalidade — validado aqui, sob o
    // lock do pedido, antes de qualquer chamada ao gateway (a interface não é defesa: o servidor recebe ids arbitrários)
    if (i.afterSalesRequestId) await assertAfterSalesLink(tx, i.orderId, i.afterSalesRequestId, i.reason, i.returnCaseId);
    const p = await lockOrderPayment(tx, i.orderId, i.paymentId);
    if (!p) throw new ConflictError("Não há pagamento aprovado para estornar.", "payment");
    // A-10: barreira DEFINITIVA, sob o lock do pagamento — nenhum estorno novo (gateway ou manual) de cobrança do Checkout Pro
    if (refundChannelFor({ checkoutSessionId: p.checkout_session_id }) === "provider_panel") throw new ConflictError(CHECKOUT_PRO_REFUND_MESSAGE, "payment");
    if (target && target.id !== p.id) throw new ConflictError("O pagamento deste pedido mudou durante o estorno. Recarregue a página e tente de novo.", "payment");
    // R-38 (5ª revisão): revalida o id EXTERNO consultado na transação que decide — a reserva e o POST usam este id
    if (target && p.external_id !== target.external_id) throw new ConflictError("A identificação deste pagamento no Mercado Pago mudou durante a conferência. Nada foi estornado — recarregue a página e confira o pagamento.", "payment");
    // R-38: a evidência da consulta JÁ está gravada (transação própria, acima) — inclusive a divergência de valor que ela
    // revelou; teto = pago − exposição (ledger com o maior entre solicitado/informado + estornos observados sem id comprovado
    // no ledger, exceto recusados/cancelados). Só "recusado/cancelado" prova não execução; situação ausente/desconhecida conta.
    // R-38: legado AMBÍGUO que não coube no teto (pode ter sido executado e não está reservado) — nenhum estorno novo neste
    // pagamento, por nenhum caminho (gateway ou manual), até a resolução comprovada. Listagem sem a operação antiga não prova nada.
    // Checkout Pro (revisão do PR #9): disputa registrada NESTE pagamento (identidade: o alvo, nunca "o pedido") — nenhum estorno
    // NOVO, nem reserva nem POST, gateway ou manual: o desfecho da disputa (K4) pode já devolver/reter o dinheiro e um estorno a
    // mais duplicaria a saída. Lido sob o lock do pedido: a gravação da disputa (`registerCharge`) trava o mesmo pedido, então
    // disputa × decisão ficam em série. Replay da mesma chave (acima) e conciliação de estornos existentes seguem.
    const [disputed] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM checkout_charge_observations WHERE payment_id = ${p.id}::uuid AND dispute_open`;
    if (disputed.n > 0) throw new ConflictError(REFUND_DISPUTE_BLOCK, "payment");
    const blocking = await tx.paymentRefund.findMany({ where: { paymentId: p.id, reviewReason: { in: [...BLOCKING_REVIEW] } }, select: { reviewReason: true } });
    if (blocking.some((b) => b.reviewReason === "provider_amount_divergence")) throw new ConflictError("O Mercado Pago informou, para um estorno deste pagamento, um valor diferente do solicitado. Nenhum estorno novo até a revisão.", "payment");
    if (blocking.length) throw new ConflictError("Este pagamento tem um estorno antigo sem prova de que não foi executado e que não cabe mais no saldo. Nenhum estorno novo até a revisão no Mercado Pago ser concluída.", "payment");
    const s = await sums(tx, { paymentId: p.id });
    const ev = await paymentExposure(tx, p.id);
    const unattributedCents = Math.max(0, ev.exposure - s.active);
    let ceiling = p.amount_cents - ev.exposure;
    if (i.reason === "return") {
      const rc = await tx.returnCase.findUnique({ where: { id: i.returnCaseId! }, select: { orderId: true, status: true } });
      if (!rc || rc.orderId !== i.orderId) throw new NotFoundError("Devolução");
      // preferência aprovada: estorno de devolução só depois do RECEBIMENTO (inspeção pode estar em curso)
      if (!["received", "inspecting", "resolved"].includes(rc.status)) throw new ConflictError("Registre o recebimento da devolução antes de estornar.", "returnCaseId");
      const c = await returnRefundCeiling(i.returnCaseId!, tx);
      const already = await sums(tx, { returnCaseId: i.returnCaseId! });
      ceiling = Math.min(ceiling, c.cents - already.active);
    }
    const why = unattributedCents > 0 ? ` O Mercado Pago tem ${(unattributedCents / 100).toFixed(2).replace(".", ",")} em estornos sem vínculo com o sistema (painel ou resposta perdida) — esse valor também conta.` : "";
    if (ceiling <= 0) throw new ConflictError(`Não há valor disponível para estornar.${why}`, "amountCents");
    const amount = i.amountCents ?? ceiling;
    if (amount > ceiling) throw new ValidationError(`Valor acima do máximo permitido (${(ceiling / 100).toFixed(2).replace(".", ",")}).${why}`, "amountCents");
    const gateway = getGateway(p.gateway);
    const mode = gateway.isConfigured() && p.external_id ? "gateway" : "manual";
    if (mode === "gateway" && !providerRefunds) throw new ConflictError("Não foi possível confirmar no Mercado Pago os estornos já feitos neste pagamento. Tente de novo.", "gateway");
    const refund = await tx.paymentRefund.create({ data: { paymentId: p.id, orderId: i.orderId, afterSalesRequestId: i.afterSalesRequestId ?? null, returnCaseId: i.returnCaseId ?? null,
      amountCents: amount, status: mode === "gateway" ? "processing" : "manual_pending", mode, reason: i.reason, idempotencyKey: i.idempotencyKey, requestedBy: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "refund.requested", entityType: "order", entityId: i.orderId,
      before: { paidCents: p.amount_cents, refundedActiveCents: s.active, providerUnattributedCents: unattributedCents, availableCents: p.amount_cents - s.active - unattributedCents },
      after: { refundId: refund.id, amountCents: amount, mode, reason: i.reason, returnCaseId: i.returnCaseId ?? null, afterSalesRequestId: i.afterSalesRequestId ?? null } }, tx);
    return { refund, reused: false, externalId: p.external_id, gatewayId: p.gateway };
  }).catch(async (e) => {
    // 2ª barreira: a mesma chave em pedido já travado por outra rota → devolve o existente, nunca um segundo estorno
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ex = await db.paymentRefund.findUnique({ where: { idempotencyKey: i.idempotencyKey } });
      if (ex && ex.orderId === i.orderId && (!i.paymentId || ex.paymentId === i.paymentId)) return { refund: ex, reused: true, externalId: null as string | null, gatewayId: "" };
    }
    throw e;
  });
  const r = prepared.refund;
  if (prepared.reused) return { refundId: r.id, status: r.status as RefundOutcome["status"], amountCents: r.amountCents, reused: true };
  await recordServerEvent({}, { type: "refund_requested", meta: { reason: i.reason, mode: r.mode } });
  await sendRefundEmail(r.id, "requested").catch(() => undefined);
  if (r.mode === "manual") return { refundId: r.id, status: "manual_pending", amountCents: r.amountCents, reused: false };

  // chamada EXTERNA fora da transação (sem segurar lock); chave = id do estorno → a mesma operação lógica nunca vira dois
  // estornos no gateway. UMA tentativa: sem retry cego — resultado desconhecido fica reservado e vai para a conciliação.
  let result: RefundResult | null = null; let error: unknown = null;
  try { result = await getGateway(prepared.gatewayId).refund(prepared.externalId!, r.amountCents, `refund-${r.id}`); } catch (e) { error = e; }
  const c = classifyRefundAttempt(r.amountCents, result, error);
  const final = await persistAttempt(r.id, c, user, prepared.externalId);
  // efeitos de conclusão só para quem FEZ a transição (se a conciliação chegou antes, ela já os executou)
  if (final.moved && final.status === "succeeded") await afterRefundCompleted(r.id, user);
  return { refundId: r.id, status: final.status, amountCents: r.amountCents, reused: false };
}

/**
 * Evidência da consulta do pedido de estorno (R-38, 4ª revisão), gravada e CONFIRMADA antes da decisão. Sob a ordem de lock
 * (pedido → pagamento) revalida que o pagamento consultado ainda é deste pedido e tem o MESMO id externo consultado — senão a
 * lista não é atribuível e nada é gravado. Depois converge o estado do pagamento pela saída confirmada (mesmo caminho do
 * webhook; sem POST). Falha na convergência não perde nada: a evidência já está gravada e o job a retoma.
 */
async function recordRequestEvidence(orderId: string, target: { id: string; external_id: string }, list: ProviderRefund[]): Promise<boolean> {
  const recorded = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const [p] = await tx.$queryRaw<{ order_id: string; external_id: string | null; status: string }[]>`SELECT order_id, external_id, status::text AS status FROM payments WHERE id = ${target.id}::uuid FOR UPDATE`;
    if (!p || p.order_id !== orderId || p.external_id !== target.external_id) return null;
    await recordProviderRefunds(tx, target.id, list, "refund_request");
    return p.status;
  });
  if (recorded === null) return false;
  if ((recorded === "approved" || recorded === "partially_refunded") && list.some((x) => x.status === "approved"))
    await applyPaymentStatus(target.id, "partially_refunded", { source: "refund", raw: { evidence: "refund_request" } }).catch(() => undefined);
  return true;
}

/**
 * R-230b: o id do estorno só existe na resposta do provedor, e a espera por conexão agora tem fim. Falhou a GRAVAÇÃO: insiste
 * só nela (a mudança é condicional à linha ainda "processing", então repetir não duplica nada). O provedor nunca é chamado de
 * novo. Esgotadas as tentativas, a linha segue "processing", reservada, para conferência (R-38).
 */
const PERSIST_ATTEMPTS = 4, PERSIST_PAUSE_MS = 1_000;
async function persistAttempt(refundId: string, attempt: AttemptClass, user: SessionUser, paymentExternalId: string | null): Promise<{ status: RefundOutcome["status"]; moved: boolean }> {
  for (let n = 1; n < PERSIST_ATTEMPTS; n++) {
    try { return await saveAttempt(refundId, attempt, user, paymentExternalId); }
    catch { await new Promise((resolve) => setTimeout(resolve, PERSIST_PAUSE_MS)); }
  }
  return saveAttempt(refundId, attempt, user, paymentExternalId);
}

/**
 * Grava o resultado da tentativa SÓ se o estorno ainda está `processing` (a conciliação pode ter chegado antes). Se o
 * processo cair antes daqui, o estorno fica `processing` — reservado — e a conciliação resolve depois (crash window).
 * R-38 — colisão do id do gateway (índice único `payment_refunds_provider_refund_uq`): o PostgreSQL ABORTA a transação; nada
 * é tentado dentro dela. Numa transação NOVA a linha vira `unknown` (valor continua reservado), sem o id, com a evidência
 * do conflito auditada; a linha que já tinha o id (confirmação concorrente válida) não é tocada.
 */
async function saveAttempt(refundId: string, attempt: AttemptClass, user: SessionUser, paymentExternalId: string | null): Promise<{ status: RefundOutcome["status"]; moved: boolean }> {
  const now = new Date();
  const c = attempt;
  const r0 = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, select: { amountCents: true } });
  // proveniência durável: o id veio da resposta ao NOSSO POST; valor informado ≠ solicitado ⇒ revisão (bloqueia estorno novo)
  const evidence: Prisma.PaymentRefundUpdateManyMutationInput = c.providerRefundId
    ? { providerRefundIdSource: "post_response", ...(c.providerAmountCents != null ? { providerAmountCents: c.providerAmountCents } : {}),
        ...(c.providerAmountCents != null && c.providerAmountCents !== r0.amountCents ? { reviewReason: "provider_amount_divergence" } : {}) }
    : {};
  const data: Prisma.PaymentRefundUpdateManyMutationInput = { ...evidence, ...(
    c.state === "succeeded" ? { status: "succeeded", providerRefundId: c.providerRefundId, externalId: paymentExternalId, completedAt: now, effectsAppliedAt: null, failureCode: null, nextReconcileAt: null }
    : c.state === "processing" ? { status: "processing", providerRefundId: c.providerRefundId, lastReconcileCode: c.code, nextReconcileAt: nextReconcileAt(now, 0) }
    : c.state === "failed" ? { status: "failed", failureCode: c.code ?? "gateway_rejected", providerRefundId: c.providerRefundId, nextReconcileAt: null }
    : { status: "unknown", failureCode: c.code, providerRefundId: c.providerRefundId, nextReconcileAt: nextReconcileAt(now, 0) }) };
  const write = (d: Prisma.PaymentRefundUpdateManyMutationInput, final: AttemptClass, conflict: string | null) => db.$transaction(async (tx) => {
    const n = (await tx.paymentRefund.updateMany({ where: { id: refundId, status: "processing" }, data: { ...d, updatedAt: now } })).count;
    if (!n) return null;
    const r = await tx.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, select: { orderId: true, paymentId: true, amountCents: true } });
    await audit({ actorType: "user", actorId: user.id, action: `refund.${final.state}`, entityType: "order", entityId: r.orderId,
      before: { status: "processing" }, after: { refundId, paymentId: r.paymentId, amountCents: r.amountCents, status: final.state, code: final.code, providerRefundId: final.providerRefundId,
        ...(conflict ? { conflictingProviderRefundId: conflict, attemptedState: attempt.state } : {}) } }, tx);
    return final.state;
  });
  let moved: AttemptClass["state"] | null;
  try { moved = await write(data, c, null); }
  catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    const conflict = c.providerRefundId;
    const asUnknown: AttemptClass = { state: "unknown", code: "provider_id_conflict", providerRefundId: null };
    moved = await write({ status: "unknown", failureCode: "provider_id_conflict", reviewReason: "provider_id_conflict", lastReconcileCode: "provider_id_conflict",
      nextReconcileAt: nextReconcileAt(now, 0) }, asUnknown, conflict);
  }
  if (moved) return { status: moved, moved: true };
  return { status: (await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, select: { status: true } })).status as RefundOutcome["status"], moved: false };
}

/**
 * EFEITOS de um estorno CONCLUÍDO — R-38: `succeeded` com `effects_applied_at` nulo é uma OBRIGAÇÃO DURÁVEL (gravada na mesma
 * transação que concluiu). Esta função converge, de forma IDEMPOTENTE e sem nenhuma operação financeira nova:
 *   1. status do PAGAMENTO pelo agregado do ledger recalculado SOB LOCK (`applyPaymentStatus` com origem "refund":
 *      monotônico — total nunca regride para parcial);
 *   2. PEDIDO/ESTOQUE pelo pagamento que liquidou o pedido (identidade; mercadoria expedida não volta ao estoque);
 *   3. CANCELAMENTO aprovado concluído quando o estorno total conclui;
 *   4. só então marca a obrigação como cumprida (compare-and-set) — quem marcar primeiro emite `payment.refunded` e, se
 *      `notify`, e-mail/analytics. Uma queda em qualquer fronteira deixa a obrigação pendente; job/webhook/nova chamada
 *      repetem 1–3 (idempotentes) e marcam. Analytics/e-mail são melhor esforço DEPOIS da marca: nunca impedem a convergência.
 */
async function afterRefundCompleted(refundId: string, user: SessionUser | null, notify = true) {
  const r = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, select: { status: true, paymentId: true, orderId: true, afterSalesRequestId: true, reason: true, amountCents: true } });
  if (r.status !== "succeeded") return;
  const applied = await applyPaymentStatus(r.paymentId, "partially_refunded", { source: "refund", raw: { refundId } });
  const fullyRefunded = applied.status === "refunded" || applied.status === "chargeback";
  // cancelamento aprovado deste PEDIDO cujo dinheiro voltou por inteiro → a solicitação é concluída pelo sistema (o vínculo é
  // revalidado: registro antigo que aponta para solicitação de OUTRO pedido nunca a conclui)
  await completeApprovedCancellations(r.orderId, user);
  const claimed = await db.$transaction(async (tx) => {
    const n = (await tx.paymentRefund.updateMany({ where: { id: refundId, status: "succeeded", effectsAppliedAt: null }, data: { effectsAppliedAt: new Date() } })).count;
    // contrato de auditoria existente (Etapa 14): todo estorno CONCLUÍDO gera `payment.refunded` no pagamento — uma vez só
    // (obrigação reaberta por reparo/migration não repete o registro)
    const already = n ? await tx.auditLog.count({ where: { action: "payment.refunded", entityId: r.paymentId, after: { path: ["refundId"], equals: refundId } } }) : 0;
    if (n && !already) await audit({ actorType: user ? "user" : "system", actorId: user?.id ?? null, action: "payment.refunded", entityType: "payment", entityId: r.paymentId,
      after: { refundId, refundedCents: r.amountCents, partial: !fullyRefunded, paymentStatus: applied.status } }, tx);
    return n > 0;
  });
  if (claimed && notify) {
    await recordServerEvent({}, { type: "refund_completed", meta: { reason: r.reason } }).catch(() => undefined);
    await sendRefundEmail(refundId, "completed").catch(() => undefined);
  }
}

/**
 * Conclui as solicitações de CANCELAMENTO aprovadas do pedido cujo dinheiro voltou (R-38, 2ª revisão). Regras:
 *   · só solicitações DESTE pedido com estorno do ledger DESTE pedido vinculado (nunca associação externa inventada);
 *   · nenhum estorno da solicitação ainda sem resultado (processing/unknown/manual_pending) — não encerra cedo demais;
 *   · o pagamento LIQUIDANTE (ou o dos estornos, no legado) está estornado/contestado por inteiro — pelo ledger OU pela
 *     evidência do gateway (ex.: R$ 40 no painel + R$ 60 pelo cancelamento ⇒ webhook "refunded" conclui sem POST novo).
 * Idempotente; chamada na conclusão de estorno, no webhook/polling que estorna o pagamento e no retry do cancelamento.
 */
export async function completeApprovedCancellations(orderId: string, actor: SessionUser | null = null) {
  return db.$transaction(async (tx) => {
    const [o] = await tx.$queryRaw<{ settled_payment_id: string | null }[]>`SELECT settled_payment_id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (!o) return 0;
    const reqs = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM after_sales_requests WHERE order_id = ${orderId}::uuid AND type = 'cancel' AND status = 'approved' ORDER BY id FOR UPDATE`;
    let n = 0;
    for (const q of reqs) {
      const refunds = await tx.paymentRefund.findMany({ where: { afterSalesRequestId: q.id, orderId }, select: { status: true, paymentId: true } });
      if (!refunds.length || refunds.some((x) => (["processing", "unknown", "manual_pending"] as string[]).includes(x.status))) continue;
      const payIds = [...new Set(refunds.filter((x) => x.status === "succeeded").map((x) => x.paymentId))];
      if (!payIds.length || (o.settled_payment_id && !payIds.includes(o.settled_payment_id))) continue;
      const pays = await tx.$queryRaw<{ status: string; proven: boolean }[]>`SELECT status::text AS status, payment_refund_effects_proven(id) AS proven FROM payments
        WHERE id IN (${Prisma.join(payIds.map((x) => Prisma.sql`${x}::uuid`))}) ORDER BY id FOR UPDATE`;
      // R-38 (5ª revisão): estornado SEM prova (agregado antigo com dupla contagem possível) não conclui o cancelamento
      if (!pays.every((p) => (p.status === "refunded" || p.status === "chargeback") && p.proven)) continue;
      await tx.afterSalesRequest.update({ where: { id: q.id }, data: { status: "completed", resolvedAt: new Date(), updatedAt: new Date(), version: { increment: 1 } } });
      await audit({ actorType: actor ? "user" : "system", actorId: actor?.id ?? null, action: "after_sales.status.completed", entityType: "after_sales_request", entityId: q.id,
        before: { status: "approved" }, after: { status: "completed", orderId, cause: "refund_completed" } }, tx);
      n += 1;
    }
    return n;
  });
}

/**
 * Reparo da obrigação durável: estornos `succeeded` com efeitos pendentes (queda entre a conclusão e os efeitos). Só
 * converge estado (pagamento/pedido/estoque/cancelamento) — nunca chama o gateway nem reenvia aviso ao cliente.
 */
export async function completePendingRefundEffects(o: { paymentId?: string; olderThanSeconds?: number; now?: Date; batch?: number } = {}) {
  const now = o.now ?? new Date();
  const before = new Date(now.getTime() - (o.olderThanSeconds ?? paymentsConfig.refundReconcile.effectsGraceSeconds) * 1000);
  const due = await db.paymentRefund.findMany({ where: { status: "succeeded", effectsAppliedAt: null, ...(o.paymentId ? { paymentId: o.paymentId } : { completedAt: { lt: before } }) },
    orderBy: { completedAt: "asc" }, take: o.batch ?? paymentsConfig.refundReconcile.batch, select: { id: true } });
  let repaired = 0; let errors = 0;
  for (const { id } of due) {
    try { await afterRefundCompleted(id, null, false); repaired += 1; } catch { errors += 1; }
  }
  return { repaired, errors };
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

/**
 * A-5: ANÁLISE HUMANA de um estorno `unknown` — só registro na auditoria; NUNCA libera saldo nem muda a linha.
 * Antes (revisão do PR #9) esta ação ENCERRAVA a linha como `failed` após 60 min + consulta sem estorno de mesmo valor +
 * declaração do operador. Nada disso prova que o POST não foi executado: a listagem do gateway pode ainda não mostrar um
 * estorno executado (indexação atrasada) e o painel mostra o mesmo que a listagem. Encerrar liberava o valor para um 2º
 * estorno do mesmo dinheiro (provado em `tests/db/a5-unknown-refund-no-release.test.ts`, evidência em
 * docs/evidence/a5-unknown-no-release/). R-38: sem prova POSITIVA e correlacionada de não execução, a linha continua
 * `unknown`, reservada no teto e conciliável. Não há, hoje, contrato do Mercado Pago que forneça essa prova.
 * O que esta ação faz:
 *   - grava justificativa e referência da conferência externa (`refund.unknown_review_noted`), com o resultado da consulta;
 *   - se o gateway responde, grava os estornos listados como observações (`provider_refund_observations`, origem
 *     `unknown_review`) — estornos do painel vistos aqui passam a contar no teto mesmo que nada mais mude;
 *   - consulta indisponível não impede o registro (fica `consulted: false` na auditoria).
 * Nunca cria, repete ou cancela estorno no gateway; nunca muda status, teto, agenda da conciliação ou efeitos.
 */
const unknownReviewSchema = z.object({
  justification: z.string().trim().min(20, "Descreva a análise em pelo menos 20 caracteres.").max(500),
  externalEvidence: z.string().trim().min(8, "Informe o que foi conferido (ex.: painel do Mercado Pago, data e quem conferiu).").max(300),
});
export async function recordUnknownRefundReview(user: SessionUser, refundId: string, raw: unknown, now = new Date()) {
  requirePermission(user, "refunds.execute");
  if (!z.string().uuid().safeParse(refundId).success) throw new NotFoundError("Estorno");
  const i = unknownReviewSchema.parse(raw);
  const row = await db.paymentRefund.findUnique({ where: { id: refundId }, select: { orderId: true, paymentId: true, status: true, payment: { select: { gateway: true, externalId: true } } } });
  if (!row) throw new NotFoundError("Estorno");
  if (row.status !== "unknown") throw new ConflictError("Só um estorno com resultado desconhecido recebe esta análise.", "status");
  // consulta FORA de transação (sem lock durante rede); falhou = a análise é registrada sem ela
  const gw = getGateway(row.payment.gateway);
  let list: ProviderRefund[] | null = null;
  if (gw.isConfigured() && row.payment.externalId) { try { list = await gw.listRefunds(row.payment.externalId); } catch { list = null; } }

  return db.$transaction(async (tx) => {
    await lockOrderPaymentAny(tx, row.orderId);
    const [cur] = await tx.$queryRaw<{ status: string; amount_cents: number; provider_refund_id: string | null }[]>`
      SELECT status, amount_cents, provider_refund_id FROM payment_refunds WHERE id = ${refundId}::uuid FOR UPDATE`;
    if (cur.status !== "unknown") throw new ConflictError("Só um estorno com resultado desconhecido recebe esta análise.", "status");
    // a lista só vira evidência se for do id externo CONSULTADO (mesma correlação da conciliação)
    const [pc] = await tx.$queryRaw<{ external_id: string | null }[]>`SELECT external_id FROM payments WHERE id = ${row.paymentId}::uuid`;
    const correlated = list != null && pc?.external_id === row.payment.externalId;
    if (correlated) await recordProviderRefunds(tx, row.paymentId, list!, "unknown_review");
    await audit({ actorType: "user", actorId: user.id, action: "refund.unknown_review_noted", entityType: "order", entityId: row.orderId, before: { status: "unknown" },
      after: { refundId, paymentId: row.paymentId, amountCents: cur.amount_cents, status: "unknown", releasedCents: 0, justification: i.justification, externalEvidence: i.externalEvidence,
        consulted: correlated, providerRefunds: correlated ? list!.map((x) => ({ id: x.providerRefundId, amountCents: x.amountCents, status: x.status })) : null, reviewedAt: now.toISOString() } }, tx);
    return { changed: false as const, releasedCents: 0 as const, consulted: correlated };
  });
}

/** Pedido → pagamento (qualquer situação) na ordem de lock — usado quando o estorno já existe. */
async function lockOrderPaymentAny(tx: Tx, orderId: string) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM payments WHERE order_id = ${orderId}::uuid ORDER BY created_at FOR UPDATE`;
}

/**
 * A-10: estornos que o GATEWAY informou para os pagamentos do pedido e que não são linhas do ledger (feitos no painel do Mercado
 * Pago). Vêm da leitura que já existe (job/notificação → `provider_refund_observations`); nada depende de ação humana. "Visto em"
 * = quando a Infinity o leu pela primeira vez (a data do estorno no Mercado Pago não é guardada hoje). O comentário (motivo) é o
 * último evento `provider_refund.note` da auditoria — não altera valores nem o limite.
 */
export async function listObservedProviderRefunds(orderId: string) {
  const rows = await db.$queryRaw<{ id: string; payment_id: string; provider_refund_id: string; amount_cents: number; status: string; first_seen_at: Date; last_seen_at: Date }[]>`
    SELECT o.id, o.payment_id, o.provider_refund_id, o.amount_cents, o.status, o.first_seen_at, o.last_seen_at
      FROM provider_refund_observations o JOIN payments p ON p.id = o.payment_id
     WHERE p.order_id = ${orderId}::uuid
       AND NOT EXISTS (SELECT 1 FROM payment_refunds r WHERE r.payment_id = o.payment_id AND r.provider_refund_id = o.provider_refund_id)
     ORDER BY o.first_seen_at, o.provider_refund_id`;
  const notes = rows.length ? await db.auditLog.findMany({ where: { entityType: "provider_refund_observation", action: "provider_refund.note", entityId: { in: rows.map((r) => r.id) } },
    orderBy: { createdAt: "desc" }, select: { entityId: true, after: true, createdAt: true, actorId: true } }) : [];
  const latest = new Map<string, { note: string | null; at: Date; actorId: string | null }>();
  for (const n of notes) if (n.entityId && !latest.has(n.entityId)) latest.set(n.entityId, { note: ((n.after as { note?: string | null } | null)?.note) ?? null, at: n.createdAt, actorId: n.actorId });
  return rows.map((r) => ({ id: r.id, paymentId: r.payment_id, providerRefundId: r.provider_refund_id, amountCents: r.amount_cents, status: r.status,
    firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at, note: latest.get(r.id)?.note ?? null, noteAt: latest.get(r.id)?.at ?? null }));
}
const observedNoteSchema = z.object({ note: z.string().trim().max(500, "O comentário tem no máximo 500 caracteres.") });
/** A-10: comentário opcional (motivo) de um estorno observado — só auditoria; vazio apaga. Nunca muda valor, status nem o teto. */
export async function setObservedRefundNote(user: SessionUser, observationId: string, raw: unknown) {
  requirePermission(user, "refunds.execute");
  if (!z.string().uuid().safeParse(observationId).success) throw new NotFoundError("Estorno observado");
  const { note } = observedNoteSchema.parse(raw);
  const ob = await db.providerRefundObservation.findUnique({ where: { id: observationId }, select: { id: true, paymentId: true, providerRefundId: true, amountCents: true, payment: { select: { orderId: true } } } });
  if (!ob) throw new NotFoundError("Estorno observado");
  const prev = await db.auditLog.findFirst({ where: { entityType: "provider_refund_observation", entityId: ob.id, action: "provider_refund.note" }, orderBy: { createdAt: "desc" }, select: { after: true } });
  const before = ((prev?.after as { note?: string | null } | null)?.note) ?? null;
  const next = note === "" ? null : note;
  if (before === next) return { changed: false };
  await audit({ actorType: "user", actorId: user.id, action: "provider_refund.note", entityType: "provider_refund_observation", entityId: ob.id, before: { note: before },
    after: { note: next, orderId: ob.payment.orderId, paymentId: ob.paymentId, providerRefundId: ob.providerRefundId, amountCents: ob.amountCents } });
  return { changed: true };
}

/** Estornos do pedido (painel; o cliente recebe só situação + valor pelo DTO próprio). */
export async function listRefunds(orderId: string) {
  return db.paymentRefund.findMany({ where: { orderId }, orderBy: { createdAt: "desc" },
    select: { id: true, amountCents: true, status: true, mode: true, reason: true, returnCaseId: true, afterSalesRequestId: true, failureCode: true, createdAt: true, completedAt: true,
      providerRefundId: true, lastReconciledAt: true, nextReconcileAt: true, lastReconcileCode: true, reconcileAttempts: true, paymentId: true,
      reviewReason: true, legacyStatus: true, effectsAppliedAt: true } });
}

// ============================================================================ CONCILIAÇÃO (26C.3)
/**
 * CONCILIAÇÃO de um estorno sem resultado final (`unknown`, ou `processing` que ficou para trás). Só CONSULTA o gateway
 * (`listRefunds`) — nunca cria, repete ou cancela estorno. Fluxo:
 *   1. claim atômico (cooldown/agenda + backoff): cliques, job e webhook simultâneos → UMA consulta;
 *   2. consulta FORA de transação (sem segurar lock durante rede);
 *   3. decisão SOB LOCK (pedido → pagamento → estorno), revalidando o estado. Um estorno do gateway só é atribuído a UMA
 *      linha do ledger (os já atribuídos são excluídos; índice único como 2ª barreira):
 *        pelo ID do estorno no gateway: `approved` → succeeded · `in_process` → processing · `rejected/cancelled` → failed;
 *        sem id (resposta do POST perdida): NUNCA casa por valor/data nem vira failed por ausência/prazo (R-38) — continua
 *        reservado, `identity_unproven`/`not_found_yet`, em revisão operacional;
 *        consulta falhou → nada muda (continua reservado).
 */
export type ReconcileResult = { status: "succeeded" | "failed" | "processing" | "unknown" | "skipped"; code: string | null; changed: boolean };
type ReconcileTrigger = "manual" | "job" | "webhook";

export async function verifyRefundWithGateway(user: SessionUser, refundId: string): Promise<ReconcileResult> {
  requirePermission(user, "refunds.execute");
  if (!z.string().uuid().safeParse(refundId).success) throw new NotFoundError("Estorno");
  return reconcileRefund(refundId, { trigger: "manual", actor: user });
}

export async function reconcileRefund(refundId: string, o: { trigger: ReconcileTrigger; actor?: SessionUser | null; now?: Date }): Promise<ReconcileResult> {
  const now = o.now ?? new Date();
  const cfg = paymentsConfig.refundReconcile;
  // 1) claim: TODOS os gatilhos respeitam o intervalo mínimo desde a última consulta (lease — manual + job + webhook
  //    simultâneos = uma consulta só); além disso o job só pega o que está agendado (ou processing antigo)
  const cooldown = new Date(now.getTime() - cfg.manualCooldownSeconds * 1000);
  const stale = new Date(now.getTime() - cfg.staleProcessingMinutes * 60_000);
  const claimed = o.trigger === "job"
    ? await db.$queryRaw<{ id: string; reconcile_attempts: number }[]>`UPDATE payment_refunds SET last_reconciled_at = ${now}, reconcile_attempts = reconcile_attempts + 1
        WHERE id = ${refundId}::uuid AND mode = 'gateway' AND status IN ('processing','unknown')
          AND ((next_reconcile_at IS NOT NULL AND next_reconcile_at <= ${now}) OR (status = 'processing' AND next_reconcile_at IS NULL AND created_at < ${stale}))
          AND (last_reconciled_at IS NULL OR last_reconciled_at < ${cooldown})
        RETURNING id, reconcile_attempts`
    : await db.$queryRaw<{ id: string; reconcile_attempts: number }[]>`UPDATE payment_refunds SET last_reconciled_at = ${now}, reconcile_attempts = reconcile_attempts + 1
        WHERE id = ${refundId}::uuid AND mode = 'gateway' AND status IN ('processing','unknown')
          AND (last_reconciled_at IS NULL OR last_reconciled_at < ${cooldown})
        RETURNING id, reconcile_attempts`;
  if (!claimed.length) {
    const cur = await db.paymentRefund.findUnique({ where: { id: refundId }, select: { status: true, lastReconcileCode: true } });
    if (!cur) throw new NotFoundError("Estorno");
    return { status: "skipped", code: (UNRESOLVED_REFUND_STATUSES as readonly string[]).includes(cur.status) ? "cooldown" : "already_final", changed: false };
  }
  const attempts = claimed[0].reconcile_attempts;
  const row = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, select: { orderId: true, paymentId: true, payment: { select: { gateway: true, externalId: true } } } });

  // 2) consulta (sem lock)
  let list: ProviderRefund[] | null = null; let queryCode: string | null = null;
  const gw = getGateway(row.payment.gateway);
  if (!gw.isConfigured() || !row.payment.externalId) queryCode = "gateway_unavailable";
  else {
    try { list = await gw.listRefunds(row.payment.externalId); }
    catch (e) { queryCode = e instanceof GatewayCallError ? `query_${e.code}` : "query_failed"; }
  }

  // 3) decisão sob lock, revalidando
  const decided = await db.$transaction(async (tx) => {
    await lockOrderPaymentAny(tx, row.orderId);
    const [cur] = await tx.$queryRaw<{ status: string; amount_cents: number; provider_refund_id: string | null; created_at: Date; review_reason: string | null }[]>`
      SELECT status, amount_cents, provider_refund_id, created_at, review_reason FROM payment_refunds WHERE id = ${refundId}::uuid FOR UPDATE`;
    if (!(UNRESOLVED_REFUND_STATUSES as readonly string[]).includes(cur.status)) return { status: "skipped" as const, code: "already_final", changed: false, from: cur.status };
    const later = nextReconcileAt(now, attempts);
    const keep = async (code: string) => {
      await tx.paymentRefund.update({ where: { id: refundId }, data: { lastReconcileCode: code, nextReconcileAt: later, updatedAt: now } });
      if (o.trigger === "manual") await audit({ actorType: "user", actorId: o.actor?.id ?? null, action: "refund.reconcile.checked", entityType: "order", entityId: row.orderId,
        after: { refundId, paymentId: row.paymentId, amountCents: cur.amount_cents, status: cur.status, result: "inconclusive", code } }, tx);
      return { status: cur.status as "processing" | "unknown", code, changed: false, from: cur.status };
    };
    if (!list) return keep(queryCode ?? "query_failed");
    // R-38 (5ª revisão): a lista é do id externo CONSULTADO — se mudou (escritor direto/reparo), nada é atribuído nem decidido
    const [pc] = await tx.$queryRaw<{ external_id: string | null }[]>`SELECT external_id FROM payments WHERE id = ${row.paymentId}::uuid`;
    if (pc?.external_id !== row.payment.externalId) return keep("query_correlation_changed");
    await recordProviderRefunds(tx, row.paymentId, list, `reconcile_${o.trigger}`);   // R-38: evidência persistente por id

    // R-38: identidade SÓ pelo id do estorno no gateway (devolvido na resposta ao NOSSO POST). Sem ele, nenhum dado da
    // consulta prova qual estorno é o desta linha — valor/data coincidem com estorno feito no painel, outro de mesmo valor,
    // parcial ou evento atrasado. Antes: casava o mais antigo de mesmo valor (podia atribuir estorno alheio, ou um `rejected`
    // alheio liberava o saldo) e, sem nada na lista por 30 min, virava `failed` (liberava saldo por ausência). Agora a linha
    // continua RESERVADA e em revisão operacional; nunca vira `failed` por ausência/prazo.
    if (!cur.provider_refund_id) {
      const taken = new Set((await tx.paymentRefund.findMany({ where: { paymentId: row.paymentId, providerRefundId: { not: null } }, select: { providerRefundId: true } })).map((x) => x.providerRefundId));
      const unattributed = list.filter((x) => !taken.has(x.providerRefundId));
      return keep(unattributed.length ? "identity_unproven" : "not_found_yet");
    }
    const match = list.find((x) => x.providerRefundId === cur.provider_refund_id);
    // com id do gateway já conhecido o estorno FOI aceito: sumiço da lista nunca prova "não executado"
    if (!match) return keep("not_listed_by_id");
    if (match.amountCents !== cur.amount_cents) return keep("amount_mismatch");
    if (match.status === "approved") return move("succeeded", { providerRefundId: match.providerRefundId, completedAt: now }, "found_approved");
    if (match.status === "in_process") return move("processing", { providerRefundId: match.providerRefundId }, "found_in_process");
    // R-38: linha em revisão (legado/conflito) nunca é liberada automaticamente — a recusa fica registrada, o valor reservado
    if ((match.status === "rejected" || match.status === "cancelled") && cur.review_reason) return keep(`review_required_${match.status}`);
    if (match.status === "rejected" || match.status === "cancelled") return move("failed", { providerRefundId: match.providerRefundId, failureCode: `provider_${match.status}` }, `found_${match.status}`);
    return keep("provider_status_unrecognized");

    async function move(to: "succeeded" | "failed" | "processing", extra: Prisma.PaymentRefundUpdateInput, code: string) {
      await tx.paymentRefund.update({ where: { id: refundId }, data: { ...extra, status: to, lastReconcileCode: code, nextReconcileAt: to === "processing" ? later : null, updatedAt: now } });
      await audit({ actorType: o.actor ? "user" : "system", actorId: o.actor?.id ?? null, action: `refund.reconciled.${to}`, entityType: "order", entityId: row.orderId,
        before: { status: cur.status }, after: { refundId, paymentId: row.paymentId, amountCents: cur.amount_cents, status: to, code, trigger: o.trigger, providerRefundId: (extra.providerRefundId as string | undefined) ?? cur.provider_refund_id } }, tx);
      return { status: to, code, changed: to !== cur.status, from: cur.status };
    }
  });
  if (decided.status === "succeeded" && decided.changed) await afterRefundCompleted(refundId, o.actor ?? null);
  return { status: decided.status, code: decided.code, changed: decided.changed };
}

/** Job `reconcile-refunds`: estornos agendados (`unknown`/`processing` com próxima verificação vencida) + `processing` antigo. */
export async function reconcilePendingRefunds(now = new Date()) {
  const cfg = paymentsConfig.refundReconcile;
  const stale = new Date(now.getTime() - cfg.staleProcessingMinutes * 60_000);
  const due = await db.paymentRefund.findMany({ where: { mode: "gateway", OR: [
      { status: { in: [...UNRESOLVED_REFUND_STATUSES] }, nextReconcileAt: { lte: now } },
      { status: "processing", nextReconcileAt: null, createdAt: { lt: stale } },
    ] }, orderBy: [{ nextReconcileAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }], take: cfg.batch, select: { id: true } });
  const counts = { checked: 0, succeeded: 0, failed: 0, pending: 0, skipped: 0, errors: 0 };
  for (const { id } of due) {
    const r = await reconcileRefund(id, { trigger: "job", now }).catch(() => null);
    if (!r) { counts.errors += 1; continue; }
    counts.checked += r.status === "skipped" ? 0 : 1;
    if (r.status === "succeeded") counts.succeeded += 1; else if (r.status === "failed") counts.failed += 1; else if (r.status === "skipped") counts.skipped += 1; else counts.pending += 1;
  }
  // R-38: obrigação durável — estornos concluídos com efeitos pendentes (queda entre a conclusão e os efeitos)
  const effects = await completePendingRefundEffects({ now });
  // R-38 (4ª revisão): estado do pagamento pela saída confirmada e, depois, a obrigação dos efeitos do pagamento estornado
  const conv = await convergePaymentsFromEvidence(cfg.batch, now).catch(() => ({ converged: 0, errors: 1 }));
  const payEffects = await completePendingPaymentRefundEffects({ now }).catch(() => ({ repaired: 0, discarded: 0, held: 0, errors: 1 }));
  return { ...counts, effectsRepaired: effects.repaired, effectsErrors: effects.errors, converged: conv.converged, convergeErrors: conv.errors,
    paymentEffectsRepaired: payEffects.repaired, paymentEffectsDiscarded: payEffects.discarded, paymentEffectsHeld: payEffects.held, paymentEffectsErrors: payEffects.errors,
    unresolved: await db.paymentRefund.count({ where: { status: { in: [...UNRESOLVED_REFUND_STATUSES] } } }) };
}

/** Webhook do pagamento chegou: nova evidência → verifica os estornos sem resultado final daquele pagamento (best-effort). */
export async function reconcileRefundsForPayment(paymentId: string) {
  const open = await db.paymentRefund.findMany({ where: { paymentId, mode: "gateway", status: { in: [...UNRESOLVED_REFUND_STATUSES] } }, select: { id: true }, take: 10 });
  for (const { id } of open) await reconcileRefund(id, { trigger: "webhook" }).catch(() => undefined);
  // R-38 (3ª revisão): o aviso do gateway é evidência nova — grava os estornos listados (por id) e converge o pagamento. Se uma
  // conciliação deste pagamento acabou de consultar (e gravou a lista na mesma transação da decisão), não repete a consulta.
  const since = new Date(Date.now() - paymentsConfig.refundReconcile.manualCooldownSeconds * 1000);
  const fresh = await db.paymentRefund.count({ where: { paymentId, lastReconciledAt: { gte: since } } });
  if (!fresh) await observeProviderRefunds(paymentId, "webhook").catch(() => undefined);
  await completePendingRefundEffects({ paymentId }).catch(() => undefined);           // R-38: obrigação durável pendente
  await completePendingPaymentRefundEffects({ paymentId }).catch(() => undefined);
  return { checked: open.length };
}

/**
 * Consulta os estornos do pagamento no gateway (só CONSULTA), grava a evidência sob lock (pedido → pagamento) e converge o
 * estado do pagamento — e, pelo fluxo de sempre, pedido/estoque/cancelamento — pela saída CONFIRMADA (ledger + aprovados
 * observados). Nenhum POST. Falha da consulta = nada muda.
 */
export async function observeProviderRefunds(paymentId: string, source: string) {
  const p = await db.payment.findUnique({ where: { id: paymentId }, select: { gateway: true, externalId: true } });
  if (!p?.externalId) return { observed: 0 };
  const gw = getGateway(p.gateway);
  if (!gw.isConfigured()) return { observed: 0 };
  return incorporateProviderRefunds(paymentId, p.externalId, await gw.listRefunds(p.externalId), source);
}

/**
 * CAMINHO COMUM da evidência externa (R-38, 6ª revisão): incorpora a lista de estornos que o gateway devolveu para a cobrança
 * `queriedExternalId` (consulta REAL feita pelo chamador — webhook, verificação de exceção, polling) e converge, sem POST:
 *   1. sob pedido → pagamento, revalida que o pagamento ainda é desta cobrança (id externo) — senão nada é atribuído
 *      (troca de id externo só por escritor direto/reparo);
 *   2. grava cada estorno por IDENTIDADE (`recordProviderRefunds`; nunca por valor/data; nenhum estorno local criado);
 *   3. converge: aprovado/parcial → estado pela saída confirmada; estornado/contestado → efeitos (a lista pode ser a PROVA que
 *      faltava a um pagamento retido sem prova — `payment_refund_effects_proven`).
 */
export async function incorporateProviderRefunds(paymentId: string, queriedExternalId: string, list: ProviderRefund[], source: string) {
  const status = await db.$transaction(async (tx) => {
    const [h] = await tx.$queryRaw<{ order_id: string }[]>`SELECT order_id FROM payments WHERE id = ${paymentId}::uuid`;
    if (!h) return null;
    await lockOrderPaymentAny(tx, h.order_id);
    const [cur] = await tx.$queryRaw<{ external_id: string | null; order_id: string; status: string }[]>`SELECT external_id, order_id, status::text AS status FROM payments WHERE id = ${paymentId}::uuid`;
    if (!cur || cur.external_id !== queriedExternalId || cur.order_id !== h.order_id) return null;
    await recordProviderRefunds(tx, paymentId, list, source);
    return cur.status;
  });
  if (status === null) return { observed: 0, correlation: "rejected" as const };
  if (list.length && (status === "approved" || status === "partially_refunded")) await applyPaymentStatus(paymentId, "partially_refunded", { source: "refund", raw: { evidence: source } });
  else if (status === "refunded" || status === "chargeback") await completePaymentRefundEffects(paymentId, source);
  return { observed: list.length };
}

/**
 * Pagamentos cujo estado ainda NÃO reflete a saída confirmada (R-38, 4ª revisão): aprovado com saída > 0, ou parcial com
 * saída que já cobre o total. Trabalho feito (parcial já aplicado) não fica elegível — só o que ainda muda o estado.
 */
const CONVERGE_DUE = Prisma.sql`p.status IN ('approved','partially_refunded')
  AND (EXISTS (SELECT 1 FROM provider_refund_observations o WHERE o.payment_id = p.id AND o.status = 'approved')
       OR EXISTS (SELECT 1 FROM payment_refunds r WHERE r.payment_id = p.id AND r.status = 'succeeded'))
  AND payment_refunded_out(p.id) > 0
  AND (p.status = 'approved' OR payment_refunded_out(p.id) >= p.amount_cents)`;
/**
 * Job: converge o estado do pagamento pela saída confirmada (queda entre gravar a evidência e convergir). Fila JUSTA: cada
 * pagamento tentado vai para o fim (`refund_sync_attempted_at`) — uma falha recuperável continua elegível e contada em
 * `errors`, mas não impede o resto do lote nas rodadas seguintes. Nenhum POST.
 */
export async function convergePaymentsFromEvidence(batch: number = paymentsConfig.refundReconcile.batch, now = new Date()) {
  const due = await db.$queryRaw<{ id: string }[]>`SELECT p.id FROM payments p WHERE ${CONVERGE_DUE}
    ORDER BY p.refund_sync_attempted_at ASC NULLS FIRST, p.id LIMIT ${batch}`;
  let converged = 0; let errors = 0;
  for (const { id } of due) {
    await db.payment.update({ where: { id }, data: { refundSyncAttemptedAt: now } });
    const r = await applyPaymentStatus(id, "partially_refunded", { source: "refund", raw: { evidence: "job" } }).catch(() => null);
    if (!r) errors += 1; else if (r.changed) converged += 1;
  }
  return { converged, errors };
}

/**
 * Job da obrigação durável dos efeitos de pagamento ESTORNADO/CONTESTADO (R-38, 4ª revisão): `refund_effects_due_at` vencido
 * (além da janela de graça do caminho normal). Fila justa como acima; idempotente; nenhum POST, nenhuma auditoria repetida.
 */
export async function completePendingPaymentRefundEffects(o: { now?: Date; batch?: number; paymentId?: string } = {}) {
  const now = o.now ?? new Date();
  const before = new Date(now.getTime() - paymentsConfig.refundReconcile.effectsGraceSeconds * 1000);
  const due = await db.payment.findMany({ where: { refundEffectsDueAt: o.paymentId ? { not: null } : { lt: before }, ...(o.paymentId ? { id: o.paymentId } : {}) },
    orderBy: [{ refundSyncAttemptedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }], take: o.batch ?? paymentsConfig.refundReconcile.batch, select: { id: true } });
  let repaired = 0; let discarded = 0; let held = 0; let errors = 0;
  for (const { id } of due) {
    await db.payment.update({ where: { id }, data: { refundSyncAttemptedAt: now } });
    const r = await completePaymentRefundEffects(id, "job").catch(() => null);
    if (!r) errors += 1;
    else if (r.outcome === "held") held += 1;                          // retida: continua pendente e visível (prontidão)
    else if (r.done && r.outcome === "discarded") discarded += 1;
    else if (r.done) repaired += 1;
  }
  return { repaired, discarded, held, errors };
}

/** Filtro dos estornos SEM resultado confirmado: `unknown` (qualquer idade) + `processing` antigo (processo pode ter caído). */
export function unconfirmedRefundWhere(now = new Date()): Prisma.PaymentRefundWhereInput {
  const stale = new Date(now.getTime() - paymentsConfig.refundReconcile.staleProcessingMinutes * 60_000);
  return { mode: "gateway", OR: [{ status: "unknown" }, { status: "processing", createdAt: { lt: stale } }] };
}
/** Indicador do painel / readiness. */
export async function unconfirmedRefundCount() {
  return db.paymentRefund.count({ where: unconfirmedRefundWhere() });
}
/** R-38: estornos em revisão operacional e concluídos com efeitos pendentes (além da janela de graça) — readiness. */
export async function refundAttentionCounts(now = new Date()) {
  const before = new Date(now.getTime() - paymentsConfig.refundReconcile.effectsGraceSeconds * 1000);
  const [review, effectsPending, paymentEffectsPending, [cv], [ru], held] = await Promise.all([
    db.paymentRefund.count({ where: { reviewReason: { not: null } } }),
    db.paymentRefund.count({ where: { status: "succeeded", effectsAppliedAt: null, completedAt: { lt: before } } }),
    // R-38 (4ª revisão): pagamento estornado/contestado com pedido/estoque ainda por convergir
    db.payment.count({ where: { refundEffectsDueAt: { lt: before } } }),
    // estado do pagamento atrás da saída confirmada (o job ainda não convergiu — ou falha recuperável repetida)
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM payments p WHERE ${CONVERGE_DUE}`,
    // marcado "estornado" pela regra anterior sem saída confirmada que o cubra (revisão humana; nunca regride sozinho)
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_logs a JOIN payments p ON p.id::text = a.entity_id
      WHERE a.action = 'payment.refunded_out_unconfirmed' AND p.status = 'refunded' AND payment_refunded_out(p.id) < p.amount_cents`,
    // R-38 (5ª revisão): obrigações RETIDAS (sem prova, identidade ambígua, status alterado, pedido incompatível) — qualquer idade
    db.payment.groupBy({ by: ["refundEffectsHold"], where: { refundEffectsDueAt: { not: null }, refundEffectsHold: { not: null } }, _count: { _all: true } }),
  ]);
  const paymentEffectsHeld = Object.fromEntries(held.map((h) => [h.refundEffectsHold as string, h._count._all])) as Record<string, number>;
  return { review, effectsPending, paymentEffectsPending, convergePending: cv.n, refundedUnconfirmed: ru.n, paymentEffectsHeld };
}
