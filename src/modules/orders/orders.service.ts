/**
 * PEDIDOS — Etapa 15.
 * Regras:
 *  - transições SEMPRE por `config/order-status.ts`; efeitos de pagamento continuam sendo do módulo payments
 *    (aqui o administrador só move `paid → preparing → shipped → delivered`);
 *  - cancelar/estornar passa por `payments.service` (não se duplica a regra da Etapa 14);
 *  - RBAC: leitura `orders.read`, mudança `orders.status`; custo/margem só com `costs.read`/`finance.read`;
 *  - toda mudança gera `audit_logs`; e-mails transacionais são idempotentes por (pedido, tipo);
 *  - a área do cliente só devolve dados públicos e exige e-mail + número do pedido.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { civilDayBounds } from "@/lib/dates";
import { audit } from "@/modules/audit/audit.service";
import { orderStatusLabels } from "@config/labels";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { canTransition } from "@config/order-status";
import { sendOrderEmail } from "@/modules/notifications/notifications.service";
import { cancelOrderPayment, refundPayment } from "@/modules/payments/payments.service";
import { orderRefundTargetId, unconfirmedRefundWhere } from "@/modules/payments/refunds.service";
import { unconfirmedPaymentWhere } from "@/modules/payments/payment-creation.service";
import { openPaymentExceptionWhere, openStockExceptionFor } from "@/modules/payments/payment-exceptions.service";
import { chargeInProgress } from "@/modules/payments/checkout-sessions.service";
import { selectableTrackingProviders } from "@/modules/shipping/logistics.registry";
import { carrierTextSchema, trackingCodeSchema } from "@/modules/shipping/carrier-text";
import { ACTIVE_AFTER_SALES } from "@config/after-sales";
import { PICKUP_EXPRESS_PROVIDER } from "@config/pickup-express";
import { SHIPPING_HOLD_MESSAGE } from "@config/logistics";
import type { OrderStatus } from "@/generated/prisma/enums";
import { notAnonymized } from "@/lib/anonymized-email";

/** Status que o administrador move diretamente. `paid`, `cancelled` e `refunded` vêm do fluxo de pagamento. */
export const ADMIN_MOVABLE: OrderStatus[] = ["preparing", "shipped", "delivered"];
/** R-37: bloqueio de expedição por pagamento recebido sem estoque alocado (mensagem única). */
export const STOCK_EXCEPTION_BLOCK = "Pagamento recebido sem estoque disponível para este pedido: não prepare nem envie. Aloque o estoque ou estorne o pagamento.";

/** Data civil do formulário ("YYYY-MM-DD") → início ou fim daquele dia no fuso da loja. */
const civilDay = (edge: "start" | "end") => z.preprocess((v) => (v === "" ? undefined : v),
  z.string().trim().transform((s, ctx) => { try { return civilDayBounds(s)[edge]; } catch { ctx.addIssue({ code: "custom", message: "Data inválida" }); return z.NEVER; } }).optional());

/** Retirada expressa paga e não entregue — a fila do painel. */
export const PICKUP_WAITING_WHERE = { status: { in: ["paid", "preparing"] }, pickupHandoff: { is: { status: { in: ["pending", "ready"] } } } } satisfies Prisma.OrderWhereInput;
/**
 * Retirada expressa (plano §4.3): sem código não há entrega. O envio e os botões "enviado"/"entregue" recusam; o único caminho é `collectPickup`, no módulo `pickup-express`
 * (o fluxo de envio e `orderTransitions` não mudam). Chamar com o pedido travado.
 */
export const PICKUP_EXPRESS_USE_CODE = "Pedido de retirada expressa: use “Conferir código e entregar”. Sem o código do motorista, a peça não sai.";
async function refusePickupExpress(tx: Tx, orderId: string, field: string) {
  const o = await tx.order.findUnique({ where: { id: orderId }, select: { shippingSelected: true } });
  if ((o?.shippingSelected as { provider?: unknown } | null)?.provider === PICKUP_EXPRESS_PROVIDER) throw new ConflictError(PICKUP_EXPRESS_USE_CODE, field);
}

