/**
 * Retirada expressa — leituras com banco (parte B): fatos do carrinho para a cotação, a linha do pedido e o cartão da página do pedido. O CHAMADOR já provou o acesso ao
 * pedido (R-71/R-87). Revelar é sempre uma leitura calculada (`pickupGateOpen`), nunca um campo ligado; qualquer falha de leitura = fechado (§3.2).
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { env } from "@config/env";
import { pickupExpressStatus } from "./status";
import { PICKUP_EXPRESS_PROVIDER, pickupExpressConfig as cfg } from "@config/pickup-express";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { audit } from "@/modules/audit/audit.service";
import { getSetting } from "@/modules/settings/settings.service";
import { getStock, physicalNeeds } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { OFFER_PACKAGE_FIELDS, PRODUCT_DIMENSION_FIELDS, offerPackage } from "@/modules/shipping/offer-package";
import { codeMatches, fitsMotorcycle, pickupCode, pickupGateReason, pickupOptionText, pickupRegionLine, pickupSchedule, pickupWhatsappText, usableSecret, type PickupFacts, type PickupGateReason } from "./model";

/** Endereço de retirada: o mesmo campo do "Retirar na loja" (§10.10). Placeholder ou vazio = sem endereço. */
export async function pickupAddress(): Promise<string | null> {
  const a = await getSetting<string>("store.pickup_address", "");
  return a && !a.startsWith("[CONFIGURAR") ? a : null;
}

/** Feriados e dias fechados (§4.4): uma data AAAA-MM-DD por linha, no fuso da loja. Valor estranho é ignorado (a gravação já recusa). */
export async function pickupClosedDates(): Promise<string[]> {
  const v = await getSetting<unknown>("pickup.express.closed_dates", "");
  return typeof v === "string" ? v.split("\n").map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
}

/** Decisão 16: a região mostrada antes de pagar. Fonte única; sem valor no banco, o padrão aprovado pelo dono. */
export async function pickupRegion(): Promise<string> {
  const v = await getSetting<unknown>("pickup.express.region", cfg.defaultRegion);
  return typeof v === "string" && v.trim() ? v.trim() : cfg.defaultRegion;
}

/** Vitrine (§2.2): chave ligada, segredo E endereço — a mesma condição do provedor. Fora disso, nada aparece. */
export async function pickupExpressPublic(): Promise<boolean> {
  return (await pickupExpressStatus()).active && !!(await pickupAddress());
}

/** Estimativa na página do produto: os mesmos fatos do carrinho, para uma oferta. */
export async function pickupFactsForOffer(offerId: string, quantity: number): Promise<PickupFacts> {
  const offer = await db.productOffer.findUniqueOrThrow({ where: { id: offerId }, select: { ...OFFER_PACKAGE_FIELDS, productId: true, product: { select: { name: true, ...PRODUCT_DIMENSION_FIELDS } } } });
  const p = offer.product;
  const complete = offerPackage(offer) !== null;                                  // R-216: pacote do painel ou unidade × pacote
  let inStock = true;
  try {
    const needs = await physicalNeeds(db as unknown as Prisma.TransactionClient, [{ productId: offer.productId, baseUnits: quantity * offer.packQty }]);
    for (const [productId, q] of needs) if (q > (await getStock(productId)).available) inStock = false;
  } catch { inStock = false; }
  return { complete, inStock, missingItem: complete ? null : p.name, stockItem: inStock ? null : p.name };
}

