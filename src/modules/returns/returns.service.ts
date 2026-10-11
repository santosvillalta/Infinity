/**
 * DEVOLUÇÃO OPERACIONAL (Etapa 25.3/25.4). Solicitação aprovada ≠ devolução; devolução autorizada ≠ mercadoria enviada;
 * recebida ≠ inspecionada; inspecionada ≠ estoque. Cada passo é uma AÇÃO EXPLÍCITA de uma pessoa:
 *   autorizar (cria a devolução, itens e quantidades) → envio reverso (etiqueta do provider OU registro manual)
 *   → receber (quantidade real por item, divergência registrada) → inspecionar (condição + decisão POR QUANTIDADE)
 *   → quarentena liberada/descartada.
 * Estoque vendável SÓ volta por decisão `restock`/`quarantine_release` → 1 movimento `return_` por decisão (índice único).
 * Nenhuma ação daqui estorna dinheiro (ver payments/refunds.service) nem mexe no status do pedido.
 * Travas: ORDEM DE LOCK (config/logistics.ts) — pedido → devolução → envio reverso → produtos.
 */
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { recordServerEvent } from "@/modules/analytics/collect";
import { sendReturnEmail } from "@/modules/notifications/notifications.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { getLogisticsProvider, reverseLabelProviders, safeTrackingUrl, selectableTrackingProviders } from "@/modules/shipping/logistics.registry";
import { orderHasLeftStock } from "@/modules/payments/payments.service";
import { canReturnTransition, INSPECTION_DECISIONS, QUARANTINE_DECISIONS, RETURN_CONDITIONS, returnsConfig, type ReturnStatus } from "@config/returns";
import { logisticsConfig } from "@config/logistics";
import { canAccessOrder, type OrderAccess } from "@/modules/orders/order-access";

type Tx = Prisma.TransactionClient;
const uuid = z.string().uuid();
const key = z.string().min(8).max(80);

