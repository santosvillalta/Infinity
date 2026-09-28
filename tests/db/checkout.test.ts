import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { upsertCoupon } from "@/modules/coupons/coupons.service";
import { addImage, setProductStatus, updateProduct, updateOffer } from "@/modules/products/products.service";
import { recordMovement, expireReservations, getStock, consumeOrder, cancelOrderStock } from "@/modules/inventory/inventory.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder, getCheckoutSummary, getOrderConfirmation, CheckoutBlockedError, PROVISIONAL_SHIPPING } from "@/modules/checkout/checkout.service";
import { updateSetting } from "@/modules/settings/settings.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000006", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const T = () => Cart.newCartToken();
let pix = ""; let off100 = ""; let pcb = ""; let pcbOffer = "";

const DADOS = {
  name: "Carlos Cliente", email: "carlos@exemplo.com", phone: "11999998888",
  address: { zip: "01001-000", street: "Praça da Sé", number: "100", district: "Sé", city: "São Paulo", state: "sp" },
};

async function publish(productId: string, offerId: string, priceCents: number, stock: number) {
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
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  await publish(pix, off100, 4975, 100_000);
  await publish(pcb, pcbOffer, 35000, 3);
  // sem frete configurado, a loja só fecha pedido se autorizar "a combinar" (validação da Etapa 13)
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 12 — checkout", () => {
  it("visitante: cria pedido awaiting_payment com reserva na mesma transação; entrega provisória explícita", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 2);
    const summary = await getCheckoutSummary(t);
    expect(summary).toMatchObject({ subtotalCents: 9950, shippingCents: 0, totalCents: 9950, ready: true, empty: false });
    expect(summary.shipping.provisional).toBe(true);
    expect(summary.shipping.priceStatus).toBe("not_quoted"); // zero por falta de cotação, não por ser grátis
    expect(PROVISIONAL_SHIPPING.etaDays).toBeNull(); // nenhum prazo inventado

    const r = await placeOrder(t, null, DADOS);
    expect(r.reused).toBe(false); expect(r.totalCents).toBe(9950);
    const order = await db.order.findUniqueOrThrow({ where: { id: r.orderId }, include: { items: true, reservations: true } });
    expect(order.status).toBe("awaiting_payment");
    expect(order.subtotalCents).toBe(9950); expect(order.shippingCents).toBe(0); expect(order.totalCents).toBe(9950);
    expect(order.items).toHaveLength(1);
    expect(order.reservations).toHaveLength(1);
    expect(order.reservations[0]).toMatchObject({ quantity: 200, status: "active" }); // 2 × pack 100 em unidades base
    expect((await getStock(pix)).reserved).toBe(200);
    expect(await db.auditLog.count({ where: { action: "order.placed", entityId: r.orderId } })).toBe(1);
    expect((await Cart.getCart(t)).lines).toEqual([]); // carrinho consumido
    const guest = await db.customer.findUniqueOrThrow({ where: { email: DADOS.email } });
    expect(guest.isGuest).toBe(true);
  });

  it("snapshots preservam o histórico: alterar preço, nome e custo depois não muda o pedido", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await placeOrder(t, null, { ...DADOS, email: "snap@exemplo.com" });
    const before = await db.orderItem.findFirstOrThrow({ where: { orderId: r.orderId } });
    expect(before).toMatchObject({ skuSnapshot: "PIX-P39-OUT", offerLabelSnapshot: "100 unidades", packQtySnapshot: 100, unitPriceCents: 4975, unitCostSnapshotCents: 10 });
    await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 9900 });
    await updateProduct(admin, pix, { name: "Pixel P3.9 outdoor (novo nome)" });
    const after = await db.orderItem.findFirstOrThrow({ where: { orderId: r.orderId } });
    expect(after.unitPriceCents).toBe(4975);
    expect(after.nameSnapshot).toBe(before.nameSnapshot);
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.totalCents).toBe(4975);
    expect(o.customerSnapshot).toMatchObject({ name: DADOS.name, email: "snap@exemplo.com" });
    expect(o.shippingAddress).toMatchObject({ zip: "01001000", city: "São Paulo", state: "SP" });
    await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
    await updateProduct(admin, pix, { name: "Pixel/lâmpada LED P3.9 outdoor" });
  });

  it("preço enviado pelo navegador é ignorado: subtotal/total/desconto vêm do servidor", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 2);
    const manipulado = { ...DADOS, email: "hack@exemplo.com", unitPriceCents: 1, subtotalCents: 1, discountCents: 99999, totalCents: 1, shippingCents: -500, estoque: 9999 } as never;
    const r = await placeOrder(t, null, manipulado);
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId }, include: { items: true } });
    expect(o.subtotalCents).toBe(9950); expect(o.discountCents).toBe(0); expect(o.shippingCents).toBe(0); expect(o.totalCents).toBe(9950);
    expect(o.items[0].unitPriceCents).toBe(4975);
  });

  it("carrinho vazio, item inativo, oferta inativa, sem preço e quantidade inválida bloqueiam com motivo claro", async () => {
    await expect(placeOrder(T(), null, DADOS)).rejects.toThrow(CheckoutBlockedError);
    const t = T(); await Cart.addItem(t, null, pcbOffer, 1);
    await setProductStatus(admin, pcb, "inactive");
    await expect(placeOrder(t, null, DADOS)).rejects.toThrow(/não está mais disponível/);
    await setProductStatus(admin, pcb, "active");
    await updateOffer(admin, pcbOffer, { isActive: false });
    await expect(placeOrder(t, null, DADOS)).rejects.toThrow(/embalagem/);
    await updateOffer(admin, pcbOffer, { isActive: true });
    const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: pcbOffer, channel: { code: "site" } } });
    await db.channelPrice.update({ where: { id: cp.id }, data: { isActive: false } });
    await expect(placeOrder(t, null, DADOS)).rejects.toThrow(/consulta|preço/i);
    await db.channelPrice.update({ where: { id: cp.id }, data: { isActive: true } });
    await updateOffer(admin, pcbOffer, { minQty: 2, qtyStep: 2 });
    await expect(placeOrder(t, null, DADOS)).rejects.toThrow(/mínima|quantidade/i);
    await updateOffer(admin, pcbOffer, { minQty: 1, qtyStep: 1 });
    // nenhum pedido/reserva órfão ficou para trás
    expect(await db.order.count({ where: { customerSnapshot: { path: ["email"], equals: DADOS.email }, status: "awaiting_payment", items: { some: { productId: pcb } } } })).toBe(0);
    expect(await db.stockReservation.count({ where: { productId: pcb } })).toBe(0);
  });

  it("dados de contato/endereço são validados (e-mail, CEP, UF)", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    await expect(placeOrder(t, null, { ...DADOS, email: "nao-e-email" })).rejects.toThrow();
    await expect(placeOrder(t, null, { ...DADOS, address: { ...DADOS.address, zip: "123" } })).rejects.toThrow(/CEP/);
    await expect(placeOrder(t, null, { ...DADOS, name: "Al" })).rejects.toThrow(/nome/i);
    expect((await Cart.getCart(t)).lines).toHaveLength(1); // carrinho intacto após falha de validação
  });

  it("estoque alterado desde o carrinho interrompe o pedido sem criar reserva", async () => {
    const t = T(); await Cart.addItem(t, null, pcbOffer, 3);
    await recordMovement(admin, { productId: pcb, type: "out", quantity: 2, note: "saiu em outro canal" }); // sobra 1
    await expect(placeOrder(t, null, { ...DADOS, email: "estoque@exemplo.com" })).rejects.toThrow(/estoque/i);
    expect(await db.stockReservation.count({ where: { productId: pcb } })).toBe(0);
    expect(await db.order.count({ where: { customerSnapshot: { path: ["email"], equals: "estoque@exemplo.com" } } })).toBe(0);
    await Cart.setQuantity(t, pcbOffer, 1);
    const r = await placeOrder(t, null, { ...DADOS, email: "estoque@exemplo.com" });
    expect((await getStock(pcb)).available).toBe(0);
    await cancelOrderStock(r.orderId);
    await recordMovement(admin, { productId: pcb, type: "in_", quantity: 2 });
  });

  it("idempotência: mesmo idempotencyKey não cria segundo pedido nem segunda reserva — inclusive em paralelo", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const key = crypto.randomUUID();
    const a = await placeOrder(t, null, { ...DADOS, email: "idem@exemplo.com", idempotencyKey: key });
    const b = await placeOrder(t, null, { ...DADOS, email: "idem@exemplo.com", idempotencyKey: key });
    expect(b.reused).toBe(true); expect(b.orderId).toBe(a.orderId);
    expect(await db.order.count({ where: { idempotencyKey: key } })).toBe(1);
    expect(await db.stockReservation.count({ where: { orderId: a.orderId } })).toBe(1);

    const t2 = T(); await Cart.addItem(t2, null, off100, 1);
    const key2 = crypto.randomUUID();
    const results = await Promise.allSettled([
      placeOrder(t2, null, { ...DADOS, email: "idem2@exemplo.com", idempotencyKey: key2 }),
      placeOrder(t2, null, { ...DADOS, email: "idem2@exemplo.com", idempotencyKey: key2 }),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ orderId: string }>[];
    expect(ok.length).toBeGreaterThanOrEqual(1);
    expect(new Set(ok.map((r) => r.value.orderId)).size).toBe(1);
    expect(await db.order.count({ where: { idempotencyKey: key2 } })).toBe(1);
  });

  it("dois clientes disputando a última unidade: só um pedido é criado, sem estoque negativo", async () => {
    const stock = await getStock(pcb);
    if (stock.available > 1) await recordMovement(admin, { productId: pcb, type: "out", quantity: stock.available - 1, note: "deixar 1" });
    if (stock.available < 1) await recordMovement(admin, { productId: pcb, type: "in_", quantity: 1 - stock.available });
    expect((await getStock(pcb)).available).toBe(1);
    const t1 = T(); const t2 = T();
    await Cart.addItem(t1, null, pcbOffer, 1); await Cart.addItem(t2, null, pcbOffer, 1);
    const results = await Promise.allSettled([
      placeOrder(t1, null, { ...DADOS, email: "corrida1@exemplo.com" }),
      placeOrder(t2, null, { ...DADOS, email: "corrida2@exemplo.com" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const s = await getStock(pcb);
    expect(s.reserved).toBe(1); expect(s.available).toBe(0); expect(s.onHand).toBeGreaterThanOrEqual(0);
    expect(await db.order.count({ where: { customerSnapshot: { path: ["email"], equals: "corrida2@exemplo.com" } } }) + await db.order.count({ where: { customerSnapshot: { path: ["email"], equals: "corrida1@exemplo.com" } } })).toBe(1);
  });

  it("duas ofertas do MESMO produto no pedido geram uma única reserva agregada", async () => {
    const off1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
    await setChannelPrice(admin, { channelCode: "site", offerId: off1000, regularPriceCents: 34935 });
    const before = (await getStock(pix)).reserved;
    const t = T(); await Cart.addItem(t, null, off100, 2); await Cart.addItem(t, null, off1000, 1);
    const r = await placeOrder(t, null, { ...DADOS, email: "duas-ofertas@exemplo.com" });
    const reservations = await db.stockReservation.findMany({ where: { orderId: r.orderId } });
    expect(reservations).toHaveLength(1);
    expect(reservations[0].quantity).toBe(2 * 100 + 1000);
    expect((await getStock(pix)).reserved).toBe(before + 1200);
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId }, include: { items: true } });
    expect(o.items).toHaveLength(2);
    expect(o.totalCents).toBe(4975 * 2 + 34935);
    await cancelOrderStock(r.orderId);
  });

  it("cupom é revalidado no servidor e registrado no pedido", async () => {
    await upsertCoupon(admin, { code: "checkout10", type: "percent", value: 10, minSubtotalCents: 5000, isActive: true });
    const t = T(); await Cart.addItem(t, null, off100, 3);
    await Cart.applyCoupon(t, "checkout10");
    const r = await placeOrder(t, null, { ...DADOS, email: "cupom@exemplo.com" });
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.subtotalCents).toBe(14925); expect(o.discountCents).toBe(1493); expect(o.totalCents).toBe(13432);
    expect(o.couponCode).toBe("CHECKOUT10");
    expect(await db.couponRedemption.count({ where: { orderId: o.id } })).toBe(1);
  });

  it("cliente autenticado: pedido vinculado, endereço salvo, sem duplicar cadastro", async () => {
    const customer = await db.customer.create({ data: { email: "logado@exemplo.com", name: "Logado", phone: "1133334444" } });
    const t = T(); await Cart.addItem(t, customer.id, off100, 1);
    const r = await placeOrder(t, customer.id, { ...DADOS, email: "logado@exemplo.com", name: "Logado Atualizado" });
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o.customerId).toBe(customer.id);
    expect(await db.customer.count({ where: { email: "logado@exemplo.com" } })).toBe(1);
    expect(await db.address.count({ where: { customerId: customer.id } })).toBe(1);
    const again = await db.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(again.name).toBe("Logado Atualizado");
  });

  it("expiração libera a reserva; cancelamento também; consumo mantém o estoque baixado", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await placeOrder(t, null, { ...DADOS, email: "expira@exemplo.com" });
    const reservedBefore = (await getStock(pix)).reserved;
    await db.stockReservation.updateMany({ where: { orderId: r.orderId }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    expect(await expireReservations(new Date())).toBeGreaterThanOrEqual(1);
    expect((await getStock(pix)).reserved).toBe(reservedBefore - 100);
    expect((await db.stockReservation.findFirstOrThrow({ where: { orderId: r.orderId } })).status).toBe("released");

    const t2 = T(); await Cart.addItem(t2, null, off100, 1);
    const r2 = await placeOrder(t2, null, { ...DADOS, email: "consome@exemplo.com" });
    const onHand = (await getStock(pix)).onHand;
    await consumeOrder(r2.orderId);
    expect((await getStock(pix)).onHand).toBe(onHand - 100);
    await cancelOrderStock(r2.orderId);
    expect((await getStock(pix)).onHand).toBe(onHand);
  });

  it("confirmação pública do pedido não expõe custo nem dados internos", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await placeOrder(t, null, { ...DADOS, email: "conf@exemplo.com" });
    const c = await getOrderConfirmation(r.orderId);
    expect(c).not.toBeNull();
    expect(c!.number).toBe(r.orderNumber);
    expect(c!.items[0]).toMatchObject({ skuSnapshot: "PIX-P39-OUT", offerLabelSnapshot: "100 unidades" });
    const json = JSON.stringify(c);
    // "costCents" do método de entrega provisório é público; o que não pode vazar é custo de produto/margem/interno
    for (const k of ["unitCostSnapshot", "unitCostSnapshotCents", "margin", "channelId", "customerId", "idempotencyKey", "notesInternal", "stockOnHand"]) expect(json).not.toContain(k);
    expect(c!.reservationExpiresAt).not.toBeNull();
  });
});
