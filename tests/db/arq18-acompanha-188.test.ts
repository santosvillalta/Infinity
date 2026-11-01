/**
 * Acompanhamento da revisão do #188 (coordenacao/r188-revisao.md) — docs/04-pagamentos/ARQ18_ACOMPANHA_188.md. Banco `_test` próprio.
 * M-1: a 2ª barreira do banco (`trg_movement_no_negative`) só aceita o físico negativo na baixa de uma reserva ATIVA e na quantidade EXATA.
 * B-3: saída manual que deixaria o físico negativo responde com mensagem para o dono (nunca o erro cru do banco, nunca "Só há -2").
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, customer, estoque, setupStore, testGateway } from "./helpers/stage25";
import * as Pay from "@/modules/payments/payments.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { adjustStock, expireReservations, getStock, recordMovement } from "@/modules/inventory/inventory.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";

const addr = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const p2 = { productId: "", offer1: "" };

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async () => ({ id: null }) });
  const p = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-IN" } }); p2.productId = p.id;
  await db.product.update({ where: { id: p.id }, data: { status: "active", needsReview: false, allowBackorder: true, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
  const off = await db.productOffer.upsert({ where: { productId_packQty: { productId: p.id, packQty: 1 } }, update: { isActive: true, needsReview: false, minQty: 1, qtyStep: 1 }, create: { productId: p.id, packQty: 1, label: "Unidade", minQty: 1, qtyStep: 1 } });
  p2.offer1 = off.id;
  await setChannelPrice(admin, { channelCode: "site", offerId: off.id, regularPriceCents: 3_000 });
}, 180_000);
beforeEach(() => { Pay.setGatewayForTests(testGateway); clearShippingCache(); });
afterAll(async () => { Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

/** Pedido sob encomenda (físico zero) → reserva ativa de `qty`. */
async function backorderReservation(qty: number) {
  const email = `acomp.${randomUUID().slice(0, 6)}@exemplo.com`; const id = await customer(email);
  const t = Cart.newCartToken(); await Cart.addItem(t, null, p2.offer1, qty);
  const o = await placeOrder(t, id, { name: "Cliente Teste", email, phone: "11999990000", address: addr, shippingOptionId: "internal_table:table" });
  return db.stockReservation.findFirstOrThrow({ where: { orderId: o.orderId, productId: p2.productId } });
}
/** Grava uma "venda" crua apontando para a reserva, DENTRO de uma transação desfeita no fim: só pergunta ao gatilho se aceita. */
async function triggerAccepts(reservationId: string, quantity: number) {
  const ROLLBACK = new Error("rollback do teste");
  const r = await db.$transaction(async (tx) => {
    await tx.inventoryMovement.create({ data: { productId: p2.productId, type: "sale", quantity, referenceType: "stock_reservation", referenceId: reservationId, note: "teste do gatilho" } });
    throw ROLLBACK;
  }).then(() => "aceito", (e: Error) => (e === ROLLBACK ? "aceito" : `recusado: ${String(e.message).match(/ficaria negativo/) ? "ficaria negativo" : e.message.slice(0, 80)}`));
  return r;
}

describe("M-1 — o gatilho do físico negativo confere a reserva (ativa) e a quantidade (exata)", () => {
  it("reserva ATIVA, quantidade exata → aceito (o caminho do pagamento continua)", async () => {
    const { onHand } = await getStock(p2.productId);
    if (onHand > 0) await recordMovement(admin, { productId: p2.productId, type: "out", quantity: onHand, note: "físico zero" });
    const r = await backorderReservation(2);
    expect(await triggerAccepts(r.id, -2)).toBe("aceito");
  });
  it("quantidade DIFERENTE da reserva (−999 numa reserva de 2) → recusado", async () => {
    const r = await backorderReservation(2);
    const out = await triggerAccepts(r.id, -999);
    console.log("M-1 quantidade diferente:", out);
    expect(out).toBe("recusado: ficaria negativo");
  });
  it("reserva LIBERADA (ou consumida) → recusado", async () => {
    const r = await backorderReservation(1);
    await db.stockReservation.update({ where: { id: r.id }, data: { status: "released" } });
    const out = await triggerAccepts(r.id, -1);
    console.log("M-1 reserva liberada:", out);
    expect(out).toBe("recusado: ficaria negativo");
  });
});

describe("B-5(a) — abrir o Checkout Pro com a reserva de ENCOMENDA vencida", () => {
  it("a reserva é realocada com a marca de encomenda (sem físico) e a sessão abre com o prazo inteiro", async () => {
    CS.setCheckoutProForTests({ gateway: new FakeCheckoutPro(), env: { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation", MP_EXPECTED_ACCOUNT_ID: "123456" },
      observed: { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } }, contracts: null });
    try {
      const r = await backorderReservation(2);
      await db.stockReservation.update({ where: { id: r.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
      expect(await expireReservations(new Date())).toBeGreaterThanOrEqual(1);
      const s = await CS.openCheckoutSession(r.orderId!);
      expect(s.state).toBe("open");
      const active = await db.$queryRaw<{ quantity: number; allow_backorder: boolean; expires_at: Date }[]>`
        SELECT quantity, allow_backorder, expires_at FROM stock_reservations WHERE order_id = ${r.orderId}::uuid AND status = 'active'`;
      expect(active).toHaveLength(1);
      expect(active[0]).toMatchObject({ quantity: 2, allow_backorder: true });
      expect(active[0].expires_at.getTime()).toBeGreaterThan(Date.now() + 25 * 60_000);
    } finally { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); }
  });
});

describe("B-3 — saída manual com o físico negativo (venda sob encomenda ainda sem entrada): mensagem para o dono", () => {
  it("formulário de movimento e 'saída' do estoque respondem com ValidationError clara, sem número negativo solto", async () => {
    // físico −2: duas unidades sob encomenda vendidas (o caminho do pagamento), mercadoria ainda não chegou
    const r = await backorderReservation(2);
    await db.inventoryMovement.create({ data: { productId: p2.productId, type: "sale", quantity: -2, referenceType: "stock_reservation", referenceId: r.id, note: "venda sob encomenda" } });
    await db.stockReservation.update({ where: { id: r.id }, data: { status: "consumed" } });
    expect((await getStock(p2.productId)).onHand).toBe(-2);
    const viaForm = await recordMovement(estoque, { productId: p2.productId, type: "out", quantity: 1, note: "balcão" }).then(() => null, (e: Error & { code?: string }) => e);
    console.log("B-3 formulário:", viaForm?.name, (viaForm as { code?: string } | null)?.code, viaForm?.message);
    expect((viaForm as { code?: string } | null)?.code).toBe("validation");
    expect(viaForm?.message).toMatch(/negativo/);
    const viaSaida = await adjustStock(estoque, { productId: p2.productId, kind: "saida", quantity: 1, reason: "balcão" }).then(() => null, (e: Error) => e);
    console.log("B-3 saída:", viaSaida?.message);
    expect(viaSaida?.message).not.toMatch(/Só há -/);
    expect(viaSaida?.message).toMatch(/entrada/);
  });
});