async function lockOrderAndCase(tx: Tx, returnCaseId: string) {
  const rc0 = await tx.returnCase.findUnique({ where: { id: returnCaseId }, select: { orderId: true } });
  if (!rc0) throw new NotFoundError("Devolução");
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${rc0.orderId}::uuid FOR UPDATE`;
  const [rc] = await tx.$queryRaw<{ id: string; status: ReturnStatus; version: number; order_id: string; after_sales_request_id: string }[]>`
    SELECT id, status, version, order_id, after_sales_request_id FROM return_cases WHERE id = ${returnCaseId}::uuid FOR UPDATE`;
  return rc;
}

/** Totais por item a partir do LEDGER de decisões (fonte única). */
export function itemTotals(item: { quantityExpected: number; quantityReceived: number | null; decisions: { kind: string; quantity: number }[] }) {
  const sum = (k: string) => item.decisions.filter((d) => d.kind === k).reduce((s, d) => s + d.quantity, 0);
  const restock = sum("restock"), quarantine = sum("quarantine"), damaged = sum("damaged"), released = sum("quarantine_release"), discarded = sum("quarantine_discard");
  const received = item.quantityReceived;
  const decided = restock + quarantine + damaged;
  return { expected: item.quantityExpected, received, missing: received == null ? null : Math.max(0, item.quantityExpected - received),
    restock, quarantine, damaged, released, discarded, quarantineOpen: quarantine - released - discarded,
    undecided: received == null ? null : received - decided, sellableReturned: restock + released };
}

// ------------------------------------------------------------------ autorizar
export const authorizeSchema = z.object({
  requestId: uuid,
  items: z.array(z.object({ orderItemId: uuid, quantity: z.coerce.number().int().positive() }).strict()).min(1).max(50),
}).strict();

/** Cria a devolução operacional a partir de uma solicitação de DEVOLUÇÃO APROVADA. Idempotente: 1 por solicitação. */
export async function authorizeReturn(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.status");
  const i = authorizeSchema.parse(raw);
  if (new Set(i.items.map((x) => x.orderItemId)).size !== i.items.length) throw new ValidationError("Item repetido.", "items");
  const req0 = await db.afterSalesRequest.findUnique({ where: { id: i.requestId }, select: { orderId: true } });
  if (!req0) throw new NotFoundError("Solicitação");
  const out = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${req0.orderId}::uuid FOR UPDATE`;
    const [req] = await tx.$queryRaw<{ id: string; type: string; status: string; customer_id: string; order_id: string }[]>`
      SELECT id, type, status, customer_id, order_id FROM after_sales_requests WHERE id = ${i.requestId}::uuid FOR UPDATE`;
    const existing = await tx.returnCase.findUnique({ where: { afterSalesRequestId: req.id }, select: { id: true } });
    if (existing) return { id: existing.id, created: false };
    if (req.type !== "return") throw new ConflictError("Só solicitações de DEVOLUÇÃO geram devolução operacional.", "requestId");
    if (req.status !== "approved") throw new ConflictError("Aprove a solicitação antes de autorizar a devolução.", "requestId");
    const orderItems = await tx.orderItem.findMany({ where: { orderId: req.order_id }, select: { id: true, quantity: true } });
    // quantidade já em devolução (casos não cancelados) — nunca devolver mais do que foi comprado
    const inReturn = await tx.returnItem.groupBy({ by: ["orderItemId"], where: { returnCase: { orderId: req.order_id, status: { not: "cancelled" } } }, _sum: { quantityExpected: true } });
    for (const it of i.items) {
      const oi = orderItems.find((x) => x.id === it.orderItemId);
      if (!oi) throw new NotFoundError("Item do pedido");
      const already = inReturn.find((x) => x.orderItemId === it.orderItemId)?._sum.quantityExpected ?? 0;
      if (it.quantity > oi.quantity - already) throw new ValidationError(`Quantidade acima do disponível para devolução (máximo ${Math.max(0, oi.quantity - already)}).`, "items");
    }
    const rc = await tx.returnCase.create({ data: { orderId: req.order_id, afterSalesRequestId: req.id, customerId: req.customer_id, authorizedBy: user.id,
      items: { create: i.items.map((x) => ({ orderItemId: x.orderItemId, quantityExpected: x.quantity })) } }, select: { id: true } });
    await audit({ actorType: "user", actorId: user.id, action: "return.authorized", entityType: "return_case", entityId: rc.id,
      before: null, after: { orderId: req.order_id, requestId: req.id, items: i.items } }, tx);
    return { id: rc.id, created: true };
  });
  if (out.created) {
    // pedido já saiu? (só informativo — a autorização é decisão humana; o dado fica na auditoria)
    await recordServerEvent({}, { type: "return_authorized", meta: { items: i.items.length, left: (await orderHasLeftStock(req0.orderId)) ? 1 : 0 } });
    await sendReturnEmail(out.id, "authorized").catch(() => undefined);
  }
  return out;
}

// ------------------------------------------------------------------ envio reverso
export const reverseShipmentSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("provider"), returnCaseId: uuid, providerId: z.string().max(40), idempotencyKey: key }).strict(),
  z.object({ mode: z.literal("manual"), returnCaseId: uuid, carrier: z.string().trim().min(2).max(40), serviceName: z.string().trim().max(60).optional(),
    trackingCode: z.string().trim().max(60).optional(), trackingProvider: z.string().trim().max(40).optional(), idempotencyKey: key }).strict(),
]);

/**
 * Etiqueta reversa (provider) ou registro manual (ex.: código de postagem reversa dado ao cliente por telefone).
 * Provider: a LINHA é reservada antes (índice único: 1 envio vivo por devolução → clique duplo não gera 2 etiquetas);
 * a chamada externa acontece FORA da transação, com a chave da linha; falha → linha cancelada (nada simulado).
 */
