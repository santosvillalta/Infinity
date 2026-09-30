/**
 * Correção final da 23B — estorno × estoque.
 * Estorno é devolução de DINHEIRO. Só repõe estoque se a mercadoria nunca saiu; depois de postada/enviada/entregue,
 * nada volta a ser vendável até existir o fluxo de devolução (recebimento + inspeção).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { adjustStock, getStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import * as Orders from "@/modules/orders/orders.service";
import type { PaymentGateway } from "@/modules/payments/ports/payment-gateway";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000a1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let pix = ""; let offerId = "";

const gw: PaymentGateway = {
  id: "mercadopago", isConfigured: () => true,
  createPayment: async (i) => ({ externalId: `mp-${i.idempotencyKey}`, status: "approved" }),
  getPayment: async (e) => ({ externalId: e, status: "approved" }),
  refund: async (e) => ({ externalId: e, refundedCents: 0, status: "refunded" }), listRefunds: async () => [], findPaymentsByReference: async () => [],
  cancel: async () => {},
  verifyWebhook: () => ({ valid: false, externalEventId: null, resourceId: null }),
};

/** Pedido pago de 1 × 100 unidades; `ate` define até onde ele anda no ciclo logístico. */
async function pedidoPago(ate: "pago" | "etiqueta" | "enviado" | "entregue") {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, 1);
  const o = await placeOrder(t, null, { name: "Cliente Estorno", email: `estorno-${Date.now()}-${Math.random()}@exemplo.com`, phone: "11999990000",
    address: { zip: "01001-000", street: "Rua de Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
  await Pay.payOrder({ orderId: o.orderId, method: "pix" });
  if (ate === "pago") return o.orderId;
  await Orders.changeOrderStatus(admin, o.orderId, "preparing");
  // regra existente (Etapa 15): código de rastreio = objeto postado; sem código = só etiqueta, mercadoria na loja
  await Orders.registerShipment(admin, o.orderId, ate === "etiqueta"
    ? { provider: "correios", serviceName: "PAC", markShipped: false }
    : { provider: "correios", serviceName: "PAC", trackingCode: `BR${Math.floor(Math.random() * 1e9)}`, markShipped: true });
  if (ate === "entregue") await Orders.changeOrderStatus(admin, o.orderId, "delivered");
  return o.orderId;
}
const vendidas = async (orderId: string) => {
  const res = (await db.stockReservation.findMany({ where: { orderId } })).map((r) => r.id);
  return db.inventoryMovement.findMany({ where: { referenceId: { in: res } } });
};

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  setEmailSenderForTests(new ConsoleEmailSender()); Pay.setGatewayForTests(gw);
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  offerId = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg" });
  await updateProduct(admin, pix, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await adjustStock(admin, { productId: pix, kind: "entrada", quantity: 10_000, reason: "estoque de teste" });
  await setProductStatus(admin, pix, "active");
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("correção 23B — estorno × estoque", () => {
  it("estorno ANTES da expedição: a venda é revertida e o estoque volta (fluxo seguro existente)", async () => {
    const id = await pedidoPago("pago");
    const antes = (await getStock(pix)).onHand;
    await Orders.refundOrder(admin, id);
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("refunded");
    expect((await getStock(pix)).onHand).toBe(antes + 100);
    expect((await vendidas(id)).filter((m) => m.type === "cancellation")).toHaveLength(1);
    expect(await db.auditLog.count({ where: { action: "order.refunded.stock_not_restored", entityId: id } })).toBe(0);
  });

  it("estorno com etiqueta criada mas NÃO postada: mercadoria ainda está na loja, estoque volta", async () => {
    const id = await pedidoPago("etiqueta");
    const antes = (await getStock(pix)).onHand;
    await Orders.refundOrder(admin, id);
    expect((await getStock(pix)).onHand).toBe(antes + 100);
  });

  it("estorno APÓS expedição: dinheiro devolvido, estoque NÃO volta, decisão auditada", async () => {
    const id = await pedidoPago("enviado");
    const antes = await getStock(pix);
    const movsAntes = await db.inventoryMovement.count({ where: { productId: pix } });
    await Orders.refundOrder(admin, id);
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("refunded");
    expect(await getStock(pix)).toEqual(antes);
    expect(await db.inventoryMovement.count({ where: { productId: pix } })).toBe(movsAntes);   // nenhum movimento novo
    expect((await vendidas(id)).filter((m) => m.type === "cancellation")).toHaveLength(0);
    expect(await db.auditLog.count({ where: { action: "order.refunded.stock_not_restored", entityId: id } })).toBe(1);
  });

  it("estorno APÓS entrega: idem — nada volta a ser vendável", async () => {
    const id = await pedidoPago("entregue");
    const antes = await getStock(pix);
    await Orders.refundOrder(admin, id);
    expect(await getStock(pix)).toEqual(antes);
    expect((await vendidas(id)).filter((m) => m.type === "cancellation")).toHaveLength(0);
  });

  it("repetição (webhook + polling + reenvio do estorno) não cria estoque nem duplica auditoria", async () => {
    const id = await pedidoPago("enviado");
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: id } });
    await Orders.refundOrder(admin, id);
    const antes = await getStock(pix);
    await Promise.all([
      Pay.applyPaymentStatus(pay.id, "refunded", { source: "webhook" }),
      Pay.applyPaymentStatus(pay.id, "refunded", { source: "poll" }),
      Pay.reconcileOrderForPayment(id, "refunded", "retry"),
    ]);
    await expect(Orders.refundOrder(admin, id)).rejects.toThrow();                        // já estornado
    expect(await getStock(pix)).toEqual(antes);
    expect(await db.auditLog.count({ where: { action: "order.refunded.stock_not_restored", entityId: id } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "order.status.refunded", entityId: id } })).toBe(1);
  });

  it("repetição do estorno ANTES da expedição também é idempotente (uma única reposição)", async () => {
    const id = await pedidoPago("pago");
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: id } });
    await Orders.refundOrder(admin, id);
    const depois = (await getStock(pix)).onHand;
    await Promise.all([Pay.applyPaymentStatus(pay.id, "refunded", { source: "webhook" }), Pay.reconcileOrderForPayment(id, "refunded", "retry")]);
    expect((await getStock(pix)).onHand).toBe(depois);
    expect((await vendidas(id)).filter((m) => m.type === "cancellation")).toHaveLength(1);
  });

  it("contestação (chargeback) de pedido entregue segue a mesma regra", async () => {
    const id = await pedidoPago("entregue");
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: id } });
    const antes = await getStock(pix);
    await Pay.applyPaymentStatus(pay.id, "chargeback", { source: "webhook" });
    expect(await getStock(pix)).toEqual(antes);
  });

  it("detecção de expedição: pedido só pago não saiu; envio postado saiu", async () => {
    expect(await Pay.orderHasLeftStock(await pedidoPago("pago"))).toBe(false);
    expect(await Pay.orderHasLeftStock(await pedidoPago("etiqueta"))).toBe(false);
    expect(await Pay.orderHasLeftStock(await pedidoPago("enviado"))).toBe(true);
  });
});