/** Selo da página do produto (§2.2): só nas opções em estoque físico que cabem em moto, na quantidade mínima. Quem decide de verdade é o checkout. */
export async function pickupOfferBadge(slug: string, now = new Date()): Promise<{ offerIds: string[]; label: string | null }> {
  const none = { offerIds: [], label: null };
  if (!(await pickupExpressPublic())) return none;
  const product = await db.product.findFirst({ where: { slug, status: "active", deletedAt: null }, select: { ...PRODUCT_DIMENSION_FIELDS, offers: { where: { isActive: true }, select: { ...OFFER_PACKAGE_FIELDS, id: true, minQty: true } } } });
  const text = pickupOptionText(now, undefined, await pickupClosedDates());
  if (!product || !text) return none;
  const offerIds: string[] = [];
  for (const o of product.offers) {
    const v = offerPackage({ ...o, product });                                    // R-216: a mesma regra do carrinho
    const fit = fitsMotorcycle([{ weightGrams: v?.weightGrams ?? null, heightMm: v?.heightMm ?? null, widthMm: v?.widthMm ?? null, lengthMm: v?.lengthMm ?? null, quantity: o.minQty }]);
    if (fit.ok && (await pickupFactsForOffer(o.id, o.minQty)).inStock) offerIds.push(o.id);
  }
  return offerIds.length ? { offerIds, label: `Retirada expressa em SP, ${pickupRegionLine(await pickupRegion()).replace("Retirada na região", "região").replace(", São Paulo/SP", "")}: ${text.closed ? "veja o horário no checkout" : `pronto em até ${cfg.prepMinutes} min`}` } : none;
}

const ymdValid = (d: string) => { const t = new Date(`${d}T12:00:00Z`); return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; };
const configSchema = z.object({
  enabled: z.boolean(),
  arrivalNote: z.string().trim().max(300, "As instruções de chegada têm no máximo 300 caracteres.").refine((v) => !/(https?:|www\.)/i.test(v), "As instruções de chegada não podem ter endereço de site."),
  region: z.string().trim().min(2, "Informe a região (o bairro).").max(60, "A região tem no máximo 60 caracteres.").refine((v) => !/(https?:|www\.|\d{3})/i.test(v), "Na região vai só o bairro: sem endereço de site nem número.").optional(),
  closedDates: z.string().max(2000).transform((v) => [...new Set(v.split(/\r?\n/).map((d) => d.trim()).filter(Boolean))]).refine((l) => l.every(ymdValid), "Use uma data por linha, no formato AAAA-MM-DD."),
});
const CONFIG_ROWS = [
  { key: "pickup.express.arrival_note", value: "", type: "string" as const, group: "shipping", label: "Retirada expressa: instruções de chegada" },
  { key: "pickup.express.region", value: cfg.defaultRegion, type: "string" as const, group: "shipping", label: "Retirada expressa: região mostrada antes do pagamento" },
  { key: "pickup.express.closed_dates", value: "", type: "string" as const, group: "shipping", label: "Retirada expressa: dias fechados (AAAA-MM-DD, um por linha)" },
];

/** Frete → Retirada expressa (§4.4). A action pede o código do aplicativo. Tudo numa transação, com a auditoria de `updateSetting`. Horário e limites seguem em `config/pickup-express.ts`. */
export async function setPickupExpressConfig(user: SessionUser, raw: unknown) {
  requirePermission(user, "settings.write");
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Confira os dados.", "pickupExpress");
  const i = parsed.data;
  await db.$transaction(async (tx) => {
    await tx.setting.createMany({ data: [{ key: cfg.enabledKey, value: false, type: "boolean", group: "shipping", label: "Retirada expressa por app (Uber/99/motoboy) — ligada" }, ...CONFIG_ROWS], skipDuplicates: true });   // banco antigo, sem o seed novo
    await updateSetting(user, cfg.enabledKey, i.enabled, tx);
    await updateSetting(user, "pickup.express.arrival_note", i.arrivalNote, tx);
    await updateSetting(user, "pickup.express.closed_dates", i.closedDates.join("\n"), tx);
    if (i.region) await updateSetting(user, "pickup.express.region", i.region, tx);
  });
}