export async function createReturnShipment(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.status");
  const i = reverseShipmentSchema.parse(raw);
  if (i.mode === "provider" && !reverseLabelProviders().some((p) => p.id === i.providerId)) throw new ValidationError("Etiqueta reversa indisponível para esta opção.", "providerId");
  if (i.mode === "manual" && i.trackingProvider && !selectableTrackingProviders().some((p) => p.id === i.trackingProvider)) throw new ValidationError("Rastreio automático indisponível para esta opção.", "trackingProvider");
  const reserved = await db.$transaction(async (tx) => {
    const rc = await lockOrderAndCase(tx, i.returnCaseId);                                       // lock ANTES da chave
    const again = await tx.returnShipment.findUnique({ where: { idempotencyKey: i.idempotencyKey } });
    if (again) return { row: again, reused: true };
    if (!["authorized", "in_transit"].includes(rc.status)) throw new ConflictError("Esta devolução não aceita mais envio reverso.", "returnCaseId");
    const live = await tx.returnShipment.findFirst({ where: { returnCaseId: rc.id, status: { not: "cancelled" } } });
    if (live) return { row: live, reused: true };                                                   // já existe: não cria outra
    const provider = i.mode === "provider" ? getLogisticsProvider(i.providerId)! : null;
    const row = await tx.returnShipment.create({ data: {
      returnCaseId: rc.id, idempotencyKey: i.idempotencyKey, createdBy: user.id,
      ...(i.mode === "provider"
        ? { provider: provider!.displayName, source: provider!.isFixture ? "test_fixture" : "provider", trackingProvider: provider!.capabilities.track ? provider!.id : null }
        : { provider: i.carrier, serviceName: i.serviceName ?? null, trackingCode: i.trackingCode ?? null, trackingProvider: i.trackingProvider ?? null, source: "manual",
            status: i.trackingCode ? "posted" : "label_created" }),
    } });
    await audit({ actorType: "user", actorId: user.id, action: "return.shipment.created", entityType: "return_case", entityId: rc.id,
      after: { returnShipmentId: row.id, mode: i.mode, provider: row.provider } }, tx);
    if (i.mode === "manual" && i.trackingCode && rc.status === "authorized") {
      await tx.returnCase.update({ where: { id: rc.id }, data: { status: "in_transit", updatedAt: new Date(), version: { increment: 1 } } });
      await audit({ actorType: "user", actorId: user.id, action: "return.status.in_transit", entityType: "return_case", entityId: rc.id, before: { status: "authorized" }, after: { status: "in_transit" } }, tx);
    }
    return { row, reused: false };
  });
  if (reserved.reused || i.mode === "manual") return { id: reserved.row.id, reused: reserved.reused };

  // chamada externa (etiqueta pode ser COBRADA): fora da transação, chave = id da linha
  const provider = getLogisticsProvider(i.providerId)!;
  const rc = await db.returnCase.findUniqueOrThrow({ where: { id: i.returnCaseId }, select: { order: { select: { number: true } }, items: { select: { quantityExpected: true, orderItem: { select: { nameSnapshot: true } } } } } });
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), logisticsConfig.providerTimeoutMs);
  const res = await provider.createReturnLabel!({ returnCaseId: i.returnCaseId, idempotencyKey: `return-label-${reserved.row.id}`, orderNumber: String(rc.order.number),
    items: rc.items.map((x) => ({ name: x.orderItem.nameSnapshot, quantity: x.quantityExpected })) }, ctl.signal).catch(() => ({ ok: false as const, error: ctl.signal.aborted ? "timeout" as const : "unavailable" as const }))
    .finally(() => clearTimeout(timer));
  if (!res.ok) {
    await db.returnShipment.update({ where: { id: reserved.row.id }, data: { status: "cancelled", trackingError: res.error, updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "return.shipment.failed", entityType: "return_case", entityId: i.returnCaseId, after: { returnShipmentId: reserved.row.id, error: res.error } });
    throw new ConflictError("Não foi possível gerar a etiqueta agora. Nada foi criado — tente de novo ou registre o envio manualmente.", "providerId");
  }
  let labelKey: string | null = null;
  if (res.label) {
    labelKey = `returns/${i.returnCaseId}/${reserved.row.id}.${res.label.contentType === "application/pdf" ? "pdf" : "png"}`;
    await getPrivateFileStorage().put(labelKey, res.label.body);
  }
  await db.returnShipment.update({ where: { id: reserved.row.id }, data: { externalId: res.externalId, trackingCode: res.trackingCode, serviceName: res.serviceName,
    labelStorageKey: labelKey, labelContentType: res.label?.contentType ?? null, trackingUrl: safeTrackingUrl(res.trackingUrl ?? null, provider.id), expiresAt: res.expiresAt ?? null, updatedAt: new Date() } });
  await audit({ actorType: "user", actorId: user.id, action: "return.label.created", entityType: "return_case", entityId: i.returnCaseId, after: { returnShipmentId: reserved.row.id, hasLabel: !!labelKey, fixture: provider.isFixture } });
  if (labelKey) await sendReturnEmail(i.returnCaseId, "label_ready").catch(() => undefined);
  return { id: reserved.row.id, reused: false };
}

