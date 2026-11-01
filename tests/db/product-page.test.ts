/** Etapa 24A.3B — página pública de produto: DTO, ofertas, preço, frete por oferta e SEO (banco *_test). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, updateProduct } from "@/modules/products/products.service";
import { publishAsLegacy } from "./helpers/legacy-publish";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { getPublicProductPage, productPageView, quoteOfferPrice, relatedProducts } from "@/modules/catalog/catalog.service";
import { clearShippingCache, quoteOfferShipping } from "@/modules/shipping/shipping.service";
import { productJsonLd, type PublicProductForSeo } from "@/modules/seo/seo.service";
import { FORBIDDEN_PUBLIC_KEYS } from "@/modules/products/products.public-repo";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000004", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const STOCK = 4321; // quantidade característica: não pode aparecer como número no DTO público
const offerOf = async (sku: string, packQty: number) => (await db.productOffer.findFirstOrThrow({ where: { product: { sku }, packQty } })).id;

async function publish(sku: string, prices: [number, number][]) {
  const p = await db.product.findUniqueOrThrow({ where: { sku } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
  for (const [packQty, cents] of prices) await setChannelPrice(admin, { channelCode: "site", offerId: await offerOf(sku, packQty), regularPriceCents: cents });
  await addImage(admin, p.id, { url: `/uploads/${p.id}.jpg`, alt: "foto" });
  await updateProduct(admin, p.id, { weightGrams: 20, heightMm: 10, widthMm: 50, lengthMm: 80 });
  await recordMovement(admin, { productId: p.id, type: "in_", quantity: STOCK });
  await publishAsLegacy(admin, p.id);                                            // marca provisória = dado anterior à regra
  return p;
}

let pixSlug = ""; let rcvSlug = ""; let dhSlug = "";
beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed(); clearShippingCache();
  // estes testes cobrem o TETO do seletor (a conta do servidor), não o "só em estoque": o teto de exibição vai alto para o número aparecer
  await db.setting.upsert({ where: { key: "store.stock_display_threshold" }, update: { value: 1_000_000 }, create: { key: "store.stock_display_threshold", value: 1_000_000, type: "number", group: "store", label: "teste" } });

  pixSlug = (await publish("PIX-P39-OUT", [[100, 4975], [1000, 34935]])).slug;
  rcvSlug = (await publish("RCV-MRV208N", [[1, 30000]])).slug;
  dhSlug = (await publish("RCV-DH7508", [[1, 25000]])).slug;
  const pitch = await db.attribute.findUniqueOrThrow({ where: { slug: "pitch" } });
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  await db.productAttributeValue.create({ data: { productId: pix.id, attributeId: pitch.id, valueNumber: 3.9 } });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("24A.3B — acesso", () => {
  it("publicado abre; rascunho e inexistente não (sem página, sem metadado indexável)", async () => {
    expect(await productPageView(pixSlug)).not.toBeNull();
    expect(await productPageView("pcb-modulo-led-p3-9")).toBeNull();          // PCB-P39 é rascunho no seed
    expect(await productPageView("nao-existe")).toBeNull();
  });
});

describe("24A.3B — DTO público", () => {
  it("só campos públicos explícitos; nada de custo/margem/estoque exato/alias/ids internos", async () => {
    const v = (await productPageView(pixSlug))!;
    expect(Object.keys(v).sort()).toEqual(["availability", "availabilityLabel", "baseUnit", "brandName", "category", "compat", "description", "images", "leadTimeDays",
      "name", "offers", "purchasable", "quoteOnly", "returnPolicyText", "shortDescription", "sku", "slug", "specs", "technical", "warrantyText"]);
    const json = JSON.stringify(v);
    for (const k of FORBIDDEN_PUBLIC_KEYS) expect(json).not.toContain(`"${k}"`);
    expect(json).not.toMatch(new RegExp(`[:\\[,]${STOCK}[,\\]}]`));
    // só as ofertas têm id (necessário para comprar); produto/categoria/marca não expõem ids internos
    expect(json).not.toMatch(/"(productId|categoryId|brandId)"/);
    expect(Object.keys(v.category!).sort()).toEqual(["name", "slug"]);
    expect(Object.keys(v.offers[0]).sort()).toEqual(["availability", "id", "isDefault", "label", "maxQuantity", "minQty", "packQty", "plentyInStock", "price", "purchasable", "qtyStep"]);
    expect(v.offers.map((o) => o.label)).toEqual(["100 unidades", "500 unidades", "1.000 unidades"]);
  });
  it("compatibilidade (atributos configurados) × especificações (demais + embalagens, unidade, medidas, peso) — só o que existe", async () => {
    const v = (await productPageView(pixSlug))!;
    expect(v.compat).toEqual([{ name: "Pitch", value: "3,9 mm" }]);
    expect(v.specs).toEqual([
      { name: "Embalagens", value: "100 unidades · 500 unidades · 1.000 unidades" }, { name: "Unidade de estoque", value: "unidade" },
      { name: "Medidas (unidade)", value: "50 × 10 × 80 mm" }, { name: "Peso (unidade)", value: "20 g" }]);
  });
  it("sem descrição/atributo: listas vazias (a interface omite a seção); marca placeholder vira null", async () => {
    const dh = (await productPageView(dhSlug))!;
    expect(dh.description).toEqual([]); expect(dh.technical).toEqual([]);
    expect(dh.compat).toEqual([]);
    expect(dh.specs.map((s) => s.name)).toEqual(["Embalagens", "Unidade de estoque", "Medidas (unidade)", "Peso (unidade)"]);
    expect(dh.brandName).toBeNull();                                               // [CONFIRMAR_MARCA_DH]
    expect((await productPageView(rcvSlug))!.brandName).toBe("Novastar");
  });
  it("oferta sem preço: price null e não comprável por ela", async () => {
    const v = (await productPageView(pixSlug))!;
    expect(v.offers.find((o) => o.label === "500 unidades")!.price).toBeNull();
    expect(v.offers.find((o) => o.label === "100 unidades")!.price!.unitPriceCents).toBe(4975);
  });
});

describe("24A.3B — preço pela oferta (servidor)", () => {
  it("oferta válida e quantidade válida → preço resolvido", async () => {
    expect(await quoteOfferPrice(await offerOf("PIX-P39-OUT", 100), 2)).toMatchObject({ ok: true, unitPriceCents: 4975, lineTotalCents: 9950 });
  });
  it("oferta inexistente ou de produto NÃO publicado → recusada (não revela preço de rascunho)", async () => {
    expect((await quoteOfferPrice("00000000-0000-4000-8000-000000000999", 1)).ok).toBe(false);
    const draftOffer = (await db.productOffer.findFirstOrThrow({ where: { product: { sku: "PCB-P39" } } })).id;
    await setChannelPrice(admin, { channelCode: "site", offerId: draftOffer, regularPriceCents: 12345 });
    const r = await quoteOfferPrice(draftOffer, 1);
    expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain("12345");
  });
  it("quantidade fora da regra (mínimo/passo) → recusada", async () => {
    const off = await offerOf("PIX-P39-OUT", 100);
    await db.productOffer.update({ where: { id: off }, data: { minQty: 2, qtyStep: 2 } });
    try {
      expect((await quoteOfferPrice(off, 1)).ok).toBe(false);
      expect((await quoteOfferPrice(off, 3)).ok).toBe(false);
      expect((await quoteOfferPrice(off, 4)).ok).toBe(true);
    } finally { await db.productOffer.update({ where: { id: off }, data: { minQty: 1, qtyStep: 1 } }); }
  });
});

describe("24A.3B — frete na página do produto", () => {
  it("sem CEP de origem: motivo honesto, nenhuma opção (nunca 'grátis')", async () => {
    const r = await quoteOfferShipping("04567-000", await offerOf("PIX-P39-OUT", 100), 1);
    expect(r.options).toEqual([]); expect(r.unavailableReason).toMatch(/CEP de origem/);
  });
  it("com origem e retirada configuradas: opções vêm do servidor", async () => {
    await updateSetting(admin, "store.origin_zip", "01001-000");
    await updateSetting(admin, "store.pickup_address", "Rua da Loja, 100 — São Paulo/SP");
    clearShippingCache();
    const r = await quoteOfferShipping("04567-000", await offerOf("PIX-P39-OUT", 100), 1);
    expect(r.options.map((o) => o.providerId)).toContain("pickup");
    expect(r.options.every((o) => o.priceStatus === "free" ? o.providerId === "pickup" || o.priceCents === 0 : true)).toBe(true);
  });
  it("oferta de rascunho, quantidade inválida e CEP inválido são recusados", async () => {
    const draftOffer = (await db.productOffer.findFirstOrThrow({ where: { product: { sku: "PCB-P39" } } })).id;
    await expect(quoteOfferShipping("04567-000", draftOffer, 1)).rejects.toThrow(/não está disponível/);
    await expect(quoteOfferShipping("04567-000", await offerOf("PIX-P39-OUT", 100), 0)).rejects.toThrow();
    await expect(quoteOfferShipping("123", await offerOf("PIX-P39-OUT", 100), 1)).rejects.toThrow();
  });
});

describe("24A.3B — disponibilidade por pack (estoque do produto em unidade base)", () => {
  const AVAIL = 700; // cobre o pack de 500, não o de 1.000 — valor característico: não pode vazar
  beforeAll(async () => {
    const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
    await setChannelPrice(admin, { channelCode: "site", offerId: await offerOf("PIX-P39-OUT", 500), regularPriceCents: 21000 });
    await recordMovement(admin, { productId: pix.id, type: "out", quantity: STOCK - AVAIL, note: "ajuste do teste" });
  });

  it("pack menor com estoque: disponível; pack maior sem estoque: indisponível (derivado no servidor)", async () => {
    const v = (await productPageView(pixSlug))!;
    const by = (label: string) => v.offers.find((o) => o.label === label)!;
    expect([by("100 unidades"), by("500 unidades"), by("1.000 unidades")].map((o) => [o.availability, o.purchasable]))
      .toEqual([["in_stock", true], ["in_stock", true], ["out_of_stock", false]]);
    expect(v.purchasable).toBe(true);                                   // ao menos um pack comprável
  });
  it("único número de estoque no DTO (pedido do dono, 30/10): `maxQuantity` por oferta, em OFERTAS — nunca o estoque bruto em unidade base", async () => {
    const v = (await productPageView(pixSlug))!;
    const json = JSON.stringify(v);
    expect(json).not.toMatch(new RegExp(`[:\\[,]${AVAIL}[,\\]}]`));                                  // 700 unidades base não aparece
    expect(json).not.toMatch(/"(stock|available|onHand|reserved)[A-Za-z]*"\s*:/i);
    // por RÓTULO: as ofertas têm o mesmo sortOrder e o banco não garante a ordem entre elas
    expect(Object.fromEntries(v.offers.map((o) => [o.label, o.maxQuantity]))).toEqual({ "100 unidades": 7, "500 unidades": 1, "1.000 unidades": 0 });   // floor(700 ÷ pack)
  });
  it("mínimo do pack entra na conta: 500 × mínimo 2 = 1.000 > disponível → indisponível", async () => {
    const off500 = await offerOf("PIX-P39-OUT", 500);
    await db.productOffer.update({ where: { id: off500 }, data: { minQty: 2 } });
    try { expect((await productPageView(pixSlug))!.offers.find((o) => o.id === off500)!.availability).toBe("out_of_stock"); }
    finally { await db.productOffer.update({ where: { id: off500 }, data: { minQty: 1 } }); }
  });
  it("cliente manipulando a compra: pack indisponível ou quantidade além do estoque é recusada pelo servidor", async () => {
    const Cart = await import("@/modules/cart/cart.service");
    const token = `teste-${Date.now()}`;
    await expect(Cart.addItem(token, null, await offerOf("PIX-P39-OUT", 1000), 1)).rejects.toThrow();   // 1.000 > 700
    await expect(Cart.addItem(token, null, await offerOf("PIX-P39-OUT", 500), 2)).rejects.toThrow();    // 2 pacotes = 1.000 > 700
    await Cart.addItem(token, null, await offerOf("PIX-P39-OUT", 500), 1);                               // 1 pacote = 500 ≤ 700
    const cart = await Cart.getCart(token);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]).toMatchObject({ offerLabel: "500 unidades", quantity: 1, purchasable: true });
  });
});

describe("24A.3B — relacionados e SEO", () => {
  it("relacionados: mesma categoria, só publicados, sem o próprio", async () => {
    expect((await relatedProducts(rcvSlug)).map((c) => c.sku)).toEqual(["RCV-DH7508"]);   // outras 3 receptoras do seed são rascunho
    expect(await relatedProducts(pixSlug)).toEqual([]);
  });
  it("JSON-LD: marca placeholder não aparece; sem preço não há Offer", async () => {
    const dh = await getPublicProductPage(dhSlug);
    const ld = JSON.stringify(productJsonLd(dh as unknown as PublicProductForSeo, null, null));
    expect(ld).not.toContain("CONFIRMAR"); expect(ld).not.toContain('"brand"'); expect(ld).not.toContain('"offers"');
  });
});