/** O que a tela de Frete mostra. */
export async function pickupExpressSettings(user: SessionUser) {
  requirePermission(user, "settings.write");
  const [st, address, closedDates, arrivalNote, region, pending] = await Promise.all([pickupExpressStatus(), pickupAddress(), pickupClosedDates(), getSetting<string>("pickup.express.arrival_note", ""), pickupRegion(), pickupPendingCount()]);
  return { enabled: st.switchOn, active: st.active && !!address, secretOk: st.secretOk, addressOk: !!address, closedDates, arrivalNote: arrivalNote ?? "", region, pending };
}

/** O que a cotação não sabe sozinha: todo item tem medidas e estoque físico (mesma fonte do checkout; encomenda não sai em 60 min). */
export async function pickupFactsForCart(cartToken: string): Promise<PickupFacts> {
  const items = await db.cartItem.findMany({ where: { cart: { sessionToken: cartToken } }, select: { quantity: true, offer: { select: { ...OFFER_PACKAGE_FIELDS, productId: true, product: { select: { name: true, ...PRODUCT_DIMENSION_FIELDS } } } } } });
  const missing = items.find((i) => offerPackage(i.offer) === null);              // R-216
  let stockItem: string | null = null; let inStock = items.length > 0;
  try {
    const needs = await physicalNeeds(db as unknown as Prisma.TransactionClient, items.map((i) => ({ productId: i.offer.productId, baseUnits: i.quantity * i.offer.packQty })));
    for (const [productId, quantity] of needs) {
      if (quantity <= (await getStock(productId)).available) continue;
      inStock = false; stockItem = items.find((i) => i.offer.productId === productId)?.offer.product.name ?? null;
      break;
    }
  } catch { inStock = false; }   // kit sem composição, leitura que falhou: fica de fora (o checkout recusa o kit com o motivo)
  return { complete: !missing, inStock, missingItem: missing?.offer.product.name ?? null, stockItem };
}

/** Linha da retirada, na transação do pedido (§7.1): pedido e linha nascem juntos ou nenhum dos dois existe. */
export function createPickupHandoff(tx: Prisma.TransactionClient, orderId: string, termsAcceptedAt: Date) {
  return tx.pickupHandoff.create({ data: { orderId, termsAcceptedAt } });
}

const ORDER_SELECT = { number: true, status: true, paidAt: true, settledPaymentId: true, shippingSelected: true, settledPayment: { select: { status: true } }, pickupHandoff: { select: { status: true, codeVersion: true, collectedAt: true } } } as const;
type GateOrder = { status: string; settledPaymentId: string | null; settledPayment: { status: string } | null };

/** §3.2, com o que barra a expedição hoje (R-37, R-38, disputa do Checkout Pro, cancelamento pedido): a mesma leitura para a página, o painel e a entrega. */
async function gateReason(tx: Prisma.TransactionClient, orderId: string, o: GateOrder): Promise<PickupGateReason | null> {
  const { orderFulfillmentBlocks, shippingHold } = await import("@/modules/orders/orders.service");
  const blocks = await orderFulfillmentBlocks(tx, orderId);
  const hold = await shippingHold(tx, orderId);
  const openExceptions = await tx.paymentException.count({ where: { orderId, status: "open" } });
  return pickupGateReason({ status: o.status, settledPaymentId: o.settledPaymentId, settledPaymentStatus: o.settledPayment?.status ?? null, refundBlock: blocks.refund, chargeBlock: blocks.checkoutCharge, cancelRequested: !!hold, openExceptions });
}
/** Só leitura, fora da entrega: linha presa ou leitura que falhou → "unknown" (fechado), nunca aberto por suposição. */
async function readGate(orderId: string, o: GateOrder): Promise<PickupGateReason | "unknown" | null> {
  try {
    return await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;   // SET não aceita parâmetro: texto fixo, sem entrada externa
      return gateReason(tx, orderId, o);
    }, { timeout: 10_000, maxWait: 5_000 });
  } catch { return "unknown"; }
}
const gateOpenFor = async (orderId: string, o: GateOrder) => (await readGate(orderId, o)) === null;

