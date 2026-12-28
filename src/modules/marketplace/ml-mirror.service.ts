/**
 * MERCADO LIVRE — ESPELHO DE LEITURA (Etapa 1, PR E1-b; docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §5.2, §5.5, §5.7, §6.3–§6.6).
 * - Ticks CURTOS (teto por quantidade E por tempo), chamados pelo `worker-ml` ou por um botão do painel: nada dorme aqui; 429/5xx/tempo
 *   gravam `next_attempt_at` e o tick seguinte pula (§5.2).
 * - Anúncios: um anúncio = N variações (anúncio sem variações = 1 variação "única", chave ''). SKU = `SELLER_SKU` com reserva em
 *   `seller_custom_field` e selo "código divergente" (R-171). Vínculo só por alias RESOLVIDO; nunca cria produto, alias, estoque ou
 *   preço da loja. Full é marcado (o estoque Full é do armazém do ML, não da loja — §7.4).
 * - Pedidos: espelho do estado atual. Só avança com `date_last_updated` MAIOR que o gravado (notificação/leitura velha não volta
 *   "cancelado" para "pago" — §6.5). Comprador: só id e apelido (LGPD §5.7). Dinheiro: o que o pedido informa; desconhecido = null.
 * - Nada aqui escreve no ML, registra no Financeiro (autoRegisterSales = false, D-4 → PR E1-c) nem mexe em estoque.
 */
import { db, Prisma } from "@/lib/db";
import { env } from "@config/env";
import { channelsConfig } from "@config/channels";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { ChannelError } from "./ports/sales-channel";
import type { ExternalListingFull, ExternalOrderFull, ListingMirrorReader, ScanCursor } from "./ports/listing-mirror";
import { MercadoLivreChannel } from "@/integrations/marketplace/mercadolivre/mercadolivre-channel";
import { FixtureMercadoLivreMirror } from "@/integrations/marketplace/mercadolivre/fixture/fixture-ml";
import { afterMirrorOrderSaved } from "./ml-sale-notices.service";
import { assertExpectedMercadoLivreAccount, getMercadoLivreConnection, mercadoLivreRateGate, mercadoLivreTokenStore, mlFixtureMode, ML_PROVIDER } from "./ml-connection.service";
import { deletedProductIds } from "@/modules/products/live-product";

const C = channelsConfig.mercadoLivre;
/** estados em que o pedido ainda pode mudar: relidos por `GET /orders/{id}` (a busca esconde os cancelados — §4.4) */
/** r228 M-1: falhas do CANAL (param o tick e gravam espera); o resto é problema de um recurso só */
const TRANSIENT = ["rate_limited", "timeout", "unavailable", "token_expired", "reconnect_required", "not_configured"];
export const ML_OPEN_ORDER_STATUSES = ["confirmed", "payment_required", "payment_in_process", "partially_paid", "paid", "partially_refunded", "pending_cancel"];

let mirrorOverride: ListingMirrorReader | null = null;
export function setMirrorReaderForTests(r: ListingMirrorReader | null) { mirrorOverride = r; }
export const mirrorReaderOverridden = () => mirrorOverride !== null;
export function getMirrorReader(): ListingMirrorReader {
  if (mirrorOverride) return mirrorOverride;
  if (mlFixtureMode()) return new FixtureMercadoLivreMirror();
  return new MercadoLivreChannel(mercadoLivreTokenStore(), env.ML_CLIENT_ID, env.ML_CLIENT_SECRET, fetch, mercadoLivreRateGate());
}