/** Cancela a devolução ainda não recebida. Etiqueta de provider REAL já emitida não é cancelada aqui (fica registrado). */
export async function cancelReturn(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.status");
  const i = z.object({ returnCaseId: uuid, version: z.coerce.number().int().min(1) }).strict().parse(raw);
  return db.$transaction(async (tx) => {
    const rc = await lockOrderAndCase(tx, i.returnCaseId);
    if (rc.status === "cancelled") return { changed: false };
    if (rc.version !== i.version) throw new ConflictError("Esta devolução foi alterada por outra pessoa. Atualize a página.", "version");
    if (!canReturnTransition(rc.status, "cancelled")) throw new ConflictError("Devolução já recebida não pode ser cancelada.", "status");
    const live = await tx.returnShipment.findFirst({ where: { returnCaseId: rc.id, status: { not: "cancelled" } }, select: { id: true, source: true } });
    if (live?.source === "provider") throw new ConflictError("Há etiqueta reversa emitida pela transportadora: cancele-a na transportadora antes (NEEDS_REVIEW — sem cancelamento automático).", "status");
    if (live) await tx.returnShipment.update({ where: { id: live.id }, data: { status: "cancelled", updatedAt: new Date() } });
    await tx.returnCase.update({ where: { id: rc.id }, data: { status: "cancelled", cancelledAt: new Date(), updatedAt: new Date(), version: { increment: 1 } } });
    await audit({ actorType: "user", actorId: user.id, action: "return.status.cancelled", entityType: "return_case", entityId: rc.id, before: { status: rc.status }, after: { status: "cancelled" } }, tx);
    return { changed: true };
  });
}

// ------------------------------------------------------------------ recebimento
export const receiveSchema = z.object({
  returnCaseId: uuid, version: z.coerce.number().int().min(1),
  items: z.array(z.object({ returnItemId: uuid, quantityReceived: z.coerce.number().int().min(0) }).strict()).min(1).max(50),
}).strict();

