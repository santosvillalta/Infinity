/**
 * R-210 / R-211 (docs/03-funcionalidades/R-210_COMPRAR_AGORA.md) — "Comprar agora" põe o item no carrinho com EXATAMENTE a quantidade
 * escolhida (idempotente: clique duplo e reenvio não somam), mantém as outras linhas e passa pelas MESMAS validações do "Adicionar ao
 * carrinho" (`assertAddable`: produto/oferta, mínimo, passo, preço, teto do checkout com kit e encomenda — R-188). Escrito ANTES do código.
 * Banco `_test` próprio.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { getCheckoutSummary, placeOrder } from "@/modules/checkout/checkout.service";
import { getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setBundleItems, setProductStatus, updateProduct, updateOffer } from "@/modules/products/products.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { checkoutConfig } from "@config/checkout";

const addr = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
let pcb = ""; let pcbOffer = ""; let rcv = "";
const kitUno = { id: "", offer: "" };   // KIT-RCV-10: 1 placa receptora (estoque pelas peças)

/** Físico exato e nenhuma reserva ativa no produto. */
async function shelf(productId: string, onHand: number) {
  await db.stockReservation.updateMany({ where: { productId, status: "active" }, data: { status: "released" } });
  const s = await getStock(productId);
  if (s.onHand !== onHand) await recordMovement(admin, { productId, type: "adjustment", quantity: onHand - s.onHand, note: "r210: saldo exato" });
}
const backorder = (id: string, allowBackorder: boolean) => db.product.update({ where: { id }, data: { allowBackorder } });
const lines = async (t: string) => (await db.cartItem.findMany({ where: { cart: { sessionToken: t } }, select: { offerId: true, quantity: true }, orderBy: { offerId: "asc" } }));
const qtyOf = async (t: string, offerId: string) => (await lines(t)).find((l) => l.offerId === offerId)?.quantity ?? 0;
const buyNow = (t: string, offerId: unknown, q: unknown) => Cart.setItemForBuyNow(t, null, offerId, q);

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV412" } })).id;
  await db.product.update({ where: { id: pcb }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35_000 });
  await addImage(admin, pcb, { url: "/uploads/pcb.jpg", alt: "f" });
  await updateProduct(admin, pcb, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pcb, type: "in_", quantity: 5 });
  await setProductStatus(admin, pcb, "active");
  const k = await db.product.findUniqueOrThrow({ where: { sku: "KIT-RCV-10" }, include: { offers: true } });
  await setBundleItems(admin, k.id, [{ componentProductId: rcv, quantity: 1 }]);
  await db.product.update({ where: { id: k.id }, data: { needsReview: false, name: "Kit R210 (1 placa)" } });
  await setChannelPrice(admin, { channelCode: "site", offerId: k.offers[0].id, regularPriceCents: 60_000 });
  await addImage(admin, k.id, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, k.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await setProductStatus(admin, k.id, "active");
  Object.assign(kitUno, { id: k.id, offer: k.offers[0].id });
}, 180_000);
afterEach(async () => {
  clearShippingCache();
  await db.stockReservation.updateMany({ where: { status: "active" }, data: { status: "released" } });
  for (const id of [kitUno.id, ctx.productId, pcb, rcv]) await backorder(id, false);
  await shelf(pcb, 5);
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-211 — Comprar agora é idempotente (clique duplo, resposta perdida e reenvio não somam)", () => {
  it("dois envios iguais seguidos → a linha fica com a quantidade escolhida (o 'Adicionar' somaria)", async () => {
    const t = Cart.newCartToken();
    expect(await buyNow(t, ctx.off100, 2)).toEqual({ previousQuantity: 0, quantity: 2 });
    expect(await buyNow(t, ctx.off100, 2)).toEqual({ previousQuantity: 2, quantity: 2 });
    expect(await lines(t)).toEqual([{ offerId: ctx.off100, quantity: 2 }]);
    // contraste (por que não reaproveitar a soma): o mesmo clique duplo no "Adicionar" dobra
    const t2 = Cart.newCartToken(); await Cart.addItem(t2, null, ctx.off100, 2); await Cart.addItem(t2, null, ctx.off100, 2);
    expect(await qtyOf(t2, ctx.off100)).toBe(4);
  });

  it("envios SIMULTÂNEOS (duas abas / clique duplo antes da resposta) → um carrinho, uma linha, a quantidade escolhida", async () => {
    const t = Cart.newCartToken();
    await Promise.all(Array.from({ length: 6 }, () => buyNow(t, ctx.off100, 3)));
    expect(await db.cart.count({ where: { sessionToken: t } })).toBe(1);
    expect(await lines(t)).toEqual([{ offerId: ctx.off100, quantity: 3 }]);
  });

  it("duas abas com quantidades diferentes → serializadas pela trava do carrinho; vale uma delas, nunca a soma", async () => {
    const t = Cart.newCartToken();
    await Promise.all([buyNow(t, ctx.off100, 2), buyNow(t, ctx.off100, 5)]);
    expect([2, 5]).toContain(await qtyOf(t, ctx.off100));
  });
});

