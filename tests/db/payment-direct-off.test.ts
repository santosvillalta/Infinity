/**
 * Decisão do dono (10/10/2026): pagamento SÓ pelo Checkout Pro. A cobrança DIRETA (Pix/boleto/cartão pela API, R-37) fica
 * desligada por padrão (`PAYMENT_DIRECT_CHARGE_ENABLED`): o servidor recusa ANTES de qualquer gravação ou chamada externa, as
 * telas não a oferecem e, se o Checkout Pro também não estiver pronto, não existe caminho alternativo de cobrança.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { envSchema } from "@config/env";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import { setCheckoutProForTests } from "@/modules/payments/checkout-sessions.service";
import { addOwnedOrder, parseOwnedOrders } from "@/modules/orders/order-access";
import { mpCredentialsCheck, paymentPathCheck } from "@/modules/ops/readiness";
import type { PaymentGateway, PaymentResult, PaymentStatusResult } from "@/modules/payments/ports/payment-gateway";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000f1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const DADOS = { name: "Cliente Direta", email: "direta@exemplo.com", phone: "11999994444",
  address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };

/** gateway direto CONFIGURADO que conta chamadas: prova que nada sai do servidor com a cobrança direta desligada */
class CountingGateway implements PaymentGateway {
  id = "mercadopago"; creates = 0;
  isConfigured() { return true; }
  async createPayment(i: Parameters<PaymentGateway["createPayment"]>[0]): Promise<PaymentResult> { this.creates += 1; return { externalId: `mp-${i.idempotencyKey}`, status: "pending" }; }
  async getPayment(externalId: string): Promise<PaymentStatusResult> { return { externalId, status: "pending" }; }
  async findPaymentsByReference(): Promise<PaymentStatusResult[]> { return []; }
  async listRefunds(): Promise<never[]> { return []; }
  async refund(): Promise<never> { throw new Error("não usado"); }
  async cancel() {}
  verifyWebhook() { return { valid: false, externalEventId: null, resourceId: null }; }
}
const gw = new CountingGateway();
let off100 = "";
async function pedido() {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
  return placeOrder(t, null, DADOS);
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender()); Pay.setGatewayForTests(gw);
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  const pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1000 });
  await setProductStatus(admin, pix, "active");
});
afterEach(() => { Pay.setDirectChargeForTests(null); setCheckoutProForTests({ env: null }); });
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("cobrança direta desligada (padrão) — só Checkout Pro", () => {
  it("o padrão do ambiente é DESLIGADA", () => {
    expect(envSchema.parse({}).PAYMENT_DIRECT_CHARGE_ENABLED).toBe(false);
    expect(envSchema.parse({ PAYMENT_DIRECT_CHARGE_ENABLED: "true" }).PAYMENT_DIRECT_CHARGE_ENABLED).toBe(true);
  });

  it("desligada: o servidor recusa Pix, boleto e cartão do dono do pedido — nenhuma linha de pagamento, nenhuma chamada ao gateway", async () => {
    Pay.setDirectChargeForTests(false);
    const o = await pedido();
    const access = { ownedOrderIds: parseOwnedOrders(addOwnedOrder(undefined, o.orderId)), customerId: null };
    for (const method of ["pix", "boleto", "credit_card"] as const)
      await expect(Pay.payOrderAs(access, { orderId: o.orderId, method, ...(method === "credit_card" ? { cardToken: "tok_teste" } : {}) }))
        .rejects.toThrow(/indisponível/i);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(0);
    expect(gw.creates).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
    expect(Pay.directChargeReady()).toBe(false);                                            // as telas não oferecem
  });

  it("desligada E Checkout Pro mal configurado (sem conta esperada): continua sem caminho de cobrança — falha FECHADA", async () => {
    Pay.setDirectChargeForTests(false);
    setCheckoutProForTests({ env: { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation", MP_EXPECTED_ACCOUNT_ID: undefined } });
    const o = await pedido();
    await expect(Pay.payOrder({ orderId: o.orderId, method: "pix" })).rejects.toThrow(/indisponível/i);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(0);
    expect(gw.creates).toBe(0);
  });

  it("controle: ligada explicitamente, a cobrança direta da R-37 continua funcionando (suítes antigas)", async () => {
    Pay.setDirectChargeForTests(true);
    const o = await pedido();
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    expect(r.status).toBe("pending");
    expect(gw.creates).toBe(1);
    expect(Pay.directChargeReady()).toBe(true);
  });
});

describe("prontidão — forma de pagamento", () => {
  it("só Checkout Pro = READY; nenhuma forma online = BLOCKED; cobrança direta ligada = WARNING", () => {
    expect(paymentPathCheck({ CHECKOUT_PRO_ENABLED: "true" })).toMatchObject({ id: "PAYMENT_PATH", status: "READY" });
    expect(paymentPathCheck({})).toMatchObject({ status: "BLOCKED" });
    expect(paymentPathCheck({ CHECKOUT_PRO_ENABLED: "true", PAYMENT_DIRECT_CHARGE_ENABLED: "true" })).toMatchObject({ status: "WARNING" });
  });
  it("credenciais: sem cobrança direta, a chave pública não é exigida; com ela ligada, continua exigida", () => {
    expect(mpCredentialsCheck({ MP_ACCESS_TOKEN: "APP_USR-x" })).not.toMatchObject({ status: "BLOCKED" });
    expect(mpCredentialsCheck({ MP_ACCESS_TOKEN: "APP_USR-x", PAYMENT_DIRECT_CHARGE_ENABLED: "true" })).toMatchObject({ status: "BLOCKED" });
    expect(mpCredentialsCheck({})).toMatchObject({ status: "BLOCKED" });
  });
});