export type PickupCard =
  | { state: "awaiting" }
  /** Pago, mas algo pede conferência humana: nem código nem endereço. */
  | { state: "review" }
  | { state: "ready"; orderNumber: string; code: string; address: string; arrivalNote: string | null; schedule: ReturnType<typeof pickupSchedule>; staleDays: number | null; whatsappText: string }
  | { state: "collected"; collectedAt: Date };

/** Cartão da página do pedido; `null` = não é retirada expressa, ou pedido encerrado. Depois do pagamento, a chave desligada não tira o código de quem já pagou (§7.4). */
export async function pickupCardForOrder(orderId: string, now = new Date()): Promise<PickupCard | null> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: ORDER_SELECT });
  const h = o?.pickupHandoff;
  if (!o || !h || (o.shippingSelected as { provider?: unknown } | null)?.provider !== PICKUP_EXPRESS_PROVIDER) return null;
  if (h.status === "collected" && h.collectedAt) return { state: "collected", collectedAt: h.collectedAt };
  if (o.status === "awaiting_payment") return { state: "awaiting" };
  if (o.status !== "paid" && o.status !== "preparing") return null;
  const secret = env.PICKUP_CODE_SECRET;
  const open = await gateOpenFor(orderId, o);
  const address = await pickupAddress();
  if (!open || !usableSecret(secret) || !address || !o.paidAt) return { state: "review" };
  const days = Math.floor((now.getTime() - o.paidAt.getTime()) / 86_400_000);
  const note = await getSetting<string>("pickup.express.arrival_note", "");
  return { state: "ready", orderNumber: String(o.number), code: pickupCode(secret, orderId, h.codeVersion), address, arrivalNote: note || null, schedule: pickupSchedule(o.paidAt, now, undefined, await pickupClosedDates()), staleDays: days >= cfg.staleDays ? days : null, whatsappText: pickupWhatsappText(String(o.number)) };
}

/** "Retirar na loja" antigo (§10.11): o endereço, sem código, com a mesma regra. `null` = outra entrega, ou ainda não aprovado. `shipped`: o painel antigo usa enviado para "pode retirar". */
export async function pickupAddressForOrder(orderId: string): Promise<string | null> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: ORDER_SELECT });
  if (!o || (o.shippingSelected as { provider?: unknown } | null)?.provider !== "pickup") return null;
  const open = await gateOpenFor(orderId, o.status === "shipped" ? { ...o, status: "preparing" } : o);
  return open ? pickupAddress() : null;
}

// ------------------------------------------------------------------ parte C: entrega ao motorista (plano §3.3, §4.2, §4.3)
const NOT_EXPRESS = "Este pedido não é de retirada expressa.";
const GATE_TEXT: Record<PickupGateReason | "unknown", string> = {
  payment: "O pagamento deste pedido não está aprovado, ou já teve estorno. Não entregue.",
  refund: "Há estorno deste pedido ainda não concluído no sistema. Não entregue: confira o estorno primeiro.",
  charge: "O pagamento deste pedido está em disputa no Mercado Pago, ou deixou de passar na conferência. Não entregue até a revisão.",
  cancel: "O cliente pediu o cancelamento deste pedido. Não entregue: resolva a solicitação primeiro.",
  exception: "Este pedido tem um pagamento que exige ação (sem estoque ou sem vínculo). Não entregue: resolva a exceção primeiro.",
  unknown: "Não foi possível conferir o pagamento agora. Não entregue: tente de novo em instantes.",
};
const HIGH_VALUE_TEXT = `Pedido acima de ${cfg.highValueCents / 100} reais: marque que confirmou com o cliente pelo WhatsApp antes de entregar.`;

type Row = { status: string; code_version: number; failed_attempts: number; locked_at: Date | null; collected_at: Date | null };
const lockHandoff = async (tx: Prisma.TransactionClient, orderId: string) => (await tx.$queryRaw<Row[]>`SELECT status, code_version, failed_attempts, locked_at, collected_at FROM pickup_handoffs WHERE order_id = ${orderId}::uuid FOR UPDATE`)[0] ?? null;