/** Pacote físico chegou: registra quantidade REAL por item. NÃO repõe estoque, NÃO estorna, NÃO conclui. */
export async function receiveReturn(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.status");
  const i = receiveSchema.parse(raw);
  const out = await db.$transaction(async (tx) => {
    const rc = await lockOrderAndCase(tx, i.returnCaseId);
    if (["received", "inspecting", "resolved"].includes(rc.status)) return { changed: false };       // já recebido (repetição/retry)
    if (rc.version !== i.version) throw new ConflictError("Esta devolução foi alterada por outra pessoa. Atualize a página.", "version");
    if (!canReturnTransition(rc.status, "received")) throw new ConflictError("Esta devolução não pode ser recebida agora.", "status");
    const items = await tx.returnItem.findMany({ where: { returnCaseId: rc.id }, select: { id: true, quantityExpected: true, orderItem: { select: { quantity: true } } } });
    if (items.length !== i.items.length || !items.every((it) => i.items.some((x) => x.returnItemId === it.id))) throw new ValidationError("Informe a quantidade recebida de TODOS os itens.", "items");
    for (const it of items) {
      const q = i.items.find((x) => x.returnItemId === it.id)!.quantityReceived;
      if (q > it.orderItem.quantity) throw new ValidationError("Quantidade recebida maior que a comprada — confira o pacote.", "items");
      await tx.returnItem.update({ where: { id: it.id }, data: { quantityReceived: q, updatedAt: new Date() } });
    }
    await tx.returnCase.update({ where: { id: rc.id }, data: { status: "received", receivedAt: new Date(), receivedBy: user.id, updatedAt: new Date(), version: { increment: 1 } } });
    await audit({ actorType: "user", actorId: user.id, action: "return.received", entityType: "return_case", entityId: rc.id, before: { status: rc.status },
      after: { status: "received", items: items.map((it) => ({ returnItemId: it.id, expected: it.quantityExpected, received: i.items.find((x) => x.returnItemId === it.id)!.quantityReceived })) } }, tx);
    return { changed: true };
  });
  if (out.changed) {
    const divergent = await db.returnItem.count({ where: { returnCaseId: i.returnCaseId, NOT: { quantityReceived: { equals: db.returnItem.fields.quantityExpected } } } });
    await recordServerEvent({}, { type: "return_received", meta: { divergent: divergent > 0 ? 1 : 0 } });
    await sendReturnEmail(i.returnCaseId, "received").catch(() => undefined);
  }
  return out;
}

// ------------------------------------------------------------------ inspeção e estoque
export const inspectSchema = z.object({
  returnItemId: uuid,
  condition: z.enum(RETURN_CONDITIONS.map((c) => c.code) as [string, ...string[]]).optional(),
  note: z.string().max(4000).optional(),
  decisions: z.array(z.object({ kind: z.enum(INSPECTION_DECISIONS), quantity: z.coerce.number().int().positive() }).strict()).max(3),
  idempotencyKey: key,
}).strict();

const cleanNote = (s: string | undefined) => (s ? s.replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, " ").trim().slice(0, returnsConfig.inspectionNoteMax) || null : null);

/** Cria o movimento `return_` de uma decisão (produto travado; idempotente pelo índice único da decisão). */
async function restockMovement(tx: Tx, user: SessionUser, decisionId: string, orderItem: { productId: string; packQtySnapshot: number }, quantity: number) {
  const p = await tx.product.findUnique({ where: { id: orderItem.productId }, select: { kind: true, bundleStockMode: true } });
  if (p?.kind === "bundle" && p.bundleStockMode === "from_components")
    throw new ValidationError("Kit com estoque pelos componentes: registre a volta de cada componente no Estoque (reposição automática de kit: NEEDS_REVIEW).", "decisions");
  await tx.$queryRaw`SELECT id FROM products WHERE id = ${orderItem.productId}::uuid FOR UPDATE`;
  const m = await tx.inventoryMovement.create({ data: { productId: orderItem.productId, type: "return_", quantity: quantity * orderItem.packQtySnapshot,
    referenceType: "return_decision", referenceId: decisionId, note: "devolução inspecionada", createdById: user.id } });
  await tx.returnItemDecision.update({ where: { id: decisionId }, data: { inventoryMovementId: m.id } });
  return m;
}

/**
 * Inspeção de UM item: condição + decisões por quantidade (restock/quarentena/danificado). A soma nunca passa do
 * RECEBIDO; o que sobra fica "análise necessária". Repetir com a mesma chave não duplica decisão nem movimento.
 * Voltar ao vendável exige também `inventory.write`.
 */