async function mlChannelId(): Promise<string> {
  return (await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" }, select: { id: true } })).id;
}

/** Espera depois de falha externa (§5.4): `Retry-After` ou exponencial 30 s → 15 min, guardada como DADO (`next_attempt_at`). */
function backoffSeconds(e: unknown, previousErrors: number): number {
  if (e instanceof ChannelError && e.retryAfterSeconds) return Math.min(Math.max(e.retryAfterSeconds, 1), 900);
  return Math.min(30 * 2 ** Math.min(previousErrors, 5), 900);
}

/** O tick só roda com conta conectada, conta da loja certa e fora da espera gravada. */
async function readyToTick(channelId: string, now: Date): Promise<{ ok: true } | { ok: false; reason: string }> {
  const row = await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { configEncrypted: true, status: true } });
  if (!mlFixtureMode() && !mirrorOverride && !(env.ML_CLIENT_ID && env.ML_CLIENT_SECRET)) return { ok: false, reason: "not_configured" };
  if (!row?.configEncrypted && !mirrorOverride && !mlFixtureMode()) return { ok: false, reason: "not_connected" };
  try { await assertExpectedMercadoLivreAccount(); } catch { return { ok: false, reason: "wrong_account" }; }
  const st = await db.marketplaceSyncState.findUnique({ where: { channelId }, select: { nextAttemptAt: true } });
  if (st?.nextAttemptAt && st.nextAttemptAt > now) return { ok: false, reason: "waiting" };
  return { ok: true };
}

async function recordFailure(channelId: string, e: unknown, now: Date) {
  const prev = await db.marketplaceSyncState.findUnique({ where: { channelId }, select: { lastError: true } });
  const streak = Number(/#(\d+)$/.exec(prev?.lastError ?? "")?.[1] ?? 0);
  const wait = backoffSeconds(e, streak);
  const msg = `${e instanceof ChannelError ? e.kind : "unexpected"} #${streak + 1}`;
  await db.marketplaceSyncState.upsert({ where: { channelId }, update: { nextAttemptAt: new Date(now.getTime() + wait * 1000), lastError: msg },
    create: { channelId, nextAttemptAt: new Date(now.getTime() + wait * 1000), lastError: msg } });
  if (e instanceof ChannelError && e.kind !== "reconnect_required" && e.kind !== "not_configured")
    await db.integration.updateMany({ where: { provider: ML_PROVIDER }, data: { status: e.kind, lastError: e.message, lastCheckedAt: now } });
  return wait;
}
async function recordSuccess(channelId: string, now: Date) {
  await db.marketplaceSyncState.upsert({ where: { channelId }, update: { nextAttemptAt: null, lastError: null }, create: { channelId } });
  await db.integration.updateMany({ where: { provider: ML_PROVIDER, NOT: { status: "reconnect_required" } }, data: { status: "connected", lastError: null, lastCheckedAt: now } });
}

// ------------------------------------------------------------------------------------------------------------- anúncios
type Link = { productId: string | null; offerId: string | null };
async function linkBySku(sku: string | null): Promise<Link> {
  if (!sku) return { productId: null, offerId: null };
  const alias = await db.productAlias.findUnique({ where: { alias: sku } });
  return alias?.status === "resolved" ? { productId: alias.productId, offerId: alias.offerId } : { productId: null, offerId: null };
}

/** R-227: ligação NOVA só com produto vivo, conferida sob a trava, na mesma transação da gravação. Ligação que já existe não muda. */
async function liveLink(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0], link: Link): Promise<Link> {
  return link.productId && (await deletedProductIds(tx, [link.productId])).size ? { productId: null, offerId: null } : link;
}

