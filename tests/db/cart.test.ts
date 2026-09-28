import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice, setPriceTiers } from "@/modules/pricing/pricing.service";
import { upsertCoupon } from "@/modules/coupons/coupons.service";
import { addImage, setProductStatus, updateProduct, updateOffer } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import * as Cart from "@/modules/cart/cart.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000005", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const SP = (s: string) => new Date(`${s}-03:00`);
let pix = ""; let off100 = ""; let off1000 = ""; let pcb = ""; let pcbOffer = ""; let customerId = "";
const T = () => Cart.newCartToken();

async function publish(productId: string, offerId: string, priceCents: number, stock = 10_000) {
  await db.product.update({ where: { id: productId }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents: priceCents });
  await addImage(admin, productId, { url: `/uploads/${productId}.jpg`, alt: "foto" });
  await updateProduct(admin, productId, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId, type: "in_", quantity: stock });
  await setProductStatus(admin, productId, "active");
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  off1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  await publish(pix, off100, 4975, 100_000);
  await setChannelPrice(admin, { channelCode: "site", offerId: off1000, regularPriceCents: 34935 });
  await publish(pcb, pcbOffer, 35000, 5);
  customerId = (await db.customer.create({ data: { email: "cli@x.com", name: "Cliente" } })).id;
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 11 — carrinho", () => {
  it("carrinho vazio e sessão inexistente/expirada não quebram", async () => {
    const v = await Cart.getCart("sessao-que-nao-existe");
    expect(v).toMatchObject({ lines: [], itemCount: 0, subtotalCents: 0, totalCents: 0, checkoutReady: false });
    const t = T(); await Cart.addItem(t, null, off100, 1);
    await db.cart.update({ where: { sessionToken: t }, data: { expiresAt: SP("2020-01-01T00:00:00") } });
    expect((await Cart.getCart(t)).lines).toEqual([]); // expirado → vazio, sem erro
  });

  it("adicionar, aumentar, diminuir e remover; subtotal sempre recalculado no servidor", async () => {
    const t = T();
    await Cart.addItem(t, null, off100, 2);
    let v = await Cart.getCart(t);
    expect(v.lines).toHaveLength(1);
    expect(v.lines[0]).toMatchObject({ quantity: 2, unitPriceCents: 4975, lineTotalCents: 9950, purchasable: true, offerLabel: "100 unidades" });
    expect(v.subtotalCents).toBe(9950); expect(v.totalCents).toBe(9950); expect(v.itemCount).toBe(2);
    await Cart.setQuantity(t, off100, 3);
    expect((await Cart.getCart(t)).subtotalCents).toBe(14925);
    await Cart.setQuantity(t, off100, 1);
    expect((await Cart.getCart(t)).subtotalCents).toBe(4975);
    await Cart.removeItem(t, off100);
    v = await Cart.getCart(t); expect(v.lines).toEqual([]); expect(v.subtotalCents).toBe(0);
    await Cart.setQuantity(t, off100, 0); // remover por quantidade 0 não explode
  });

  it("mesma oferta é consolidada em uma linha; ofertas diferentes do mesmo produto são linhas distintas", async () => {
    const t = T();
    await Cart.addItem(t, null, off100, 1); await Cart.addItem(t, null, off100, 2);
    await Cart.addItem(t, null, off1000, 1);
    const v = await Cart.getCart(t);
    expect(v.lines).toHaveLength(2);
    expect(v.lines.find((l) => l.offerId === off100)!.quantity).toBe(3);
    expect(v.subtotalCents).toBe(4975 * 3 + 34935);
  });

  it("o cliente só envia oferta e quantidade: preço, desconto e subtotal enviados pelo navegador são ignorados", async () => {
    const t = T();
    // simula manipulação: parâmetros extras de preço/subtotal/desconto/custo
    await Cart.addItem(t, null, off100, 1);
    const malicioso = { offerId: off100, quantity: 1, unitPriceCents: 1, subtotalCents: 1, discountCents: 99999, costCents: 0 } as never;
    await Cart.addItem(t, null, (malicioso as { offerId: string }).offerId, (malicioso as { quantity: number }).quantity);
    const v = await Cart.getCart(t);
    expect(v.lines[0].unitPriceCents).toBe(4975);   // preço do servidor
    expect(v.subtotalCents).toBe(9950);             // 2 × 4975, não o enviado
    expect(v.discountCents).toBe(0);
    expect(JSON.stringify(v)).not.toContain("cost");
    // gravação direta no banco com preço não existe: cart_items não tem coluna de preço
    const raw = await db.cartItem.findFirstOrThrow({ where: { offerId: off100 } });
    expect(Object.keys(raw)).toEqual(expect.not.arrayContaining(["unitPriceCents", "priceCents", "subtotalCents"]));
  });

  it("validações na entrada: oferta inexistente, quantidade inválida, abaixo do mínimo e fora do passo", async () => {
    const t = T();
    await expect(Cart.addItem(t, null, crypto.randomUUID(), 1)).rejects.toThrow(/não encontrad/i);
    await expect(Cart.addItem(t, null, "nao-e-uuid", 1)).rejects.toThrow();
    await expect(Cart.addItem(t, null, off100, 0)).rejects.toThrow();
    await expect(Cart.addItem(t, null, off100, 1.5)).rejects.toThrow();
    await updateOffer(admin, off100, { minQty: 2, qtyStep: 2 });
    await expect(Cart.addItem(t, null, off100, 1)).rejects.toThrow(/mínima é 2/);
    await expect(Cart.addItem(t, null, off100, 3)).rejects.toThrow(/de 2 em 2/);
    await Cart.addItem(t, null, off100, 4);
    expect((await Cart.getCart(t)).lines[0].quantity).toBe(4);
    await updateOffer(admin, off100, { minQty: 1, qtyStep: 1 });
  });

  it("estoque insuficiente bloqueia a adição e sugere o máximo possível — sem reservar estoque", async () => {
    const t = T();
    await expect(Cart.addItem(t, null, pcbOffer, 6)).rejects.toThrow(/estoque para 5/);
    await Cart.addItem(t, null, pcbOffer, 5);
    const v = await Cart.getCart(t);
    expect(v.lines[0].purchasable).toBe(true);
    expect(v.lines[0].availabilityLabel).toBe("Poucas unidades");
    // carrinho NÃO reserva (regra 1): nenhuma reserva criada
    expect(await db.stockReservation.count()).toBe(0);
    // outro cliente ainda consegue adicionar os mesmos 5
    const t2 = T(); await Cart.addItem(t2, null, pcbOffer, 5);
    expect((await Cart.getCart(t2)).lines[0].purchasable).toBe(true);
  });

  it("item deixa de ser comprável DEPOIS de estar no carrinho: nunca some, ganha motivo e sugestão", async () => {
    const t = T();
    await Cart.addItem(t, null, pcbOffer, 5);
    await recordMovement(admin, { productId: pcb, type: "out", quantity: 3, note: "venda em outro canal" }); // sobram 2
    let v = await Cart.getCart(t);
    expect(v.lines).toHaveLength(1);                                   // continua visível
    expect(v.lines[0].purchasable).toBe(false);
    expect(v.lines[0].problems[0]).toMatchObject({ code: "insufficient_stock", suggestedQuantity: 2 });
    expect(v.lines[0].lineTotalCents).toBe(0);                          // item com problema não entra no subtotal
    expect(v.checkoutReady).toBe(false);
    await Cart.setQuantity(t, pcbOffer, 2);                             // usuário corrige
    v = await Cart.getCart(t);
    expect(v.lines[0].purchasable).toBe(true); expect(v.subtotalCents).toBe(70000); expect(v.checkoutReady).toBe(true);
    // produto inativado depois
    await setProductStatus(admin, pcb, "inactive");
    v = await Cart.getCart(t);
    expect(v.lines[0].problems.map((p) => p.code)).toContain("product_inactive");
    expect(v.lines).toHaveLength(1);
    await setProductStatus(admin, pcb, "active");
    // oferta desativada depois
    await updateOffer(admin, pcbOffer, { isActive: false });
    expect((await Cart.getCart(t)).lines[0].problems.map((p) => p.code)).toContain("offer_inactive");
    await updateOffer(admin, pcbOffer, { isActive: true });
    // preço removido depois (oferta fica sob consulta)
    const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: pcbOffer, channel: { code: "site" } } });
    await db.channelPrice.update({ where: { id: cp.id }, data: { isActive: false } });
    v = await Cart.getCart(t);
    expect(v.lines[0].problems.map((p) => p.code)).toContain("no_price");
    expect(v.lines[0].unitPriceCents).toBeNull();
    expect(v.lines[0].availabilityLabel).toBe("Sob consulta");
    await db.channelPrice.update({ where: { id: cp.id }, data: { isActive: true } });
    // regra de quantidade alterada depois
    await updateOffer(admin, pcbOffer, { minQty: 4, qtyStep: 1 });
    expect((await Cart.getCart(t)).lines[0].problems[0]).toMatchObject({ code: "below_min", suggestedQuantity: 4 });
    await updateOffer(admin, pcbOffer, { minQty: 1, qtyStep: 1 });
    await recordMovement(admin, { productId: pcb, type: "in_", quantity: 3 });
  });

  it("preço alterado depois que o item entrou no carrinho: vale o preço atual, não o congelado", async () => {
    const t = T();
    await Cart.addItem(t, null, off100, 2);
    expect((await Cart.getCart(t)).subtotalCents).toBe(9950);
    await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 5500 });
    expect((await Cart.getCart(t)).subtotalCents).toBe(11000);
    await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975, promoPriceCents: 4499, promoStartsAt: SP("2020-01-01T00:00:00") });
    const v = await Cart.getCart(t);
    expect(v.lines[0]).toMatchObject({ unitPriceCents: 4499, regularUnitPriceCents: 4975, onSale: true });
    expect(v.subtotalCents).toBe(8998);
    await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  });

  it("faixa por quantidade muda o preço do carrinho conforme a quantidade", async () => {
    const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: off100, channel: { code: "site" } } });
    await setPriceTiers(admin, cp.id, [{ minQty: 5, unitPriceCents: 4500 }]);
    const t = T(); await Cart.addItem(t, null, off100, 4);
    expect((await Cart.getCart(t)).subtotalCents).toBe(4975 * 4);
    await Cart.setQuantity(t, off100, 5);
    expect((await Cart.getCart(t)).subtotalCents).toBe(4500 * 5);
    await setPriceTiers(admin, cp.id, []);
  });

  it("cupom: validado no servidor, recalculado no subtotal, removível; desconto do cliente é ignorado", async () => {
    await upsertCoupon(admin, { code: "carrinho10", type: "percent", value: 10, minSubtotalCents: 10000, isActive: true });
    const t = T(); await Cart.addItem(t, null, off100, 1);
    await expect(Cart.applyCoupon(t, "carrinho10")).rejects.toThrow(/a partir de/);   // abaixo do mínimo
    await expect(Cart.applyCoupon(t, "NAOEXISTE")).rejects.toThrow(/inválido/);
    await Cart.setQuantity(t, off100, 3);
    await Cart.applyCoupon(t, "carrinho10");
    let v = await Cart.getCart(t);
    expect(v.coupon).toMatchObject({ code: "CARRINHO10", discountCents: 1493 });        // 10% de 14925
    expect(v.totalCents).toBe(14925 - 1493);
    await Cart.setQuantity(t, off100, 6);                                               // desconto acompanha o subtotal
    v = await Cart.getCart(t);
    expect(v.subtotalCents).toBe(29850); expect(v.discountCents).toBe(2985); expect(v.totalCents).toBe(26865);
    await Cart.removeCoupon(t);
    v = await Cart.getCart(t);
    expect(v.coupon).toBeNull(); expect(v.discountCents).toBe(0); expect(v.totalCents).toBe(29850);
    // cupom desativado depois de aplicado: aviso, sem desconto fantasma
    await Cart.applyCoupon(t, "carrinho10");
    await db.coupon.update({ where: { code: "CARRINHO10" }, data: { isActive: false } });
    v = await Cart.getCart(t);
    expect(v.coupon).toBeNull(); expect(v.couponProblem).toMatch(/inválido/); expect(v.discountCents).toBe(0);
    await db.coupon.update({ where: { code: "CARRINHO10" }, data: { isActive: true } });
  });

  it("visitante: funciona sem cadastro; mesclagem visitante → logado é determinística", async () => {
    const guest = T();
    await Cart.addItem(guest, null, off100, 2);
    expect((await Cart.getCart(guest)).customerId).toBeNull();          // sem cadastro
    const logged = T();
    await Cart.addItem(logged, customerId, off100, 1);                   // carrinho do cliente já tinha 1
    await Cart.addItem(logged, customerId, off1000, 1);
    const token = await Cart.mergeGuestCart(guest, customerId);
    expect(token).toBe(logged);                                          // continua no carrinho do cliente
    const v = await Cart.getCart(token, customerId);
    expect(v.lines.find((l) => l.offerId === off100)!.quantity).toBe(2); // maior quantidade vence
    expect(v.lines.find((l) => l.offerId === off1000)!.quantity).toBe(1);// item exclusivo preservado
    expect(await db.cart.findUnique({ where: { sessionToken: guest } })).toBeNull();
    // visitante sem carrinho do cliente: o carrinho do visitante passa a ser dele
    const c2 = (await db.customer.create({ data: { email: "c2@x.com", name: "c2" } })).id;
    const g2 = T(); await Cart.addItem(g2, null, off100, 1);
    expect(await Cart.mergeGuestCart(g2, c2)).toBe(g2);
    expect((await db.cart.findUniqueOrThrow({ where: { sessionToken: g2 } })).customerId).toBe(c2);
  });

  it("concorrência: duas adições simultâneas da mesma oferta não perdem quantidade nem duplicam linha", async () => {
    const t = T();
    await Promise.all([Cart.addItem(t, null, off100, 1), Cart.addItem(t, null, off100, 1)]);
    const v = await Cart.getCart(t);
    expect(v.lines).toHaveLength(1);
    expect(v.lines[0].quantity).toBe(2); // as duas adições são contabilizadas, sem perda
    expect(v.subtotalCents).toBe(v.lines[0].quantity * 4975);            // subtotal sempre coerente
  });

  it("o carrinho não expõe conceitos internos nem dados administrativos", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const json = JSON.stringify(await Cart.getCart(t));
    // 24B.1: `packQty` saiu desta lista — é dado público de venda (já está em PublicOffer na página de produto desde a 24A.3B)
    // e o carrinho precisa dele para mostrar "2 pacotes · Total físico: 1.000 unidades". Estoque, custo e ids internos seguem proibidos.
    for (const k of ["productId", "channelId", "cartId", "reservation", "inventoryMovement", "unitCost", "margin", "stockOnHand", "stockReserved", "available", "external"]) expect(json).not.toContain(k);
    expect(json).toContain("offerLabel");                                 // rótulo humano continua sendo o texto principal
  });
});
