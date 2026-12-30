/**
 * ESTOQUE — área crítica. Regras (docs/02-arquitetura/03-MODELO-DADOS.md §5, 00-RECONCILIACAO R5, briefing da Etapa 8):
 *  - `inventory_movements` é a fonte da verdade e é IMUTÁVEL (trigger). Correção = novo movimento.
 *  - available = on_hand − reserved. Reserva só sob `SELECT … FOR UPDATE` do produto, recalculando na transação.
 *  - reserve/consume/release são idempotentes: repetir a mesma operação não duplica nem falha.
 *  - Estoque externo (marketplace_listings.external_stock) NUNCA entra aqui.
 *  - Bundle `from_components` reserva/consome os componentes; sem BOM (composição pendente) não pode ser reservado.
 *  - Toda mutação administrativa: requirePermission + audit na mesma transação.
 */
import { db, Prisma, type Db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { checkoutConfig } from "@config/checkout";
import { paymentsConfig, UNCONFIRMED_CREATION } from "@config/payments";
import { MovementType, ReservationStatus } from "@/generated/prisma/enums";
import { z } from "zod";
import { assertProductsAlive } from "@/modules/products/live-product";

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

export class InsufficientStockError extends ValidationError {
  constructor(public readonly productId: string, public readonly available: number, public readonly requested: number) {
    super(`Estoque insuficiente: disponível ${available}, solicitado ${requested}`, "quantity");
    this.name = "InsufficientStockError";
  }
}

export type StockSnapshot = { productId: string; onHand: number; reserved: number; available: number; source: "own" | "from_components"; components?: { productId: string; sku: string; quantityPerKit: number; available: number }[] };

// ------------------------------------------------------------------ leitura (sem cache: sempre pela fonte)
async function ownStock(tx: Tx | Db, productId: string) {
  const [m, r] = await Promise.all([
    tx.inventoryMovement.aggregate({ where: { productId }, _sum: { quantity: true } }),
    tx.stockReservation.aggregate({ where: { productId, status: ReservationStatus.active }, _sum: { quantity: true } }),
  ]);
  const onHand = m._sum.quantity ?? 0; const reserved = r._sum.quantity ?? 0;
  return { onHand, reserved, available: onHand - reserved };
}

/** Estoque de um produto. Bundle `from_components` = min(floor(disponível_componente / qtd_por_kit)). */
export async function getStock(productId: string, tx: Tx | Db = db): Promise<StockSnapshot> {
  const p = await tx.product.findUnique({ where: { id: productId }, select: { kind: true, bundleStockMode: true, bundleItems: { include: { component: { select: { id: true, sku: true } } } } } });
  if (!p) throw new NotFoundError("Produto");
  if (p.kind === "bundle" && p.bundleStockMode === "from_components") {
    if (p.bundleItems.length === 0) return { productId, onHand: 0, reserved: 0, available: 0, source: "from_components", components: [] };
    const comps = await Promise.all(p.bundleItems.map(async (b) => ({ productId: b.componentProductId, sku: b.component.sku, quantityPerKit: b.quantity, ...(await ownStock(tx, b.componentProductId)) })));
    const available = Math.min(...comps.map((c) => Math.floor(c.available / c.quantityPerKit)));
    const onHand = Math.min(...comps.map((c) => Math.floor(c.onHand / c.quantityPerKit)));
    return { productId, onHand, reserved: onHand - available, available, source: "from_components", components: comps.map(({ productId, sku, quantityPerKit, available }) => ({ productId, sku, quantityPerKit, available })) };
  }
  return { productId, ...(await ownStock(tx, productId)), source: "own" };
}

/**
 * `getStock` de VÁRIOS produtos com 3 consultas no total (vitrine: um cartão por produto — M-2 da revisão do #159). Mesma conta, item
 * a item; o teste `tests/db/arq13b-stock-many.test.ts` compara com `getStock`. Só leitura (sem trava): para reservar, `reserve`.
 * Produto inexistente fica de fora do mapa.
 */
export async function getStockMany(productIds: string[], tx: Tx | Db = db): Promise<Map<string, StockSnapshot>> {
  const out = new Map<string, StockSnapshot>();
  if (productIds.length === 0) return out;
  const products = await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, kind: true, bundleStockMode: true,
    bundleItems: { select: { componentProductId: true, quantity: true, component: { select: { sku: true } } } } } });
  const fromComponents = (p: (typeof products)[number]) => p.kind === "bundle" && p.bundleStockMode === "from_components";
  const ids = [...new Set(products.flatMap((p) => (fromComponents(p) ? p.bundleItems.map((b) => b.componentProductId) : [p.id])))];
  const [moves, holds] = ids.length ? await Promise.all([
    tx.inventoryMovement.groupBy({ by: ["productId"], where: { productId: { in: ids } }, _sum: { quantity: true } }),
    tx.stockReservation.groupBy({ by: ["productId"], where: { productId: { in: ids }, status: ReservationStatus.active }, _sum: { quantity: true } }),
  ]) : [[], []];
  const onHandOf = new Map(moves.map((m) => [m.productId, m._sum.quantity ?? 0]));
  const reservedOf = new Map(holds.map((r) => [r.productId, r._sum.quantity ?? 0]));
  const own = (id: string) => { const onHand = onHandOf.get(id) ?? 0; const reserved = reservedOf.get(id) ?? 0; return { onHand, reserved, available: onHand - reserved }; };
  for (const p of products) {
    if (!fromComponents(p)) { out.set(p.id, { productId: p.id, ...own(p.id), source: "own" }); continue; }
    if (p.bundleItems.length === 0) { out.set(p.id, { productId: p.id, onHand: 0, reserved: 0, available: 0, source: "from_components", components: [] }); continue; }
    const comps = p.bundleItems.map((b) => ({ productId: b.componentProductId, sku: b.component.sku, quantityPerKit: b.quantity, ...own(b.componentProductId) }));
    const available = Math.min(...comps.map((c) => Math.floor(c.available / c.quantityPerKit)));
    const onHand = Math.min(...comps.map((c) => Math.floor(c.onHand / c.quantityPerKit)));
    out.set(p.id, { productId: p.id, onHand, reserved: onHand - available, available, source: "from_components",
      components: comps.map(({ productId, sku, quantityPerKit, available }) => ({ productId, sku, quantityPerKit, available })) });
  }
  return out;
}