export const orderFilterSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(["awaiting_payment", "paid", "preparing", "shipped", "delivered", "cancelled", "refunded"]).optional(),
  /** "De / Até" = DIAS de Brasília (`civilDayBounds`): "Até 11/10" inclui o dia 11 inteiro. Vazio = sem filtro; inválido é recusado. */
  from: civilDay("start"),
  to: civilDay("end"),
  /** 26C.3: pedidos com estorno sem resultado confirmado pelo gateway (unknown / processing antigo). */
  estorno: z.enum(["sem_confirmacao"]).optional(),
  /** Retirada expressa paga e ainda não entregue (fila do painel, plano §4.1). */
  retirada: z.enum(["expressa"]).optional(),
  /** R-37: `sem_confirmacao` = cobrança de resultado não confirmado (tentativa `unknown` / `requesting` antiga);
   *  `excecao` = dinheiro recebido fora do fluxo normal (sem estoque, pedido cancelado, cobrança sem vínculo). */
  pagamento: z.enum(["sem_confirmacao", "excecao"]).optional(),
  /** Arq 51: pedidos que vieram do link de um parceiro (marca de origem congelada no pedido). Valor estranho = sem filtro. */
  parceiro: z.string().uuid().optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type OrderFilter = z.infer<typeof orderFilterSchema>;

export async function listOrders(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.read");
  const f = orderFilterSchema.parse(raw ?? {});
  const where: Prisma.OrderWhereInput = {
    ...(f.retirada ? PICKUP_WAITING_WHERE : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.estorno ? { refunds: { some: unconfirmedRefundWhere() } } : {}),
    ...(f.pagamento === "sem_confirmacao" ? { payments: { some: unconfirmedPaymentWhere() } } : {}),
    ...(f.pagamento === "excecao" ? { paymentExceptions: { some: openPaymentExceptionWhere } } : {}),
    ...(f.parceiro ? { partnerId: f.parceiro } : {}),
    ...(f.from || f.to ? { placedAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}),
    ...(f.q
      ? { OR: [
          ...(/^\d+$/.test(f.q) ? [{ number: BigInt(f.q) }] : []),
          { customerSnapshot: { path: ["email"], string_contains: f.q.toLowerCase() } },
          { customerSnapshot: { path: ["name"], string_contains: f.q } },
          { items: { some: { skuSnapshot: { contains: f.q.toUpperCase() } } } },
        ] }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.order.findMany({ where, orderBy: { placedAt: "desc" }, skip: (f.page - 1) * f.pageSize, take: f.pageSize,
      select: { id: true, number: true, status: true, placedAt: true, totalCents: true, customerSnapshot: true, shippingSelected: true, partnerName: true, partnerDiscount: true,
        _count: { select: { items: true } }, payments: { select: { method: true, status: true }, orderBy: { createdAt: "desc" }, take: 1 },
        shipments: { select: { status: true, trackingCode: true }, orderBy: { createdAt: "desc" }, take: 1 } } }),
    db.order.count({ where }),
  ]);
  return { items: rows.map((o) => ({ ...o, number: String(o.number) })), total, page: f.page, pageSize: f.pageSize };
}

/** Contadores para as abas do painel. */
export async function orderCounters(user: SessionUser) {
  requirePermission(user, "orders.read");
  const grouped = await db.order.groupBy({ by: ["status"], _count: { _all: true } });
  return Object.fromEntries(grouped.map((g) => [g.status, g._count._all])) as Partial<Record<OrderStatus, number>>;
}

