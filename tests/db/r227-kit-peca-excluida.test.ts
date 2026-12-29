/**
 * R-227 — kit com peça excluída não vira pedido: a trava já devolve quais linhas estão excluídas; a compra e a conversão de orçamento
 * conferem também as PEÇAS do kit de estoque pelas peças, não só os itens.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import * as Q from "@/modules/quotes/quotes.service";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });
const address = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
let n = 0;

/** Kit publicado, com estoque pelas peças, e a peça já excluída (a exclusão ainda não existe na tela: gravada direto). */
async function kitComPeca() {
  const i = ++n;
  const peca = await db.product.create({ data: { sku: `KITP-${i}`, name: `Peça do kit ${i}`, slug: `kitp-${i}`, status: "active", needsReview: false } });
  const kit = await db.product.create({ data: { sku: `KIT-${i}`, name: `Kit de teste ${i}`, slug: `kit-${i}`, status: "active", needsReview: false, kind: "bundle", bundleStockMode: "from_components", weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
  await db.bundleItem.create({ data: { bundleProductId: kit.id, componentProductId: peca.id, quantity: 2 } });
  const oferta = await db.productOffer.create({ data: { productId: kit.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
  await db.productImage.create({ data: { productId: kit.id, url: `/uploads/kit-${i}.jpg`, isPrimary: true, sortOrder: 0 } });
  await setChannelPrice(admin, { channelCode: "site", offerId: oferta.id, regularPriceCents: 3000 });
  await recordMovement(admin, { productId: peca.id, type: "in_", quantity: 100 });
  return { peca: peca.id, kit: kit.id, oferta: oferta.id };
}
const excluir = (id: string) => db.product.update({ where: { id }, data: { deletedAt: new Date() } });
const nadaGravado = async (peca: string, kit: string) => {
  expect(await db.orderItem.count({ where: { productId: kit } })).toBe(0);
  expect(await db.stockReservation.count({ where: { productId: peca } })).toBe(0);
};

beforeAll(async () => { await truncateAll(); await setupStore(); }); afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-227: kit com peça excluída", () => {
  it("a compra recusa o kit e não reserva a peça", async () => {
    const p = await kitComPeca(); const t = Cart.newCartToken(); await Cart.addItem(t, null, p.oferta, 1);
    await excluir(p.peca);
    await expect(placeOrder(t, await customer(`kit${n}@exemplo.com`), { name: "Cliente Teste", email: `kit${n}@exemplo.com`, phone: "11999990000", address, shippingOptionId: "internal_table:table" }))
      .rejects.toThrow(/Kit de teste \d+ \(Unidade\): produto não está mais disponível\./);
    await nadaGravado(p.peca, p.kit);
  });

  it("a conversão de orçamento aceito recusa o kit e não reserva a peça", async () => {
    const p = await kitComPeca(); const email = `kitorc${n}@exemplo.com`;
    const r0 = await Q.requestQuote({ name: "Cliente Orc", email, phone: "11999994444", items: [{ offerId: p.oferta, quantity: 1 }] });
    await Q.changeQuoteStatus(admin, r0.quoteId, "in_progress");
    await Q.updateQuoteTerms(admin, r0.quoteId, { discountCents: 0, shippingCents: 2000, validUntil: new Date(Date.now() + 5 * 86_400_000) });
    await Q.changeQuoteStatus(admin, r0.quoteId, "sent");
    await Q.respondToQuote({ quoteId: r0.quoteId, accept: true, seenValues: (await Q.quoteValuesFingerprintOf(r0.quoteId))! }, { customerEmail: email }, { ip: `kit-${n}` });
    await excluir(p.peca);
    await expect(Q.convertQuoteToOrder(admin, r0.quoteId, { name: "Cliente Orc", email, phone: "11999994444", address }))
      .rejects.toThrow(/Kit de teste \d+ \(Unidade\): produto não está mais disponível\./);
    await nadaGravado(p.peca, p.kit);
  });

  it("controle: com a peça viva o mesmo kit vira pedido e reserva a peça", async () => {
    const p = await kitComPeca(); const t = Cart.newCartToken(); await Cart.addItem(t, null, p.oferta, 1);
    await placeOrder(t, await customer(`kitok${n}@exemplo.com`), { name: "Cliente Teste", email: `kitok${n}@exemplo.com`, phone: "11999990000", address, shippingOptionId: "internal_table:table" });
    expect((await db.stockReservation.findMany({ where: { productId: p.peca } })).map((r) => r.quantity)).toEqual([2]);
  });
});
