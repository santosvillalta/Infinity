/**
 * ÁREA DO CLIENTE (24B.2) — DTOs próprios, `select` explícito, SEMPRE filtrando pelo dono (`customerId`) no próprio `where`
 * (IDOR: saber UUID, número do pedido ou id de documento não basta). Pedido histórico = SNAPSHOT (nome, preço, endereço).
 * Nunca sai daqui: custo, margem, tarifa, notas internas, ids de canal/gateway, estoque, dados de outros clientes.
 */
import { z } from "zod";
import { orderDiscountLabel, orderPartnerLines } from "@/modules/partners/partner-rules";
import { db } from "@/lib/db";
import { customerAccount } from "@config/customer-account";
import { createRateLimiter } from "@/lib/rate-limit";
import { ValidationError } from "@/lib/errors";
import { hasControlChars } from "@/lib/text";
import { isProductionRuntime } from "@/lib/runtime-guard";
import { audit } from "@/modules/audit/audit.service";
import { CUSTOMER_PAYMENT_SELECT, customerFacingPayment } from "@/modules/payments/payment-identity";
import { orderIdsWithHeldCharge } from "@/modules/payments/checkout-sessions.service";
import { attentionOf, deadlineText, deliveryLabel, headline, isActive, itemLine, nextInfo, paymentLabel, pendingAction, steps, timeline, type ViewInput } from "./order-view";
import { ACTIVE_AFTER_SALES } from "@config/after-sales";
import { afterSalesBanner, canRequest, trackingUrl } from "@/modules/after-sales/after-sales-model";
import { listCustomerAfterSales } from "@/modules/after-sales/after-sales.service";
import { trackingEventsFor } from "@/modules/shipping/tracking.service";
import { getReturnForCustomer } from "@/modules/returns/returns.service";
import { returnView } from "@/modules/returns/return-view";
import { getSetting } from "@/modules/settings/settings.service";
import { REFUND_STATUS_LABEL, returnsConfig } from "@config/returns";
import { TRACKING_EVENT_LABEL, type TrackingEventStatus } from "@config/logistics";
import { PRODUCT_THUMB_SELECT, toThumb } from "@/modules/orders/order-thumbs";

const ORDER_SELECT = {
  id: true, number: true, status: true, placedAt: true, paidAt: true, shippedAt: true, deliveredAt: true, cancelledAt: true, placedWithoutAccount: true,
  subtotalCents: true, discountCents: true, shippingCents: true, totalCents: true, couponCode: true, partnerName: true, partnerDiscount: true, partner: { select: { display: true } }, shippingSelected: true,
  // foto ATUAL do produto (mesma regra do painel, `order-thumbs`); nenhum CAMPO de id (produto/imagem) é lido nem sai no DTO —
  // a URL é a pública da vitrine (`/uploads/products/<produto>/<arquivo>`), a mesma que qualquer visitante já vê
  items: { select: { nameSnapshot: true, offerLabelSnapshot: true, packQtySnapshot: true, quantity: true, unitPriceCents: true, totalCents: true,
    product: { select: PRODUCT_THUMB_SELECT } }, orderBy: { id: "asc" as const } },
  // R-38: todas as tentativas do pedido (poucas) + a identidade do pagamento que o liquidou — o cliente vê ESSE, nunca "o mais recente"
  settledPaymentId: true,
  payments: { select: { ...CUSTOMER_PAYMENT_SELECT, method: true, amountCents: true, creationStatus: true }, orderBy: { createdAt: "desc" as const } },
  // R-37: só o TIPO da exceção aberta (dinheiro recebido fora do fluxo normal) — nenhum detalhe interno
  paymentExceptions: { where: { status: "open" }, select: { kind: true } },
  // Etapa 25: id (só servidor — eventos), link de rastreio JÁ validado e última sincronização; nada disso vai cru ao cliente
  shipments: { select: { id: true, status: true, trackingCode: true, provider: true, serviceName: true, postedAt: true, deliveredAt: true, trackingUrl: true, trackingSyncedAt: true }, orderBy: { createdAt: "desc" as const }, take: 1 },
  // 24B.3: solicitação de pós-venda ATIVA mais recente — no mesmo SELECT da lista (sem N+1)
  afterSales: { where: { status: { in: [...ACTIVE_AFTER_SALES] as string[] } }, select: { type: true, status: true }, orderBy: { createdAt: "desc" as const }, take: 1 },
} as const;
const selectRows = (where: object, take: number, skip = 0) => db.order.findMany({ where, select: ORDER_SELECT, orderBy: { placedAt: "desc" }, take, skip });
type OrderRow = Awaited<ReturnType<typeof selectRows>>[number] & { chargeHeld: boolean };
/** Cobrança RETIDA pela conferência (CP-07): uma consulta para todos os pedidos que ainda aguardam pagamento — a conta não convida a pagar de novo. */
async function withHeld<T extends { id: string; status: string }>(rows: T[]): Promise<(T & { chargeHeld: boolean })[]> {
  const held = await orderIdsWithHeldCharge(rows.filter((r) => r.status === "awaiting_payment").map((r) => r.id));
  return rows.map((r) => ({ ...r, chargeHeld: held.has(r.id) }));
}
const findRows = async (where: object, take: number, skip = 0) => withHeld(await selectRows(where, take, skip));