/** Detalhe do pedido. Custo por item só para quem pode ver custos. */
export async function getOrder(user: SessionUser, orderId: string) {
  requirePermission(user, "orders.read");
  const o = await db.order.findUnique({ where: { id: orderId },
    include: { items: true, payments: { orderBy: { createdAt: "desc" }, include: { transactions: { orderBy: { occurredAt: "desc" }, take: 10 } } },
      shipments: { orderBy: { createdAt: "desc" } }, customer: { select: { id: true, email: true, name: true, phone: true } } } });
  if (!o) throw new NotFoundError("Pedido");
  const canSeeCost = user.permissions.includes("costs.read") || user.permissions.includes("finance.read");
  const items = o.items.map((i) => (canSeeCost ? i : { ...i, unitCostSnapshotCents: null }));
  const history = await db.auditLog.findMany({ where: { entityType: "order", entityId: orderId }, orderBy: { createdAt: "desc" }, take: 30 });
  // R-37: exceções financeiro-operacionais (abertas primeiro) e pagamento confirmado DEPOIS de a reserva expirar
  const [paymentExceptions, lateReacquired] = await Promise.all([
    db.paymentException.findMany({ where: { orderId }, orderBy: [{ status: "asc" }, { openedAt: "desc" }] }),
    db.auditLog.count({ where: { entityType: "order", entityId: orderId, action: "order.paid.stock_reacquired" } }),
  ]);
  return { ...o, number: String(o.number), items, history, canSeeCost, paymentExceptions, latePaymentReacquiredStock: lateReacquired > 0 };
}

/**
 * Move o pedido dentro da máquina de estados (uso administrativo).
 * Idempotente: mover para o status atual não faz nada. Não altera estoque nem pagamento —
 * `paid`, `cancelled` e `refunded` só chegam pelo fluxo de pagamento (Etapa 14).
 */
type Tx = Prisma.TransactionClient;

/**
 * Trava o pedido — 1º passo da ORDEM DE LOCK (config/logistics.ts). Toda decisão que depende do estado do pedido
 * (expedir, marcar enviado, solicitar cancelamento, executar cancelamento, criar devolução) é revalidada DEPOIS disto,
 * dentro da mesma transação — nunca com leitura feita antes (Etapa 25.1).
 */
