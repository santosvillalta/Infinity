/**
 * PÓS-VENDA (24B.3) — solicitações de cancelamento e devolução.
 *  - Cliente: só na PRÓPRIA conta (dono no `where`, pedido travado com FOR UPDATE na transação); só escolhe tipo, motivo
 *    (lista fechada) e um texto curto opcional. Status, aprovação, reembolso, estoque, envio: decididos pelo servidor/equipe.
 *  - Idempotência: 1 solicitação ATIVA por (pedido, tipo) — índice único parcial; clique duplo reencontra a mesma.
 *  - Concorrência: a elegibilidade é reavaliada com o pedido travado; se o pedido foi postado no mesmo instante, recusa.
 *  - Painel: open → em análise → aprovada/não aprovada → concluída. NENHUMA transição cancela pedido, estorna pagamento,
 *    cancela envio, repõe estoque ou mexe em nota: isso continua nos fluxos próprios, acionados por uma pessoa.
 *  - Auditoria na MESMA transação (antes/depois, autor, pedido). Nota interna nunca vai para DTO do cliente.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { canAccessOrder, type OrderAccess } from "@/modules/orders/order-access";
import { audit } from "@/modules/audit/audit.service";
import { sendAfterSalesEmail } from "@/modules/notifications/notifications.service";
import { ACTIVE_AFTER_SALES, AFTER_SALES_STATUSES, AFTER_SALES_TRANSITIONS, AFTER_SALES_TYPES, afterSalesConfig, reasonLabel, REASONS, STATUS_PUBLIC, TYPE_LABEL, WITHDRAW_IN_TRANSIT,
  type AfterSalesStatus, type AfterSalesType } from "@config/after-sales";
import { canRequest, firstDelivery, publicHistory, requestedBeforeDelivery, withdrawalWindow } from "./after-sales-model";
import { trackingEventsFor } from "@/modules/shipping/tracking.service";
import { getReturnForCustomer } from "@/modules/returns/returns.service";
import { returnView } from "@/modules/returns/return-view";
import { getSetting } from "@/modules/settings/settings.service";
import { REFUND_STATUS_LABEL, returnsConfig } from "@config/returns";

const limiter = createRateLimiter(afterSalesConfig.rate.perCustomer);
export function resetAfterSalesLimiterForTests(customerId: string) { limiter.reset(`pos-venda:${customerId}`); }

const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, " ").replace(/[ \t]+/g, " ").trim();
const createSchema = z.object({
  orderNumber: z.string().regex(/^\d{1,12}$/),
  type: z.enum(AFTER_SALES_TYPES),
  reason: z.string().max(40),
  details: z.string().max(2000).optional().transform((v) => (v ? clean(v).slice(0, afterSalesConfig.detailsMax) || null : null)),
}).strict();   // .strict(): status, aprovado, reembolso, estoque, nota interna… vindos do navegador = erro

/** `beforeDelivery` (R-103): devolução pedida com o pedido a caminho (a tela e o e-mail usam o texto da desistência). */
export type CreateResult = { status: "created" | "existing"; id: string; beforeDelivery: boolean };
/** De onde veio a solicitação: a conta (sessão) ou a permissão do pedido (R-71 — navegador da compra ou consulta com código). */
export type AfterSalesVia = "account" | "order_link";