// ------------------------------------------------------------------ reserva
export const reserveSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().positive(),
  orderId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  ttlMinutes: z.number().int().positive().optional(),
});
export type ReserveInput = z.infer<typeof reserveSchema>;

/** Resolve o que precisa ser reservado fisicamente: o próprio produto, ou os componentes (bundle from_components). */
async function physicalLines(tx: Tx, productId: string, quantity: number): Promise<{ productId: string; quantity: number }[]> {
  const p = await tx.product.findUnique({ where: { id: productId }, select: { kind: true, bundleStockMode: true, status: true, deletedAt: true, bundleItems: { select: { componentProductId: true, quantity: true } } } });
  if (!p || p.deletedAt) throw new NotFoundError("Produto");
  if (p.kind === "bundle" && p.bundleStockMode === "from_components") {
    // dados pendentes da composição: docs/01-negocio-e-dados/05-DADOS-PENDENTES.md B5–B7. A mensagem pode chegar ao CLIENTE (checkout):
    // sem caminho de documento interno (revisão do PR #78, B-1n)
    if (p.bundleItems.length === 0) throw new ValidationError("Não é possível reservar o estoque agora: composição do kit não confirmada.", "bundle");
    return p.bundleItems.map((b) => ({ productId: b.componentProductId, quantity: b.quantity * quantity }));
  }
  return [{ productId, quantity }];
}

/**
 * R-135 (docs/03-funcionalidades/R-135_KIT_RESERVA_PECAS.md) — o que reservar FISICAMENTE para as linhas de um pedido: fonte única
 * do checkout do site e da conversão do orçamento. Kit de estoque pelas peças → cada peça × quantidade da peça × nº de kits (a unidade
 * base da linha); o resto → o próprio produto. Soma por produto. Kit sem composição → `ValidationError` (campo `bundle`).
 */
export async function physicalNeeds(tx: Tx, lines: readonly { productId: string; baseUnits: number }[]): Promise<Map<string, number>> {
  const need = new Map<string, number>();
  for (const l of lines) for (const p of await physicalLines(tx, l.productId, l.baseUnits)) need.set(p.productId, (need.get(p.productId) ?? 0) + p.quantity);
  return need;
}

/** R-135: as PEÇAS dos kits de estoque pelas peças entre `productIds` (para travar ANTES de conferir e reservar) e os kits sem composição. */
export async function kitParts(tx: Tx, productIds: readonly string[]): Promise<{ partIds: string[]; kitsWithoutParts: string[] }> {
  const kits = await tx.product.findMany({ where: { id: { in: [...new Set(productIds)] }, kind: "bundle", bundleStockMode: "from_components" },
    select: { id: true, bundleItems: { select: { componentProductId: true } } } });
  return { partIds: [...new Set(kits.flatMap((k) => k.bundleItems.map((b) => b.componentProductId)))], kitsWithoutParts: kits.filter((k) => k.bundleItems.length === 0).map((k) => k.id) };
}

/** R-238: kits À VENDA sem as peças informadas — o cliente não consegue comprar (mesma regra de `kitParts`). Para o painel. */
export async function kitsOnSaleWithoutParts(tx: Tx | Db = db): Promise<{ id: string; name: string }[]> {
  return tx.product.findMany({ where: { kind: "bundle", bundleStockMode: "from_components", status: "active", deletedAt: null, bundleItems: { none: {} } },
    select: { id: true, name: true }, orderBy: { name: "asc" }, take: 20 });
}

/**
 * R-188 (docs/03-funcionalidades/R-188_KIT_ENCOMENDA_PECAS.md) — FONTE ÚNICA de "vender sem estoque": um produto FÍSICO só passa do livre
 * quando o ITEM vendido aceita encomenda (o próprio produto, ou o kit que o tem como peça — RG-2) E a PEÇA também aceita (a regra do
 * gatilho `stamp_backorder`). O checkout aplica por produto físico (todo item que o usa precisa aceitar); carrinho, página e vitrine, por
 * item, com `sellCeiling`.
 */
export const mayExceedStock = (itemAllowsBackorder: boolean, partAllowsBackorder: boolean) => itemAllowsBackorder && partAllowsBackorder;

/**
 * R-188 — até quantas unidades base do item o checkout aceita (`null` = sem teto: encomenda). Pura, sobre o retrato de `getStock`/
 * `getStockMany`. Produto próprio (e kit de estoque próprio): o livre, ou sem teto se aceita encomenda. Kit pelas peças: o menor livre entre
 * as peças que NÃO podem passar do livre (`mayExceedStock`); sem teto se todas podem; 0 sem composição (o checkout recusa). Peça que não
 * aparece em `partAllowsBackorder` conta como "não aceita" (lado seguro). Antes o carrinho olhava só a marca do kit e liberava o que o
 * checkout recusava em laço.
 */