describe("R-210 — Comprar agora mantém o resto do carrinho e usa as mesmas regras do carrinho", () => {
  it("as outras linhas ficam como estavam; a mesma oferta que já estava passa à quantidade escolhida", async () => {
    const t = Cart.newCartToken();
    await Cart.addItem(t, null, pcbOffer, 1); await Cart.addItem(t, null, ctx.off100, 5);
    expect(await buyNow(t, ctx.off100, 2)).toEqual({ previousQuantity: 5, quantity: 2 });
    expect(await qtyOf(t, pcbOffer)).toBe(1);
    expect(await qtyOf(t, ctx.off100)).toBe(2);
  });

  it("pack: a quantidade conta pacotes (como o carrinho); o total físico = pacotes × pack; preço recalculado no servidor", async () => {
    const t = Cart.newCartToken(); await buyNow(t, ctx.off100, 3);
    const v = await Cart.getCart(t);
    expect(v.lines[0]).toMatchObject({ quantity: 3, packQty: 100, unitPriceCents: ctx.unitPriceCents, lineTotalCents: 3 * ctx.unitPriceCents, purchasable: true });
    expect(v.checkoutReady).toBe(true);
  });

  it("quantidade acima do estoque → recusa com a mensagem do carrinho; nada gravado; o que já estava fica", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 1);
    await expect(buyNow(t, pcbOffer, 6)).rejects.toThrow(/Só temos estoque para 5 unidades/);
    expect(await lines(t)).toEqual([{ offerId: ctx.off100, quantity: 1 }]);
    await buyNow(t, pcbOffer, 5);
    expect(await qtyOf(t, pcbOffer)).toBe(5);
  });

  it("a linha que já estava acima do estoque também é conferida (não passa por ter sido posta antes)", async () => {
    const t = Cart.newCartToken(); await buyNow(t, pcbOffer, 4);
    await shelf(pcb, 2);
    await expect(buyNow(t, pcbOffer, 3)).rejects.toThrow(/Só temos estoque para 2 unidades/);
    expect(await qtyOf(t, pcbOffer)).toBe(4);                       // intacta: o checkout mostra "Revise seu carrinho" (como hoje)
  });

  it("esgotado → recusa; sem carrinho novo com linha", async () => {
    await shelf(pcb, 0);
    const t = Cart.newCartToken();
    await expect(buyNow(t, pcbOffer, 1)).rejects.toThrow(/não está disponível/);
    expect(await lines(t)).toEqual([]);
  });

  it("sob encomenda (vender sem estoque) → aceita sem teto, como o carrinho", async () => {
    await shelf(pcb, 0); await backorder(pcb, true);
    const t = Cart.newCartToken(); await buyNow(t, pcbOffer, 3);
    expect(await qtyOf(t, pcbOffer)).toBe(3);
    const v = await Cart.getCart(t);
    expect(v.lines[0]).toMatchObject({ availabilityLabel: "Sob encomenda", purchasable: true });
  });

  it("R-188: kit com a marca e a peça SEM a marca, zerada → recusa pela regra da peça (a mesma do checkout)", async () => {
    await backorder(kitUno.id, true); await shelf(rcv, 0);
    await expect(buyNow(Cart.newCartToken(), kitUno.offer, 1)).rejects.toThrow(/não está disponível/);
    await backorder(rcv, true);                                     // a peça também aceita encomenda → passa
    const t = Cart.newCartToken(); await buyNow(t, kitUno.offer, 1);
    expect(await qtyOf(t, kitUno.offer)).toBe(1);
  });

  it("produto fora da loja, oferta inativa, abaixo do mínimo e entrada inválida → recusa", async () => {
    const t = Cart.newCartToken();
    await updateOffer(admin, pcbOffer, { isActive: false });
    await expect(buyNow(t, pcbOffer, 1)).rejects.toThrow(/embalagem não está disponível/);
    await updateOffer(admin, pcbOffer, { isActive: true });
    await setProductStatus(admin, pcb, "inactive");
    await expect(buyNow(t, pcbOffer, 1)).rejects.toThrow(/não está disponível na loja/);
    await setProductStatus(admin, pcb, "active");
    await expect(buyNow(t, "nao-e-uuid", 1)).rejects.toThrow();
    await expect(buyNow(t, randomUUID(), 1)).rejects.toThrow(/não encontrad/i);
    await expect(buyNow(t, pcbOffer, 0)).rejects.toThrow();
    await expect(buyNow(t, pcbOffer, 1.5)).rejects.toThrow();
    expect(await lines(t)).toEqual([]);
  });

  it("carrinho cheio → recusa linha nova; a mesma oferta que já está no carrinho continua aceita", async () => {
    const cfg = checkoutConfig as { maxItemsPerCart: number }; const before = cfg.maxItemsPerCart;
    try {
      cfg.maxItemsPerCart = 1;
      const t = Cart.newCartToken(); await buyNow(t, ctx.off100, 1);
      await expect(buyNow(t, pcbOffer, 1)).rejects.toThrow(/Carrinho cheio/);
      await buyNow(t, ctx.off100, 2);
      expect(await lines(t)).toEqual([{ offerId: ctx.off100, quantity: 2 }]);
    } finally { cfg.maxItemsPerCart = before; }
  });
});

