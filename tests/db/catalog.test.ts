import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice, setPriceTiers } from "@/modules/pricing/pricing.service";
import { createPromotion } from "@/modules/promotions/promotions.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { browseCatalog, getPublicProductPage, quoteOfferPrice, homeData, storeContact } from "@/modules/catalog/catalog.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { FORBIDDEN_PUBLIC_KEYS } from "@/modules/products/products.public-repo";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000004", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const SP = (s: string) => new Date(`${s}-03:00`);
let pix = ""; let pcb = ""; let off100 = ""; let off1000 = "";

/** Deixa um produto realmente vendável: preço, imagem, dimensões, estoque e status active. */
async function publish(productId: string, offerId: string, priceCents: number) {
  await setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents: priceCents });
  await addImage(admin, productId, { url: `/uploads/${productId}.jpg`, alt: "foto" });
  await updateProduct(admin, productId, { weightGrams: 500, heightMm: 50, widthMm: 200, lengthMm: 350 });
  await recordMovement(admin, { productId, type: "in_", quantity: 100 });
  await setProductStatus(admin, productId, "active");
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  off1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await publish(pix, off100, 4975);
  await setChannelPrice(admin, { channelCode: "site", offerId: off1000, regularPriceCents: 34935 });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 10 — catálogo público", () => {
  it("produto ativo aparece; draft/inactive/archived e sem preço não aparecem como compráveis", async () => {
    const all = await browseCatalog();
    expect(all.items.map((i) => i.sku)).toEqual(["PIX-P39-OUT"]);          // só o publicado
    expect(all.items[0].purchasable).toBe(true);
    expect(await getPublicProductPage("pcb-modulo-led-p3-9")).toBeNull();  // draft
    // produto ativo mas SEM preço em nenhuma oferta → aparece no catálogo, não comprável
    await addImage(admin, pcb, { url: "/uploads/pcb.jpg" });
    await updateProduct(admin, pcb, { weightGrams: 500, heightMm: 50, widthMm: 200, lengthMm: 350, saleMode: "quote" });
    await setProductStatus(admin, pcb, "active");
    const page = await getPublicProductPage("pcb-modulo-led-p3-9");
    expect(page).not.toBeNull();
    expect(page!.purchasable).toBe(false); expect(page!.quoteOnly).toBe(true);
    expect(page!.offers.every((o) => o.price === null)).toBe(true);
    await setProductStatus(admin, pcb, "inactive");
    expect(await getPublicProductPage("pcb-modulo-led-p3-9")).toBeNull();
    expect((await browseCatalog()).items.map((i) => i.sku)).toEqual(["PIX-P39-OUT"]);
  });

  it("ofertas apresentadas por rótulo; trocar de oferta muda o preço resolvido", async () => {
    const p = (await getPublicProductPage("pixel-led-p3-9-outdoor"))!;
    expect(p.offers.map((o) => o.label)).toContain("100 unidades");
    const o100 = p.offers.find((o) => o.id === off100)!; const o1000 = p.offers.find((o) => o.id === off1000)!;
    expect(o100.price!.unitPriceCents).toBe(4975);
    expect(o1000.price!.unitPriceCents).toBe(34935);
    expect((await quoteOfferPrice(off1000, 1)).ok && (await quoteOfferPrice(off1000, 1)) as { unitPriceCents: number }).toMatchObject({ unitPriceCents: 34935 });
  });

  it("quantidade com faixa válida muda o preço; promoção vigente aparece com o regular riscado", async () => {
    const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: off100, channel: { code: "site" } } });
    await setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 4500 }]);
    expect(await quoteOfferPrice(off100, 4)).toMatchObject({ ok: true, unitPriceCents: 4975 });
    expect(await quoteOfferPrice(off100, 5)).toMatchObject({ ok: true, unitPriceCents: 4500, lineTotalCents: 22500 });
    await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975, promoPriceCents: 4499, promoStartsAt: SP("2020-01-01T00:00:00") });
    const card = (await browseCatalog()).items[0];
    expect(card).toMatchObject({ fromPriceCents: 4499, fromRegularCents: 4975, onSale: true });
    const promo = await createPromotion(admin, { name: "Semana do pixel", type: "percent", value: 10, startsAt: SP("2020-01-01T00:00:00"), scope: "products", productIds: [pix] });
    expect((await quoteOfferPrice(off100, 1)).ok && await quoteOfferPrice(off100, 1)).toMatchObject({ unitPriceCents: 4975 - Math.round(4975 * 0.1) }); // 10% sobre o REGULAR (não sobre o promocional)
    await db.promotion.update({ where: { id: promo.id }, data: { isActive: false } });
  });

  it("nunca vaza dado interno: custo, margem, estoque exato, alias, canal, auditoria", async () => {
    const page = (await getPublicProductPage("pixel-led-p3-9-outdoor"))!;
    const json = JSON.stringify(page);
    for (const k of FORBIDDEN_PUBLIC_KEYS) expect(page).not.toHaveProperty(k);
    for (const k of ["unitCostCents", "costs", "marginRatio", "stockOnHandCached", "stockReservedCached", "aliases", "listings", "externalPriceCents", "channelPrices", "needsReview", "auditLog"]) expect(json).not.toContain(k);
    expect(json).not.toContain("8806096037775"); // alias/GTIN interno não vaza na página
    expect(json).not.toContain('"10"');          // custo por unidade (R$0,10 = 10 centavos) não aparece
    expect(page.availability).toBe("in_stock");  // faixa, não número
    expect(json).not.toContain("stockMin");
    const card = (await browseCatalog()).items[0]; const cj = JSON.stringify(card);
    expect(cj).not.toMatch(/cost|margin|stockOnHand|external/i);
  });

  it("produto sem custo continua público quando tem preço válido", async () => {
    const semCusto = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P29" } });
    const off = await db.productOffer.findFirstOrThrow({ where: { productId: semCusto.id } });
    await db.product.update({ where: { id: semCusto.id }, data: { needsReview: false } });
    await publish(semCusto.id, off.id, 35000);
    const page = (await getPublicProductPage(semCusto.slug))!;
    expect(page.purchasable).toBe(true);
    expect(await db.$queryRaw`SELECT 1 FROM v_products_without_cost WHERE sku = 'PCB-P29'`).toHaveLength(1); // sem custo no admin
    expect(JSON.stringify(page)).not.toContain("cost");
  });

  it("referência do ML nunca vira preço do site", async () => {
    const listing = await db.marketplaceListing.findFirstOrThrow({ where: { productId: pix, externalTitle: "Kit 1.000 Un Pixel P3.9 Outdoor" } });
    expect(listing.externalPromoPriceCents).toBe(33887);
    const p = (await getPublicProductPage("pixel-led-p3-9-outdoor"))!;
    expect(p.offers.find((o) => o.id === off1000)!.price!.unitPriceCents).toBe(34935); // preço do site, não 33887
    expect(JSON.stringify(p)).not.toContain("33887");
  });

  it("busca: por nome, por SKU e por alias — sem expor o alias; tolera erro de digitação; injeção não quebra", async () => {
    expect((await browseCatalog({ q: "pixel" })).items.map((i) => i.sku)).toContain("PIX-P39-OUT");
    expect((await browseCatalog({ q: "PIX-P39-OUT" })).items[0].sku).toBe("PIX-P39-OUT");
    expect((await browseCatalog({ q: "pixel p39" })).items.length).toBeGreaterThan(0);
    const byAlias = await browseCatalog({ q: "PIX-P39-100" }); // SKU antigo, alias resolvido
    expect(byAlias.items.map((i) => i.sku)).toEqual(["PIX-P39-OUT"]);
    expect(JSON.stringify(byAlias)).not.toContain("PIX-P39-100"); // alias resolve, mas não é exibido
    // alias pendente de confirmação (GTIN, docs/01-negocio-e-dados/05-DADOS-PENDENTES.md B15) NÃO resolve busca pública
    expect((await browseCatalog({ q: "8806096037775" })).items).toEqual([]);
    expect((await browseCatalog({ q: "'; DROP TABLE products; --" })).items).toEqual([]);
    expect(await db.product.count()).toBeGreaterThan(0);
    expect((await browseCatalog({ q: "produto-que-nao-existe" })).items).toEqual([]);
  });

  it("filtros: categoria, marca, faixa de preço, só disponíveis; ordenação por preço", async () => {
    expect((await browseCatalog({ categorySlug: "pixels-lampadas" })).items.map((i) => i.sku)).toEqual(["PIX-P39-OUT"]);
    expect((await browseCatalog({ categorySlug: "fontes" })).items).toEqual([]);
    expect((await browseCatalog({ minCents: 100000 })).items).toEqual([]);
    expect((await browseCatalog({ maxCents: 100000 })).items.length).toBeGreaterThan(0);
    const asc = await browseCatalog({ sort: "price_asc" });
    expect(asc.items[0].fromPriceCents!).toBeLessThanOrEqual(asc.items[asc.items.length - 1].fromPriceCents!);
    expect((await browseCatalog({ onlyAvailable: true })).items.every((i) => i.purchasable)).toBe(true);
  });

  it("disponibilidade em faixa: indisponível quando reservado/zerado; nunca número", async () => {
    const semCusto = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P29" } });
    await recordMovement(admin, { productId: semCusto.id, type: "out", quantity: 100, note: "esvaziar para teste" });
    const page = (await getPublicProductPage(semCusto.slug))!;
    expect(page.availability).toBe("out_of_stock");
    expect(page.purchasable).toBe(false);
    expect(JSON.stringify(page)).not.toMatch(/"(onHand|available|quantity)":/);
  });

  it("dados incompletos: produto sem imagem e sem specs não inventa nada", async () => {
    const p = (await getPublicProductPage("pixel-led-p3-9-outdoor"))!;
    expect(p.specs).toEqual([]);                       // nenhum atributo preenchido no seed
    expect(p.warrantyText).toBeNull();                 // garantia não inventada
    expect(p.brand).toBeNull();                        // marca não inventada
    await db.productImage.deleteMany({ where: { productId: pix } });
    const card = (await browseCatalog({ q: "pixel" })).items.find((c) => c.sku === "PIX-P39-OUT")!;
    expect(card.imageUrl).toBeNull();                  // sem foto, sem placeholder falso
  });

  it("WhatsApp e contato vêm de settings: placeholder não vira link", async () => {
    expect(await storeContact()).toMatchObject({ whatsappDigits: null, whatsappUrl: null, email: null });
    await updateSetting(admin, "store.whatsapp_number", "+55 11 91234-5678");
    expect((await storeContact()).whatsappUrl).toBe("https://wa.me/5511912345678");
    await updateSetting(admin, "store.whatsapp_number", "[CONFIGURAR_WHATSAPP]");
  });

  it("home: destaques, novidades e categorias com produto ativo", async () => {
    const h = await homeData();
    expect(h.categories.map((c) => c.slug)).toContain("pixels-lampadas");
    expect(h.categories.map((c) => c.slug)).not.toContain("fontes"); // categoria sem produto ativo não aparece
    expect([...h.featured, ...h.latest].map((c) => c.sku)).toContain("PIX-P39-OUT");
  });
});