export async function createAfterSalesRequest(customerId: string, raw: unknown, via: AfterSalesVia = "account"): Promise<CreateResult> {
  const i = createSchema.parse(raw);
  if (!REASONS[i.type].some((r) => r.code === i.reason)) throw new ValidationError("Escolha um motivo da lista.", "reason");
  const result = await db.$transaction(async (tx) => {
    // trava o pedido DESTE cliente: expedição e solicitação simultâneas ficam em série
    const rows = await tx.$queryRaw<{ id: string; status: string; delivered_at: Date | null }[]>`
      SELECT id, status::text AS status, delivered_at FROM orders WHERE number = ${BigInt(i.orderNumber)} AND customer_id = ${customerId}::uuid FOR UPDATE`;
    const o = rows[0];
    if (!o) throw new NotFoundError("Pedido");
    const [shipment, active] = await Promise.all([
      tx.shipment.findFirst({ where: { orderId: o.id }, orderBy: { createdAt: "desc" }, select: { status: true, deliveredAt: true } }),
      tx.afterSalesRequest.findMany({ where: { orderId: o.id, status: { in: [...ACTIVE_AFTER_SALES] } }, select: { id: true, type: true, status: true, reason: true, createdAt: true } }),
    ]);
    const same = active.find((a) => a.type === i.type);
    // idempotente: não cria outra (a marca é a da solicitação que já existe)
    if (same) return { status: "existing" as const, id: same.id, beforeDelivery: requestedBeforeDelivery(same, firstDelivery(shipment?.deliveredAt, o.delivered_at)) };
    const e = canRequest(i.type, { status: o.status as never, shipmentStatus: shipment?.status ?? null, deliveredAt: shipment?.deliveredAt ?? o.delivered_at, active });
    if (!e.allowed) throw new ConflictError(e.reason ?? "Não é possível solicitar agora.", "type");
    if (e.beforeDelivery && !(WITHDRAW_IN_TRANSIT.reasons as readonly string[]).includes(i.reason)) throw new ValidationError("Escolha um motivo da lista.", "reason");
    if (!limiter.hit(`pos-venda:${customerId}`).allowed) throw new ValidationError("Muitas solicitações seguidas. Tente de novo mais tarde ou fale com o atendimento.", "type");
    try {
      const created = await tx.afterSalesRequest.create({ data: { orderId: o.id, customerId, type: i.type, reason: i.reason, details: i.details }, select: { id: true } });
      await audit({ actorType: "customer", actorId: customerId, action: "after_sales.created", entityType: "after_sales_request", entityId: created.id,
        before: { exists: false }, after: { orderId: o.id, type: i.type, reason: i.reason, hasDetails: !!i.details, orderStatus: o.status, via } }, tx);
      return { status: "created" as const, id: created.id, beforeDelivery: !!e.beforeDelivery };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ConflictError("DUP", "type");
      throw err;
    }
  }).catch(async (err) => {
    // corrida entre dois envios: o índice único barrou o segundo → devolve a que já existe
    if (err instanceof ConflictError && err.message === "DUP") {
      const ex = await db.afterSalesRequest.findFirst({ where: { customerId, type: i.type, status: { in: [...ACTIVE_AFTER_SALES] }, order: { number: BigInt(i.orderNumber) } },
        select: { id: true, type: true, reason: true, createdAt: true, order: { select: { deliveredAt: true, shipments: { select: { deliveredAt: true }, orderBy: { createdAt: "desc" }, take: 1 } } } } });
      if (ex) return { status: "existing" as const, id: ex.id, beforeDelivery: requestedBeforeDelivery(ex, firstDelivery(ex.order.shipments[0]?.deliveredAt, ex.order.deliveredAt)) };
    }
    throw err;
  });
  if (result.status === "created") await sendAfterSalesEmail(result.id).catch(() => undefined);   // falha de e-mail não desfaz nada
  return result;
}

const orderLinkSchema = z.object({ type: z.enum(AFTER_SALES_TYPES), reason: z.string().max(40), details: z.string().max(2000).optional() }).strict();

/**
 * R-87 (lei: CDC art. 49; Decreto 7.962/2013 art. 5º §§1º e 4º) — quem comprou SEM conta pede cancelamento, troca ou
 * devolução pelo site, com a PERMISSÃO DO PEDIDO (R-71: navegador da compra ou consulta com código). Mesmo serviço da conta:
 * mesma regra de quando pode, 1 ativa por (pedido, tipo), pedido travado, limite por cliente, auditoria (`via: order_link`) e
 * e-mail de confirmação. A solicitação é do cliente DO PEDIDO. Sem acesso → "pedido inexistente" (nada revela se existe).
 */
export async function createAfterSalesRequestFromOrderLink(access: OrderAccess, orderIdRaw: unknown, raw: unknown): Promise<CreateResult> {
  const orderId = z.string().uuid().safeParse(orderIdRaw);
  if (!orderId.success || !(await canAccessOrder(orderId.data, access))) throw new NotFoundError("Pedido");
  const input = orderLinkSchema.parse(raw);
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId.data }, select: { customerId: true, number: true } });
  return createAfterSalesRequest(o.customerId, { ...input, orderNumber: String(o.number) }, "order_link");
}

export type OrderLinkAfterSalesView = { orderNumber: string; cancel: ReturnType<typeof canRequest>; ret: ReturnType<typeof canRequest>; requests: CustomerAfterSalesDTO[];
  returns: ReturnType<typeof returnView>[]; returnInstructions: string | null; otherRefunds: { amountCents: number; label: string; at: Date }[] };
