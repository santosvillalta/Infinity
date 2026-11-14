/**
 * Mercado Livre — tradução PURA das respostas da API para a porta do espelho (sem rede, sem banco; testável).
 * Fontes: MERCADO_LIVRE_INTEGRACAO.md §4.4 (pedidos, `pack_id`, `sale_fee`), §4.5 (`SELLER_SKU`, variações, User Products,
 * `/items/bulk` com `status_code`), §4.8 (`logistic_type`, `fulfillment` = Full). Corpo do ML = NÃO confiável: tipos conferidos,
 * textos cortados, ids só dígitos/letras esperados. Do comprador, só id e apelido (LGPD §5.7).
 */
import type { BulkResult, ExternalListingFull, ExternalOrderFull, ExternalVariation } from "@/modules/marketplace/ports/listing-mirror";

type Attr = { id?: unknown; value_name?: unknown; name?: unknown };
type MlVariation = { id?: unknown; price?: unknown; available_quantity?: unknown; attribute_combinations?: unknown; attributes?: unknown; seller_custom_field?: unknown; user_product_id?: unknown };
type MlItem = { id?: unknown; title?: unknown; status?: unknown; sub_status?: unknown; permalink?: unknown; listing_type_id?: unknown; shipping?: { logistic_type?: unknown } | null;
  user_product_id?: unknown; family_id?: unknown; seller_id?: unknown; price?: unknown; original_price?: unknown; available_quantity?: unknown; attributes?: unknown; seller_custom_field?: unknown; variations?: unknown };

const str = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const idStr = (v: unknown): string | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? String(v) : typeof v === "string" && /^\d{1,20}$/.test(v) ? v : null);
export const cents = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e9 ? Math.round(v * 100) : null);
const qty = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** `SELLER_SKU` dos atributos (o oficial); `seller_custom_field` é outro campo — reserva. */
export function sellerSkuFrom(attributes: unknown): string | null {
  const a = arr<Attr>(attributes).find((x) => x && x.id === "SELLER_SKU");
  return a ? str(a.value_name, 120) : null;
}

/** Os dois existem e são diferentes ⇒ selo "código divergente" (comparação sem espaços nas pontas e sem diferença de caixa). */
export const skuMismatch = (sellerSku: string | null, customField: string | null) =>
  !!sellerSku && !!customField && sellerSku.trim().toLowerCase() !== customField.trim().toLowerCase();

function mapVariation(v: MlVariation): ExternalVariation | null {
  const id = idStr(v.id);
  if (!id) return null;
  const label = arr<Attr>(v.attribute_combinations).map((c) => str(c?.value_name, 60)).filter(Boolean).join(" · ") || null;
  return { externalVariationId: id, userProductId: str(v.user_product_id, 40), sellerSku: sellerSkuFrom(v.attributes), sellerCustomField: str(v.seller_custom_field, 120),
    attributesLabel: label, priceCents: cents(v.price), availableQuantity: qty(v.available_quantity) };
}

