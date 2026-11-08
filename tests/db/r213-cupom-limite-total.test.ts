/**
 * R-213 (Revisão Geral 2, MÉDIA): o limite TOTAL de usos de um cupom (`maxUses`) era esgotável por pedidos que ninguém paga — um
 * robô sem conta criava N pedidos e o cupom acabava para os clientes de verdade, para sempre. Desenho: docs/03-funcionalidades/CUPONS_PAINEL.md §3.
 * Regra: o uso ocupa a vaga se o pedido foi pago ou ainda segura estoque (reserva `active`); cancelado, estornado ou não pago com a
 * reserva liberada devolve a vaga. Pelos SERVIÇOS reais (carrinho → pedido → job de reservas), banco `_test`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { validateCoupon } from "@/modules/coupons/coupons.service";
import { upsertCoupon } from "./helpers/coupons";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { expireReservations } from "@/modules/inventory/inventory.service";
import { checkoutConfig } from "@config/checkout";

const dados = (email: string) => ({ name: "Visitante Teste", email, phone: "11999990000", shippingOptionId: "internal_table:table",
  address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
const off = async () => (await db.productOffer.findFirstOrThrow({ where: { packQty: 100, product: { sku: "PIX-P39-OUT" } } })).id;
async function guestOrderWith(code: string, email: string) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, await off(), 1); await Cart.applyCoupon(t, code, null);
  const r = await placeOrder(t, null, dados(email));
  expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).couponCode).toBe(code);
  return r.orderId;
}
const ok = async (code: string) => (await validateCoupon(code, 50_000, null)).valid;
/** a reserva do pedido venceu (o tempo passou) e o job rodou */
async function expireOrder(orderId: string) {
  await db.stockReservation.updateMany({ where: { orderId }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  await db.order.update({ where: { id: orderId }, data: { createdAt: new Date(Date.now() - (checkoutConfig.reservationTtlMinutes + 5) * 60_000) } });
  await expireReservations(new Date());
}

let A = "";
beforeAll(async () => { await truncateAll(); await setupStore(); A = await customer("conta-a@exemplo.com"); }, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-213 — limite total de usos", () => {
  it("2 pedidos sem pagar seguram as 2 vagas enquanto a reserva vale; vencida e liberada, a vaga volta", async () => {
    await upsertCoupon(admin, { code: "DOIS", type: "percent", value: 10, maxUses: 2, isActive: true });
    const o1 = await guestOrderWith("DOIS", "robo1@exemplo.com");
    await guestOrderWith("DOIS", "robo2@exemplo.com");
    expect(await ok("DOIS")).toBe(false);                    // lado seguro: enquanto seguram estoque, contam
    const { getCouponForPanel: g } = await import("@/modules/coupons/coupons-admin.service");
    const idDois = (await db.coupon.findUniqueOrThrow({ where: { code: "DOIS" } })).id;
    expect((await g(admin, idDois)).usage.heldUses).toBe(2);
    await expireOrder(o1);
    expect(await ok("DOIS")).toBe(true);                     // ANTES da correção: false para sempre
    expect((await g(admin, idDois)).usage.heldUses).toBe(1);   // a tela usa a mesma régua (B-5)
  });

  it("reserva vencida mas ainda ATIVA (job não rodou, ou cobrança desconhecida segurando — R-37) continua contando", async () => {
    await upsertCoupon(admin, { code: "UMHOLD", type: "percent", value: 10, maxUses: 1, isActive: true });
    const o = await guestOrderWith("UMHOLD", "robo3@exemplo.com");
    await db.stockReservation.updateMany({ where: { orderId: o }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    await db.order.update({ where: { id: o }, data: { createdAt: new Date(Date.now() - 24 * 3600_000) } });
    expect(await ok("UMHOLD")).toBe(false);
  });

  it("pedido cancelado devolve a vaga", async () => {
    await upsertCoupon(admin, { code: "CANC", type: "percent", value: 10, maxUses: 1, isActive: true });
    const o = await guestOrderWith("CANC", "robo4@exemplo.com");
    expect(await ok("CANC")).toBe(false);
    await db.stockReservation.updateMany({ where: { orderId: o }, data: { status: "released" } });
    await db.order.update({ where: { id: o }, data: { status: "cancelled", cancelledAt: new Date() } });
    expect(await ok("CANC")).toBe(true);
  });

  it("pedido PAGO conta para sempre (mesmo sem reserva ativa e antigo)", async () => {
    await upsertCoupon(admin, { code: "PAGO1", type: "percent", value: 10, maxUses: 1, isActive: true });
    const t = Cart.newCartToken(); await Cart.addItem(t, null, await off(), 1); await Cart.applyCoupon(t, "PAGO1", A);
    const { orderId } = await placeOrder(t, A, dados("conta-a@exemplo.com"));
    const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: (await db.order.findUniqueOrThrow({ where: { id: orderId } })).totalCents, externalId: `ext-${orderId}` } });
    const { applyPaymentStatus } = await import("@/modules/payments/payments.service");
    await applyPaymentStatus(p.id, "approved", { source: "manual" });
    await db.order.update({ where: { id: orderId }, data: { createdAt: new Date(Date.now() - 30 * 24 * 3600_000) } });
    expect(await ok("PAGO1")).toBe(false);
  });

  it("exceção aceita: o pedido que perdeu a vaga e é pago depois VOLTA a contar — a tela mostra 'passou do limite'", async () => {
    await upsertCoupon(admin, { code: "TARDIO", type: "percent", value: 10, maxUses: 1, isActive: true });
    const o1 = await guestOrderWith("TARDIO", "tardio1@exemplo.com");
    await expireOrder(o1);                                                // vaga devolvida
    const o2 = await guestOrderWith("TARDIO", "tardio2@exemplo.com");     // outro cliente usa a vaga
    const { applyPaymentStatus } = await import("@/modules/payments/payments.service");
    for (const id of [o2, o1]) {                                          // o 1º paga DEPOIS (realoca o estoque)
      const o = await db.order.findUniqueOrThrow({ where: { id } });
      const p = await db.payment.create({ data: { orderId: id, gateway: "teste", method: "pix", status: "pending", amountCents: o.totalCents, externalId: `ext-${id}` } });
      await applyPaymentStatus(p.id, "approved", { source: "manual" });
    }
    expect(await ok("TARDIO")).toBe(false);
    const { getCouponForPanel } = await import("@/modules/coupons/coupons-admin.service");
    const { overLimit } = await import("@/app/(admin)/admin/cupons/format");
    const c = await getCouponForPanel(admin, (await db.coupon.findUniqueOrThrow({ where: { code: "TARDIO" } })).id);
    expect(c.usage.paidOrders).toBe(2);
    expect(c.usage.heldUses).toBe(2);                                    // r221 (B-5): a contagem em lote da tela = a do checkout
    expect(overLimit(c)).toBe(1);
    expect(c.state).toBe("exhausted");
  });

  it("guarda: sem limite total, pedidos sem pagar não atrapalham ninguém (VOLTEI10)", async () => {
    await upsertCoupon(admin, { code: "SEMLIMITE", type: "percent", value: 10, isActive: true });
    for (let i = 0; i < 3; i++) await guestOrderWith("SEMLIMITE", `robo-s${i}@exemplo.com`);
    expect(await ok("SEMLIMITE")).toBe(true);
  });

  it("guarda: o pedido de outro cupom não conta (orderFor sem cupom)", async () => {
    await upsertCoupon(admin, { code: "SOLO", type: "percent", value: 10, maxUses: 1, isActive: true });
    await orderFor(A, "conta-a@exemplo.com", "awaiting_payment");
    expect(await ok("SOLO")).toBe(true);
  });
});