export async function inspectReturnItem(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.status");
  const i = inspectSchema.parse(raw);
  if (i.decisions.some((d) => d.kind === "restock")) requirePermission(user, "inventory.write");
  const item0 = await db.returnItem.findUnique({ where: { id: i.returnItemId }, select: { returnCaseId: true } });
  if (!item0) throw new NotFoundError("Item da devolução");
  const out = await db.$transaction(async (tx) => {
    const rc = await lockOrderAndCase(tx, item0.returnCaseId);                                   // lock ANTES da chave
    if (await tx.returnItemDecision.findFirst({ where: { idempotencyKey: { startsWith: `${i.idempotencyKey}:` } } })) return { reused: true, resolved: false };
    if (!i.decisions.length && await tx.auditLog.findFirst({ where: { action: "return.inspected", entityId: rc.id, after: { path: ["key"], equals: i.idempotencyKey } } })) return { reused: true, resolved: false };
    if (!["received", "inspecting"].includes(rc.status)) throw new ConflictError(rc.status === "resolved" ? "A inspeção desta devolução já foi concluída." : "Registre o recebimento antes de inspecionar.", "status");
    await tx.$queryRaw`SELECT id FROM return_items WHERE id = ${i.returnItemId}::uuid FOR UPDATE`;
    const item = await tx.returnItem.findUniqueOrThrow({ where: { id: i.returnItemId }, select: { quantityExpected: true, quantityReceived: true, condition: true, decisions: { select: { kind: true, quantity: true } }, orderItem: { select: { productId: true, packQtySnapshot: true } } } });
    const t = itemTotals(item);
    const add = i.decisions.reduce((s, d) => s + d.quantity, 0);
    if (add > (t.undecided ?? 0)) throw new ValidationError(`Decisões somam mais que o recebido sem decisão (${t.undecided ?? 0}).`, "decisions");
    if (i.condition || i.note) await tx.returnItem.update({ where: { id: i.returnItemId }, data: { ...(i.condition ? { condition: i.condition } : {}), ...(i.note ? { internalNote: cleanNote(i.note) } : {}), updatedAt: new Date() } });
    const before = await tx.inventoryMovement.aggregate({ where: { productId: item.orderItem.productId }, _sum: { quantity: true } });
    let n = 0;
    for (const d of i.decisions) {
      const dec = await tx.returnItemDecision.create({ data: { returnItemId: i.returnItemId, kind: d.kind, quantity: d.quantity, decidedBy: user.id, idempotencyKey: `${i.idempotencyKey}:${n++}` } });
      if (d.kind === "restock") await restockMovement(tx, user, dec.id, item.orderItem, d.quantity);
    }
    // devolução resolvida quando TODO item recebido tem decisão para tudo que chegou
    const all = await tx.returnItem.findMany({ where: { returnCaseId: rc.id }, select: { quantityExpected: true, quantityReceived: true, decisions: { select: { kind: true, quantity: true } } } });
    const done = all.every((x) => itemTotals(x).undecided === 0);
    const next: ReturnStatus = done ? "resolved" : "inspecting";
    if (next !== rc.status) await tx.returnCase.update({ where: { id: rc.id }, data: { status: next, ...(done ? { resolvedAt: new Date() } : {}), updatedAt: new Date(), version: { increment: 1 } } });
    const after = await tx.inventoryMovement.aggregate({ where: { productId: item.orderItem.productId }, _sum: { quantity: true } });
    await audit({ actorType: "user", actorId: user.id, action: "return.inspected", entityType: "return_case", entityId: rc.id,
      before: { status: rc.status, onHand: before._sum.quantity ?? 0 }, after: { status: next, returnItemId: i.returnItemId, condition: i.condition ?? item.condition, decisions: i.decisions, onHand: after._sum.quantity ?? 0, key: i.idempotencyKey } }, tx);
    return { reused: false, resolved: done && rc.status !== "resolved" };
  });
  if (!out.reused) await recordServerEvent({}, { type: "return_inspected", meta: { decisions: i.decisions.map((d) => d.kind), condition: i.condition ?? "none" } });
  if (out.resolved) await sendReturnEmail(item0.returnCaseId, "resolved").catch(() => undefined);
  return out;
}