export type PickupCollectResult = { outcome: "collected"; collectedAt: Date } | { outcome: "already"; collectedAt: Date | null } | { outcome: "wrong"; attempts: number; locked: boolean } | { outcome: "locked" };

/**
 * §4.3: o ÚNICO caminho de um pedido de retirada expressa para "entregue". Uma transação com o pedido e a linha travados: revalida tudo sob a trava; só o código certo entrega.
 * Tentativa errada é gravada (transação confirmada, sem lançar), nunca o que foi digitado. Estoque não muda: foi baixado no pagamento. E-mail só depois do commit.
 */
export async function collectPickup(user: SessionUser, orderId: string, typed: string, opts: { highValueConfirmed?: boolean } = {}): Promise<PickupCollectResult> {
  requirePermission(user, "orders.status");
  const digits = String(typed ?? "").replace(/\s/g, "");
  if (!new RegExp(`^\\d{${cfg.codeDigits}}$`).test(digits)) throw new ValidationError(`Digite os ${cfg.codeDigits} dígitos que o motorista falou.`, "code");
  const { lockOrder } = await import("@/modules/orders/orders.service");
  const out = await db.$transaction(async (tx): Promise<PickupCollectResult> => {
    const locked = await lockOrder(tx, orderId);
    if (!locked) throw new NotFoundError("Pedido");
    const h = await lockHandoff(tx, orderId);
    if (!h) throw new ValidationError(NOT_EXPRESS, "code");
    if (h.status === "collected") return { outcome: "already", collectedAt: h.collected_at };
    const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, totalCents: true, settledPaymentId: true, settledPayment: { select: { status: true } } } });
    const reason = await gateReason(tx, orderId, o);
    if (reason) throw new ConflictError(GATE_TEXT[reason], "status");
    if (h.locked_at) return { outcome: "locked" };
    const secret = env.PICKUP_CODE_SECRET;
    if (!usableSecret(secret)) throw new ConflictError("O segredo do código não está configurado no servidor. Não entregue: avise o responsável pelo servidor.", "status");
    const highValue = o.totalCents > cfg.highValueCents;
    if (highValue && !opts.highValueConfirmed) throw new ConflictError(HIGH_VALUE_TEXT, "code");
    const now = new Date();
    if (!codeMatches(secret, orderId, h.code_version, digits)) {
      const attempts = h.failed_attempts + 1; const lockedNow = attempts >= cfg.maxCodeAttempts;
      await tx.pickupHandoff.update({ where: { orderId }, data: { failedAttempts: attempts, ...(lockedNow ? { lockedAt: now } : {}) } });
      await audit({ actorType: "user", actorId: user.id, action: "order.pickup.code_failed", entityType: "order", entityId: orderId, after: { attempts, locked: lockedNow } }, tx);
      return { outcome: "wrong", attempts, locked: lockedNow };
    }
    await tx.order.update({ where: { id: orderId }, data: { status: "delivered", shippedAt: now, deliveredAt: now } });
    await tx.pickupHandoff.update({ where: { orderId }, data: { status: "collected", collectedAt: now, collectedByUserId: user.id, ...(highValue ? { highValueConfirmedAt: now, highValueConfirmedBy: user.id } : {}) } });
    await audit({ actorType: "user", actorId: user.id, action: "order.pickup.collected", entityType: "order", entityId: orderId, before: { status: o.status }, after: { status: "delivered", at: now.toISOString(), highValueConfirmed: highValue } }, tx);
    await audit({ actorType: "user", actorId: user.id, action: "order.status.delivered", entityType: "order", entityId: orderId, before: { status: o.status }, after: { status: "delivered", note: "retirada expressa, confirmada com o código" } }, tx);
    return { outcome: "collected", collectedAt: now };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 20_000 });
  if (out.outcome === "collected") {
    const { sendOrderEmail } = await import("@/modules/notifications/notifications.service");
    await sendOrderEmail(orderId, "order_delivered").catch(() => undefined);   // falha de e-mail não desfaz a entrega
  }
  return out;
}