/** Grava (idempotente) um anúncio e as variações. Vínculo existente nunca é trocado pela leitura. */
export async function upsertMirrorListing(channelId: string, l: ExternalListingFull, now = new Date()) {
  const listingSku = l.sellerSku ?? l.sellerCustomField;
  const existing = await db.marketplaceListing.findUnique({ where: { channelId_externalId: { channelId, externalId: l.externalId } } });
  const variants = l.variations.length > 0 ? l.variations.map((v) => ({ key: v.externalVariationId, id: v.externalVariationId, up: v.userProductId ?? l.userProductId,
    sku: v.sellerSku ?? null, cf: v.sellerCustomField ?? null, label: v.attributesLabel, price: v.priceCents ?? l.priceCents, qty: v.availableQuantity }))
    : [{ key: "", id: null, up: l.userProductId, sku: l.sellerSku, cf: l.sellerCustomField, label: null, price: l.priceCents, qty: l.availableQuantity }];
  const anyMismatch = variants.some((v) => !!v.sku && !!v.cf && v.sku.trim().toLowerCase() !== v.cf.trim().toLowerCase());
  const linkL = existing?.productId ? { productId: existing.productId, offerId: existing.offerId } : variants.length === 1 ? await linkBySku(variants[0]!.sku ?? variants[0]!.cf) : { productId: null, offerId: null };
  const data = { externalTitle: l.title, externalSku: listingSku, externalPriceCents: l.priceCents, externalPromoPriceCents: l.promoPriceCents,
    externalStock: l.availableQuantity, externalStatus: l.status, lastSyncedAt: now, lastError: null, skuMismatch: anyMismatch,
    logisticType: l.logisticType, listingType: l.listingType, userProductId: l.userProductId, familyId: l.familyId, hasVariations: l.variations.length > 0,
    raw: { permalink: l.permalink, subStatus: l.subStatus } as Prisma.InputJsonValue };
  const listing = await db.$transaction(async (tx) => {
    const link = existing?.productId ? linkL : await liveLink(tx, linkL);
    return existing
      ? tx.marketplaceListing.update({ where: { id: existing.id }, data: { ...data, ...(existing.productId ? {} : link), needsReview: !(existing.productId ?? link.productId) || anyMismatch } })
      : tx.marketplaceListing.create({ data: { ...data, channelId, externalId: l.externalId, ...link, needsReview: !link.productId || anyMismatch } });
  });
  let unlinked = 0;
  for (const v of variants) {
    const cur = await db.marketplaceListingVariant.findUnique({ where: { listingId_variationKey: { listingId: listing.id, variationKey: v.key } } });
    const mismatch = !!v.sku && !!v.cf && v.sku.trim().toLowerCase() !== v.cf.trim().toLowerCase();
    const found = cur?.productId ? { productId: cur.productId, offerId: cur.offerId } : await linkBySku(v.sku ?? v.cf);
    const link = await db.$transaction(async (tx) => {
      const ligar = cur?.productId ? found : await liveLink(tx, found);
      const vd = { externalVariationId: v.id, userProductId: v.up, sellerSku: v.sku, sellerCustomField: v.cf, skuMismatch: mismatch, attributesLabel: v.label,
        externalPriceCents: v.price, externalStock: v.qty, externalStockIsExact: null, logisticType: l.logisticType,
        stockLocations: (l.isFulfillment ? { fulfillment: true } : Prisma.DbNull) as Prisma.InputJsonValue, ...ligar,
        needsReview: !ligar.productId || mismatch, lastSyncedAt: now, rawMin: { status: l.status } as Prisma.InputJsonValue };
      if (cur) await tx.marketplaceListingVariant.update({ where: { id: cur.id }, data: vd });
      else await tx.marketplaceListingVariant.create({ data: { ...vd, listingId: listing.id, variationKey: v.key } });
      return ligar;
    });
    if (!link.productId) unlinked += 1;
  }
  // variação que sumiu do anúncio: sai do espelho (item de venda que apontava para ela guarda o próprio SKU/variação)
  await db.marketplaceListingVariant.deleteMany({ where: { listingId: listing.id, variationKey: { notIn: variants.map((v) => v.key) } } });
  return { created: !existing, unlinked };
}

/**
 * Uma FATIA da varredura de anúncios (§5.2 item 4): uma página de ids, detalhes em lotes de 20, cursor salvo. Quando a varredura
 * termina, o cursor volta ao começo e `last_scan_at` registra. Teto de tempo: para entre lotes se passar de `maxMs`.
 */