export async function lockOrder(tx: Tx, orderId: string) {
  const [row] = await tx.$queryRaw<{ id: string; status: OrderStatus }[]>`SELECT id, status::text AS status FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  return row ?? null;
}

/**
 * HOLD OPERACIONAL DE EXPEDIÇÃO: cancelamento ativo (recebido/em análise/aprovado) impede a mercadoria de sair
 * enquanto a solicitação não for resolvida. NÃO muda o status do pedido e não aceita o cancelamento.
 * Chamar SEMPRE com o pedido já travado (`lockOrder`) — a solicitação também trava o pedido ao nascer.
 */
/**
 * R-38 — barreira de cumprimento financeiro (mesma função do banco, `order_refund_fulfillment_block`): pagamento LIQUIDANTE
 * estornado/contestado, com estorno concluído e efeitos pendentes, ou com exposição de estorno ≥ valor pago. Cobrança
 * adicional não liquidante não conta. A função TRAVA a linha do pagamento (`FOR UPDATE`) por instantes, para se serializar
 * com a reserva de estorno: o serviço chama com o pedido travado; a leitura da página (`orderMoneyAttention`) chama numa
 * transação curta com limite de espera (baixos parte 3, BAIXA-A do #54).
 */
export async function refundFulfillmentBlock(tx: Tx | typeof db, orderId: string) {
  const [r] = await tx.$queryRaw<{ v: string | null }[]>`SELECT order_refund_fulfillment_block(${orderId}::uuid) AS v`;
  return r?.v ?? null;
}
/**
 * Checkout Pro — barreira de cumprimento (mesma função do banco, `checkout_charge_fulfillment_block`): cobrança da sessão do
 * pedido com disputa aberta no Mercado Pago (in_mediation/charged_back — efeitos só com contrato K4) ou que deixou de passar
 * na validação numa consulta posterior. Sem cobranças de sessão, devolve sempre nulo (checkout atual inalterado).
 */
export async function checkoutChargeFulfillmentBlock(tx: Tx | typeof db, orderId: string) {
  const [r] = await tx.$queryRaw<{ v: string | null }[]>`SELECT checkout_charge_fulfillment_block(${orderId}::uuid) AS v`;
  return r?.v ?? null;
}
export const CHECKOUT_CHARGE_FULFILLMENT_BLOCK = "O pagamento deste pedido está em disputa no Mercado Pago (ou deixou de passar na conferência). A preparação e o envio ficam bloqueados até a revisão.";
export const REFUND_FULFILLMENT_BLOCK = "Há estorno do pagamento deste pedido que ainda não foi concluído no sistema (ou pode ter devolvido o valor inteiro). A preparação e o envio ficam bloqueados até a conciliação do estorno.";

/**
 * Barreiras de EXPEDIÇÃO por dinheiro (R-38 e Checkout Pro) — LEITURA ÚNICA: `changeOrderStatus` e `registerShipment` (com o
 * pedido travado) e o topo do pedido no painel (`orderMoneyAttention`, sem gravar; transação curta com limite de espera) leem por aqui, para o botão do topo e o
 * bloqueio nunca divergirem (revisão do PR #54, MÉDIA-1). Códigos das funções do banco; `null` = não barra.
 */
export async function orderFulfillmentBlocks(tx: Tx | typeof db, orderId: string) {
  const refund = await refundFulfillmentBlock(tx, orderId);
  const checkoutCharge = await checkoutChargeFulfillmentBlock(tx, orderId);
  return { refund, checkoutCharge };
}

/**
 * Topo do pedido no painel ("Próxima ação"): pendências de DINHEIRO com os MESMOS predicados do serviço — as barreiras de
 * expedição (`orderFulfillmentBlocks`), o estorno sem resultado confirmado (`unconfirmedRefundWhere`, o mesmo do filtro
 * "Estorno sem confirmação" da lista) e a cobrança RETIDA do Checkout Pro (`chargeInProgress`, R-89: a mesma regra que não
 * deixa o cliente pagar de novo). Não grava nada e não consulta o Mercado Pago; a barreira de estorno trava a linha do
 * pagamento por instantes. Formato = entrada de `orderNextStep`.
 */
export async function orderMoneyAttention(user: SessionUser, orderId: string) {
  requirePermission(user, "orders.read");
  const [blocks, refundUnconfirmed, charge] = await Promise.all([
    // baixos parte 3 (BAIXA-A do #54): transação curta com limite de espera — com a linha do pagamento presa por outra
    // transação, a página falha (erro) em vez de ficar esperando; nunca mostra "Separar e preparar" por suposição
    db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;   // SET não aceita parâmetro: texto fixo, sem entrada externa
      return orderFulfillmentBlocks(tx, orderId);
    }, { timeout: 10_000, maxWait: 5_000 }),
    db.order.count({ where: { id: orderId, refunds: { some: unconfirmedRefundWhere() } } }),
    chargeInProgress(orderId),
  ]);
  return { heldCharge: charge === "held", chargeBlock: blocks.checkoutCharge, refundBlock: blocks.refund, refundUnconfirmed: refundUnconfirmed > 0 };
}

export async function shippingHold(tx: Tx, orderId: string) {
  return tx.afterSalesRequest.findFirst({ where: { orderId, type: "cancel", status: { in: [...ACTIVE_AFTER_SALES] } }, select: { id: true, status: true } });
}

export async function changeOrderStatus(user: SessionUser, orderId: string, next: OrderStatus, note?: string) {
  requirePermission(user, "orders.status");
  if (!ADMIN_MOVABLE.includes(next)) throw new ValidationError("Este status é definido pelo fluxo de pagamento (aprovar, cancelar ou estornar).", "status");
  const exists = await db.order.findUnique({ where: { id: orderId }, select: { id: true } });
  if (!exists) throw new NotFoundError("Pedido");
  const out = await db.$transaction(async (tx) => {
    // tudo revalidado com o pedido TRAVADO (corrida com solicitação de cancelamento / outra aba)
    const order = await lockOrder(tx, orderId);
    if (!order) throw new NotFoundError("Pedido");
    if (order.status === next) return { changed: false as const, before: order.status };
    if (next === "shipped" || next === "delivered") await refusePickupExpress(tx, orderId, "status");
    if (!canTransition(order.status, next)) throw new ConflictError(`Não é possível ir de “${orderStatusLabels[order.status]?.label ?? order.status}” para “${orderStatusLabels[next]?.label ?? next}”.`, "status");
    // R-37: pagamento recebido SEM estoque alocado — não prepara nem envia até a resolução (trigger no banco = 2ª barreira)
    if (await openStockExceptionFor(tx, orderId)) throw new ConflictError(STOCK_EXCEPTION_BLOCK, "status");
    // R-38: estorno do pagamento LIQUIDANTE ainda não convergiu (efeitos pendentes / possivelmente total) — não prepara nem envia;
    // Checkout Pro: cobrança em disputa ou que deixou de passar na conferência. A MESMA leitura do topo do pedido no painel.
    if (next === "preparing" || next === "shipped") {
      const blocks = await orderFulfillmentBlocks(tx, orderId);
      if (blocks.refund) throw new ConflictError(REFUND_FULFILLMENT_BLOCK, "status");
      if (blocks.checkoutCharge) throw new ConflictError(CHECKOUT_CHARGE_FULFILLMENT_BLOCK, "status");
    }
    if (next === "shipped") {
      const shipment = await tx.shipment.findFirst({ where: { orderId } });
      if (!shipment) throw new ValidationError("Registre a expedição (transportadora e rastreio) antes de marcar como enviado.", "shipment");
      if (await shippingHold(tx, orderId)) throw new ConflictError(SHIPPING_HOLD_MESSAGE, "shipment");
    }
    const now = new Date();
    await tx.order.update({ where: { id: orderId }, data: { status: next, ...(next === "shipped" ? { shippedAt: now } : {}), ...(next === "delivered" ? { deliveredAt: now } : {}) } });
    // Confirmação MANUAL de entrega (envio sem rastreamento integrado, Etapa 23B): o envio acompanha o pedido,
    // com o evento registrado como manual — pedido e envio não ficam em contradição. Pagamento não é tocado.
    if (next === "delivered") {
      const shp = await tx.shipment.findFirst({ where: { orderId, status: { not: "delivered" } } });
      if (shp) {
        const events = Array.isArray(shp.events) ? (shp.events as unknown[]) : [];
        await tx.shipment.update({ where: { id: shp.id }, data: { status: "delivered", deliveredAt: now,
          events: [...events, { at: now.toISOString(), status: "delivered", source: "manual", by: user.id }] as never } });
      }
    }
    await audit({ actorType: "user", actorId: user.id, action: `order.status.${next}`, entityType: "order", entityId: orderId, before: { status: order.status }, after: { status: next, note: note ?? null } }, tx);
    return { changed: true as const, before: order.status };
  });
  if (!out.changed) return { changed: false, status: next };
  if (next === "shipped") await sendOrderEmail(orderId, "order_shipped");
  if (next === "delivered") await sendOrderEmail(orderId, "order_delivered");
  return { changed: true, status: next };
}

export const shipmentInputSchema = z.object({
  // texto livre que vai no e-mail "Pedido enviado": só nome de transportadora/serviço e código de rastreio (M-2 da revisão do #68)
  provider: carrierTextSchema(2, 40),
  serviceName: carrierTextSchema(2, 60),
  trackingCode: trackingCodeSchema,
  /** Custo real pago pela loja — informação administrativa, nunca exibida ao cliente. */
  costCents: z.coerce.number().int().min(0).optional().nullable(),
  markShipped: z.coerce.boolean().default(false),
  /** Etapa 25: adapter de rastreio automático (código de config/logistics). Validado contra os disponíveis NESTE ambiente. */
  trackingProvider: z.string().trim().max(40).optional().nullable().transform((v) => v || null),
}).strict();

/**
 * Registra ou atualiza a expedição. Idempotente: um shipment por pedido (atualiza o existente).
 * Não inventa transportadora nem prazo: usa o que o administrador informar ou o método escolhido no pedido.
 */
export async function registerShipment(user: SessionUser, orderId: string, raw: unknown) {
  requirePermission(user, "orders.status");
  const input = shipmentInputSchema.parse(raw);
  if (input.trackingProvider && !selectableTrackingProviders().some((p) => p.id === input.trackingProvider))
    throw new ValidationError("Rastreio automático indisponível para esta opção.", "trackingProvider");
  const r = await db.$transaction(async (tx) => {
    // Etapa 25.1: pedido travado ANTES de qualquer checagem — a solicitação de cancelamento também trava o pedido,
    // então "expedir" e "pedir cancelamento" ficam em série e cada um revalida o que o outro fez.
    const order = await lockOrder(tx, orderId);
    if (!order) throw new NotFoundError("Pedido");
    await refusePickupExpress(tx, orderId, "shipment");
    if (!["paid", "preparing", "shipped"].includes(order.status)) throw new ConflictError("Só é possível expedir pedidos pagos.", "status");
    if (await openStockExceptionFor(tx, orderId)) throw new ConflictError(STOCK_EXCEPTION_BLOCK, "shipment");
    // R-38: com ou sem rastreio — expedição de pedido cujo estorno ainda não convergiu fica bloqueada (o banco repete a regra
    // para a postagem). Correção de dado de envio JÁ expedido continua permitida (a mercadoria já saiu).
    if (order.status !== "shipped") {
      const blocks = await orderFulfillmentBlocks(tx, orderId);
      if (blocks.refund) throw new ConflictError(REFUND_FULFILLMENT_BLOCK, "shipment");
      if (blocks.checkoutCharge) throw new ConflictError(CHECKOUT_CHARGE_FULFILLMENT_BLOCK, "shipment");
    }
    // HOLD: enquanto a mercadoria não saiu, cancelamento em andamento impede a expedição (correção de dado de
    // envio já expedido continua permitida — ali não há mais o que segurar)
    if (order.status !== "shipped" && (await shippingHold(tx, orderId))) throw new ConflictError(SHIPPING_HOLD_MESSAGE, "shipment");
    const existing = await tx.shipment.findFirst({ where: { orderId } });
    const trackingChanged = (existing?.trackingCode ?? null) !== (input.trackingCode ?? null) || (existing?.trackingProvider ?? null) !== (input.trackingProvider ?? null);
    const data = { provider: input.provider, serviceName: input.serviceName, trackingCode: input.trackingCode ?? null, costCents: input.costCents ?? null,
      trackingProvider: input.trackingProvider ?? null,
      // novo código/provider → o estado de sincronização anterior não vale mais
      ...(trackingChanged ? { trackingUrl: null, trackingSyncedAt: null, trackingAttemptedAt: null, trackingError: null } : {}),
      status: (input.trackingCode ? "posted" : "label_created") as "posted" | "label_created",
      postedAt: input.trackingCode ? existing?.postedAt ?? new Date() : null };
    const shipment = existing
      ? await tx.shipment.update({ where: { id: existing.id }, data })
      : await tx.shipment.create({ data: { ...data, orderId } });
    await audit({ actorType: "user", actorId: user.id, action: existing ? "shipment.updated" : "shipment.created", entityType: "order", entityId: orderId,
      before: existing ? { trackingCode: existing.trackingCode, provider: existing.provider, trackingProvider: existing.trackingProvider } : null,
      after: { provider: data.provider, serviceName: data.serviceName, trackingCode: data.trackingCode, trackingProvider: data.trackingProvider } }, tx);
    return { shipment, orderStatus: order.status };
  });
  if (input.markShipped && r.orderStatus !== "shipped") await changeOrderStatus(user, orderId, "shipped");
  return r.shipment;
}

/** Cancelamento administrativo — delega para o fluxo de pagamento (Etapa 14) e avisa o cliente. */
export async function cancelOrder(user: SessionUser, orderId: string, reason: string) {
  await cancelOrderPayment(user, orderId, reason);
  await sendOrderEmail(orderId, "order_cancelled");
}

/** Estorno administrativo — delega para o fluxo de pagamento e avisa o cliente. */
export async function refundOrder(user: SessionUser, orderId: string, amountCents?: number, idempotencyKey?: string) {
  // R-38: o pagamento que LIQUIDOU o pedido (identidade), nunca "algum aprovado" do pedido
  const paymentId = await orderRefundTargetId(orderId);
  if (!paymentId) throw new ConflictError("Não há pagamento aprovado para estornar.", "payment");
  const r = await refundPayment(user, paymentId, amountCents, idempotencyKey);
  // o aviso "pedido estornado" só sai quando o dinheiro de fato voltou (pendente manual/falha não avisam isso)
  if (r.status === "succeeded") await sendOrderEmail(orderId, "order_refunded");
  return r;
}

/** Observação interna do pedido (não vai para o cliente). */
export async function setInternalNote(user: SessionUser, orderId: string, note: string) {
  requirePermission(user, "orders.status");
  const before = await db.order.findUnique({ where: { id: orderId }, select: { notesInternal: true } });
  if (!before) throw new NotFoundError("Pedido");
  await db.$transaction(async (tx) => {
    await tx.order.update({ where: { id: orderId }, data: { notesInternal: note.slice(0, 2000) } });
    await audit({ actorType: "user", actorId: user.id, action: "order.note.updated", entityType: "order", entityId: orderId, before: { notesInternal: before.notesInternal }, after: { notesInternal: note.slice(0, 2000) } }, tx);
  });
}

// ------------------------------------------------------------------ área do cliente
const PUBLIC_ORDER_SELECT = {
  id: true, number: true, status: true, placedAt: true, paidAt: true, shippedAt: true, deliveredAt: true,
  subtotalCents: true, discountCents: true, shippingCents: true, totalCents: true, couponCode: true,
  shippingAddress: true, shippingSelected: true, notesCustomer: true,
  items: { select: { nameSnapshot: true, skuSnapshot: true, offerLabelSnapshot: true, quantity: true, unitPriceCents: true, totalCents: true } },
  shipments: { select: { provider: true, serviceName: true, trackingCode: true, status: true, postedAt: true, deliveredAt: true }, orderBy: { createdAt: "desc" as const }, take: 1 },
  payments: { select: { method: true, status: true, installments: true, pixQrCode: true, pixQrBase64: true, pixExpiresAt: true, boletoUrl: true, cardBrand: true, cardLast4: true, creationStatus: true }, orderBy: { createdAt: "desc" as const }, take: 1 },
  // R-37: só o TIPO da situação aberta (nenhum detalhe interno chega ao cliente)
  paymentExceptions: { where: { status: "open" }, select: { kind: true } },
} as const;

/** Pedidos de um cliente autenticado. */
export async function listCustomerOrders(customerId: string) {
  const rows = await db.order.findMany({ where: { customerId }, orderBy: { placedAt: "desc" }, select: PUBLIC_ORDER_SELECT, take: 50 });
  return rows.map((o) => ({ ...o, number: String(o.number) }));
}

/** Consulta pública por número + e-mail (visitante). Não vaza pedido de outra pessoa. */
export async function findCustomerOrder(params: { orderNumber: string; email: string }) {
  const parsed = z.object({ orderNumber: z.string().trim().regex(/^\d+$/, "Número inválido"), email: z.string().trim().toLowerCase().email("E-mail inválido").refine(notAnonymized, "E-mail inválido") }).parse(params);
  const order = await db.order.findUnique({ where: { number: BigInt(parsed.orderNumber) }, select: { ...PUBLIC_ORDER_SELECT, customerSnapshot: true } });
  if (!order) return null;
  const email = String((order.customerSnapshot as { email?: string }).email ?? "").toLowerCase();
  if (email !== parsed.email) return null;
  const { customerSnapshot, ...rest } = order;
  void customerSnapshot;
  return { ...rest, number: String(order.number) };
}

/** Rastreio público: só o que a transportadora informou. */
export async function getTracking(orderNumber: string, email: string) {
  const order = await findCustomerOrder({ orderNumber, email });
  if (!order) return null;
  const s = order.shipments[0] ?? null;
  return { number: order.number, status: order.status, shipment: s };
}