/** §3.3: "gerar código novo" (a action pede o código do aplicativo). O antigo deixa de valer na hora; zera as tentativas e desbloqueia. Nunca mostra o código ao painel. */
export async function resetPickupCode(user: SessionUser, orderId: string) {
  requirePermission(user, "orders.status");
  const { lockOrder } = await import("@/modules/orders/orders.service");
  await db.$transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (!o) throw new NotFoundError("Pedido");
    const h = await lockHandoff(tx, orderId);
    if (!h) throw new ValidationError(NOT_EXPRESS, "code");
    if (h.status === "collected" || (o.status !== "paid" && o.status !== "preparing")) throw new ConflictError("Só dá para gerar código novo em pedido pago e ainda não retirado.", "status");
    await tx.pickupHandoff.update({ where: { orderId }, data: { codeVersion: h.code_version + 1, failedAttempts: 0, lockedAt: null } });
    await audit({ actorType: "user", actorId: user.id, action: "order.pickup.code_reset", entityType: "order", entityId: orderId, before: { codeVersion: h.code_version, attempts: h.failed_attempts, locked: !!h.locked_at }, after: { codeVersion: h.code_version + 1 } }, tx);
  });
}

/** "Separei os itens": `paid → preparing` pelo caminho que já existe (com todas as barreiras); a linha só registra a hora. */
export async function markPickupReady(user: SessionUser, orderId: string) {
  const { changeOrderStatus } = await import("@/modules/orders/orders.service");
  const r = await changeOrderStatus(user, orderId, "preparing");
  await db.pickupHandoff.updateMany({ where: { orderId, status: "pending" }, data: { status: "ready", readyAt: new Date() } });
  return r;
}

export type PickupPanel = { orderStatus: string; paidAt: Date | null; note: string | null; attempts: number; attemptsLeft: number; locked: boolean; blockedReason: string | null; highValue: boolean; collected: { at: Date; by: string | null } | null };

/** Bloco "Entrega ao motorista" (§4.2): nunca traz o código. `null` = pedido sem retirada expressa. */
export async function pickupPanelForOrder(user: SessionUser, orderId: string): Promise<PickupPanel | null> {
  requirePermission(user, "orders.read");
  const o = await db.order.findUnique({ where: { id: orderId }, select: { status: true, paidAt: true, totalCents: true, settledPaymentId: true, settledPayment: { select: { status: true } },
    pickupHandoff: { select: { status: true, failedAttempts: true, lockedAt: true, collectedAt: true, pickupPersonNote: true, collectedBy: { select: { name: true } } } } } });
  const h = o?.pickupHandoff;
  if (!o || !h) return null;
  const collected = h.status === "collected" && h.collectedAt ? { at: h.collectedAt, by: h.collectedBy?.name ?? null } : null;
  const reason = collected ? null : await readGate(orderId, o);
  return { orderStatus: o.status, paidAt: o.paidAt, note: h.pickupPersonNote, attempts: h.failedAttempts, attemptsLeft: Math.max(0, cfg.maxCodeAttempts - h.failedAttempts), locked: !!h.lockedAt, blockedReason: reason ? GATE_TEXT[reason] : null, highValue: o.totalCents > cfg.highValueCents, collected };
}

/** Retiradas pagas e não entregues: a fila do painel e o aviso do M-1 (trocar o segredo muda estes códigos). */
export async function pickupPendingCount() {
  const { PICKUP_WAITING_WHERE } = await import("@/modules/orders/orders.service");
  return db.order.count({ where: PICKUP_WAITING_WHERE });
}
/** Fila do painel (§4.1): a mesma condição do filtro da lista. */
export async function pickupWaitingCount(user: SessionUser) {
  requirePermission(user, "orders.read");
  return pickupPendingCount();
}