export async function mirrorListingsTick(o: { now?: Date; maxMs?: number } = {}) {
  const now = o.now ?? new Date(); const started = Date.now(); const maxMs = o.maxMs ?? 20_000;
  const channelId = await mlChannelId();
  const ready = await readyToTick(channelId, now);
  if (!ready.ok) return { skipped: ready.reason };
  const reader = getMirrorReader();
  const st = await db.marketplaceSyncState.findUnique({ where: { channelId } });
  const cursor = (st?.listingsCursor as ScanCursor | null) ?? { mode: "offset", offset: 0 };
  let created = 0, updated = 0, failed = 0, unlinked = 0;
  try {
    const page = await reader.listListingIds(cursor);
    let i = 0;
    for (; i < page.ids.length; i += 20) {
      if (Date.now() - started > maxMs) break;
      const r = await reader.getListings(page.ids.slice(i, i + 20));
      failed += r.failed.length;
      for (const l of r.ok) { const u = await upsertMirrorListing(channelId, l, now); if (u.created) created += 1; else updated += 1; unlinked += u.unlinked; }
    }
    const finishedPage = i >= page.ids.length;
    // página incompleta (teto de tempo): o mesmo cursor de novo no próximo tick (idempotente)
    const next = finishedPage ? page.next : cursor;
    await db.marketplaceSyncState.upsert({ where: { channelId },
      update: { listingsCursor: (next ?? Prisma.DbNull) as Prisma.InputJsonValue, ...(finishedPage && !page.next ? { lastScanAt: now } : {}) },
      create: { channelId, listingsCursor: (next ?? Prisma.DbNull) as Prisma.InputJsonValue, ...(finishedPage && !page.next ? { lastScanAt: now } : {}) } });
    await recordSuccess(channelId, now);
    return { created, updated, failed, unlinked, done: finishedPage && !page.next };
  } catch (e) {
    const wait = await recordFailure(channelId, e, now);
    return { error: e instanceof ChannelError ? e.kind : "unexpected", retryInSeconds: wait, created, updated };
  }
}

// ------------------------------------------------------------------------------------------------------------- pedidos
/** Grava o pedido do espelho SÓ se for mais novo que o gravado (§6.5). Itens trocados por inteiro na mesma transação. */
export async function upsertMirrorOrder(channelId: string, o: ExternalOrderFull, now = new Date()): Promise<"created" | "updated" | "stale"> {
  const r = await upsertMirrorOrderTx(channelId, o, now);
  // PR D: e-mail ao dono "Nova venda no Mercado Livre" — DEPOIS do commit, protegido (nunca desfaz nem atrasa a leitura do ML)
  if (r.saved) await afterMirrorOrderSaved(r.saved, r.prevStatus, now);
  return r.result;
}