/** O que a página PÚBLICA do pedido mostra de pós-venda a quem tem a permissão do pedido (R-87). Sem acesso → null. */
export async function orderLinkAfterSalesView(access: OrderAccess, orderId: string): Promise<OrderLinkAfterSalesView | null> {
  if (!z.string().uuid().safeParse(orderId).success || !(await canAccessOrder(orderId, access))) return null;
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { id: true, number: true, status: true, customerId: true, deliveredAt: true,
    shipments: { select: { status: true, deliveredAt: true }, orderBy: { createdAt: "desc" }, take: 1 } } });
  const [requests, returns, instructions, refunds] = await Promise.all([listCustomerAfterSales(o.customerId, o.id), getReturnForCustomer(o.customerId, o.id),
    getSetting<string>(returnsConfig.instructionsSettingKey, ""),
    // conferência do delta do PR #38 (B-2): os estornos aparecem aqui como na conta — só situação, valor e data
    db.paymentRefund.findMany({ where: { orderId: o.id }, orderBy: { createdAt: "asc" }, select: { status: true, amountCents: true, createdAt: true, returnCaseId: true } })]);
  const elig = { status: o.status, shipmentStatus: o.shipments[0]?.status ?? null, deliveredAt: o.shipments[0]?.deliveredAt ?? o.deliveredAt, active: requests.filter((r) => r.active) };
  // Revisão do PR #38 (M-2): a devolução autorizada (etapa, instruções, etiqueta) também aparece aqui — sem conta, sem impasse
  const publicReturns = await Promise.all(returns.map(async (rc) => returnView(rc, {
    events: rc.shipment ? await trackingEventsFor({ kind: "return", id: rc.shipment.id }, 20) : [],
    refunds: refunds.filter((x) => x.returnCaseId === rc.id),
    labelHref: (sid) => `/pedido/${o.id}/devolucao/etiqueta/${sid}` })));
  return { orderNumber: String(o.number), cancel: canRequest("cancel", elig), ret: canRequest("return", elig), requests,
    returns: publicReturns, returnInstructions: instructions.trim() ? instructions.trim().slice(0, 1000) : null,
    otherRefunds: refunds.filter((x) => !x.returnCaseId && x.status !== "failed").map((x) => ({ amountCents: x.amountCents, label: REFUND_STATUS_LABEL[x.status]?.public ?? "", at: x.createdAt })) };
}

/** Dinheiro na loja (conferência do delta do PR #38, B-1): aprovado ou estornado só em parte. Decide o selo de estorno do painel. */
const MONEY_HELD: ("approved" | "partially_refunded")[] = ["approved", "partially_refunded"];

export type CustomerAfterSalesDTO = { id: string; type: AfterSalesType; typeLabel: string; status: AfterSalesStatus; statusLabel: string; statusHint: string;
  reasonLabel: string; createdAt: Date; active: boolean; history: { at: Date; label: string }[];
  /** R-103: desistência pedida com o pedido a caminho (a tela mostra "Como fazer a devolução"). */
  beforeDelivery: boolean };

/** Solicitações do PRÓPRIO pedido (dono no where). Sem nota interna, sem autor, sem texto interno. */
export async function listCustomerAfterSales(customerId: string, orderId: string): Promise<CustomerAfterSalesDTO[]> {
  const rows = await db.afterSalesRequest.findMany({ where: { orderId, customerId }, orderBy: { createdAt: "desc" }, take: 20,
    select: { id: true, type: true, status: true, reason: true, createdAt: true } });
  if (!rows.length) return [];
  const delivery = await db.order.findUnique({ where: { id: orderId }, select: { deliveredAt: true, shipments: { select: { deliveredAt: true }, orderBy: { createdAt: "desc" }, take: 1 } } });
  const delivered = firstDelivery(delivery?.shipments[0]?.deliveredAt, delivery?.deliveredAt);
  const audits = await db.auditLog.findMany({ where: { entityType: "after_sales_request", entityId: { in: rows.map((r) => r.id) }, action: { startsWith: "after_sales." } },
    orderBy: { createdAt: "asc" }, select: { entityId: true, action: true, createdAt: true, after: true } });
  return rows.map((r) => ({ id: r.id, type: r.type as AfterSalesType, typeLabel: TYPE_LABEL[r.type as AfterSalesType], status: r.status as AfterSalesStatus,
    statusLabel: STATUS_PUBLIC[r.status as AfterSalesStatus].label, statusHint: STATUS_PUBLIC[r.status as AfterSalesStatus].hint, reasonLabel: reasonLabel(r.type, r.reason),
    createdAt: r.createdAt, active: (ACTIVE_AFTER_SALES as readonly string[]).includes(r.status), history: publicHistory(audits.filter((a) => a.entityId === r.id)),
    beforeDelivery: requestedBeforeDelivery(r, delivered) }));
}

