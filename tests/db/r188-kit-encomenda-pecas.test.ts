/**
 * R-188 (docs/03-funcionalidades/R-188_KIT_ENCOMENDA_PECAS.md) — kit de estoque pelas PEÇAS marcado "vender sem estoque": o carrinho, a
 * página e a vitrine seguem a MESMA regra de peça do checkout. Escrito ANTES da correção. Banco `_test` próprio.
 * Em cada caso o resultado esperado sai da regra (a peça só passa do livre se o item E a peça aceitam encomenda); o carrinho diz "pronto"
 * se e só se o checkout aceita. Antes, o carrinho olhava só o kit e liberava o que o checkout recusava em laço.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setBundleItems, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { getPublicProductPage } from "@/modules/catalog/catalog.service";
import { publicAvailabilityMany } from "@/modules/products/products.public-repo";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";

const addr = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
let pcb = ""; let rcv = "";
const kitDuo = { id: "", offer: "", slug: "" };   // KIT-MANUT-P39: 100 pixels (PIX-P39-OUT) + 1 PCB
const kitUno = { id: "", offer: "", slug: "" };   // KIT-RCV-10: 1 placa receptora

/** Físico exato e nenhuma reserva ativa no produto. */
async function shelf(productId: string, onHand: number) {
  await db.stockReservation.updateMany({ where: { productId, status: "active" }, data: { status: "released" } });
  const s = await getStock(productId);
  if (s.onHand !== onHand) await recordMovement(admin, { productId, type: "adjustment", quantity: onHand - s.onHand, note: "r188: saldo exato" });
}
const backorder = (id: string, allowBackorder: boolean) => db.product.update({ where: { id }, data: { allowBackorder } });

/**
 * Carrinho com a linha gravada DIRETO (como um item posto antes de a configuração mudar) — o `addItem` também é conferido à parte.
 * Devolve o que o carrinho diz e o que o checkout faz (COM conta: o teto do visitante, R-180, não entra na conta).
 */
