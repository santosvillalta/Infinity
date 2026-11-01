/**
 * Revisor Geral — RG-3 (preço final R$ 0,00 era vendido) e RG-5 (quantidade enorme estourava o inteiro do banco).
 * RG-3: piso de preço final > 0 na regra ÚNICA (`pickUnitPrice`): carrinho, checkout, vitrine em lote e página recebem o mesmo "sem preço";
 *       o painel recusa preço 0 (regular, promocional, atacado, faixa) e avisa quando a promoção vigente zera o preço salvo.
 * RG-5: teto de valor por linha (config/quantity-limits.ts) na entrada do carrinho, e tetos de pacote/mínimo/passo na oferta (painel e planilha).
 * Antes das correções estes testes falham (as provas do Revisor Geral estão em coordenacao/revisao-geral-dinheiro-estoque.md).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { PriceUnavailableError, publicOfferPrice, publicOfferPriceMany, resolveUnitPrice, setChannelPrice, setPriceTiers, zeroPriceWarning } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { offerInputSchema } from "@/modules/products/products.schema";
import { quantityLimits } from "@config/quantity-limits";
import * as Cart from "@/modules/cart/cart.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000015", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let pix = ""; let off100 = ""; let off1000 = "";
const T = () => Cart.newCartToken();
const promo = (name: string, type: "fixed" | "percent", value: number) => db.promotion.create({ data: { name, type, value, scope: "all", startsAt: new Date(Date.now() - 60_000), isActive: true, publishedAt: new Date() } });
const clearPromos = () => db.promotion.updateMany({ data: { isActive: false } });
const price = (offerId: string, regularPriceCents: number, extra: object = {}) => setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents, isActive: true, ...extra });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  off1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await price(off100, 3_000); await price(off1000, 20_000);
  await addImage(admin, pix, { url: `/uploads/${pix}.jpg`, alt: "foto" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 5_000_000 });
  await setProductStatus(admin, pix, "active");
}, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("RG-3 — preço final de R$ 0,00 não é vendido", () => {
  it("promoção fixa publicada antes + preço baixado depois: o resolvedor, a página, a vitrine em lote e o carrinho dizem 'sem preço' — a mesma regra", async () => {
    await promo("R$ 10 OFF em tudo", "fixed", 1_000);
    try {
      expect((await resolveUnitPrice({ offerId: off100, quantity: 1 })).unitPriceCents).toBe(2_000);        // controle: R$ 30 − R$ 10
      await price(off100, 990);                                                                              // o preço novo é menor que o desconto
      await expect(resolveUnitPrice({ offerId: off100, quantity: 1 })).rejects.toThrow(PriceUnavailableError);
      await expect(resolveUnitPrice({ offerId: off100, quantity: 1 })).rejects.toThrow(/zerado/);
      expect(await publicOfferPrice(off100)).toBeNull();                                                     // página do produto
      expect((await publicOfferPriceMany([off100, off1000])).get(off100)).toBeNull();                        // cartões da vitrine: igual
      expect((await publicOfferPriceMany([off100, off1000])).get(off1000)).not.toBeNull();                   // a outra opção segue à venda
      await expect(Cart.addItem(T(), null, off100, 50)).rejects.toThrow(/sob consulta/);                    // carrinho não aceita
    } finally { await clearPromos(); await price(off100, 3_000); }
  });
  it("o desconto percentual (o banco só aceita 1–90%) nunca zera; o desconto fixo normal continua valendo — o piso não atrapalha promoção legítima", async () => {
    await promo("90% OFF", "percent", 90);
    try { expect((await resolveUnitPrice({ offerId: off1000, quantity: 1 })).unitPriceCents).toBe(2_000); }
    finally { await clearPromos(); }
    expect((await resolveUnitPrice({ offerId: off1000, quantity: 1 })).unitPriceCents).toBe(20_000);
    await promo("R$ 5 OFF", "fixed", 500);
    try { expect((await resolveUnitPrice({ offerId: off100, quantity: 1 })).unitPriceCents).toBe(2_500); }   // desconto normal continua valendo
    finally { await clearPromos(); }
  });
  it("o painel recusa preço R$ 0,00 (regular, promocional, atacado e faixa) com mensagem clara", async () => {
    await expect(price(off100, 0)).rejects.toThrow(/maior que R\$ 0,00/);
    await expect(price(off100, 3_000, { promoPriceCents: 0 })).rejects.toThrow(/maior que R\$ 0,00/);
    await expect(price(off100, 3_000, { wholesalePriceCents: 0, wholesaleMinQty: 10 })).rejects.toThrow(/maior que R\$ 0,00/);
    const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: off100 } });
    await expect(setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 0 }])).rejects.toThrow();
    expect((await db.channelPrice.findFirstOrThrow({ where: { offerId: off100 } })).regularPriceCents).toBe(3_000);   // nada foi gravado
  });
  it("aviso ao salvar: quando a promoção vigente zera o preço salvo, o painel recebe o texto (e nada quando está tudo bem)", async () => {
    expect(await zeroPriceWarning(off100)).toBeNull();
    await promo("R$ 10 OFF em tudo", "fixed", 1_000);
    try {
      await price(off100, 990);
      const w = await zeroPriceWarning(off100);
      expect(w).toMatch(/R\$ 10 OFF em tudo/); expect(w).toMatch(/sob consulta/);
    } finally { await clearPromos(); await price(off100, 3_000); }
    expect(await zeroPriceWarning(off100)).toBeNull();
  });
});

describe("RG-5 — quantidade/valor enorme é recusado na entrada, com mensagem", () => {
  it("o teto por linha cabe em 50 linhas dentro do inteiro do banco (2.147.483.647 centavos)", () => {
    expect(quantityLimits.maxLineTotalCents * 50 + 10_000_000).toBeLessThan(2_147_483_647);
  });
  it("carrinho: o valor da linha no teto entra; um passo acima é recusado com mensagem (adicionar e alterar)", async () => {
    await price(off100, 35_000);
    try {
      const fits = Math.floor(quantityLimits.maxLineTotalCents / 35_000);                                  // 1.142 pacotes de R$ 350
      const t = T(); await Cart.addItem(t, null, off100, fits);
      expect((await Cart.getCart(t)).lines[0]).toMatchObject({ quantity: fits, purchasable: true });
      await expect(Cart.addItem(T(), null, off100, fits + 1)).rejects.toThrow(/valor máximo/);
      await expect(Cart.setQuantity(t, off100, fits + 1)).rejects.toThrow(/valor máximo/);
      await expect(Cart.addItem(T(), null, off100, 100_000)).rejects.toThrow(/valor máximo/);                // o caso do Revisor Geral: R$ 350 × 100.000
    } finally { await price(off100, 3_000); }
  });
  it("preço sobe com o item já no carrinho: a linha passa do teto → problema visível, fora do total (não vira erro cru no pedido)", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 10_000);                                            // R$ 30 × 10.000 = R$ 300.000 (cabe)
    await price(off100, 35_000);                                                                           // vira R$ 3,5 mi
    try {
      const v = await Cart.getCart(t);
      expect(v.lines[0].problems.map((p) => p.code)).toContain("over_limit");
      expect(v).toMatchObject({ checkoutReady: false, subtotalCents: 0 });
    } finally { await price(off100, 3_000); }
  });
  it("oferta: pacote, mínimo e passo têm teto no painel (e a planilha usa o mesmo teto)", () => {
    const ok = { label: "x", packQty: quantityLimits.maxPackQty, minQty: quantityLimits.maxPerLine, qtyStep: quantityLimits.maxPerLine };
    expect(offerInputSchema.safeParse(ok).success).toBe(true);
    expect(offerInputSchema.safeParse({ ...ok, packQty: quantityLimits.maxPackQty + 1 }).success).toBe(false);
    expect(offerInputSchema.safeParse({ ...ok, minQty: quantityLimits.maxPerLine + 1 }).success).toBe(false);
    expect(offerInputSchema.safeParse({ ...ok, qtyStep: quantityLimits.maxPerLine + 1 }).success).toBe(false);
  });
});