export function sellCeiling(stock: StockSnapshot, allowBackorder: boolean, partAllowsBackorder: (productId: string) => boolean): number | null {
  if (stock.source === "own") return allowBackorder ? null : stock.available;
  const comps = stock.components ?? [];
  if (comps.length === 0) return 0;
  const limited = comps.filter((c) => !mayExceedStock(allowBackorder, partAllowsBackorder(c.productId)));
  return limited.length ? Math.min(...limited.map((c) => Math.floor(c.available / c.quantityPerKit))) : null;
}

/**
 * R-188: dá para vender além do físico (o "aceita encomenda" que a página e a vitrine mostram)? O teto do checkout passa do livre E cabe a menor
 * compra válida (`minQty × packQty`, em unidades base) — senão a oferta apareceria "Sob encomenda", comprável, e o carrinho recusaria (M-2 da r206).
 */
export const sellsBeyondStock = (s: { available: number; ceiling: number | null }, smallestPurchase = 1) =>
  s.ceiling === null || (s.ceiling > s.available && s.ceiling >= smallestPurchase);

/**
 * `getStock` + o teto do checkout (`sellCeiling`), lidos agora e sem trava: só orienta — o `placeOrder` decide de novo sob a trava (R-135).
 * `allowBackorder`: a marca do item, quando quem chama já a tem (carrinho, página — B-5 da r206: sem reler o produto).
 */
export async function getSellableStock(productId: string, tx: Tx | Db = db, allowBackorder?: boolean): Promise<StockSnapshot & { ceiling: number | null }> {
  const [stock, p] = await Promise.all([getStock(productId, tx),
    allowBackorder === undefined ? tx.product.findUnique({ where: { id: productId }, select: { allowBackorder: true } }) : { allowBackorder }]);
  const partIds = (stock.components ?? []).map((c) => c.productId);
  const parts = new Map(partIds.length ? (await tx.product.findMany({ where: { id: { in: partIds } }, select: { id: true, allowBackorder: true } })).map((x) => [x.id, x.allowBackorder]) : []);
  return { ...stock, ceiling: sellCeiling(stock, p?.allowBackorder ?? false, (id) => parts.get(id) ?? false) };
}

/** `getSellableStock` de VÁRIOS produtos, só o teto (mesma conta: `getStockMany` + `sellCeiling`). Produto inexistente fica fora do mapa. */
export async function getSellCeilingMany(productIds: string[], tx: Tx | Db = db): Promise<Map<string, number | null>> {
  const stocks = [...(await getStockMany(productIds, tx)).values()];
  const ids = [...new Set(stocks.flatMap((s) => [s.productId, ...(s.components ?? []).map((c) => c.productId)]))];
  const flags = new Map(ids.length ? (await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, allowBackorder: true } })).map((p) => [p.id, p.allowBackorder]) : []);
  return new Map(stocks.map((s) => [s.productId, sellCeiling(s, flags.get(s.productId) ?? false, (part) => flags.get(part) ?? false)]));
}

/**
 * R-135: trava, numa instrução só e em ordem de id, as linhas de produto do pedido E as que serão reservadas (as peças) — a 1ª barreira
 * do R5 (a 2ª é o trigger `stock_reservations_within_available`, que sozinho não vê a reserva ainda não confirmada de outra compra).
 */
export async function lockProductRows(tx: Tx, ids: Iterable<string>): Promise<Set<string>> {
  const sorted = [...new Set(ids)].sort();
  if (!sorted.length) return new Set();
  // R-227: o mesmo comando diz quais foram excluídos — o que foi lido antes da trava pode ter mudado enquanto ela esperava
  const rows = await tx.$queryRaw<{ id: string; deleted: boolean }[]>`SELECT id::text AS id, (deleted_at IS NOT NULL) AS deleted FROM products WHERE id IN (${Prisma.join(sorted.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR UPDATE`;
  return new Set(rows.filter((r) => r.deleted).map((r) => r.id));
}

/**
 * Reserva transacional e idempotente. Para o mesmo (orderId, productId) ativo, devolve a reserva existente.
 * Concorrência: FOR UPDATE nas linhas de produto (ordem determinística por id → sem deadlock) + recálculo dentro da transação
 * + índice único parcial + trigger `stock_reservations_within_available` como segunda barreira.
 */
