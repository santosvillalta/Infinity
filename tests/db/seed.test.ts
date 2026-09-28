import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { listings, products } from "../../prisma/seed/catalog";

beforeAll(async () => { await truncateAll(); await runSeed(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 5 — seed", () => {
  it("é idempotente: rodar de novo não duplica nada", async () => {
    const before = [await db.product.count(), await db.productOffer.count(), await db.productAlias.count(), await db.marketplaceListing.count(), await db.productCost.count(), await db.channelPrice.count(), await db.priceHistory.count()];
    await runSeed();
    const after = [await db.product.count(), await db.productOffer.count(), await db.productAlias.count(), await db.marketplaceListing.count(), await db.productCost.count(), await db.channelPrice.count(), await db.priceHistory.count()];
    expect(after).toEqual(before);
  });
  it("14 produtos canônicos, todos draft; 18 anúncios ML; nenhum estoque físico semeado", async () => {
    expect(await db.product.count()).toBe(products.length);
    expect(products.length).toBe(14);
    expect(await db.product.count({ where: { status: "draft" } })).toBe(14);
    expect(await db.marketplaceListing.count()).toBe(listings.length);
    expect(listings.length).toBe(18);
    expect(await db.inventoryMovement.count()).toBe(0);
    const sumStock = await db.product.aggregate({ _sum: { stockOnHandCached: true } });
    expect(sumStock._sum.stockOnHandCached).toBe(0);
  });
  it("R1: v_products_without_cost = 10 no total, 3 deles bundles; 4 produtos com custo", async () => {
    const rows = await db.$queryRaw<{ sku: string; kind: string }[]>`SELECT sku, kind::text FROM v_products_without_cost`;
    const expected = products.filter((p) => !p.cost).map((p) => p.sku).sort();
    expect(rows.map((r) => r.sku).sort()).toEqual(expected);
    expect(rows.length).toBe(10);
    expect(rows.filter((r) => r.kind === "bundle").length).toBe(3);
    expect(await db.productCost.count()).toBe(4);
  });
  it("custos por unidade base batem com custos-mestre.xlsx (pixel R$ 0,10/un; PCB R$ 180; receivers R$ 100) e valem desde 30/08 (R13)", async () => {
    expect((await db.productCost.findFirstOrThrow({ where: { product: { sku: "PCB-P39" } } })).validFrom.toISOString()).toBe("2026-08-30T03:00:00.000Z");
    const cost = async (sku: string) => (await db.productCost.findFirstOrThrow({ where: { product: { sku } } })).unitCostCents;
    expect(await cost("PIX-P39-OUT")).toBe(10);
    expect(await cost("PCB-P39")).toBe(18000);
    expect(await cost("RCV-DH7508")).toBe(10000);
    expect(await cost("RCV-MRV208N")).toBe(10000);
  });
  it("aliases da planilha resolvem para o produto/oferta certos; os do pixel ficam pending_confirmation (B15)", async () => {
    const dh = await db.productAlias.findUniqueOrThrow({ where: { alias: "DH" }, include: { product: true } });
    expect(dh.product?.sku).toBe("RCV-DH7508");
    expect(dh.status).toBe("resolved");
    const gtin = await db.productAlias.findUniqueOrThrow({ where: { alias: "8806096037775" }, include: { product: true, offer: true } });
    expect(gtin.product?.sku).toBe("PIX-P39-OUT");
    expect(gtin.offer?.packQty).toBe(100);
    expect(gtin.status).toBe("pending_confirmation");
  });
  it("flags dos anúncios: P2.9 com SKU P3.9 → sku_mismatch; 3 títulos cortados; bundles sem BOM", async () => {
    const p29 = await db.marketplaceListing.findFirstOrThrow({ where: { externalTitle: "P2.9 Indoor/Outdoor PCB" }, include: { product: true } });
    expect(p29.skuMismatch).toBe(true);
    expect(p29.externalSku).toBe("P3.9");
    expect(p29.product?.sku).toBe("PCB-P29");
    expect(await db.marketplaceListing.count({ where: { titleIncomplete: true } })).toBe(3);
    expect(await db.bundleItem.count()).toBe(0);
    expect(await db.product.count({ where: { kind: "bundle", needsReview: true } })).toBe(3);
  });
  it("R12: nenhum preço de site é copiado do ML pelo seed; preço do anúncio fica só como dado externo", async () => {
    expect(await db.channelPrice.count()).toBe(0);
    expect(await db.priceHistory.count()).toBe(0);
    expect(await db.marketplaceListing.count({ where: { externalPriceCents: { not: null } } })).toBe(18);
  });
  it("papéis: admin com todas as permissões; usuário admin criado com hash argon2id", async () => {
    const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@infinity.local" }, include: { roles: { include: { role: { include: { permissions: true } } } } } });
    expect(admin.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(admin.roles[0].role.permissions.length).toBe(await db.permission.count());
    expect(await db.setting.count({ where: { key: "finance.tax_rate" } })).toBe(1);
  });
});
