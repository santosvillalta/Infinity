/**
 * R-146 (limite por cliente sem conta), R-147 (`maxUses` sem trava), R-148 (cupom de frete grátis) e R-107 (frete de ida no
 * teto da devolução por arrependimento). Desenho: docs/04-pagamentos/R-146_R-148_CUPOM_E_FRETE.md. Pelos SERVIÇOS reais
 * (carrinho → revisão → pedido; pós-venda → devolução → teto), banco `_test`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { upsertCoupon } from "@/modules/coupons/coupons.service";
import { getCheckoutReview, placeOrder } from "@/modules/checkout/checkout.service";
import { changeAfterSalesStatus, createAfterSalesRequest, getAfterSales, listAfterSales, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { authorizeReturn, receiveReturn } from "@/modules/returns/returns.service";
import { returnRefundCeiling } from "@/modules/payments/refunds.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { updateSetting } from "@/modules/settings/settings.service";

const ZIP = "04567-000";
const SHIP = "internal_table:table";            // tabela de teste: R$ 25,00
const dados = (email: string) => ({ name: "Cliente Teste", email, phone: "11999990000", shippingOptionId: SHIP,
  address: { zip: ZIP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
const off = async () => (await db.productOffer.findFirstOrThrow({ where: { packQty: 100, product: { sku: "PIX-P39-OUT" } } })).id;

/** carrinho com 1 pacote; `couponCode` gravado direto quando `force` (simula carrinho de antes da correção) */
async function cartWith(code: string | null, opts: { customerId?: string | null; force?: boolean } = {}) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, await off(), 1);
  if (code && opts.force) await db.cart.update({ where: { sessionToken: t }, data: { couponCode: code } });
  else if (code) await Cart.applyCoupon(t, code, opts.customerId ?? null);
  return t;
}
const linesOf = (ls: { offerId: string; quantity: number; unitPriceCents: number | null }[]) => ls.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 }));
const redemptions = async (code: string) => db.couponRedemption.count({ where: { coupon: { code } } });

let A = ""; let B = "";
beforeAll(async () => { await truncateAll(); await setupStore(); A = await customer("conta-a@exemplo.com"); B = await customer("conta-b@exemplo.com"); }, 120_000);
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-146 — cupom com limite por cliente só para quem está na conta", () => {
  beforeAll(async () => { await upsertCoupon(admin, { code: "PRIMEIRA", type: "percent", value: 10, maxUsesPerCustomer: 1, isActive: true }); });

  it("visitante: aplicar é recusado com a MESMA frase para qualquer pessoa (não depende do e-mail)", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, await off(), 1);
    const err = await Cart.applyCoupon(t, "primeira").then(() => null, (e: Error) => e.message);
    expect(err).toMatch(/entre na sua conta/i);
    expect((await db.cart.findUniqueOrThrow({ where: { sessionToken: t } })).couponCode).toBeNull();
  });

  it("visitante com o cupom já no carrinho: N pedidos com o mesmo e-mail → nenhum com desconto, nenhum uso gravado", async () => {
    for (let i = 0; i < 3; i++) {
      const r = await placeOrder(await cartWith("PRIMEIRA", { force: true }), null, dados("visitante@exemplo.com"));
      const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
      expect(o.discountCents).toBe(0); expect(o.couponCode).toBeNull();
    }
    expect(await redemptions("PRIMEIRA")).toBe(0);
  });

  it("sessão ANTIGA guardada no carrinho (cart.customerId = A) e compra sem sessão → tratado como visitante", async () => {
    for (let i = 0; i < 2; i++) {
      const t = await cartWith("PRIMEIRA", { force: true });
      await db.cart.update({ where: { sessionToken: t }, data: { customerId: A } });
      const r = await placeOrder(t, null, dados("outra-pessoa@exemplo.com"));
      expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).discountCents).toBe(0);
    }
    expect(await redemptions("PRIMEIRA")).toBe(0);
  });

  it("conta B: 1º pedido com desconto; o 2º não (aplicar recusa e o pedido sai sem desconto)", async () => {
    const r1 = await placeOrder(await cartWith("PRIMEIRA", { customerId: B }), B, dados("conta-b@exemplo.com"));
    expect((await db.order.findUniqueOrThrow({ where: { id: r1.orderId } })).discountCents).toBe(498);
    await expect(cartWith("PRIMEIRA", { customerId: B })).rejects.toThrow(/já usou/);
    const r2 = await placeOrder(await cartWith("PRIMEIRA", { force: true }), B, dados("conta-b@exemplo.com"));
    expect((await db.order.findUniqueOrThrow({ where: { id: r2.orderId } })).discountCents).toBe(0);
    expect(await redemptions("PRIMEIRA")).toBe(1);
  });
});