export async function reserve(raw: ReserveInput): Promise<{ reservations: { id: string; productId: string; quantity: number }[]; reused: boolean }> {
  const input = reserveSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const lines = await physicalLines(tx, input.productId, input.quantity);
    const ids = [...new Set(lines.map((l) => l.productId))].sort();
    await tx.$queryRaw`SELECT id FROM products WHERE id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR UPDATE`;

    if (input.orderId) {
      const existing = await tx.stockReservation.findMany({ where: { orderId: input.orderId, productId: { in: ids }, status: ReservationStatus.active } });
      if (existing.length === lines.length) return { reservations: existing.map((r) => ({ id: r.id, productId: r.productId, quantity: r.quantity })), reused: true };
      if (existing.length > 0) throw new ConflictError("Reserva parcial já existente para este pedido/produto — inconsistência", "orderId");
    }
    const expiresAt = new Date(Date.now() + (input.ttlMinutes ?? checkoutConfig.reservationTtlMinutes) * 60_000);
    const created: { id: string; productId: string; quantity: number }[] = [];
    for (const line of lines) {
      const { available } = await ownStock(tx, line.productId);
      if (line.quantity > available) throw new InsufficientStockError(line.productId, available, line.quantity);
      const r = await tx.stockReservation.create({ data: { productId: line.productId, quantity: line.quantity, orderId: input.orderId, customerId: input.customerId, expiresAt } });
      created.push({ id: r.id, productId: r.productId, quantity: r.quantity });
    }
    return { reservations: created, reused: false };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

/**
 * ORDEM DE LOCK única (`orders → payments → products → stock_reservations`): o trigger de cache da reserva atualiza o
 * PRODUTO, então quem mexe numa reserva trava o produto ANTES dela — senão cruza com a liquidação de pagamento (que trava
 * produto → reserva) e o Postgres aborta um dos dois por deadlock (revisão do PR #4, reproduzido na suíte completa).
 */
async function lockReservationProduct(tx: Tx, reservationId: string) {
  const [row] = await tx.$queryRaw<{ product_id: string }[]>`SELECT product_id FROM stock_reservations WHERE id = ${reservationId}::uuid`;
  if (row) await tx.$queryRaw`SELECT id FROM products WHERE id = ${row.product_id}::uuid FOR UPDATE`;
}

/**
 * R-175 (docs/04-pagamentos/ARQ13F_ENCOMENDA_PAGAMENTO.md) — a BAIXA de uma reserva (movimento `sale`), fonte única do consumo. Quem chama
 * já travou o produto e a reserva. Com o físico suficiente, baixa como sempre. Sem o físico:
 *  - produto que ACEITA ENCOMENDA → baixa assim mesmo (o saldo negativo é o que a loja deve entregar) e grava `inventory.backorder.sold`;
 *    o trigger `trg_movement_no_negative` só permite esse caso;
 *  - produto que NÃO aceita encomenda (estoque reservado retirado à mão, encomenda desligada depois do pedido) → NÃO baixa e devolve
 *    `short`: a reserva continua ativa e quem chama decide (o pagamento vira `paid_without_stock`; nunca saldo negativo, nunca o
 *    pagamento desfeito pelo erro do banco).
 */
async function saleFromReservation(tx: Tx, r: { id: string; product_id: string; quantity: number; allow_backorder: boolean }, note: string | undefined, orderId: string | null):
  Promise<{ ok: true; movementId: string } | { ok: false; onHand: number }> {
  const { onHand } = await ownStock(tx, r.product_id);
  // R-178 (RG-7): vale a marca da RESERVA (vendida sob encomenda) — desligar "vender sem estoque" depois de vender não derruba a venda
  const backorder = onHand < r.quantity
    ? r.allow_backorder || ((await tx.product.findUnique({ where: { id: r.product_id }, select: { allowBackorder: true } }))?.allowBackorder ?? false)
    : false;
  if (onHand < r.quantity && !backorder) return { ok: false, onHand };
  const m = await tx.inventoryMovement.create({ data: { productId: r.product_id, type: MovementType.sale, quantity: -r.quantity, referenceType: "stock_reservation", referenceId: r.id, note } });
  await tx.stockReservation.update({ where: { id: r.id }, data: { status: ReservationStatus.consumed } });
  if (onHand < r.quantity) await audit({ actorType: "system", action: "inventory.backorder.sold", entityType: "product", entityId: r.product_id,
    after: { orderId, reservationId: r.id, quantity: r.quantity, onHandBefore: onHand, onHandAfter: onHand - r.quantity } }, tx);
  return { ok: true, movementId: m.id };
}

// ------------------------------------------------------------------ consumo (pagamento aprovado)
/** Converte a reserva em saída definitiva (movimento `sale`). Idempotente: já consumida → devolve o movimento existente. */
export async function consume(reservationId: string, ctx: { referenceNote?: string } = {}) {
  return db.$transaction(async (tx) => {
    await lockReservationProduct(tx, reservationId);
    const [r] = await tx.$queryRaw<{ id: string; status: ReservationStatus; product_id: string; quantity: number; allow_backorder: boolean }[]>`SELECT id, status, product_id, quantity, allow_backorder FROM stock_reservations WHERE id = ${reservationId}::uuid FOR UPDATE`;
    if (!r) throw new NotFoundError("Reserva");
    if (r.status === ReservationStatus.consumed) {
      const m = await tx.inventoryMovement.findFirst({ where: { referenceType: "stock_reservation", referenceId: r.id, type: MovementType.sale } });
      return { movementId: m!.id, reused: true };
    }
    if (r.status === ReservationStatus.released) throw new ConflictError("Reserva já liberada — não pode ser consumida", "status");
    const s = await saleFromReservation(tx, r, ctx.referenceNote, null);
    if (!s.ok) throw new InsufficientStockError(r.product_id, s.onHand, r.quantity);   // sem encomenda e sem o físico: erro claro, nada muda
    return { movementId: s.movementId, reused: false };
  });
}

/** Libera a reserva (pagamento recusado/cancelado/expirado). Idempotente: já liberada → no-op. Consumida → erro (use cancelOrderStock). */
export async function release(reservationId: string, reason: "rejected" | "cancelled" | "expired" | "manual") {
  return db.$transaction(async (tx) => {
    await lockReservationProduct(tx, reservationId);
    const [r] = await tx.$queryRaw<{ id: string; status: ReservationStatus }[]>`SELECT id, status FROM stock_reservations WHERE id = ${reservationId}::uuid FOR UPDATE`;
    if (!r) throw new NotFoundError("Reserva");
    if (r.status === ReservationStatus.released) return { released: false, reused: true };
    if (r.status === ReservationStatus.consumed) throw new ConflictError("Reserva já consumida — para devolver estoque use cancelOrderStock", "status");
    await tx.stockReservation.update({ where: { id: r.id }, data: { status: ReservationStatus.released } });
    await audit({ actorType: "system", action: `inventory.reservation.released.${reason}`, entityType: "stock_reservation", entityId: r.id }, tx);
    return { released: true, reused: false };
  });
}

/** Operações por pedido (usadas por payments/orders). */
export async function consumeOrder(orderId: string) {
  const rs = await db.stockReservation.findMany({ where: { orderId, status: { in: [ReservationStatus.active, ReservationStatus.consumed] } } });
  const out = []; for (const r of rs) out.push(await consume(r.id, { referenceNote: `pedido ${orderId}` }));
  return out;
}
export async function releaseOrder(orderId: string, reason: "rejected" | "cancelled" | "expired") {
  const rs = await db.stockReservation.findMany({ where: { orderId, status: ReservationStatus.active } });
  for (const r of rs) await release(r.id, reason);
  return rs.length;
}

/**
 * Cancelamento de pedido: reservas ativas → liberadas; reservas já consumidas (pago) → movimento `cancellation` devolvendo ao estoque.
 * Idempotente: um `cancellation` por reserva (verificado por referência).
 */
export async function cancelOrderStock(orderId: string, actor: { userId?: string } = {}) {
  await releaseOrder(orderId, "cancelled");
  const consumed = await db.stockReservation.findMany({ where: { orderId, status: ReservationStatus.consumed } });
  let returned = 0;
  for (const r of consumed) {
    await db.$transaction(async (tx) => {
      await lockReservationProduct(tx, r.id);
      await tx.$queryRaw`SELECT id FROM stock_reservations WHERE id = ${r.id}::uuid FOR UPDATE`;
      const already = await tx.inventoryMovement.findFirst({ where: { referenceType: "stock_reservation", referenceId: r.id, type: MovementType.cancellation } });
      if (already) return;
      await tx.inventoryMovement.create({ data: { productId: r.productId, type: MovementType.cancellation, quantity: r.quantity, referenceType: "stock_reservation", referenceId: r.id, note: `cancelamento do pedido ${orderId}`, createdById: actor.userId } });
      returned += 1;
    });
  }
  return { returned };
}

/**
 * Job: libera reservas vencidas. Cada uma é decidida SOB LOCK da própria reserva (revalida `active` — corrida com o consumo
 * de uma aprovação: a reserva já consumida é ignorada, nunca erro).
 * R-37 — HOLD COM TETO: reserva de pedido cuja cobrança tem resultado DESCONHECIDO (`requesting`/`unknown`) não expira
 * enquanto a tentativa tiver menos de `reservationHoldMaxMinutes` — o dinheiro pode já existir no gateway. Depois do teto
 * expira normalmente (estoque nunca fica preso indefinidamente); aprovação tardia segue a política de pagamento sem estoque.
 */
export async function expireReservations(now: Date = new Date()) {
  const expired = await db.stockReservation.findMany({ where: { status: ReservationStatus.active, expiresAt: { lt: now } }, select: { id: true } });
  const holdSince = new Date(now.getTime() - paymentsConfig.creationReconcile.reservationHoldMaxMinutes * 60_000);
  let n = 0;
  for (const { id } of expired) {
    const released = await db.$transaction(async (tx) => {
      await lockReservationProduct(tx, id);
      const [r] = await tx.$queryRaw<{ id: string; status: ReservationStatus; order_id: string | null; expires_at: Date }[]>`
        SELECT id, status, order_id, expires_at FROM stock_reservations WHERE id = ${id}::uuid FOR UPDATE`;
      if (!r || r.status !== ReservationStatus.active || r.expires_at >= now) return false;
      if (r.order_id) {
        const [held] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM payments WHERE order_id = ${r.order_id}::uuid
          AND creation_status IN (${Prisma.join([...UNCONFIRMED_CREATION])}) AND created_at > ${holdSince}`;
        if (held.n > 0) return false;
      }
      await tx.stockReservation.update({ where: { id }, data: { status: ReservationStatus.released } });
      await audit({ actorType: "system", action: "inventory.reservation.released.expired", entityType: "stock_reservation", entityId: id }, tx);
      return true;
    });
    if (released) n += 1;
  }
  return n;
}

export type StockShortfall = { productId: string; sku: string; name: string; quantity: number; available: number };
/**
 * Estoque de UM pedido, dentro da transação de quem chama (que já travou o pedido — ORDEM DE LOCK orders → payments →
 * products → reservas). Para cada produto do pedido:
 *   reserva `active` ou `consumed` → coberto (mesmo vencida: enquanto ativa, a unidade é deste pedido);
 *   só `released` (expirou/foi liberada) → REALOCA a mesma quantidade se houver saldo AGORA (nova reserva), senão FALTA.
 * `mode = "reserve"`: só garante as reservas (antes de uma NOVA cobrança). `mode = "consume"`: também dá baixa (`sale`) nas
 * reservas ativas — pagamento aprovado. Idempotente: consumida não baixa de novo; nunca deixa saldo negativo (produto
 * travado + recálculo + trigger `stock_reservations_within_available`). Com falta, NADA é inventado: devolve a lista.
 */
export async function allocateOrderStock(tx: Tx, orderId: string, mode: "reserve" | "consume", opts: { customerId?: string | null; releaseExpiredAt?: Date } = {}) {
  const lines = await tx.stockReservation.findMany({ where: { orderId }, select: { productId: true }, distinct: ["productId"] });
  const shortfall: StockShortfall[] = []; const reacquired: { productId: string; quantity: number }[] = [];
  if (!lines.length) return { shortfall, reacquired, consumed: 0 };
  const ids = lines.map((l) => l.productId).sort();
  await tx.$queryRaw`SELECT id FROM products WHERE id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR UPDATE`;
  const rs = await tx.$queryRaw<{ id: string; product_id: string; quantity: number; status: ReservationStatus; customer_id: string | null; created_at: Date; expires_at: Date; allow_backorder: boolean }[]>`
    SELECT id, product_id, quantity, status, customer_id, created_at, expires_at, allow_backorder FROM stock_reservations WHERE order_id = ${orderId}::uuid ORDER BY id FOR UPDATE`;
  // `releaseExpiredAt` (só "reserve", ex.: abrir o Checkout Pro): reserva VENCIDA que o job ainda não liberou é liberada AQUI,
  // como o job faria (quem chama já garantiu que não há cobrança viva — o "hold" do R-37 não se aplica), e o pedido realoca
  // abaixo se houver saldo. Reserva ainda no prazo nunca é estendida. No modo "consume" (aprovação) nada disso acontece.
  if (mode === "reserve" && opts.releaseExpiredAt) {
    for (const r of rs) {
      if (r.status !== ReservationStatus.active || r.expires_at >= opts.releaseExpiredAt) continue;
      await tx.stockReservation.update({ where: { id: r.id }, data: { status: ReservationStatus.released } });
      await audit({ actorType: "system", action: "inventory.reservation.released.expired", entityType: "stock_reservation", entityId: r.id, after: { orderId, via: "payment_start" } }, tx);
      r.status = ReservationStatus.released;
    }
  }
  const expiresAt = new Date(Date.now() + checkoutConfig.reservationTtlMinutes * 60_000);
  for (const productId of ids) {
    const mine = rs.filter((r) => r.product_id === productId);
    if (mine.some((r) => r.status === ReservationStatus.active || r.status === ReservationStatus.consumed)) continue;
    const last = mine.sort((a, b) => b.created_at.getTime() - a.created_at.getTime())[0];   // a quantidade da reserva mais recente
    const { available } = await ownStock(tx, productId);
    // R-175: produto SOB ENCOMENDA realoca sempre (vende sem estoque — o trigger da reserva já aceita); antes virava falta falsa
    const p = last.quantity > available ? await tx.product.findUnique({ where: { id: productId }, select: { sku: true, name: true, allowBackorder: true } }) : null;
    // R-178 (RG-7): vendida sob encomenda (a marca da reserva liberada) realoca mesmo que o dono tenha desligado depois
    if (p && !p.allowBackorder && !last.allow_backorder) {
      shortfall.push({ productId, sku: p.sku, name: p.name, quantity: last.quantity, available: Math.max(0, available) });
      continue;
    }
    await tx.stockReservation.create({ data: { productId, quantity: last.quantity, orderId, customerId: opts.customerId ?? last.customer_id ?? undefined, expiresAt, allowBackorder: last.allow_backorder } });
    reacquired.push({ productId, quantity: last.quantity });
  }
  let consumed = 0;
  if (mode === "consume") {
    const active = await tx.$queryRaw<{ id: string; product_id: string; quantity: number; allow_backorder: boolean }[]>`
      SELECT id, product_id, quantity, allow_backorder FROM stock_reservations WHERE order_id = ${orderId}::uuid AND status = 'active' ORDER BY id FOR UPDATE`;
    for (const r of active) {
      const s = await saleFromReservation(tx, r, `pedido ${orderId}`, orderId);
      if (s.ok) { consumed += 1; continue; }
      // R-175: sem encomenda e sem o físico (retirado à mão, encomenda desligada): a reserva fica ATIVA e o pedido entra como falta —
      // o pagamento é gravado e vira `paid_without_stock`, em vez de o erro do banco desfazer tudo
      const prod = await tx.product.findUnique({ where: { id: r.product_id }, select: { sku: true, name: true } });
      shortfall.push({ productId: r.product_id, sku: prod?.sku ?? "", name: prod?.name ?? "", quantity: r.quantity, available: Math.max(0, s.onHand) });
    }
  }
  return { shortfall, reacquired, consumed };
}

// ------------------------------------------------------------------ mutações administrativas
export const movementInputSchema = z.object({
  productId: z.string().uuid(),
  type: z.enum(["in_", "out", "adjustment", "loss", "return_", "bundle_assembly"]),
  quantity: z.coerce.number().int().refine((v) => v !== 0, "quantidade não pode ser zero"),
  note: z.string().trim().max(500).optional(),
  referenceType: z.string().max(40).optional(),
  referenceId: z.string().uuid().optional(),
});

/**
 * RG-1 (Revisor Geral, 31/10; R-175): saída MANUAL (saída, perda, ajuste negativo, estorno de entrada) nunca leva o físico abaixo do que
 * está RESERVADO para pedidos aguardando pagamento — a mesma regra que a contagem (`recordInventoryCountTx`) já seguia. Antes, a unidade
 * reservada saía e, quando o cliente pagava, a baixa da venda batia no trigger e a aprovação voltava inteira. Quem chama já travou o produto.
 */
async function assertManualExitKeepsReserved(tx: Tx, productId: string, quantity: number) {
  if (quantity >= 0) return;
  const s = await ownStock(tx, productId);
  // B-3 da revisão do #188: passar de zero recebe mensagem para o dono (antes: erro cru do banco → "Erro inesperado"); o banco continua
  // recusando por baixo. Físico já negativo = venda sob encomenda que ainda não teve entrada da mercadoria
  if (s.onHand + quantity < 0)
    throw new ValidationError(s.onHand < 0
      ? `Não dá para retirar ${-quantity}: o estoque físico deste produto está em ${s.onHand} (vendas sob encomenda que ainda não tiveram entrada) e ficaria mais negativo. Registre primeiro a entrada da mercadoria.`
      : `Não dá para retirar ${-quantity}: só há ${s.onHand} em estoque e o físico ficaria negativo.`, "quantity");
  if (s.reserved > 0 && s.onHand + quantity >= 0 && s.onHand + quantity < s.reserved)
    throw new ValidationError(`Não dá para retirar ${-quantity}: ${s.reserved} unidade(s) estão reservadas para pedidos aguardando pagamento e só ${Math.max(0, s.available)} estão livres. `
      + "Espere o pagamento ou o vencimento da reserva (até 1 hora), ou cancele o pedido, e tente de novo.", "quantity");
}

/** Entrada/saída/ajuste/perda/devolução. Sinal: in_/return_ positivo; out/loss negativo; adjustment livre. */
export async function recordMovement(user: SessionUser, raw: unknown) {
  requirePermission(user, "inventory.write");
  const input = movementInputSchema.parse(raw);
  const sign = { in_: 1, return_: 1, out: -1, loss: -1, adjustment: 0, bundle_assembly: 0 }[input.type];
  const quantity = sign === 0 ? input.quantity : sign * Math.abs(input.quantity);
  const p = await db.product.findUnique({ where: { id: input.productId }, select: { kind: true, bundleStockMode: true, deletedAt: true } });
  if (!p || p.deletedAt) throw new NotFoundError("Produto");
  if (p.kind === "bundle" && p.bundleStockMode === "from_components") throw new ValidationError("Kit com estoque derivado dos componentes: movimente os componentes", "productId");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${input.productId}::uuid FOR UPDATE`;
    await assertProductsAlive(tx, [input.productId], "write");
    await assertManualExitKeepsReserved(tx, input.productId, quantity);
    const before = await ownStock(tx, input.productId);
    const m = await tx.inventoryMovement.create({ data: { productId: input.productId, type: input.type as MovementType, quantity, note: input.note, referenceType: input.referenceType, referenceId: input.referenceId, createdById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "inventory.movement.recorded", entityType: "product", entityId: input.productId, before: { onHand: before.onHand }, after: { onHand: before.onHand + quantity, type: input.type, quantity, note: input.note } }, tx);
    return m;
  });
}

/** Inventário físico: informa a contagem real; o sistema gera UM movimento `inventory_count` com a diferença (nunca edita o passado). */
export async function recordInventoryCount(user: SessionUser, raw: { productId: string; counted: number; note?: string }) {
  requirePermission(user, "inventory.write");
  const { productId, counted, note } = z.object({ productId: z.string().uuid(), counted: z.coerce.number().int().min(0), note: z.string().max(500).optional() }).parse(raw);
  return db.$transaction((tx) => recordInventoryCountTx(tx, user, { productId, counted, note }));
}

/**
 * Miolo de `recordInventoryCount` dentro da transação de quem chama (o painel e a planilha de produtos — uma regra só): trava o
 * produto, recalcula o saldo, recusa contagem menor que o reservado e grava UM movimento `inventory_count` com a diferença.
 */
export async function recordInventoryCountTx(tx: Tx, user: SessionUser, input: { productId: string; counted: number; note?: string; importId?: string }) {
  const { productId, counted, note } = input;
  await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
  await assertProductsAlive(tx, [productId], "write");
  const before = await ownStock(tx, productId);
  const delta = counted - before.onHand;
  if (delta === 0) return { movementId: null, delta: 0 };
  if (counted < before.reserved) throw new ValidationError(`Contagem (${counted}) menor que o reservado (${before.reserved}) — libere reservas antes ou revise a contagem`, "counted");
  const m = await tx.inventoryMovement.create({ data: { productId, type: MovementType.inventory_count, quantity: delta, note: note ?? `inventário: contado ${counted}`, createdById: user.id, importId: input.importId ?? null } });
  await audit({ actorType: "user", actorId: user.id, action: "inventory.count.recorded", entityType: "product", entityId: productId, before: { onHand: before.onHand },
    after: { onHand: counted, delta, ...(input.importId ? { importId: input.importId } : {}) } }, tx);
  return { movementId: m.id, delta };
}

/** Estorno de um movimento errado: novo movimento com sinal inverso, referenciando o original. Idempotente por referência. */
export async function reverseMovement(user: SessionUser, movementId: string, note: string) {
  requirePermission(user, "inventory.write");
  const orig = await db.inventoryMovement.findUnique({ where: { id: movementId } });
  if (!orig) throw new NotFoundError("Movimento");
  if (orig.type === MovementType.sale || orig.type === MovementType.cancellation) throw new ValidationError("Movimentos de venda/cancelamento são controlados por pedidos — não estornar manualmente", "type");
  return db.$transaction((tx) => reverseMovementTx(tx, user, orig, note));
}

/** Miolo de `reverseMovement` dentro da transação de quem chama (o painel e o desfazer da planilha de produtos). Idempotente por referência. */
export async function reverseMovementTx(tx: Tx, user: SessionUser, orig: { id: string; productId: string; quantity: number }, note: string) {
  await tx.$queryRaw`SELECT id FROM products WHERE id = ${orig.productId}::uuid FOR UPDATE`;
  await assertProductsAlive(tx, [orig.productId], "write");
  const already = await tx.inventoryMovement.findFirst({ where: { referenceType: "movement_reversal", referenceId: orig.id } });
  if (already) return { movementId: already.id, reused: true };
  await assertManualExitKeepsReserved(tx, orig.productId, -orig.quantity);   // estornar uma ENTRADA é uma saída
  const m = await tx.inventoryMovement.create({ data: { productId: orig.productId, type: MovementType.adjustment, quantity: -orig.quantity, referenceType: "movement_reversal", referenceId: orig.id, note: `estorno de ${orig.id}: ${note}`, createdById: user.id } });
  await audit({ actorType: "user", actorId: user.id, action: "inventory.movement.reversed", entityType: "product", entityId: orig.productId, before: { movementId: orig.id, quantity: orig.quantity }, after: { movementId: m.id, quantity: m.quantity, note } }, tx);
  return { movementId: m.id, reused: false };
}

// ------------------------------------------------------------------ consultas do painel
export const STOCK_OVERVIEW_PAGE_SIZE = 100;
/**
 * Tela Estoque, paginada (R-187, docs/03-funcionalidades/R-186_R-187_VITRINE_ESTOQUE_PAGINADOS.md). O estoque vem em LOTE (`getStockMany`,
 * 3 consultas, a mesma conta de `getStock` — teste `arq13b-stock-many`) em vez de 3 consultas por produto. Sem filtro de "baixo", a página
 * sai do banco (`skip`/`take`); "só abaixo do mínimo" depende do estoque, então lê os ids de todos, calcula em lote, filtra e pagina.
 */
export async function listStockOverview(user: SessionUser, opts: { q?: string; lowOnly?: boolean; page?: number } = {}) {
  requirePermission(user, "products.read");
  const pageSize = STOCK_OVERVIEW_PAGE_SIZE;
  const page = Number.isInteger(opts.page) && opts.page! > 1 ? Math.min(opts.page!, 100_000) : 1;
  const where: Prisma.ProductWhereInput = { deletedAt: null, ...(opts.q ? { OR: [{ name: { contains: opts.q, mode: "insensitive" } }, { sku: { contains: opts.q.toUpperCase() } }] } : {}) };
  const select = { id: true, sku: true, name: true, kind: true, bundleStockMode: true, stockMin: true, status: true } as const;
  const withStock = async <P extends { id: string }>(products: P[]) => {
    const stock = await getStockMany(products.map((p) => p.id));
    return products.flatMap((p) => { const s = stock.get(p.id); return s ? [{ ...p, stock: s }] : []; });
  };
  if (!opts.lowOnly) {
    const [total, products] = await Promise.all([db.product.count({ where }),
      db.product.findMany({ where, select, orderBy: [{ sku: "asc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize })]);
    return { rows: await withStock(products), total, page, pageSize };
  }
  const low = (await withStock(await db.product.findMany({ where, select, orderBy: [{ sku: "asc" }, { id: "asc" }] }))).filter((r) => r.stock.available <= r.stockMin);
  return { rows: low.slice((page - 1) * pageSize, page * pageSize), total: low.length, page, pageSize };
}
export async function listMovements(user: SessionUser, productId: string, take = 50) {
  requirePermission(user, "products.read");
  return db.inventoryMovement.findMany({ where: { productId }, orderBy: { createdAt: "desc" }, take });
}

/**
 * Ajuste de estoque pelo painel (Etapa 23B), em linguagem de negócio e com MOTIVO obrigatório:
 *  - entrada: soma unidades (movimento `in_`);
 *  - saída: retira unidades (movimento `out`) — nunca abaixo de zero (trigger do banco);
 *  - correção: informa a CONTAGEM REAL e o sistema registra a diferença (`inventory_count`).
 * Sempre cria movimento novo (histórico imutável) e auditoria, pelos serviços já existentes.
 */
export const stockAdjustSchema = z.object({
  productId: z.string().uuid(),
  kind: z.enum(["entrada", "saida", "correcao"]),
  quantity: z.coerce.number().int("Use números inteiros.").min(0, "Quantidade não pode ser negativa."),
  reason: z.string().trim().min(3, "Informe o motivo do ajuste.").max(120),
  note: z.string().trim().max(380).optional().nullable(),
});
export async function adjustStock(user: SessionUser, raw: unknown) {
  requirePermission(user, "inventory.write");
  const i = stockAdjustSchema.parse(raw);
  const note = i.note ? `${i.reason} — ${i.note}` : i.reason;
  if (i.kind === "correcao") return recordInventoryCount(user, { productId: i.productId, counted: i.quantity, note: `Correção: ${note}` });
  if (i.quantity === 0) throw new ValidationError("Informe uma quantidade maior que zero.", "quantity");
  const before = await getStock(i.productId);
  if (i.kind === "saida" && i.quantity > before.onHand) throw new ValidationError(before.onHand < 0
    // B-3 da revisão do #188: físico negativo é estado normal com encomenda — nada de "Só há -2 unidade(s)"
    ? `O estoque físico deste produto está em ${before.onHand} (vendas sob encomenda que ainda não tiveram entrada). Registre primeiro a entrada da mercadoria; depois, a saída.`
    : `Só há ${before.onHand} unidade(s) em estoque — não é possível retirar ${i.quantity}.`, "quantity");
  return recordMovement(user, { productId: i.productId, type: i.kind === "entrada" ? "in_" : "out", quantity: i.quantity, note });
}