/** Documentos de fixture de teste nunca chegam ao cliente em produção. */
const visibleSources = () => (isProductionRuntime() ? ["fiscal_provider"] : ["fiscal_provider", "test_fixture"]);

const pick = (o: OrderRow) => {
  const p = customerFacingPayment(o);
  return p ? { status: p.status, method: p.method, amountCents: p.amountCents, creationStatus: p.creationStatus } : null;
};
function toInput(o: OrderRow): ViewInput {
  const sel = (o.shippingSelected ?? null) as ViewInput["shippingSelected"];
  return { status: o.status, placedAt: o.placedAt, paidAt: o.paidAt, shippedAt: o.shippedAt, deliveredAt: o.deliveredAt, cancelledAt: o.cancelledAt,
    payment: pick(o), shipment: o.shipments[0] ?? null, shippingSelected: sel, attention: attentionOf(o.paymentExceptions), chargeHeld: o.chargeHeld };
}

export type CustomerOrderSummaryDTO = ReturnType<typeof toSummary>;
function toSummary(o: OrderRow) {
  const v = toInput(o);
  const items = o.items.map((i) => ({ name: i.nameSnapshot, ...itemLine(i), thumb: toThumb(i.product) }));
  return {
    number: String(o.number), placedAt: o.placedAt, headline: headline(v), payment: paymentLabel(v), delivery: deliveryLabel(v),
    // R-87: pedido feito sem entrar na conta — quem paga é quem comprou (pela página do pedido); a conta não oferece "Pagar"
    placedWithoutAccount: o.placedWithoutAccount, chargeHeld: o.chargeHeld, action: o.placedWithoutAccount ? null : pendingAction(v), deadline: deadlineText(v), active: isActive(v),
    trackingCode: o.shipments[0]?.trackingCode ?? null, carrier: o.shipments[0] ? `${o.shipments[0].provider} · ${o.shipments[0].serviceName}` : null,
    afterSales: afterSalesBanner(o.afterSales[0] ?? null), itemsCount: o.items.length,
    items: items.slice(0, 2), moreItems: Math.max(0, items.length - 2), totalCents: o.totalCents, shippingCents: o.shippingCents,
    shippingStatus: (o.shippingSelected as { priceStatus?: string } | null)?.priceStatus ?? null,
  };
}

// ---------------------------------------------------------------- leitura
export async function getAccountOverview(customerId: string) {
  const [customer, total, recent] = await Promise.all([
    db.customer.findUnique({ where: { id: customerId }, select: { name: true, email: true, phone: true } }),
    db.order.count({ where: { customerId } }),
    findRows({ customerId }, 6),
  ]);
  if (!customer) return null;
  const summaries = recent.map(toSummary);
  const active = summaries.filter((s) => s.active);
  return { name: customer.name, email: customer.email, phone: customer.phone, ordersCount: total,
    activeOrders: active.slice(0, 2), lastOrder: summaries[0] ?? null, hasMoreActive: active.length > 2 };
}

export async function listCustomerOrderSummaries(customerId: string, rawPage: unknown) {
  const page = Math.min(1000, Math.max(1, Number.parseInt(String(rawPage ?? "1"), 10) || 1));
  const size = customerAccount.orders.pageSize;
  const [total, rows] = await Promise.all([db.order.count({ where: { customerId } }), findRows({ customerId }, size, (page - 1) * size)]);
  return { items: rows.map(toSummary), total, page, pages: Math.max(1, Math.ceil(total / size)) };
}