async function upsertMirrorOrderTx(channelId: string, o: ExternalOrderFull, now: Date): Promise<{ result: "created" | "updated" | "stale"; prevStatus: string | null;
  saved: { id: string; externalOrderId: string; packId: string | null; status: string; paidAt: Date | null; orderedAt: Date } | null }> {
  return db.$transaction(async (tx) => {
    // trava a linha do pedido (ou a chave dele) — duas leituras ao mesmo tempo não se atropelam
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`ml-order:${o.externalOrderId}`}))::text AS locked`;
    const cur = await tx.marketplaceOrder.findUnique({ where: { channelId_externalOrderId: { channelId, externalOrderId: o.externalOrderId } }, select: { id: true, externalUpdatedAt: true, paidAt: true, status: true } });
    if (cur && cur.externalUpdatedAt >= o.updatedAt) {
      await tx.marketplaceOrder.update({ where: { id: cur.id }, data: { lastFetchedAt: now } });
      return { result: "stale" as const, prevStatus: cur.status, saved: null };
    }
    const gross = o.items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);
    const data = { packId: o.packId, status: o.status, statusDetail: o.statusDetail, shippingId: o.shippingId, tags: o.tags,
      // LGPD §5.7: lista fechada
      buyerRef: (o.buyer ? { id: o.buyer.id, nickname: o.buyer.nickname } : Prisma.DbNull) as Prisma.InputJsonValue,
      // r228 M-3: item incompleto ⇒ total DESCONHECIDO (null), nunca a soma só dos itens que vieram (§5.8 regra 1)
      itemsGrossCents: o.items.length && !o.itemsIncomplete ? gross : null,
      orderedAt: o.orderedAt, paidAt: o.status === "paid" ? (o.closedAt ?? cur?.paidAt ?? null) : (cur?.paidAt ?? null),
      externalUpdatedAt: o.updatedAt, lastFetchedAt: now };
    const row = cur ? await tx.marketplaceOrder.update({ where: { id: cur.id }, data })
      : await tx.marketplaceOrder.create({ data: { ...data, channelId, externalOrderId: o.externalOrderId } });
    await tx.marketplaceOrderItem.deleteMany({ where: { marketplaceOrderId: row.id } });
    for (const it of o.items) {
      const variant = await tx.marketplaceListingVariant.findFirst({ where: { listing: { channelId, externalId: it.externalItemId }, variationKey: it.externalVariationId ?? "" }, select: { id: true } });
      await tx.marketplaceOrderItem.create({ data: { marketplaceOrderId: row.id, externalItemId: it.externalItemId, externalVariationId: it.externalVariationId,
        sellerSku: it.sellerSku, title: it.title, quantity: it.quantity, unitPriceCents: it.unitPriceCents, saleFeeCents: it.saleFeeCents, variantId: variant?.id ?? null } });
    }
    return { result: (cur ? "updated" : "created") as "updated" | "created", prevStatus: cur?.status ?? null,
      saved: { id: row.id, externalOrderId: row.externalOrderId, packId: row.packId, status: row.status, paidAt: row.paidAt, orderedAt: row.orderedAt } };
  });
}

/**
 * `poll` de pedidos (§5.2 `ml-orders-poll`): busca por data de ATUALIZAÇÃO desde o cursor − 15 min (sobreposição, idempotente) e
 * relê por `GET /orders/{id}` um lote dos pedidos ainda abertos (a busca esconde os cancelados). Primeiro uso (D-17): a partir de
 * quando a conta foi conectada — as vendas antigas vieram pela planilha (R-163).
 */
export async function pollOrdersTick(o: { now?: Date; maxMs?: number; reread?: number } = {}) {
  const now = o.now ?? new Date(); const started = Date.now(); const maxMs = o.maxMs ?? 20_000;
  const channelId = await mlChannelId();
  const ready = await readyToTick(channelId, now);
  if (!ready.ok) return { skipped: ready.reason };
  const reader = getMirrorReader();
  const st = await db.marketplaceSyncState.findUnique({ where: { channelId } });
  const integ = await db.integration.findUnique({ where: { provider: ML_PROVIDER }, select: { accountInfo: true } });
  const connectedAt = (() => { const v = (integ?.accountInfo as { connectedAt?: unknown } | null)?.connectedAt; const d = typeof v === "string" ? new Date(v) : null; return d && Number.isFinite(d.getTime()) ? d : null; })();
  // r228 M-2: uma busca que não terminou num tick CONTINUA no próximo (mesmo `from`, offset salvo); o cursor só vira base de uma busca
  // nova quando a anterior chegou ao fim — senão uma venda de uma página não lida poderia ficar para trás do cursor e sumir
  const pending = st?.ordersFrom ?? null;
  const base = st?.ordersCursor ?? connectedAt ?? new Date(now.getTime() - 86_400_000);
  const from = pending ?? new Date(base.getTime() - 15 * 60_000);
  let created = 0, updated = 0, stale = 0, reread = 0, rereadFailed = 0; let maxUpdated = st?.ordersCursor ?? null;
  let offset = pending ? st?.ordersOffset ?? 0 : 0; let searchDone = false;
  const savePending = () => db.marketplaceSyncState.upsert({ where: { channelId },
    update: searchDone ? { ordersCursor: maxUpdated, ordersFrom: null, ordersOffset: null } : { ordersCursor: maxUpdated, ordersFrom: from, ordersOffset: offset },
    create: { channelId, ordersCursor: maxUpdated, ...(searchDone ? {} : { ordersFrom: from, ordersOffset: offset }) } });
  try {
    for (let pages = 0; pages < 20; pages++) {
      if (Date.now() - started > maxMs) break;
      const page = await reader.searchOrders({ updatedFrom: from, offset });
      for (const ord of page.items) {
        const r = await upsertMirrorOrder(channelId, ord, now);
        if (r === "created") created += 1; else if (r === "updated") updated += 1; else stale += 1;
        if (!maxUpdated || ord.updatedAt > maxUpdated) maxUpdated = ord.updatedAt;
      }
      if (page.nextOffset == null) { searchDone = true; break; }
      offset = page.nextOffset;
    }
    // releitura dos abertos mais antigos de conferir (cancelamento só aparece assim)
    const open = await db.marketplaceOrder.findMany({ where: { channelId, status: { in: ML_OPEN_ORDER_STATUSES } }, orderBy: { lastFetchedAt: "asc" }, take: o.reread ?? 10, select: { externalOrderId: true } });
    for (const x of open) {
      if (Date.now() - started > maxMs) break;
      try {
        const r = await upsertMirrorOrder(channelId, await reader.getOrder(x.externalOrderId), now);
        reread += 1; if (r === "updated") updated += 1;
      } catch (e) {
        // r228 M-1: problema de UM pedido (404, 403, resposta inválida) não trava os outros — vai para o fim da fila (o estado gravado
        // continua o último conhecido). Só falha do CANAL (limite, fora do ar, tempo, autorização) para o tick e grava a espera
        if (!(e instanceof ChannelError) || TRANSIENT.includes(e.kind)) throw e;
        rereadFailed += 1;
        await db.marketplaceOrder.updateMany({ where: { channelId, externalOrderId: x.externalOrderId }, data: { lastFetchedAt: now } });
      }
    }
    await savePending();
    await db.marketplaceSyncState.update({ where: { channelId }, data: { lastOrdersPollAt: now } });
    await recordSuccess(channelId, now);
    return { created, updated, stale, reread, rereadFailed };
  } catch (e) {
    // o cursor só avança com o que foi gravado: nada se perde, o próximo tick repete a janela
    await savePending();
    const wait = await recordFailure(channelId, e, now);
    return { error: e instanceof ChannelError ? e.kind : "unexpected", retryInSeconds: wait, created, updated };
  }
}

// ------------------------------------------------------------------------------------------------------------- telas (§6.2)
export type ListingFilter = "todos" | "sem-produto" | "divergencia" | "full" | "pausados";
const LISTING_FILTERS: ListingFilter[] = ["todos", "sem-produto", "divergencia", "full", "pausados"];
export const parseListingFilter = (v: unknown): ListingFilter => (LISTING_FILTERS.includes(v as ListingFilter) ? (v as ListingFilter) : "todos");

/** Anúncios do espelho com as variações e o produto da loja (só leitura; nunca chama o ML). */
export async function listMirrorListings(user: SessionUser, q: { filter?: ListingFilter; search?: string; take?: number } = {}) {
  requirePermission(user, "integrations.write");
  const channelId = await mlChannelId();
  const search = (q.search ?? "").trim().slice(0, 80);
  const where: Prisma.MarketplaceListingWhereInput = { channelId, externalId: { startsWith: "MLB" },
    ...(search ? { OR: [{ externalTitle: { contains: search, mode: "insensitive" } }, { externalId: { contains: search.toUpperCase() } }, { externalSku: { contains: search, mode: "insensitive" } }] } : {}),
    ...(q.filter === "sem-produto" ? { OR: [{ productId: null }, { variants: { some: { productId: null } } }] } : {}),
    ...(q.filter === "divergencia" ? { skuMismatch: true } : {}),
    ...(q.filter === "full" ? { logisticType: "fulfillment" } : {}),
    ...(q.filter === "pausados" ? { externalStatus: { in: ["paused", "closed", "inactive", "under_review"] } } : {}) };
  const [rows, counts] = await Promise.all([
    db.marketplaceListing.findMany({ where, orderBy: [{ needsReview: "desc" }, { externalTitle: "asc" }], take: Math.min(q.take ?? 100, 200),
      include: { product: { select: { id: true, sku: true, name: true, allowBackorder: true } }, offer: { select: { label: true, packQty: true } },
        variants: { orderBy: { variationKey: "asc" }, include: { product: { select: { id: true, sku: true, name: true, allowBackorder: true } } } } } }),
    Promise.all(LISTING_FILTERS.map(async (f) => [f, await db.marketplaceListing.count({ where: { channelId, externalId: { startsWith: "MLB" },
      ...(f === "sem-produto" ? { OR: [{ productId: null }, { variants: { some: { productId: null } } }] } : f === "divergencia" ? { skuMismatch: true } : f === "full" ? { logisticType: "fulfillment" }
        : f === "pausados" ? { externalStatus: { in: ["paused", "closed", "inactive", "under_review"] } } : {}) } })] as const)),
  ]);
  const site = await db.salesChannel.findUnique({ where: { code: "site" }, select: { id: true } });
  const prices = site ? await db.channelPrice.findMany({ where: { channelId: site.id, productId: { in: rows.map((r) => r.productId).filter((x): x is string => !!x) } }, select: { productId: true, offerId: true, regularPriceCents: true, isActive: true } }) : [];
  const priceOf = new Map(prices.filter((p) => p.isActive && !p.offerId).map((p) => [p.productId, p.regularPriceCents]));
  const sync = await db.marketplaceSyncState.findUnique({ where: { channelId }, select: { lastScanAt: true } });
  return { rows: rows.map((r) => ({ ...r, sitePriceCents: r.productId ? priceOf.get(r.productId) ?? null : null })), counts: Object.fromEntries(counts) as Record<ListingFilter, number>, lastScanAt: sync?.lastScanAt ?? null };
}

export type OrderFilter = "todas" | "pagas" | "canceladas" | "sem-produto";
const ORDER_FILTERS: OrderFilter[] = ["todas", "pagas", "canceladas", "sem-produto"];
export const parseOrderFilter = (v: unknown): OrderFilter => (ORDER_FILTERS.includes(v as OrderFilter) ? (v as OrderFilter) : "todas");

/** Vendas do espelho (últimos `days` dias) com o produto da loja de cada item (só leitura; nunca chama o ML). */
export async function listMirrorOrders(user: SessionUser, q: { filter?: OrderFilter; days?: number; now?: Date } = {}) {
  requirePermission(user, "integrations.write");
  const channelId = await mlChannelId();
  const days = [7, 30, 90].includes(q.days ?? 0) ? q.days! : 7;
  const since = new Date((q.now ?? new Date()).getTime() - days * 86_400_000);
  const where: Prisma.MarketplaceOrderWhereInput = { channelId, orderedAt: { gte: since },
    ...(q.filter === "pagas" ? { status: "paid" } : q.filter === "canceladas" ? { status: "cancelled" } : q.filter === "sem-produto" ? { items: { some: { OR: [{ variantId: null }, { variant: { productId: null } }] } } } : {}) };
  const rows = await db.marketplaceOrder.findMany({ where, orderBy: { orderedAt: "desc" }, take: 200,
    include: { items: { include: { variant: { select: { productId: true, product: { select: { sku: true, name: true } } } } } }, channelOrder: { select: { id: true, status: true } } } });
  const sync = await db.marketplaceSyncState.findUnique({ where: { channelId }, select: { lastOrdersPollAt: true } });
  return { rows, days, lastPollAt: sync?.lastOrdersPollAt ?? null, conn: await getMercadoLivreConnection(user) };
}

/** "Ler agora" do painel: um tick de cada (mesmas regras do worker; 2FA não precisa — só lê). */
export async function readMercadoLivreNow(user: SessionUser) {
  requirePermission(user, "integrations.write");
  const listings = await mirrorListingsTick({ maxMs: 8_000 });
  const orders = await pollOrdersTick({ maxMs: 8_000, reread: 5 });
  return { listings, orders, autoRegisterSales: C.autoRegisterSales };
}
