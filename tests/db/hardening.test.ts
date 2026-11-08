/**
 * Etapa 21 — endurecimento. Cada bloco testa um RISCO real encontrado na auditoria, não repete o que
 * as suítes das Etapas 1–20 já cobrem.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement, getStock, expireReservations } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder, getOrderConfirmation, checkoutInputFromForm } from "@/modules/checkout/checkout.service";
import * as Pay from "@/modules/payments/payments.service";
import * as Orders from "@/modules/orders/orders.service";
import * as Fin from "@/modules/finance/finance.service";
import { addOwnedOrder, canAccessOrder, parseOwnedOrders } from "@/modules/orders/order-access";
import type { PaymentGateway, PaymentResult, PaymentStatusResult } from "@/modules/payments/ports/payment-gateway";
import type { PaymentStatus } from "@/generated/prisma/enums";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000f1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
/** Usuário autenticado no painel SEM nenhuma permissão (ex.: papel recém-criado). */
const nobody: SessionUser = { id: "00000000-0000-4000-8000-0000000000f2", email: "n@x", name: "n", roles: [], permissions: [] };
const DADOS = { name: "Cliente Hard", email: "hard@exemplo.com", phone: "11999992222",
  address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" } };

class SlowGateway implements PaymentGateway {
  id = "mercadopago"; status: PaymentStatus = "pending"; creates = 0;
  isConfigured() { return true; }
  async createPayment(i: Parameters<PaymentGateway["createPayment"]>[0]): Promise<PaymentResult> {
    this.creates += 1;
    await new Promise((r) => setTimeout(r, 30)); // abre a janela de corrida
    return { externalId: `mp-${i.idempotencyKey}`, status: this.status };
  }
  async getPayment(externalId: string): Promise<PaymentStatusResult> { await new Promise((r) => setTimeout(r, 10)); return { externalId, status: this.status }; }
  async refund(externalId: string) { return { externalId, refundedCents: 0, status: "refunded" as const }; }
  async listRefunds() { return []; }
  async findPaymentsByReference() { return []; }
  async cancel() {}
  verifyWebhook(_h: Record<string, string | null | undefined>, _b: string, q: Record<string, string | undefined>) {
    const id = q["data.id"] ?? null; return { valid: !!id, externalEventId: id ? `${id}:${q.ts ?? "1"}` : null, resourceId: id };
  }
}
const gw = new SlowGateway();
let pix = ""; let off100 = "";

async function pedido(email: string, qty = 1) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, qty);
  return placeOrder(t, null, { ...DADOS, email });
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender()); Pay.setGatewayForTests(gw);
  await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/u.jpg" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 1000 });
  await setProductStatus(admin, pix, "active");
});
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("Etapa 21 — concorrência de pagamento", () => {
  it("duas tentativas simultâneas de pagar o mesmo pedido geram UMA cobrança", async () => {
    gw.status = "pending";
    const o = await pedido("duplo@exemplo.com");
    const antes = gw.creates;
    const r = await Promise.allSettled([Pay.payOrder({ orderId: o.orderId, method: "pix" }), Pay.payOrder({ orderId: o.orderId, method: "pix" })]);
    expect(r.every((x) => x.status === "fulfilled")).toBe(true);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(1);
    expect(gw.creates - antes).toBe(1);
  });

  it("webhook e polling concorrendo aprovam o pedido uma vez só (estoque consumido uma vez)", async () => {
    gw.status = "pending";
    const o = await pedido("corrida-wh@exemplo.com", 2);
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    const externalId = (await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).externalId!;
    await db.payment.update({ where: { id: r.paymentId }, data: { updatedAt: new Date(Date.now() - 3_600_000) } });
    const onHand = (await getStock(pix)).onHand;
    gw.status = "approved";
    await Promise.all([
      Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": externalId, ts: "a" }),
      Pay.handleWebhook("mercadopago", {}, "{}", { "data.id": externalId, ts: "b" }),
      Pay.pollPendingPayments(0),
    ]);
    void onHand; // o polling também fecha pedidos pendentes de outros testes; medimos só este pedido
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    const res = (await db.stockReservation.findMany({ where: { orderId: o.orderId } })).map((x) => x.id);
    expect((await db.inventoryMovement.aggregate({ where: { type: "sale", referenceId: { in: res } }, _sum: { quantity: true } }))._sum.quantity).toBe(-200);
    expect(await db.inventoryMovement.count({ where: { type: "sale", referenceId: { in: res } } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "order.status.paid", entityId: o.orderId } })).toBe(1);
  });
});