async function cartAndCheckout(offerId: string, quantity: number) {
  const t = Cart.newCartToken();
  const offer = await db.productOffer.findUniqueOrThrow({ where: { id: offerId } });
  const c = await db.cart.create({ data: { sessionToken: t, expiresAt: new Date(Date.now() + 86_400_000) } });
  await db.cartItem.create({ data: { cartId: c.id, offerId, productId: offer.productId, quantity } });
  const cart = await Cart.getCart(t, null);
  const email = `r188.${randomUUID().slice(0, 8)}@exemplo.com`; const id = await customer(email);
  const order = await placeOrder(t, id, { name: "Cliente R188", email, phone: "11999990000", address: addr, shippingOptionId: "internal_table:table" })
    .then(() => ({ ok: true as const, error: null }), (e: Error) => ({ ok: false as const, error: e }));
  return { line: cart.lines[0]!, ready: cart.checkoutReady, order };
}
const canAdd = (offerId: string, qty: number) => Cart.addItem(Cart.newCartToken(), null, offerId, qty).then(() => true, () => false);
async function storefront(k: { id: string; slug: string }) {
  const page = await getPublicProductPage(k.slug);
  return { offer: page!.offers[0]!.availability, purchasable: page!.offers[0]!.purchasable, page: page!.availability, card: (await publicAvailabilityMany([k.id])).get(k.id) };
}

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV412" } })).id;
  const pub = async (sku: string, name: string, bom: { componentProductId: string; quantity: number }[]) => {
    const k = await db.product.findUniqueOrThrow({ where: { sku }, include: { offers: true } });
    await setBundleItems(admin, k.id, bom);
    await db.product.update({ where: { id: k.id }, data: { needsReview: false, name } });
    await setChannelPrice(admin, { channelCode: "site", offerId: k.offers[0].id, regularPriceCents: 60_000 });
    await addImage(admin, k.id, { url: "/u.jpg", alt: "f" });
    await updateProduct(admin, k.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    await setProductStatus(admin, k.id, "active");
    const fresh = await db.product.findUniqueOrThrow({ where: { id: k.id }, select: { slug: true } });
    return { id: k.id, offer: k.offers[0].id, slug: fresh.slug };
  };
  Object.assign(kitDuo, await pub("KIT-MANUT-P39", "Kit R188 (pixels + PCB)", [{ componentProductId: ctx.productId, quantity: 100 }, { componentProductId: pcb, quantity: 1 }]));
  Object.assign(kitUno, await pub("KIT-RCV-10", "Kit R188 (1 placa)", [{ componentProductId: rcv, quantity: 1 }]));
}, 180_000);
afterEach(async () => {
  clearShippingCache();
  await db.stockReservation.updateMany({ where: { status: "active" }, data: { status: "released" } });
  for (const id of [kitDuo.id, kitUno.id, ctx.productId, pcb, rcv]) await backorder(id, false);
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-188 — kit pelas peças sob encomenda: carrinho, página e vitrine seguem a regra da peça", () => {
  it("R-188: kit COM a marca, peça SEM a marca e zerada → o carrinho já recusa (Indisponível); o checkout recusa; sem laço", async () => {
    await backorder(kitUno.id, true); await shelf(rcv, 0);
    const r = await cartAndCheckout(kitUno.offer, 1);
    console.log("R-188 carrinho:", r.line.availabilityLabel, "pronto:", r.ready, "| checkout:", r.order.ok ? "aceito" : r.order.error!.name);
    expect(r.order.ok).toBe(false);
    expect(r.ready).toBe(false);
    expect(r.line.availabilityLabel).toBe("Indisponível");
    expect(r.line.problems.map((p) => p.code)).toEqual(["out_of_stock"]);
    expect(r.line.maxQuantity).toBe(0);
    expect(await canAdd(kitUno.offer, 1)).toBe(false);
    const s = await storefront(kitUno);
    console.log("R-188 vitrine:", s);
    expect(s).toEqual({ offer: "out_of_stock", purchasable: false, page: "out_of_stock", card: "out_of_stock" });
  });

  it("kit e peça COM a marca, peça zerada → Sob encomenda nos dois lados (inalterado)", async () => {
    await backorder(kitUno.id, true); await backorder(rcv, true); await shelf(rcv, 0);
    const r = await cartAndCheckout(kitUno.offer, 2);
    expect(r.order.error).toBeNull();
    expect(r.ready).toBe(true);
    expect(r.line.availabilityLabel).toBe("Sob encomenda");
    expect(r.line.maxQuantity).toBeNull();
    expect(await canAdd(kitUno.offer, 2)).toBe(true);
    expect(await storefront(kitUno)).toEqual({ offer: "backorder", purchasable: true, page: "backorder", card: "backorder" });
  });

  it("kit COM a marca; peça A com a marca (zerada) e peça B SEM a marca (livre p/ 3 kits): 4 → recusado nos dois lados com o teto 3; 3 → aceito", async () => {
    await backorder(kitDuo.id, true); await backorder(pcb, true); await shelf(pcb, 0); await shelf(ctx.productId, 300);
    const over = await cartAndCheckout(kitDuo.offer, 4);
    console.log("misto 4 kits — carrinho pronto:", over.ready, over.line.problems, "| checkout:", over.order.ok ? "aceito" : over.order.error!.name);
    expect(over.order.ok).toBe(false);
    expect(over.ready).toBe(false);
    expect(over.line.problems.map((p) => [p.code, p.suggestedQuantity])).toEqual([["insufficient_stock", 3]]);
    expect(over.line.maxQuantity).toBe(3);
    expect(await canAdd(kitDuo.offer, 4)).toBe(false);
    expect(await canAdd(kitDuo.offer, 3)).toBe(true);                // antes do pedido abaixo, que reserva os 300 pixels
    const ok = await cartAndCheckout(kitDuo.offer, 3);
    expect(ok.order.error).toBeNull();
    expect(ok.ready).toBe(true);
    expect(ok.line.availabilityLabel).toBe("Sob encomenda");
  });

  it("M-2 da r206: kit misto vendido em PACOTE DE 5 com teto de 3 kits → a página e o cartão dizem indisponível (antes: 'Sob encomenda', comprável, e o carrinho recusava)", async () => {
    await backorder(kitDuo.id, true); await backorder(pcb, true); await shelf(pcb, 0); await shelf(ctx.productId, 300);
    const unit = kitDuo.offer;
    const pack5 = await db.productOffer.upsert({ where: { productId_packQty: { productId: kitDuo.id, packQty: 5 } }, update: { isActive: true, needsReview: false, minQty: 1, qtyStep: 1 },
      create: { productId: kitDuo.id, packQty: 5, label: "Pacote com 5 kits", minQty: 1, qtyStep: 1, needsReview: false } });
    await setChannelPrice(admin, { channelCode: "site", offerId: pack5.id, regularPriceCents: 290_000 });
    try {
      const page = await getPublicProductPage(kitDuo.slug);
      const o5 = page!.offers.find((o) => o.id === pack5.id)!; const o1 = page!.offers.find((o) => o.id === unit)!;
      console.log("M-2 página: pacote de 5 →", o5.availability, o5.purchasable, o5.maxQuantity, "| unidade →", o1.availability, o1.maxQuantity);
      expect([o5.availability, o5.purchasable]).toEqual(["out_of_stock", false]);
      expect([o1.availability, o1.purchasable, o1.maxQuantity]).toEqual(["backorder", true, 3]);   // a unidade continua por encomenda, até 3
      expect(await canAdd(pack5.id, 1)).toBe(false);                                             // o carrinho concorda
      await db.productOffer.update({ where: { id: unit }, data: { isActive: false } });         // só o pacote de 5 à venda: o cartão também diz indisponível
      expect((await publicAvailabilityMany([kitDuo.id])).get(kitDuo.id)).toBe("out_of_stock");
    } finally {
      await db.productOffer.update({ where: { id: unit }, data: { isActive: true } });
      await db.productOffer.update({ where: { id: pack5.id }, data: { isActive: false } });
    }
  });

  it("kit SEM a marca, peça com a marca e zerada → indisponível nos dois lados (inalterado: o item manda)", async () => {
    await backorder(rcv, true); await shelf(rcv, 0);
    const r = await cartAndCheckout(kitUno.offer, 1);
    expect(r.order.ok).toBe(false);
    expect(r.ready).toBe(false);
    expect(r.line.problems.map((p) => p.code)).toEqual(["out_of_stock"]);
    expect(await storefront(kitUno)).toEqual({ offer: "out_of_stock", purchasable: false, page: "out_of_stock", card: "out_of_stock" });
  });

  it("produto simples: com a marca e zerado → Sob encomenda; sem a marca e zerado → Indisponível (inalterado)", async () => {
    await backorder(ctx.productId, true); await shelf(ctx.productId, 0);
    const a = await cartAndCheckout(ctx.off100, 1);
    expect(a.order.error).toBeNull();
    expect([a.ready, a.line.availabilityLabel, a.line.maxQuantity]).toEqual([true, "Sob encomenda", null]);
    await backorder(ctx.productId, false); await shelf(ctx.productId, 0);
    const b = await cartAndCheckout(ctx.off100, 1);
    expect(b.order.ok).toBe(false);
    expect([b.ready, b.line.availabilityLabel]).toEqual([false, "Indisponível"]);
  });
});
