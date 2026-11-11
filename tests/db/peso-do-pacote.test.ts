/**
 * Peso e medidas do pacote por opção de venda (R-216 — docs/03-funcionalidades/PESO_DO_PACOTE.md). Pedido do dono (10/11/2026): 1.000 pixels
 * pesam 90 g; o peso por unidade (inteiro, em gramas) não cabe, e 90 digitado por unidade vira 90 g × 1.000 = 90 kg no frete.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import { NotFoundError, ValidationError } from "@/lib/errors";
import * as P from "@/modules/products/products.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import * as Cart from "@/modules/cart/cart.service";
import { packagesForCart, quoteOfferShipping, ShippingUnavailableError } from "@/modules/shipping/shipping.service";
import { getCheckoutSummary, placeOrder } from "@/modules/checkout/checkout.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { testShippingQuote } from "@/modules/shipping/shipping-admin.service";
import { pickupFactsForCart, pickupFactsForOffer } from "@/modules/pickup-express/service";
import { loadMerchantFeed, resetMerchantFeedCache } from "@/modules/seo/merchant-feed";
import { merchantFeed } from "@config/seo-feed";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000e1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const semEscrita: SessionUser = { ...admin, roles: ["atendimento"], permissions: (roles.admin as readonly string[]).filter((p) => p !== "products.write") as SessionUser["permissions"] };
let pix = ""; let o100 = ""; let o1000 = ""; let outro = "";
let n = 0; const token = () => `tok-peso-pacote-${++n}-${"x".repeat(20)}`;
const PACOTE_90G = { weightGrams: "90", heightCm: "5", widthCm: "10", lengthCm: "15" };
const pesoNoCarrinho = async (offerId: string) => {
  const t = token(); await Cart.addItem(t, null, offerId, 1);
  const r = await packagesForCart(t);
  return { pkg: r.packages[0], missing: r.missingDimensions };
};

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  semEscrita.id = admin.id;
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  o100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  o1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
  await db.productOffer.updateMany({ where: { productId: pix, packQty: 500 }, data: { isActive: false } });   // 500 tem rótulo a revisar no seed
  await db.product.update({ where: { id: pix }, data: { needsReview: false, shortDescription: "Pixel para reposição em painéis P3.9 outdoor." } });
  for (const [id, c] of [[o100, 4975], [o1000, 34935]] as const) await setChannelPrice(admin, { channelCode: "site", offerId: id, regularPriceCents: c });
  await P.addImage(admin, pix, { url: "/uploads/pixel.jpg", alt: "Pixel P3.9" });
  // o erro do dono: 90 g digitado como peso da UNIDADE (as medidas são da unidade)
  await P.updateProduct(admin, pix, { weightGrams: 90, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 50000 });
  await P.setProductStatus(admin, pix, "active");
  outro = (await db.productOffer.findFirstOrThrow({ where: { product: { sku: "PCB-P39" } } })).id;
});
afterAll(async () => { await truncateAll(); });
beforeEach(() => resetMerchantFeedCache());

describe("offerPackage nos lugares que montam o volume do frete", () => {
  it("sem pacote: a regra antiga (unidade × pacote, medidas da unidade) — 90 g × 1.000 = 90 kg", async () => {
    expect((await pesoNoCarrinho(o1000)).pkg).toMatchObject({ weightGrams: 90_000, heightMm: 5, widthMm: 5, lengthMm: 5 });
  });

  it("com o pacote preenchido: o carrinho usa 90 g e as medidas do pacote; a opção sem pacote continua na regra antiga", async () => {
    await P.setOfferPackage(admin, pix, o1000, PACOTE_90G);
    expect((await pesoNoCarrinho(o1000)).pkg).toMatchObject({ weightGrams: 90, heightMm: 50, widthMm: 100, lengthMm: 150 });
    expect((await pesoNoCarrinho(o100)).pkg).toMatchObject({ weightGrams: 9_000, heightMm: 5 });
  });

  it("feed do Google: g:shipping_weight do pacote", async () => {
    await db.productOffer.update({ where: { id: o1000 }, data: { sortOrder: -1, isDefault: true } });
    await db.productOffer.update({ where: { id: o100 }, data: { isDefault: false } });
    const prev = { url: env.NEXT_PUBLIC_SITE_URL, idx: env.SEARCH_INDEXING };
    env.NEXT_PUBLIC_SITE_URL = "https://loja.exemplo.com.br"; env.SEARCH_INDEXING = "on";
    try {
      const { items } = await loadMerchantFeed(merchantFeed);
      expect(items.find((x) => x.id === "PIX-P39-OUT-1000")?.shippingWeight).toBe("90 g");
    } finally {
      env.NEXT_PUBLIC_SITE_URL = prev.url; env.SEARCH_INDEXING = prev.idx;
      await db.productOffer.update({ where: { id: o1000 }, data: { sortOrder: 0, isDefault: false } });
      await db.productOffer.update({ where: { id: o100 }, data: { isDefault: true } });
    }
  });

  it("produto SEM peso da unidade: a opção com pacote cota (carrinho, retirada, Testar frete); a sem pacote cai no 'sem peso e medidas' (R-209)", async () => {
    await db.product.update({ where: { id: pix }, data: { weightGrams: null } });
    try {
      expect((await pesoNoCarrinho(o1000)).pkg).toMatchObject({ weightGrams: 90 });
      const sem = await pesoNoCarrinho(o100);
      expect(sem.pkg).toBeUndefined();
      expect(sem.missing).toEqual(["Pixel/lâmpada LED P3.9 outdoor"]);
      expect((await pickupFactsForOffer(o1000, 1)).complete).toBe(true);
      expect((await pickupFactsForOffer(o100, 1)).complete).toBe(false);
      await expect(testShippingQuote(admin, { destinationZip: "01001000", offerId: o1000, quantity: 1 })).resolves.toBeTruthy();
      await expect(testShippingQuote(admin, { destinationZip: "01001000", offerId: o100, quantity: 1 })).rejects.toThrow(/não tem peso e medidas/);
    } finally { await db.product.update({ where: { id: pix }, data: { weightGrams: 90 } }); }
  });
});

describe("'tem peso e medidas?' no checklist de publicação", () => {
  it("sem medidas da unidade: ok só quando TODA opção à venda tem pacote", async () => {
    await db.product.update({ where: { id: pix }, data: { weightGrams: null, heightMm: null } });
    try {
      const ok = async () => (await P.publicationChecklist(pix)).find((c) => c.key === "dimensions")!.ok;
      expect(await ok()).toBe(false);                                   // o de 100 não tem pacote
      await P.setOfferPackage(admin, pix, o100, { weightGrams: "9", heightCm: "3", widthCm: "5", lengthCm: "5" });
      expect(await ok()).toBe(true);
      await P.setOfferPackage(admin, pix, o100, { weightGrams: "", heightCm: "", widthCm: "", lengthCm: "" });   // limpar = volta à regra da unidade
      expect(await ok()).toBe(false);
    } finally { await db.product.update({ where: { id: pix }, data: { weightGrams: 90, heightMm: 5 } }); }
  });
});

describe("setOfferPackage e a trava do banco", () => {
  it("recusa parte do pacote, zero e valores absurdos; nada muda", async () => {
    const antes = await db.productOffer.findUniqueOrThrow({ where: { id: o1000 } });
    for (const raw of [{ weightGrams: "90", heightCm: "", widthCm: "", lengthCm: "" }, { ...PACOTE_90G, weightGrams: "0" },
      { ...PACOTE_90G, heightCm: "-1" }, { ...PACOTE_90G, weightGrams: "2000000" }, { ...PACOTE_90G, lengthCm: "500" }, { ...PACOTE_90G, widthCm: "abc" }])
      await expect(P.setOfferPackage(admin, pix, o1000, raw)).rejects.toBeInstanceOf(ValidationError);
    const depois = await db.productOffer.findUniqueOrThrow({ where: { id: o1000 } });
    expect(depois.packageWeightGrams).toBe(antes.packageWeightGrams);
  });

  it("aceita vírgula nos centímetros", async () => {
    await P.setOfferPackage(admin, pix, o1000, { weightGrams: "90", heightCm: "4,5", widthCm: "10", lengthCm: "15" });
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: o1000 } })).packageHeightMm).toBe(45);
  });

  it("opção de outro produto: não encontrada; sem products.write: recusa", async () => {
    await expect(P.setOfferPackage(admin, pix, outro, PACOTE_90G)).rejects.toBeInstanceOf(NotFoundError);
    await expect(P.setOfferPackage(semEscrita, pix, o1000, PACOTE_90G)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("histórico com antes e depois", async () => {
    await P.setOfferPackage(admin, pix, o1000, PACOTE_90G);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: pix, action: "product.offer.package" }, orderBy: { createdAt: "desc" } });
    expect(log.after).toMatchObject({ offerId: o1000, packageWeightGrams: 90, packageHeightMm: 50 });
    expect(log.before).toMatchObject({ offerId: o1000 });
  });

  it("CHECK no banco: só parte do pacote é recusado mesmo fora do serviço", async () => {
    await expect(db.productOffer.update({ where: { id: o100 }, data: { packageWeightGrams: 5, packageHeightMm: null, packageWidthMm: null, packageLengthMm: null } })).rejects.toThrow();
    await expect(db.productOffer.update({ where: { id: o100 }, data: { packageWeightGrams: 0, packageHeightMm: 1, packageWidthMm: 1, packageLengthMm: 1 } })).rejects.toThrow();
  });
});

describe("revisão r224", () => {
  const DADOS = { name: "Cliente Pacote", email: "pacote@exemplo.com", phone: "11999996666",
    address: { zip: "04567-000", street: "Rua A", number: "10", district: "Centro", city: "São Paulo", state: "SP" } };
  beforeAll(async () => {
    await updateSetting(admin, "store.origin_zip", "01001-000");
    await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio padrão",
      config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 1_000_000, priceCents: 2500, etaDays: 3 }] } } });
    await P.setOfferPackage(admin, pix, o1000, PACOTE_90G);
    await db.product.update({ where: { id: pix }, data: { weightGrams: null } });   // o de 100 fica SEM peso nenhum (unidade nem pacote)
  });
  afterAll(async () => {
    await db.product.update({ where: { id: pix }, data: { weightGrams: 90 } });
    await updateSetting(admin, "checkout.allow_unquoted_shipping", false);
  });

  it("controle: carrinho só com a opção que tem pacote cota normalmente (a tabela está ligada)", async () => {
    const t = token(); await Cart.addItem(t, null, o1000, 1);
    expect((await getCheckoutSummary(t, null, "04567-000")).shippingOptions.map((o) => o.id)).toContain("internal_table:table");
  });

  it("ALTA-1/R-209: carrinho MISTO (um item com pacote + um sem peso nenhum) não cota só o primeiro — sem frete e o pedido não fecha", async () => {
    const t = token(); await Cart.addItem(t, null, o1000, 1); await Cart.addItem(t, null, o100, 1);
    const s = await getCheckoutSummary(t, null, "04567-000");
    expect(s.shippingOptions).toEqual([]);                                     // antes: a tabela cotava só o pacote de 1.000
    expect(s.shippingUnavailableReason).toMatch(/falta o peso e as medidas de Pixel\/lâmpada LED P3\.9 outdoor/);
    expect((await pickupFactsForCart(t)).complete).toBe(false);
    const pedidosAntes = await db.order.count();
    await expect(placeOrder(t, null, { ...DADOS, shippingOptionId: "internal_table:table" } as never)).rejects.toBeInstanceOf(ShippingUnavailableError);
    expect(await db.order.count()).toBe(pedidosAntes);
  });

  it("ALTA-1/R-209: com 'a combinar' ligado pela loja, o pedido misto sai A COMBINAR (nunca com o frete só de um item)", async () => {
    await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
    const t = token(); await Cart.addItem(t, null, o1000, 1); await Cart.addItem(t, null, o100, 1);
    const r = await placeOrder(t, null, { ...DADOS, email: "pacote2@exemplo.com", shippingOptionId: null } as never);
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.shippingCents).toBe(0);
    expect(o.shippingSelected).toMatchObject({ provider: "provisional", provisional: true });
  });

  it("página do produto (quoteOfferShipping): a opção com pacote cota; a sem peso diz o motivo", async () => {
    const com = await quoteOfferShipping("04567-000", o1000, 1);
    expect(com.options.map((o) => o.providerId)).toContain("internal_table");
    const sem = await quoteOfferShipping("04567-000", o100, 1);
    expect(sem.options).toEqual([]);
    expect(sem.unavailableReason).toMatch(/peso e medidas/);
  });

  it("M-1: '1.200' (ponto de milhar) no peso do pacote é recusado; '1200' grava 1.200 g", async () => {
    await expect(P.setOfferPackage(admin, pix, o1000, { ...PACOTE_90G, weightGrams: "1.200" })).rejects.toThrow(/só números inteiros em gramas, sem ponto/);
    await expect(P.setOfferPackage(admin, pix, o1000, { ...PACOTE_90G, weightGrams: "90,5" })).rejects.toBeInstanceOf(ValidationError);
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: o1000 } })).packageWeightGrams).toBe(90);
    await P.setOfferPackage(admin, pix, o1000, { ...PACOTE_90G, weightGrams: "1200" });
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: o1000 } })).packageWeightGrams).toBe(1200);
    await P.setOfferPackage(admin, pix, o1000, PACOTE_90G);
  });
});