describe("R-210 — o checkout de hoje fecha o pedido com o que o Comprar agora deixou (sem caminho novo)", () => {
  it("com conta: resumo pronto, pedido com a quantidade escolhida, carrinho esvaziado pelo pedido", async () => {
    const t = Cart.newCartToken(); await buyNow(t, ctx.off100, 2); await buyNow(t, ctx.off100, 2);
    const email = `r210.${randomUUID().slice(0, 8)}@exemplo.com`; const id = await customer(email);
    const s = await getCheckoutSummary(t, id, null);
    expect(s.ready).toBe(true); expect(s.lines).toHaveLength(1);
    const o = await placeOrder(t, id, { name: "Cliente R210", email, phone: "11999990000", address: addr, shippingOptionId: "internal_table:table" });
    const items = await db.orderItem.findMany({ where: { orderId: o.orderId }, select: { quantity: true, offerId: true } });
    expect(items).toEqual([{ offerId: ctx.off100, quantity: 2 }]);
    expect(await lines(t)).toEqual([]);
  });

  it("sem conta (visitante): o mesmo caminho, com o limite de reserva de visitante de hoje", async () => {
    const t = Cart.newCartToken(); await buyNow(t, pcbOffer, 1);
    const email = `r210.v.${randomUUID().slice(0, 8)}@exemplo.com`;
    const o = await placeOrder(t, null, { name: "Visitante R210", email, phone: "11999990000", address: addr, shippingOptionId: "internal_table:table" });
    expect(await db.orderItem.count({ where: { orderId: o.orderId } })).toBe(1);
  });
});