export type CustomerOrderDetailDTO = NonNullable<Awaited<ReturnType<typeof getCustomerOrderDetail>>>;
/** Detalhe do PRÓPRIO pedido pelo número. Pedido de outra pessoa → null (a página responde "não foi possível acessar"). */
export async function getCustomerOrderDetail(customerId: string, rawNumber: unknown) {
  const num = z.string().regex(/^\d{1,12}$/).safeParse(String(rawNumber ?? ""));
  if (!num.success) return null;
  const found = await db.order.findFirst({ where: { number: BigInt(num.data), customerId },
    select: { ...ORDER_SELECT, shippingAddress: true, notesCustomer: true,
      documents: { where: { source: { in: visibleSources() } }, select: { id: true, kind: true, title: true, number: true, issuedAt: true, source: true }, orderBy: { createdAt: "asc" } } } });
  if (!found) return null;
  const [o] = await withHeld([found]);
  const v = toInput(o);
  const shp = o.shipments[0] ?? null;
  // Etapa 25 — tudo com o DONO no where; eventos só normalizados; sem ids internos/operador/nota no DTO
  const [reqs, events, returns, refunds, photos, instructions] = await Promise.all([
    listCustomerAfterSales(customerId, o.id),
    shp ? trackingEventsFor({ kind: "shipment", id: shp.id }, 20) : [],
    getReturnForCustomer(customerId, o.id),
    db.paymentRefund.findMany({ where: { orderId: o.id, order: { customerId } }, orderBy: { createdAt: "asc" }, select: { status: true, amountCents: true, createdAt: true, returnCaseId: true } }),
    db.afterSalesAttachment.findMany({ where: { customerId, request: { orderId: o.id } }, orderBy: { createdAt: "asc" }, select: { id: true, afterSalesRequestId: true } }),
    getSetting<string>(returnsConfig.instructionsSettingKey, ""),
  ]);
  const publicReturns = await Promise.all(returns.map(async (rc) => returnView(rc, {
    events: rc.shipment ? await trackingEventsFor({ kind: "return", id: rc.shipment.id }, 20) : [],
    refunds: refunds.filter((x) => x.returnCaseId === rc.id) })));
  const elig = { status: o.status, shipmentStatus: o.shipments[0]?.status ?? null, deliveredAt: o.shipments[0]?.deliveredAt ?? o.deliveredAt, active: reqs.filter((r) => r.active) };
  const a = o.shippingAddress as Record<string, string | null>;
  const sel = (o.shippingSelected ?? {}) as { displayName?: string; priceStatus?: string; etaDays?: number | null; priceLabel?: string | null };
  // R-87 (B revisada, decisão do dono): pedido feito sem entrar na conta — endereço, observação e nota fiscal de quem comprou
  // NUNCA saem do servidor para a conta (a dona do e-mail pode não ser quem comprou). Pós-venda e acompanhamento continuam.
  const hide = o.placedWithoutAccount;
  return {
    ...toSummary(o), id: o.id,
    items: o.items.map((i, n) => ({ partnerPrice: orderPartnerLines(o, o.items.map((x) => x.totalCents))[n], name: i.nameSnapshot, ...itemLine(i), thumb: toThumb(i.product), quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: i.totalCents, packQty: i.packQtySnapshot })),
    moreItems: 0,
    values: { subtotalCents: o.subtotalCents, discountCents: o.discountCents, couponCode: o.couponCode, discountLabel: orderDiscountLabel(o), shippingCents: o.shippingCents, shippingStatus: sel.priceStatus ?? null, shippingLabel: sel.priceLabel ?? null, totalCents: o.totalCents },
    shippingMethod: sel.displayName ?? null,
    address: hide ? null : { recipient: a.recipient ?? "", street: a.street ?? "", number: a.number ?? "", complement: a.complement ?? null, district: a.district ?? "", city: a.city ?? "", state: a.state ?? "", zip: a.zip ?? "" },
    steps: steps(v), timeline: timeline(v), notes: hide ? null : o.notesCustomer, nextInfo: nextInfo(v), orderStatus: o.status,
    paymentAmountCents: pick(o)?.amountCents ?? null,
    tracking: shp?.trackingCode ? { code: shp.trackingCode, provider: shp.provider, service: shp.serviceName,
      // link: o validado na sincronização (provider confiável) ou a lista segura da 24B.3 — nunca montado com chute
      url: shp.trackingUrl ?? trackingUrl(shp.provider, shp.trackingCode), lastSyncAt: shp.trackingSyncedAt,
      events: events.map((e) => ({ at: e.occurredAt, label: TRACKING_EVENT_LABEL[e.status as TrackingEventStatus] ?? "Atualização", location: e.location })) } : null,
    afterSalesRequests: reqs.map((r) => ({ ...r, photos: photos.filter((p) => p.afterSalesRequestId === r.id).map((p) => ({ id: p.id, href: `/minha-conta/anexos/${p.id}` })),
      canAddPhotos: r.type === "return" && (r.active || returns.some((rc) => !["resolved", "cancelled"].includes(rc.status))) })),
    returns: publicReturns,
    returnInstructions: instructions.trim() ? instructions.trim().slice(0, 1000) : null,
    // estornos do pedido fora de devolução (ex.: cancelamento) — só situação e valor
    otherRefunds: refunds.filter((x) => !x.returnCaseId && x.status !== "failed").map((x) => ({ amountCents: x.amountCents, label: REFUND_STATUS_LABEL[x.status]?.public ?? "", at: x.createdAt })),
    photoLimit: returnsConfig.attachments.maxFiles,
    eligibility: { cancel: canRequest("cancel", elig), return: canRequest("return", elig) },
    documents: hide ? [] : o.documents.map((d) => ({ id: d.id, kind: d.kind as "nfe_danfe" | "nfe_xml", title: d.title, number: d.number, issuedAt: d.issuedAt, isTestFixture: d.source === "test_fixture" })),
  };
}

