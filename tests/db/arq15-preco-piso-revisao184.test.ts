/**
 * Revisão do #184 (RG-3/RG-5): a MESMA trava (piso > 0 e tetos) vale também no orçamento e na conversão em pedido (A-1); o teto conta o
 * total de unidades (M-2); o cliente nunca vê o texto interno do piso (M-1); o dono recebe o inventário do que o piso tirou da venda (M-3);
 * o aviso ao salvar pega promoção agendada (B-1), preço acima de R$ 1 milhão é recusado com mensagem (B-7) e a faixa a R$ 0,00 também (B-3).
 * Antes das correções estes testes falham.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { listZeroedOffers, setChannelPrice, setPriceTiers, zeroPriceWarning } from "@/modules/pricing/pricing.service";
import { lineLimitProblem } from "@/modules/pricing/line-limits";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { quantityLimits } from "@config/quantity-limits";
import { quoteOfferPrice } from "@/modules/catalog/catalog.service";
import { placeOrderFromQuote } from "@/modules/checkout/checkout.service";
import { runReadiness } from "@/modules/ops/readiness";
import * as Cart from "@/modules/cart/cart.service";
import * as Q from "@/modules/quotes/quotes.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000184", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let pix = ""; let off100 = ""; let off1000 = "";
const T = () => Cart.newCartToken();
const promo = (name: string, value: number, startsAt = new Date(Date.now() - 60_000)) => db.promotion.create({ data: { name, type: "fixed", value, scope: "all", startsAt, isActive: true, publishedAt: new Date() } });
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

describe("a mesma trava, uma função só", () => {
  const ok = { unitPriceCents: 3_000, quantity: 10, packQty: 100 };
  it("lineLimitProblem: preço ≤ 0, valor da linha e total de unidades — cada um com a sua mensagem; dentro dos limites = null", () => {
    expect(lineLimitProblem(ok)).toBeNull();
    expect(lineLimitProblem({ ...ok, unitPriceCents: 0 })).toMatch(/maior que R\$ 0,00/);
    expect(lineLimitProblem({ unitPriceCents: 40_000_001, quantity: 1, packQty: 1 })).toMatch(/valor máximo/);
    expect(lineLimitProblem({ unitPriceCents: 1_000, quantity: 40_000, packQty: 1_000_000 })).toMatch(/quantidade máxima/);   // R$ 400.000 exatos, mas 4 × 10^10 unidades
    expect(lineLimitProblem({ unitPriceCents: 1, quantity: 1, packQty: quantityLimits.maxBaseUnitsPerLine })).toBeNull();   // no teto de unidades
    expect(lineLimitProblem({ unitPriceCents: 1, quantity: 2, packQty: quantityLimits.maxBaseUnitsPerLine })).toMatch(/quantidade máxima/);
  });
  it("M-2: o carrinho recusa pacote de 1.000.000 × 40.000 (cabia no valor e estourava as unidades do pedido); 10 pacotes passam", async () => {
    await db.productOffer.update({ where: { id: off1000 }, data: { packQty: 1_000_000 } });
    try {
      await price(off1000, 1_000);
      await expect(Cart.addItem(T(), null, off1000, 40_000)).rejects.toThrow(/quantidade máxima/);
      const t = T(); await Cart.addItem(t, null, off1000, 5);                                                // 5 milhões de unidades: dentro do teto (10 milhões)
      expect((await Cart.getCart(t)).lines[0]).toMatchObject({ quantity: 5, purchasable: true });
    } finally { await db.productOffer.update({ where: { id: off1000 }, data: { packQty: 1000 } }); await price(off1000, 20_000); }
  });
});

describe("A-1 — orçamento e conversão", () => {
  it("o orçamento recusa item a R$ 0,00 e linha acima dos tetos, na criação e na edição; vazio continua 'a precificar'", async () => {
    const q = await db.quote.create({ data: { name: "Cliente Teste", email: "orc-piso@exemplo.com", phone: "11999990000", status: "in_progress" } });
    await expect(Q.addQuoteItem(admin, q.id, { offerId: off100, quantity: 1, unitPriceCents: 0 })).rejects.toThrow(/maior que R\$ 0,00/);
    await expect(Q.addQuoteItem(admin, q.id, { description: "Item livre", quantity: 1, unitPriceCents: 0 })).rejects.toThrow(/maior que R\$ 0,00/);
    await expect(Q.addQuoteItem(admin, q.id, { description: "Item livre", quantity: 200_000, unitPriceCents: 40_000 })).rejects.toThrow(/valor máximo/);
    const item = await Q.addQuoteItem(admin, q.id, { description: "Item livre", quantity: 2, unitPriceCents: 1_500 });
    expect(item).toMatchObject({ unitPriceCents: 1_500, totalCents: 3_000 });                                // controle: o legítimo entra
    await expect(Q.updateQuoteItem(admin, item.id, { unitPriceCents: 0 })).rejects.toThrow(/maior que R\$ 0,00/);
    await expect(Q.updateQuoteItem(admin, item.id, { quantity: 900_000 })).rejects.toThrow(/valor máximo/);
    expect((await db.quoteItem.findUniqueOrThrow({ where: { id: item.id } })).unitPriceCents).toBe(1_500);   // nada foi gravado
    expect((await Q.addQuoteItem(admin, q.id, { description: "Sem preço ainda", quantity: 1 })).unitPriceCents).toBeNull();
  });
  it("a conversão recusa item JÁ gravado a R$ 0,00 (orçamento antigo) e item acima do teto — nenhum pedido nasce", async () => {
    const addr = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
    for (const [unit, qty, msg] of [[0, 1, /maior que R\$ 0,00/], [40_000, 1_500, /valor máximo/]] as const) {
      const q = await db.quote.create({ data: { name: "Cliente Teste", email: `orc-${unit}@exemplo.com`, phone: "11999990000", status: "accepted", shippingCents: 0,
        items: { create: [{ offerId: off100, productId: pix, description: "Pixel", quantity: qty, unitPriceCents: unit, totalCents: unit * qty }] } } });
      await expect(placeOrderFromQuote(q.id, { address: addr })).rejects.toThrow(msg);
      expect(await db.order.count({ where: { quoteId: q.id } })).toBe(0);
    }
  });
});

describe("texto ao cliente, inventário e avisos", () => {
  it("M-1: a página do produto mostra a mesma frase do carrinho — nunca o texto interno (nome da promoção, 'ajustar o preço')", async () => {
    await promo("Promoção secreta", 5_000);
    try {
      const r = await quoteOfferPrice(off100, 1);
      expect(r).toMatchObject({ ok: false, reason: "Este item está sob consulta. Fale conosco para um orçamento." });
      expect(JSON.stringify(r)).not.toMatch(/secreta|zerado|ajust/i);
    } finally { await clearPromos(); }
  });
  it("M-3: listZeroedOffers lista o que o piso tirou da venda (preço zerado por promoção e preço gravado ≤ 0) e a prontidão avisa; nada do que está normal", async () => {
    expect(await listZeroedOffers()).toEqual([]);
    await promo("R$ 10 OFF em tudo", 1_000);
    try {
      await price(off100, 990);
      const z = await listZeroedOffers();
      expect(z).toHaveLength(1);
      expect(z[0]).toMatchObject({ offerId: off100, sku: "PIX-P39-OUT", reason: "promotion", promotionName: "R$ 10 OFF em tudo" });
      const ready = (await runReadiness({ DATABASE_URL: "x", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" })).checks.find((c) => c.id === "CATALOG_ZERO_PRICES")!;
      expect(ready).toMatchObject({ status: "WARNING" }); expect(ready.detail).toMatch(/PIX-P39-OUT/);
    } finally { await clearPromos(); await price(off100, 3_000); }
    await db.channelPrice.updateMany({ where: { offerId: off1000 }, data: { regularPriceCents: 0 } });        // dado antigo (o painel já não grava mais)
    try { expect((await listZeroedOffers()).map((o) => [o.offerId, o.reason])).toEqual([[off1000, "stored_zero"]]); }
    finally { await price(off1000, 20_000); }
    expect(await listZeroedOffers()).toEqual([]);
  });
  it("B-1: o aviso ao salvar também pega promoção AGENDADA que vai zerar o preço (começa depois)", async () => {
    await promo("Queima de sábado", 1_000, new Date(Date.now() + 3 * 86_400_000));
    try {
      await price(off100, 990);
      const w = await zeroPriceWarning(off100);
      expect(w).toMatch(/Queima de sábado/); expect(w).toMatch(/a partir de \d{2}\/\d{2}/);
    } finally { await clearPromos(); await price(off100, 3_000); }
  });
  it("B-7: preço unitário acima de R$ 1.000.000,00 é recusado com mensagem (antes: erro cru do banco)", async () => {
    await expect(price(off100, 100_000_001)).rejects.toThrow(/R\$ 1\.000\.000,00/);
    await expect(price(off100, 3_000, { wholesalePriceCents: 100_000_001, wholesaleMinQty: 10 })).rejects.toThrow(/R\$ 1\.000\.000,00/);
  });
  it("B-3: faixa a R$ 0,00 vem com a mensagem limpa, sem o nome técnico do campo", async () => {
    const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: off100 } });
    const e = await setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 0 }]).then(() => null, (x: Error) => x);
    expect(e?.message).toMatch(/maior que R\$ 0,00/); expect(e?.message).not.toMatch(/unitPriceCents/);
  });
});