export const quarantineSchema = z.object({ returnItemId: uuid, kind: z.enum(QUARANTINE_DECISIONS), quantity: z.coerce.number().int().positive(), note: z.string().max(500).optional(), idempotencyKey: key }).strict();

/** Sai da quarentena: liberar para venda (movimento) ou descartar (não vendável). Nunca mais do que está em quarentena. */
export async function resolveQuarantine(user: SessionUser, raw: unknown) {
  requirePermission(user, "orders.status");
  requirePermission(user, "inventory.write");
  const i = quarantineSchema.parse(raw);
  const item0 = await db.returnItem.findUnique({ where: { id: i.returnItemId }, select: { returnCaseId: true } });
  if (!item0) throw new NotFoundError("Item da devolução");
  return db.$transaction(async (tx) => {
    const rc = await lockOrderAndCase(tx, item0.returnCaseId);                                   // lock ANTES da chave
    const again = await tx.returnItemDecision.findUnique({ where: { idempotencyKey: i.idempotencyKey } });
    if (again) return { reused: true };
    await tx.$queryRaw`SELECT id FROM return_items WHERE id = ${i.returnItemId}::uuid FOR UPDATE`;
    const item = await tx.returnItem.findUniqueOrThrow({ where: { id: i.returnItemId }, select: { quantityExpected: true, quantityReceived: true, decisions: { select: { kind: true, quantity: true } }, orderItem: { select: { productId: true, packQtySnapshot: true } } } });
    const open = itemTotals(item).quarantineOpen;
    if (i.quantity > open) throw new ValidationError(`Só há ${open} em quarentena.`, "quantity");
    const dec = await tx.returnItemDecision.create({ data: { returnItemId: i.returnItemId, kind: i.kind, quantity: i.quantity, decidedBy: user.id, note: i.note ? cleanNote(i.note)?.slice(0, 500) : null, idempotencyKey: i.idempotencyKey } });
    if (i.kind === "quarantine_release") await restockMovement(tx, user, dec.id, item.orderItem, i.quantity);
    await audit({ actorType: "user", actorId: user.id, action: `return.${i.kind}`, entityType: "return_case", entityId: rc.id, after: { returnItemId: i.returnItemId, quantity: i.quantity } }, tx);
    return { reused: false };
  });
}

// ------------------------------------------------------------------ leitura
const returnSelect = {
  id: true, status: true, version: true, authorizedAt: true, receivedAt: true, resolvedAt: true, cancelledAt: true, orderId: true, afterSalesRequestId: true,
  items: { orderBy: { createdAt: "asc" as const }, select: { id: true, quantityExpected: true, quantityReceived: true, condition: true, internalNote: true,
    orderItem: { select: { id: true, nameSnapshot: true, skuSnapshot: true, offerLabelSnapshot: true, packQtySnapshot: true, quantity: true, productId: true } },
    decisions: { orderBy: { createdAt: "asc" as const }, select: { kind: true, quantity: true, createdAt: true, inventoryMovementId: true } } } },
  shipments: { orderBy: { createdAt: "desc" as const }, select: { id: true, provider: true, serviceName: true, trackingCode: true, trackingUrl: true, status: true, source: true,
    labelStorageKey: true, trackingProvider: true, trackingSyncedAt: true, trackingError: true, createdAt: true } },
} satisfies Prisma.ReturnCaseSelect;

/** Visão do PAINEL (orders.read). Nota interna incluída — nunca usar para o cliente. */
export async function getReturnForAdmin(user: SessionUser, requestId: string) {
  requirePermission(user, "orders.read");
  if (!uuid.safeParse(requestId).success) return null;
  const rc = await db.returnCase.findUnique({ where: { afterSalesRequestId: requestId }, select: returnSelect });
  if (!rc) return null;
  return { ...rc, items: rc.items.map((it) => ({ ...it, totals: itemTotals(it) })) };
}