/**
 * Documento para download: o documento tem de ser de um pedido DESTE cliente, feito com a conta (R-87: pedido feito sem entrar
 * na conta não entrega nota fiscal à conta). Outro caso → null (404 genérico).
 */
export async function getCustomerDocument(customerId: string, rawId: unknown) {
  const id = z.string().uuid().safeParse(rawId);
  if (!id.success) return null;
  return db.orderDocument.findFirst({ where: { id: id.data, source: { in: visibleSources() }, order: { customerId, placedWithoutAccount: false } },
    select: { storageKey: true, contentType: true, kind: true, number: true, order: { select: { number: true } } } });
}

// ---------------------------------------------------------------- dados e endereços
const profileLimiter = createRateLimiter(customerAccount.rate.profilePerCustomer);
const profileSchema = z.object({
  name: z.string().trim().min(2, "Informe seu nome.").max(120).refine((v) => !hasControlChars(v), "O nome tem um caractere que não pode ser usado."),   // B-6 (Google, 23/10)
  phone: z.string().trim().max(20).transform((v) => v.replace(/\D/g, "")).refine((v) => v === "" || (v.length >= 10 && v.length <= 13), "Informe um telefone com DDD.").transform((v) => v || null),
}).strict();

/** Nome e telefone. E-mail NÃO muda por aqui (exige fluxo com verificação — fora desta etapa). */
export async function updateCustomerProfile(customerId: string, raw: unknown) {
  if (!profileLimiter.hit(`perfil:${customerId}`).allowed) throw new ValidationError("Muitas alterações seguidas. Tente de novo em alguns minutos.");
  const input = profileSchema.parse(raw);
  await db.$transaction(async (tx) => {
    await tx.customer.update({ where: { id: customerId }, data: input });
    await audit({ actorType: "customer", actorId: customerId, action: "customer.profile_updated", entityType: "customer", entityId: customerId, after: { fields: Object.keys(input) } }, tx);
  });
}

/** Endereços SALVOS (cadastro mutável) — nunca o endereço de um pedido (esse é snapshot e não muda). */
export async function listCustomerAddresses(customerId: string) {
  return db.address.findMany({ where: { customerId }, select: { id: true, recipient: true, zip: true, street: true, number: true, complement: true, district: true, city: true, state: true, isDefault: true }, orderBy: [{ isDefault: "desc" }, { id: "asc" }], take: 20 });
}
export async function removeCustomerAddress(customerId: string, rawId: unknown) {
  const id = z.string().uuid().parse(rawId);
  const r = await db.address.deleteMany({ where: { id, customerId } });   // só o próprio
  if (r.count) await audit({ actorType: "customer", actorId: customerId, action: "customer.address_removed", entityType: "customer", entityId: customerId });
  return r.count > 0;
}