// ------------------------------------------------------------------ painel
export const afterSalesFilter = z.object({ status: z.enum(["ativas", "acao", "devolucao", ...AFTER_SALES_STATUSES]).catch("ativas"), tipo: z.enum(AFTER_SALES_TYPES).optional().catch(undefined), page: z.coerce.number().int().min(1).max(500).catch(1) });

/**
 * "Precisa de ação da equipe" (Etapa 25) — só etapas operacionais OBJETIVAMENTE pendentes, sem SLA nem "atrasado":
 * decidir (recebida/em análise), executar cancelamento aprovado, autorizar devolução aprovada, inspecionar devolução
 * recebida, confirmar estorno manual pendente. "Aguardando o cliente enviar" NÃO é pendência da equipe.
 */
export const NEEDS_ACTION: Prisma.AfterSalesRequestWhereInput = { OR: [
  { status: { in: ["open", "under_review"] } },
  { status: "approved", type: "cancel" },
  { status: "approved", type: "return", returnCase: null },
  { returnCase: { status: { in: ["received", "inspecting"] } } },
  // estorno manual a confirmar · 26C.3: estorno com resultado NÃO confirmado pelo gateway (verificar no Mercado Pago)
  { refunds: { some: { status: { in: ["manual_pending", "unknown"] } } } },
  { returnCase: { refunds: { some: { status: { in: ["manual_pending", "unknown"] } } } } },
] };
const needsAction = (r: { type: string; status: string; returnCase: { status: string; refunds: { id: string }[] } | null; refunds: { id: string }[] }) =>
  ["open", "under_review"].includes(r.status) || (r.status === "approved" && (r.type === "cancel" || !r.returnCase))
  || ["received", "inspecting"].includes(r.returnCase?.status ?? "") || r.refunds.length > 0 || (r.returnCase?.refunds.length ?? 0) > 0;