describe("Etapa 21 — pagamento aprovado depois da reserva expirar", () => {
  it("re-reserva e baixa o estoque quando ainda há saldo (pedido pago nunca fica sem baixa)", async () => {
    gw.status = "pending";
    const o = await pedido("expirou@exemplo.com", 1);
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    await db.stockReservation.updateMany({ where: { orderId: o.orderId }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    await expireReservations(new Date());
    expect(await db.stockReservation.count({ where: { orderId: o.orderId, status: "released" } })).toBe(1);
    const onHand = (await getStock(pix)).onHand;
    await Pay.applyPaymentStatus(r.paymentId, "approved", { source: "webhook" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect((await getStock(pix)).onHand).toBe(onHand - 100);   // venda registrada
    expect((await getStock(pix)).onHand).toBeGreaterThanOrEqual(0);
    await Pay.applyPaymentStatus(r.paymentId, "approved", { source: "poll" }); // repetir não baixa de novo
    expect((await getStock(pix)).onHand).toBe(onHand - 100);
  });

  it("sem saldo para re-reservar: pedido fica pago (dinheiro recebido), sem estoque negativo, e gera alerta auditado", async () => {
    gw.status = "pending";
    const o = await pedido("semsaldo@exemplo.com", 1);
    const r = await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    await db.stockReservation.updateMany({ where: { orderId: o.orderId }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    await expireReservations(new Date());
    const s = await getStock(pix);
    if (s.available > 0) await recordMovement(admin, { productId: pix, type: "out", quantity: s.available, note: "vendido em outro canal" });
    await Pay.applyPaymentStatus(r.paymentId, "approved", { source: "webhook" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect((await getStock(pix)).onHand).toBeGreaterThanOrEqual(0);
    expect(await db.auditLog.count({ where: { action: "order.paid.stock_unavailable", entityId: o.orderId } })).toBe(1);
    await recordMovement(admin, { productId: pix, type: "in_", quantity: 1000 });
  });
});

/** ids com permissão conferida, como as rotas os obtêm do cookie (R-71: o tipo não aceita UUID cru) */
const owned = (orderId: string) => parseOwnedOrders(addOwnedOrder(undefined, orderId));

describe("Etapa 21 — acesso a pedido público (IDOR)", () => {
  it("só acessa a página do pedido quem o criou/comprovou (cookie) ou a conta dona; e-mail sozinho não basta (24B.2)", async () => {
    const o = await pedido("dono@exemplo.com");
    const dono = (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).customerId;
    expect(await canAccessOrder(o.orderId, { ownedOrderIds: owned(o.orderId) })).toBe(true);
    // R-87: pedido feito SEM entrar na conta — a sessão da dona do e-mail não prova quem comprou (só a permissão do pedido abre)
    expect(await canAccessOrder(o.orderId, { customerId: dono })).toBe(false);
    const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
    const comConta = await placeOrder(t, dono, { ...DADOS, email: "dono@exemplo.com" });
    expect(await canAccessOrder(comConta.orderId, { customerId: dono })).toBe(true);           // feito com a conta: a conta dona abre
    expect(await canAccessOrder(o.orderId, { customerId: crypto.randomUUID() })).toBe(false);  // outra conta
    // 24B.2: saber o e-mail da compra deixou de abrir o pedido (antes `?email=` mostrava nome/endereço/pagamento)
    expect(await canAccessOrder(o.orderId, { email: "dono@exemplo.com" } as never)).toBe(false);
    expect(await canAccessOrder(o.orderId, {})).toBe(false);                               // só o UUID não basta
    expect(await canAccessOrder(o.orderId, { ownedOrderIds: owned(crypto.randomUUID()) })).toBe(false);   // permissão de outro pedido
  });

  it("pagar um pedido alheio exige o mesmo acesso", async () => {
    gw.status = "pending";
    const o = await pedido("alheio@exemplo.com");
    await expect(Pay.payOrderAs({ ownedOrderIds: [] }, { orderId: o.orderId, method: "pix" })).rejects.toThrow(/não encontrado|acesso/i);
    expect(await db.payment.count({ where: { orderId: o.orderId } })).toBe(0);
    const ok = await Pay.payOrderAs({ ownedOrderIds: owned(o.orderId) }, { orderId: o.orderId, method: "pix" });
    expect(ok.paymentId).toBeTruthy();
  });
});

describe("Etapa 21 — RBAC sistemático (usuário autenticado sem permissão)", () => {
  it("todas as leituras e mutações administrativas recusam quem não tem permissão", async () => {
    const o = await pedido("rbac@exemplo.com");
    const chamadas: [string, () => Promise<unknown>][] = [
      ["products.list", async () => (await import("@/modules/products/products.service")).listProducts(nobody, {})],
      ["products.create", async () => (await import("@/modules/products/products.service")).createProduct(nobody, { sku: "X-1", name: "Teste" })],
      ["categories.list", async () => (await import("@/modules/categories/categories.service")).listCategories(nobody)],
      ["brands.list", async () => (await import("@/modules/brands/brands.service")).listBrands(nobody)],
      ["prices.list", async () => (await import("@/modules/pricing/pricing.service")).listChannelPrices(nobody)],
      ["prices.set", async () => (await import("@/modules/pricing/pricing.service")).setChannelPrice(nobody, { channelCode: "site", offerId: off100, regularPriceCents: 1 })],
      ["margin", async () => (await import("@/modules/pricing/pricing.service")).estimateMargin(nobody, { offerId: off100 })],
      ["costs.list", async () => (await import("@/modules/costs/costs.service")).listCosts(nobody, pix)],
      ["costs.set", async () => (await import("@/modules/costs/costs.service")).setProductCost(nobody, { productId: pix, unitCostCents: 1 })],
      ["promotions.list", async () => (await import("@/modules/promotions/promotions.service")).listPromotions(nobody)],
      ["coupons.list", async () => (await import("@/modules/coupons/coupons-admin.service")).listCouponsForPanel(nobody)],
      ["stock.overview", async () => (await import("@/modules/inventory/inventory.service")).listStockOverview(nobody)],
      ["stock.move", async () => (await import("@/modules/inventory/inventory.service")).recordMovement(nobody, { productId: pix, type: "in_", quantity: 1 })],
      ["settings.update", async () => updateSetting(nobody, "finance.tax_rate", 99)],
      ["orders.list", async () => Orders.listOrders(nobody, {})],
      ["orders.get", async () => Orders.getOrder(nobody, o.orderId)],
      ["orders.status", async () => Orders.changeOrderStatus(nobody, o.orderId, "preparing")],
      ["orders.cancel", async () => Orders.cancelOrder(nobody, o.orderId, "x")],
      ["orders.note", async () => Orders.setInternalNote(nobody, o.orderId, "x")],
      ["quotes.list", async () => (await import("@/modules/quotes/quotes.service")).listQuotes(nobody, {})],
      ["finance.kpis", async () => Fin.getKpis(nobody, {})],
      ["finance.dashboard", async () => Fin.getDashboard(nobody)],
      ["imports.list", async () => (await import("@/modules/imports/imports.service")).listImports(nobody)],
      ["imports.preview", async () => (await import("@/modules/imports/imports.service")).previewMercadoLivreSales(nobody, "x.csv", [])],
      ["integrations.status", async () => (await import("@/modules/marketplace/marketplace.service")).getIntegrationStatus(nobody)],
      ["integrations.sync", async () => (await import("@/modules/marketplace/marketplace.service")).syncListings(nobody)],
    ];
    const vazaram: string[] = [];
    for (const [nome, fn] of chamadas) {
      try { await fn(); vazaram.push(nome); } catch (e) { if (!(e instanceof ForbiddenError)) vazaram.push(`${nome} (${(e as Error).name})`); }
    }
    expect(vazaram).toEqual([]);
    // nada foi alterado por essas tentativas
    expect((await db.setting.findUniqueOrThrow({ where: { key: "finance.tax_rate" } })).value).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("awaiting_payment");
  });
});

describe("Etapa 21 — imutabilidade de pedido finalizado", () => {
  it("pedido entregue não volta de estado, não é expedido de novo nem cancelado", async () => {
    gw.status = "approved";
    const o = await pedido("final@exemplo.com");
    await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    await Orders.changeOrderStatus(admin, o.orderId, "preparing");
    await Orders.registerShipment(admin, o.orderId, { provider: "correios", serviceName: "PAC", trackingCode: "ZZ1BR", markShipped: true });
    await Orders.changeOrderStatus(admin, o.orderId, "delivered");
    await expect(Orders.changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(/Não é possível/);
    await expect(Orders.changeOrderStatus(admin, o.orderId, "shipped")).rejects.toThrow(/Não é possível/);
    await expect(Orders.registerShipment(admin, o.orderId, { provider: "correios", serviceName: "SEDEX" })).rejects.toThrow(/pagos/);
    await expect(Orders.cancelOrder(admin, o.orderId, "x")).rejects.toThrow();
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("delivered");
  });
});

describe("Etapa 21 — varredura de vazamento nas respostas públicas", () => {
  it("confirmação do pedido, estado do pagamento e consulta do cliente não trazem campo interno", async () => {
    gw.status = "pending";
    const o = await pedido("vazamento@exemplo.com");
    await Pay.payOrder({ orderId: o.orderId, method: "pix" });
    await Orders.setInternalNote(admin, o.orderId, "NOTA-SECRETA-INTERNA");
    const numero = String((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).number);
    const publico = JSON.stringify([
      await getOrderConfirmation(o.orderId),
      await Pay.getPublicPaymentState(o.orderId),
      await Orders.findCustomerOrder({ orderNumber: numero, email: "vazamento@exemplo.com" }),
      await Orders.getTracking(numero, "vazamento@exemplo.com"),
    ]);
    for (const k of ["unitCostSnapshot", "gatewayFee", "netCents", "marketplaceFee", "notesInternal", "NOTA-SECRETA-INTERNA", "idempotencyKey", "externalId", "customerId", "channelId", "costCents\":2", "stockOnHand"]) {
      expect(publico).not.toContain(k);
    }
  });
});

describe("Etapa 21 — identidade da fórmula financeira em cada agregado", () => {
  it("em toda linha da série: lucro = receita − custo − taxas − frete − imposto e margem = lucro/receita", async () => {
    const serie = await Fin.getSeries(admin, { from: new Date(Date.now() - 86_400_000 * 5), to: new Date(Date.now() + 86_400_000) });
    expect(serie.length).toBeGreaterThan(0);
    for (const s of serie) {
      if (s.costCents === null) { expect(s.profitCents).toBeNull(); expect(s.marginRatio).toBeNull(); continue; }
      expect(s.profitCents).toBe(Math.round(s.revenueCents - s.costCents - s.feeCents - s.shippingCents - s.taxCents));
      if (s.revenueCents > 0) expect(s.marginRatio).toBeCloseTo(s.profitCents! / s.revenueCents, 10);
    }
  });
});

describe("Etapa 21 — regressão: formulário do checkout", () => {
  it("a opção de frete escolhida chega ao serviço e campos monetários do formulário são ignorados", () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ name: "A B C", email: "a@b.com", phone: "11999990000", zip: "01001-000", street: "R", number: "1", district: "Centro", city: "SP", state: "SP",
      shippingOptionId: "internal_table:table", idempotencyKey: "00000000-0000-4000-8000-000000000123", shippingCents: "1", totalCents: "1", unitPriceCents: "1" })) fd.set(k, v);
    const input = checkoutInputFromForm(fd);
    expect(input.shippingOptionId).toBe("internal_table:table");
    expect(input.idempotencyKey).toBe("00000000-0000-4000-8000-000000000123");
    for (const k of ["shippingCents", "totalCents", "unitPriceCents", "subtotalCents", "discountCents"]) expect(input).not.toHaveProperty(k);
  });
});