/**
 * Visão do CLIENTE (dono no where): etapa real, itens (nome/quantidades), envio reverso sem ids internos, etiqueta só
 * como "existe" (download por rota com dono). Sem nota interna, condição, decisão de estoque ou operador.
 */
export async function getReturnForCustomer(customerId: string, orderId: string) {
  const cases = await db.returnCase.findMany({ where: { orderId, customerId }, orderBy: { createdAt: "desc" }, take: 5, select: {
    id: true, status: true, authorizedAt: true, receivedAt: true, resolvedAt: true, cancelledAt: true,
    items: { select: { quantityExpected: true, quantityReceived: true, orderItem: { select: { nameSnapshot: true, packQtySnapshot: true } } } },
    shipments: { where: { status: { not: "cancelled" } }, take: 1, orderBy: { createdAt: "desc" }, select: { id: true, provider: true, serviceName: true, trackingCode: true, trackingUrl: true, status: true, labelStorageKey: true, trackingSyncedAt: true } } } });
  return cases.map((c) => ({ ...c, shipment: c.shipments[0] ? { ...c.shipments[0], hasLabel: !!c.shipments[0].labelStorageKey, labelStorageKey: undefined } : null, shipments: undefined }));
}

/** Etiqueta para download: dono (cliente) OU painel. Devolve bytes + tipo; 404 genérico em qualquer outro caso. */
export async function readReturnLabel(who: { customerId: string } | { user: SessionUser }, returnShipmentId: string) {
  if (!uuid.safeParse(returnShipmentId).success) return null;
  if ("user" in who) requirePermission(who.user, "orders.read");
  const s = await db.returnShipment.findFirst({ where: { id: returnShipmentId, status: { not: "cancelled" }, ...("customerId" in who ? { returnCase: { customerId: who.customerId } } : {}) },
    select: { labelStorageKey: true, labelContentType: true, returnCase: { select: { order: { select: { number: true } } } } } });
  if (!s?.labelStorageKey || !s.labelContentType) return null;
  const body = await getPrivateFileStorage().get(s.labelStorageKey);
  return body ? { body, contentType: s.labelContentType, filename: `devolucao-pedido-${s.returnCase.order.number}.${s.labelContentType === "application/pdf" ? "pdf" : "png"}` } : null;
}

/**
 * R-87 (revisão do PR #38, M-2): etiqueta pela PÁGINA PÚBLICA do pedido — quem comprou sem conta baixa com a permissão do
 * pedido (R-71). A etiqueta tem de ser de uma devolução DESTE pedido; sem acesso, outro pedido ou etiqueta cancelada → null.
 */
export async function readReturnLabelForOrder(access: OrderAccess, orderId: string, returnShipmentId: string) {
  if (!uuid.safeParse(orderId).success || !uuid.safeParse(returnShipmentId).success || !(await canAccessOrder(orderId, access))) return null;
  const s = await db.returnShipment.findFirst({ where: { id: returnShipmentId, status: { not: "cancelled" }, returnCase: { orderId } },
    select: { labelStorageKey: true, labelContentType: true, returnCase: { select: { order: { select: { number: true } } } } } });
  if (!s?.labelStorageKey || !s.labelContentType) return null;
  const body = await getPrivateFileStorage().get(s.labelStorageKey);
  return body ? { body, contentType: s.labelContentType, filename: `devolucao-pedido-${s.returnCase.order.number}.${s.labelContentType === "application/pdf" ? "pdf" : "png"}` } : null;
}

/** Nova chave de idempotência para formulários (gerada no servidor ao renderizar). */
export const newActionKey = () => randomUUID();
export const stableKey = (...parts: string[]) => createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 40);
