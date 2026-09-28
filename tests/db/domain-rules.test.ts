import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";

let channelId = ""; let productId = ""; let offer100 = ""; let offer1000 = "";

beforeAll(async () => {
  await truncateAll();
  const ch = await db.salesChannel.create({ data: { code: "site", name: "Site" } });
  channelId = ch.id;
  const p = await db.product.create({ data: { sku: "PIX-P39-OUT", name: "Pixel P3.9 outdoor", slug: "pixel-p39-outdoor" } });
  productId = p.id;
  offer100 = (await db.productOffer.create({ data: { productId, label: "100 unidades", packQty: 100 } })).id;
  offer1000 = (await db.productOffer.create({ data: { productId, label: "1.000 unidades", packQty: 1000 } })).id;
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R2 — unicidade de channel_prices com offer_id nulo", () => {
  it("permite 1 preço de produto (sem oferta) e 1 por oferta; rejeita duplicatas em ambos os casos", async () => {
    await db.channelPrice.create({ data: { channelId, productId, regularPriceCents: 5000 } });
    await expect(db.channelPrice.create({ data: { channelId, productId, regularPriceCents: 5100 } })).rejects.toThrow();
    await db.channelPrice.create({ data: { channelId, productId, offerId: offer100, regularPriceCents: 4975 } });
    await expect(db.channelPrice.create({ data: { channelId, productId, offerId: offer100, regularPriceCents: 4900 } })).rejects.toThrow();
    await db.channelPrice.create({ data: { channelId, productId, offerId: offer1000, regularPriceCents: 34935 } });
    expect(await db.channelPrice.count({ where: { channelId, productId } })).toBe(3);
  });
  it("rejeita oferta que não pertence ao produto", async () => {
    const other = await db.product.create({ data: { sku: "PCB-P39", name: "PCB P3.9", slug: "pcb-p39" } });
    await expect(db.channelPrice.create({ data: { channelId, productId: other.id, offerId: offer100, regularPriceCents: 1 } })).rejects.toThrow(/não pertence/);
  });
});

describe("histórico de preço automático", () => {
  it("grava old → new ao alterar regular e promo", async () => {
    const cp = await db.channelPrice.findFirstOrThrow({ where: { channelId, offerId: offer100 } });
    await db.channelPrice.update({ where: { id: cp.id }, data: { regularPriceCents: 5537, promoPriceCents: 5102 } });
    const hist = await db.priceHistory.findMany({ where: { offerId: offer100 }, orderBy: { changedAt: "asc" } });
    expect(hist.map((h) => [h.field, h.oldCents, h.newCents])).toEqual([["regular", null, 4975], ["regular", 4975, 5537], ["promo", null, 5102]]);
  });
});

describe("SKU canônico imutável", () => {
  it("bloqueia UPDATE de sku", async () => {
    await expect(db.product.update({ where: { id: productId }, data: { sku: "OUTRO" } })).rejects.toThrow(/imutável/);
  });
});

describe("estoque: caches derivados e reserva concorrente (R5)", () => {
  it("on_hand = soma de movimentos; movimento zero é rejeitado", async () => {
    await db.inventoryMovement.create({ data: { productId, type: "in_", quantity: 5 } });
    await expect(db.inventoryMovement.create({ data: { productId, type: "adjustment", quantity: 0 } })).rejects.toThrow();
    const p = await db.product.findUniqueOrThrow({ where: { id: productId } });
    expect(p.stockOnHandCached).toBe(5);
  });
  it("disponível 5: reservar 4 e 3 em paralelo → exatamente uma falha; nunca 7 reservados", async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    const results = await Promise.allSettled([4, 3].map((quantity) =>
      db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM products WHERE id = ${productId}::uuid FOR UPDATE`;
        return tx.stockReservation.create({ data: { productId, quantity, expiresAt } });
      })));
    const ok = results.filter((r) => r.status === "fulfilled").length;
    expect(ok).toBe(1);
    const p = await db.product.findUniqueOrThrow({ where: { id: productId } });
    expect(p.stockReservedCached).toBeLessThanOrEqual(5);
    expect(p.stockOnHandCached - p.stockReservedCached).toBeGreaterThanOrEqual(0);
  });
});

describe("frete de marketplace negativo é aceito; custo NULL não vira zero", async () => {
  it("channel_order_items aceita shipping_cost_cents = -99 e custo ausente fica NULL na view", async () => {
    const ml = await db.salesChannel.create({ data: { code: "mercado_livre", name: "Mercado Livre" } });
    const co = await db.channelOrder.create({ data: { channelId: ml.id, externalOrderId: "2000014786614925", orderedAt: new Date("2026-08-30T12:00:00Z"), grossCents: 19750, importedFrom: "spreadsheet",
      items: { create: { externalSku: "DH", quantity: 1, baseUnits: 1, unitPriceCents: 19750, marketplaceFeeCents: 3555, shippingCostCents: -99 } } } });
    const rows = await db.$queryRaw<{ shipping_cost_cents: bigint | number; cost_cents: number | null; profit_cents: number | null; week_start: Date }[]>`
      SELECT shipping_cost_cents, cost_cents, profit_cents, week_start FROM v_sale_lines_profit WHERE order_ref = ${co.id}::uuid`;
    expect(Number(rows[0].shipping_cost_cents)).toBe(-99);
    expect(rows[0].cost_cents).toBeNull();
    expect(rows[0].profit_cents).toBeNull();
    expect(new Date(rows[0].week_start).toISOString().slice(0, 10)).toBe("2026-08-24");
  });
});

describe("product_cost_at — custo vigente por data (regra 4)", () => {
  it("retorna o custo válido na data, NULL antes do primeiro registro", async () => {
    await db.productCost.create({ data: { productId, unitCostCents: 10, validFrom: new Date("2026-09-01T00:00:00Z"), source: "spreadsheet" } });
    await db.productCost.create({ data: { productId, unitCostCents: 12, validFrom: new Date("2026-09-15T00:00:00Z"), source: "manual" } });
    const q = (d: string) => db.$queryRaw<{ c: number | null }[]>`SELECT product_cost_at(${productId}::uuid, ${d}::timestamptz) AS c`;
    expect((await q("2026-08-30"))[0].c).toBeNull();
    expect((await q("2026-09-10"))[0].c).toBe(10);
    expect((await q("2026-09-20"))[0].c).toBe(12);
  });
});