export async function listAfterSales(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.read");
  const f = afterSalesFilter.parse(raw ?? {});
  const byStatus: Prisma.AfterSalesRequestWhereInput = f.status === "ativas" ? { status: { in: [...ACTIVE_AFTER_SALES] } } : f.status === "acao" ? NEEDS_ACTION
    : f.status === "devolucao" ? { returnCase: { isNot: null } } : { status: f.status };
  const where: Prisma.AfterSalesRequestWhereInput = { ...byStatus, ...(f.tipo ? { type: f.tipo } : {}) };
  const size = 25;
  const [rows, total, counts, action, returns] = await Promise.all([
    db.afterSalesRequest.findMany({ where, orderBy: { createdAt: "asc" }, skip: (f.page - 1) * size, take: size,
      select: { id: true, type: true, status: true, reason: true, createdAt: true, order: { select: { id: true, number: true, status: true, customerSnapshot: true, totalCents: true, deliveredAt: true,
        shipments: { select: { deliveredAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
        payments: { where: { status: { in: MONEY_HELD } }, select: { id: true }, take: 1 } } },
        returnCase: { select: { status: true, refunds: { where: { status: { in: ["manual_pending", "unknown"] } }, select: { id: true }, take: 1 } } },
        refunds: { where: { status: { in: ["manual_pending", "unknown"] } }, select: { id: true }, take: 1 } } }),
    db.afterSalesRequest.count({ where }),
    db.afterSalesRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    db.afterSalesRequest.count({ where: NEEDS_ACTION }),
    db.afterSalesRequest.count({ where: { returnCase: { isNot: null } } }),
  ]);
  return { filter: f, total, page: f.page, pages: Math.max(1, Math.ceil(total / size)),
    counts: { ...Object.fromEntries(counts.map((c) => [c.status, c._count._all])), acao: action, devolucao: returns } as Partial<Record<AfterSalesStatus | "acao" | "devolucao", number>>,
    items: rows.map(({ order: { payments, shipments, ...order }, ...r }) => ({ ...r, needsAction: needsAction(r), returnStatus: r.returnCase?.status ?? null,
      // R-87 (d): arrependimento em 7 dias ainda aberto → destacar para a equipe estornar (selo pelo tipo: `withdrawalBadge`). Prazo
      // da 1ª entrega conhecida (rastreio ou confirmação — a mesma regra do teto do estorno, R-107)
      withdrawal: (ACTIVE_AFTER_SALES as readonly string[]).includes(r.status) && withdrawalWindow(r.type, r.createdAt, firstDelivery(shipments[0]?.deliveredAt, order.deliveredAt), r.reason),
      // R-103: desistência com o pedido a caminho (devolução pedida antes da entrega)
      beforeDelivery: requestedBeforeDelivery(r, firstDelivery(shipments[0]?.deliveredAt, order.deliveredAt)),
      // selo de estorno só com dinheiro na loja: pagamento aprovado (inclusive em pedido cancelado com pagamento tardio)
      paid: payments.length > 0,
      order: { ...order, number: String(order.number), customerName: String((order.customerSnapshot as { name?: string }).name ?? "") } })) };
}

export async function getAfterSales(user: SessionUser, id: string) {
  requirePermission(user, "orders.read");
  if (!z.string().uuid().safeParse(id).success) throw new NotFoundError("Solicitação");
  const r = await db.afterSalesRequest.findUnique({ where: { id }, include: {
    order: { select: { id: true, number: true, status: true, placedAt: true, paidAt: true, shippedAt: true, deliveredAt: true, totalCents: true, customerSnapshot: true,
      items: { select: { nameSnapshot: true, offerLabelSnapshot: true, packQtySnapshot: true, quantity: true, totalCents: true } },
      shipments: { select: { status: true, trackingCode: true, provider: true, deliveredAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
      payments: { select: { status: true, method: true }, orderBy: { createdAt: "desc" }, take: 1 } } } } });
  if (!r) throw new NotFoundError("Solicitação");
  const history = await db.auditLog.findMany({ where: { entityType: "after_sales_request", entityId: id }, orderBy: { createdAt: "asc" } });
  const actors = new Map((await db.user.findMany({ where: { id: { in: history.map((h) => h.actorId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const paid = (await db.payment.count({ where: { orderId: r.order.id, status: { in: MONEY_HELD } } })) > 0;
  return { ...r, order: { ...r.order, number: String(r.order.number) },
    // R-87 (d): arrependimento em 7 dias ainda aberto → destacar para a equipe estornar (selo pelo tipo; sem automação de estorno)
    withdrawal: (ACTIVE_AFTER_SALES as readonly string[]).includes(r.status) && withdrawalWindow(r.type, r.createdAt, firstDelivery(r.order.shipments[0]?.deliveredAt, r.order.deliveredAt), r.reason),
    beforeDelivery: requestedBeforeDelivery(r, firstDelivery(r.order.shipments[0]?.deliveredAt, r.order.deliveredAt)),
    paid,
    history: history.map((h) => ({ ...h, actorName: h.actorType === "customer" ? "Cliente" : h.actorId ? actors.get(h.actorId) ?? "—" : "Sistema" })) };
}

const changeSchema = z.object({
  id: z.string().uuid(), to: z.enum(AFTER_SALES_STATUSES), version: z.coerce.number().int().min(1),
  note: z.string().max(4000).optional().transform((v) => (v ? clean(v).slice(0, afterSalesConfig.internalNoteMax) || null : null)),
}).strict();

/** Muda a situação (humano). Concorrência otimista por `version`. Não dispara nenhum efeito além de auditoria e e-mail. */
export async function changeAfterSalesStatus(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.status");
  const i = changeSchema.parse(raw);
  const out = await db.$transaction(async (tx) => {
    const cur = await tx.afterSalesRequest.findUnique({ where: { id: i.id } });
    if (!cur) throw new NotFoundError("Solicitação");
    const from = cur.status as AfterSalesStatus;
    if (!AFTER_SALES_TRANSITIONS[from].includes(i.to)) throw new ValidationError(`Não é possível passar de “${STATUS_PUBLIC[from].label}” para “${STATUS_PUBLIC[i.to].label}”.`, "to");
    const now = new Date();
    const r = await tx.afterSalesRequest.updateMany({ where: { id: i.id, version: i.version },
      data: { status: i.to, version: { increment: 1 }, updatedAt: now, ...(["rejected", "completed"].includes(i.to) ? { resolvedAt: now } : {}), ...(i.note ? { internalNote: i.note } : {}) } });
    if (r.count === 0) throw new ConflictError("Esta solicitação foi alterada por outra pessoa. Atualize a página e tente de novo.", "version");
    await audit({ actorType: "user", actorId: user.id, action: `after_sales.status.${i.to}`, entityType: "after_sales_request", entityId: i.id,
      before: { status: from }, after: { status: i.to, orderId: cur.orderId, hasNote: !!i.note } }, tx);
    return { orderId: cur.orderId };
  });
  await sendAfterSalesEmail(i.id).catch(() => undefined);
  return out;
}

/** Contagem para o menu do painel e para o detalhe do pedido. */
export const pendingAfterSalesCount = () => db.afterSalesRequest.count({ where: NEEDS_ACTION });   // Etapa 25: mesmo critério da aba "Precisa de ação"
export const activeRequestsForOrder = (orderId: string) => db.afterSalesRequest.findMany({ where: { orderId, status: { in: [...ACTIVE_AFTER_SALES] } }, select: { id: true, type: true, status: true } });