/**
 * Corrida DETERMINÍSTICA: o "outro checkout" segura o cupom (FOR UPDATE, como o pedido corrigido faz) e grava o último uso
 * só depois que este pedido comprovadamente parou esperando a trava; sem a trava, este pedido não espera e conta zero.
 */
async function raceOnCoupon(code: string, otherOrderId: string, customerId: string, contender: () => Promise<{ orderId: string }>) {
  let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
  let signalLocked!: () => void; const locked = new Promise<void>((r) => { signalLocked = r; });
  const holder = db.$transaction(async (tx) => {
    const [c] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM coupons WHERE code = ${code} FOR UPDATE`;
    signalLocked(); await gate;
    await tx.couponRedemption.create({ data: { couponId: c.id, orderId: otherOrderId, customerId } });
  }, { timeout: 30_000, maxWait: 10_000 });
  await locked;
  let settled = false;
  const c = contender().finally(() => { settled = true; });
  for (let i = 0; i < 100 && !settled; i++) {
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype IN ('transactionid','tuple')`;
    if (n > 0) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  const blockedBeforeRelease = !settled;
  release(); await holder;
  return { result: await c, blockedBeforeRelease };
}

describe("R-147 — `maxUses` com trava na transação do pedido", () => {
  it("último uso disputado: o 2º checkout ESPERA, vê o uso do 1º e sai sem desconto; usos = teto", async () => {
    await upsertCoupon(admin, { code: "ULTIMO", type: "fixed", value: 1000, maxUses: 1, isActive: true });
    const other = await orderFor(A, "conta-a@exemplo.com", "awaiting_payment");
    const t = await cartWith("ULTIMO", { customerId: B });
    const { result, blockedBeforeRelease } = await raceOnCoupon("ULTIMO", other.orderId, A, () => placeOrder(t, B, dados("conta-b@exemplo.com")));
    expect(blockedBeforeRelease).toBe(true);
    expect((await db.order.findUniqueOrThrow({ where: { id: result.orderId } })).discountCents).toBe(0);
    expect(await redemptions("ULTIMO")).toBe(1);
  });

  it("guarda: a mesma conta em duas abas ao mesmo tempo, cupom 1 por cliente → um uso só", async () => {
    await upsertCoupon(admin, { code: "DUASABAS", type: "fixed", value: 700, maxUsesPerCustomer: 1, isActive: true });
    const carts = await Promise.all([1, 2].map(() => cartWith("DUASABAS", { customerId: A })));
    await Promise.all(carts.map((t) => placeOrder(t, A, dados("conta-a@exemplo.com"))));
    expect(await redemptions("DUASABAS")).toBe(1);
  });

  it("guarda: três visitantes ao mesmo tempo no último uso (cupom só com teto geral) → um uso só", async () => {
    await upsertCoupon(admin, { code: "TRES", type: "fixed", value: 500, maxUses: 1, isActive: true });
    const carts = await Promise.all([1, 2, 3].map(() => cartWith("TRES")));
    const rs = await Promise.all(carts.map((t, i) => placeOrder(t, null, dados(`corrida${i}@exemplo.com`))));
    const discounted = (await db.order.findMany({ where: { id: { in: rs.map((r) => r.orderId) } }, select: { discountCents: true } })).filter((o) => o.discountCents > 0);
    expect(discounted).toHaveLength(1);
    expect(await redemptions("TRES")).toBe(1);
  });
});

describe("R-148 — cupom de frete grátis zera o frete na revisão e no pedido", () => {
  beforeAll(async () => { await upsertCoupon(admin, { code: "FRETEZERO", type: "free_shipping", value: 0, isActive: true }); });

  it("revisão e pedido com frete 0; o total é só dos itens; o pedido guarda o valor cotado para a equipe", async () => {
    const t = await cartWith("FRETEZERO");
    const review = await getCheckoutReview(t, null, ZIP, SHIP);
    expect(review.shipping).toMatchObject({ priceCents: 0, priceStatus: "free" });
    expect(review.totalCents).toBe(4975);
    const expected = { lines: linesOf(review.lines), shippingCents: 0, totalCents: 4975 };
    const r = await placeOrder(t, null, { ...dados("frete@exemplo.com"), expected });
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    expect(o).toMatchObject({ shippingCents: 0, totalCents: 4975, discountCents: 0, couponCode: "FRETEZERO" });
    expect(o.shippingSelected).toMatchObject({ priceStatus: "free", freeByCoupon: true, quotedCents: 2500 });
    expect(await redemptions("FRETEZERO")).toBe(1);
  });

  it("frete a combinar (sem cotação) → continua a combinar e o uso do cupom NÃO é gasto (autorrevisão, B-1)", async () => {
    await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
    try {
      const t = await cartWith("FRETEZERO");
      const usos = await redemptions("FRETEZERO");
      const r = await placeOrder(t, null, { ...dados("acombinar@exemplo.com"), shippingOptionId: "provisional:to_be_arranged", address: { ...dados("x").address, zip: "69900-000" } });
      const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
      expect(o).toMatchObject({ shippingCents: 0, couponCode: null });
      expect(o.shippingSelected).toMatchObject({ priceStatus: "not_quoted" });
      expect(o.shippingSelected).not.toHaveProperty("freeByCoupon");
      expect(await redemptions("FRETEZERO")).toBe(usos);
    } finally { await updateSetting(admin, "checkout.allow_unquoted_shipping", false); }
  });

  it("cupom perde a validade entre a revisão e o pedido → recusa (valores mudaram), nada gravado", async () => {
    await upsertCoupon(admin, { code: "FRETEUMA", type: "free_shipping", value: 0, maxUses: 1, isActive: true });
    const t = await cartWith("FRETEUMA");
    const review = await getCheckoutReview(t, null, ZIP, SHIP);
    expect(review.totalCents).toBe(4975);
    await placeOrder(await cartWith("FRETEUMA"), null, dados("antes@exemplo.com"));      // alguém usa o último
    const before = await db.order.count();
    const expected = { lines: linesOf(review.lines), shippingCents: 0, totalCents: 4975 };
    await expect(placeOrder(t, null, { ...dados("depois@exemplo.com"), expected })).rejects.toThrow();
    expect(await db.order.count()).toBe(before);
  });
});

describe("R-107 — devolução por arrependimento: o frete de ida entra no teto", () => {
  beforeEach(() => resetAfterSalesLimiterForTests(A));
  /**
   * pedido entregue com `qty` pacotes; devolução recebida de `got`; `reason`; o rastreio e (salvo `orderDeliveredAt`) a confirmação
   * da equipe marcam a entrega há `deliveredDaysAgo` dias
   */
  async function receivedReturn(qty: number, got: number, reason: string, deliveredDaysAgo = 1, opts: { orderDeliveredAt?: Date | null } = {}) {
    const o = await orderFor(A, "conta-a@exemplo.com", "delivered", qty);
    const at = new Date(Date.now() - deliveredDaysAgo * 86_400_000);
    await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { deliveredAt: at } });
    await db.order.update({ where: { id: o.orderId }, data: { deliveredAt: opts.orderDeliveredAt === undefined ? at : opts.orderDeliveredAt } });
    const req = await createAfterSalesRequest(A, { orderNumber: o.orderNumber, type: "return", reason });
    await changeAfterSalesStatus(admin, { id: req.id, to: "approved", version: 1 });
    const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } });
    const rc = await authorizeReturn(admin, { requestId: req.id, items: [{ orderItemId: item.id, quantity: qty }] });
    const ri = await db.returnItem.findFirstOrThrow({ where: { returnCaseId: rc.id } });
    await receiveReturn(admin, { returnCaseId: rc.id, version: 1, items: [{ returnItemId: ri.id, quantityReceived: got }] });
    return { rc: rc.id, order: await db.order.findUniqueOrThrow({ where: { id: o.orderId } }) };
  }

  it("desistência em 7 dias, todos os itens voltam → itens + frete todo (≤ pago)", async () => {
    const { rc, order } = await receivedReturn(4, 4, "changed_mind");
    expect(order.shippingCents).toBe(2500);
    expect((await returnRefundCeiling(rc)).cents).toBe(19900 + 2500);
  });
  it("desistência com parte dos itens → parte dos itens + parte proporcional do frete", async () => {
    const { rc } = await receivedReturn(4, 3, "changed_mind");
    expect((await returnRefundCeiling(rc)).cents).toBe(14925 + 1875);
  });
  it("troca, ou devolução fora dos 7 dias → só os itens (como antes)", async () => {
    expect((await returnRefundCeiling((await receivedReturn(4, 4, "exchange")).rc)).cents).toBe(19900);
    expect((await returnRefundCeiling((await receivedReturn(4, 4, "changed_mind", 30)).rc)).cents).toBe(19900);
  });
  it("selo de arrependimento do painel: a MESMA regra (1ª entrega conhecida) — rastreio de 30 dias atrás sem confirmação → sem selo", async () => {
    const o = await orderFor(A, "conta-a@exemplo.com", "delivered", 1);
    await db.shipment.updateMany({ where: { orderId: o.orderId }, data: { deliveredAt: new Date(Date.now() - 30 * 86_400_000) } });
    await db.order.update({ where: { id: o.orderId }, data: { deliveredAt: null } });
    const req = await createAfterSalesRequest(A, { orderNumber: o.orderNumber, type: "return", reason: "changed_mind" });
    expect((await getAfterSales(admin, req.id)).withdrawal).toBe(false);
    expect((await listAfterSales(admin, {})).items.find((i) => i.id === req.id)?.withdrawal).toBe(false);
    // e dentro do prazo pelo rastreio, ainda sem confirmação → com selo
    const o2 = await orderFor(A, "conta-a@exemplo.com", "delivered", 1);
    await db.shipment.updateMany({ where: { orderId: o2.orderId }, data: { deliveredAt: new Date(Date.now() - 86_400_000) } });
    await db.order.update({ where: { id: o2.orderId }, data: { deliveredAt: null } });
    const req2 = await createAfterSalesRequest(A, { orderNumber: o2.orderNumber, type: "return", reason: "changed_mind" });
    expect((await getAfterSales(admin, req2.id)).withdrawal).toBe(true);
  });
  it("autorrevisão M-2: o prazo conta da 1ª entrega conhecida — rastreio de 30 dias atrás sem confirmação, ou confirmada depois → só itens", async () => {
    const semConfirmacao = await receivedReturn(4, 4, "changed_mind", 30, { orderDeliveredAt: null });
    expect((await returnRefundCeiling(semConfirmacao.rc)).cents).toBe(19900);
    const confirmadaTarde = await receivedReturn(4, 4, "changed_mind", 30, { orderDeliveredAt: new Date(Date.now() - 86_400_000) });
    expect((await returnRefundCeiling(confirmadaTarde.rc)).cents).toBe(19900);
  });
});