export function mapItem(raw: unknown): ExternalListingFull | null {
  const b = (raw && typeof raw === "object" ? raw : {}) as MlItem;
  const id = str(b.id, 30);
  if (!id || !/^[A-Z]{3}\d{1,15}$/.test(id)) return null;
  const price = typeof b.price === "number" ? b.price : null; const original = typeof b.original_price === "number" ? b.original_price : null;
  const logistic = str(b.shipping?.logistic_type, 40);
  return {
    externalId: id, title: str(b.title, 300) ?? "", status: str(b.status, 30), subStatus: arr<unknown>(b.sub_status).map((x) => str(x, 40)).filter((x): x is string => !!x),
    permalink: (() => { const p = str(b.permalink, 500); return p && /^https:\/\/[a-z0-9.-]*mercadoli(vre|bre)\.com(\.br)?\//i.test(p) ? p : null; })(),
    sellerId: idStr(b.seller_id), listingType: str(b.listing_type_id, 40), logisticType: logistic, isFulfillment: logistic === "fulfillment",
    userProductId: str(b.user_product_id, 40), familyId: str(b.family_id, 40),
    priceCents: cents(price), promoPriceCents: original != null && price != null && original > price ? cents(price) : null,
    availableQuantity: qty(b.available_quantity),
    sellerSku: sellerSkuFrom(b.attributes), sellerCustomField: str(b.seller_custom_field, 120),
    variations: arr<MlVariation>(b.variations).map(mapVariation).filter((v): v is ExternalVariation => !!v),
  };
}

/**
 * `/items/bulk?ids=` (substituto do `/items?ids=` — R-171): lista de `{ status_code | code, body }`. Item com código ≠ 200 vai para
 * `failed` (o resto do lote vale); corpo malformado também.
 */
export function mapBulk(raw: unknown, askedIds: string[]): BulkResult {
  const out: BulkResult = { ok: [], failed: [] };
  const rows = arr<{ status_code?: unknown; code?: unknown; body?: unknown }>(raw);
  const seen = new Set<string>();
  for (const r of rows) {
    const status = typeof r?.status_code === "number" ? r.status_code : typeof r?.code === "number" ? r.code : 0;
    const item = status === 200 ? mapItem(r.body) : null;
    const bodyId = r?.body && typeof r.body === "object" ? str((r.body as { id?: unknown }).id, 30) : null;
    if (item && askedIds.includes(item.externalId)) { out.ok.push(item); seen.add(item.externalId); }
    else if (bodyId && askedIds.includes(bodyId)) { out.failed.push({ id: bodyId, status: status || 0 }); seen.add(bodyId); }
  }
  for (const id of askedIds) if (!seen.has(id)) out.failed.push({ id, status: 0 });
  return out;
}

type MlOrder = { id?: unknown; pack_id?: unknown; status?: unknown; status_detail?: unknown; tags?: unknown; date_created?: unknown; date_closed?: unknown; last_updated?: unknown; date_last_updated?: unknown;
  shipping?: { id?: unknown } | null; buyer?: { id?: unknown; nickname?: unknown } | null; seller?: { id?: unknown } | null;
  order_items?: unknown };
type MlOrderItem = { item?: { id?: unknown; variation_id?: unknown; seller_sku?: unknown; seller_custom_field?: unknown; title?: unknown } | null; quantity?: unknown; unit_price?: unknown; sale_fee?: unknown };

const date = (v: unknown): Date | null => { if (typeof v !== "string") return null; const d = new Date(v); return Number.isFinite(d.getTime()) ? d : null; };

export function mapOrder(raw: unknown): ExternalOrderFull | null {
  const o = (raw && typeof raw === "object" ? raw : {}) as MlOrder;
  const id = idStr(o.id); const created = date(o.date_created); const status = str(o.status, 30);
  if (!id || !created || !status) return null;
  const updated = date(o.date_last_updated) ?? date(o.last_updated) ?? created;
  const buyerId = idStr(o.buyer?.id);
  return {
    externalOrderId: id, packId: idStr(o.pack_id), status, statusDetail: str(o.status_detail, 60), sellerId: idStr(o.seller?.id),
    tags: arr<unknown>(o.tags).map((t) => str(t, 40)).filter((t): t is string => !!t).slice(0, 20),
    orderedAt: created, closedAt: date(o.date_closed), updatedAt: updated, shippingId: idStr(o.shipping?.id),
    // LGPD (§5.7): só id e apelido — o resto do comprador NÃO é lido
    buyer: buyerId ? { id: buyerId, nickname: str(o.buyer?.nickname, 60) } : null,
    itemsIncomplete: arr<MlOrderItem>(o.order_items).some((l) => !str(l?.item?.id, 30) || !qty(l?.quantity) || cents(l?.unit_price) == null),
    items: arr<MlOrderItem>(o.order_items).map((l) => {
      const itemId = str(l?.item?.id, 30); const q = qty(l?.quantity); const unit = cents(l?.unit_price);
      if (!itemId || !q || q <= 0 || unit == null) return null;
      return { externalItemId: itemId, externalVariationId: idStr(l.item?.variation_id), sellerSku: str(l.item?.seller_sku, 120) ?? str(l.item?.seller_custom_field, 120),
        title: str(l.item?.title, 300) ?? "", quantity: q, unitPriceCents: unit, saleFeeCents: cents(l?.sale_fee) };
    }).filter((x): x is NonNullable<typeof x> => !!x),
  };
}
