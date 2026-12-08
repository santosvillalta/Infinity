/**
 * Arq 49 — cupom aplicado/removido NA TELA DE FINALIZAR (docs/03-funcionalidades/CUPOM_NO_CHECKOUT.md). Pelos SERVIÇOS reais que a tela
 * chama (carrinho → revisão → pedido → sessão do Checkout Pro com gateway SIMULADO), banco `_test`. O que se prova: o valor que chega ao
 * Mercado Pago é o da revisão que o cliente viu; aplicar/remover/pausar entre a revisão e o "Finalizar" nunca cobra diferente (o pedido
 * é recusado e nada é gravado: nem pedido, nem uso de cupom, nem reserva); a corrida aplicar × finalizar nunca dá pedido com total
 * diferente do revisado; e a revisão traz o aviso do cupom que deixou de valer (`couponProblem`, a MESMA frase do carrinho).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, setupStore } from "./helpers/stage25";
import { upsertCoupon } from "./helpers/coupons";
import { FakeCheckoutPro } from "./helpers/fake-checkout-pro";
import * as Cart from "@/modules/cart/cart.service";
import * as CS from "@/modules/payments/checkout-sessions.service";
import { getCheckoutReview, placeOrder, CheckoutChangedError, type CheckoutReview } from "@/modules/checkout/checkout.service";

const ZIP = "04567-000";
const SHIP = "internal_table:table";            // tabela de teste: R$ 25,00
const ON = { CHECKOUT_PRO_ENABLED: true, MP_EXPECTED_ENVIRONMENT: "homologation" as const, MP_EXPECTED_ACCOUNT_ID: "123456" };
const SIM_OBSERVED = { homologation: { liveMode: false, isTest: true }, production: { liveMode: true, isTest: false } };   // SIMULADO
const dados = (email: string) => ({ name: "Cliente Teste", email, phone: "11999990000", shippingOptionId: SHIP,
  address: { zip: ZIP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
const off = async () => (await db.productOffer.findFirstOrThrow({ where: { packQty: 100, product: { sku: "PIX-P39-OUT" } } })).id;
const newCart = async () => { const t = Cart.newCartToken(); await Cart.addItem(t, null, await off(), 1); return t; };
/** o que a tela devolve em `expected`, montado da revisão que ela mostrou */
const expectedOf = (r: CheckoutReview) => ({ totalCents: r.totalCents!, shippingCents: r.shipping?.priceCents ?? 0,
  lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })) });
const finalize = (t: string, r: CheckoutReview, email: string) => placeOrder(t, null, { ...dados(email), idempotencyKey: randomUUID(), expected: expectedOf(r) });
const counts = async (code: string) => ({ orders: await db.order.count(), usos: await db.couponRedemption.count({ where: { coupon: { code } } }), reservas: await db.stockReservation.count() });

let fake: FakeCheckoutPro;
beforeAll(async () => {
  await truncateAll(); await setupStore();
  await upsertCoupon(admin, { code: "CHECKOUT10", type: "percent", value: 10, isActive: true });
  await upsertCoupon(admin, { code: "MINIMO", type: "percent", value: 10, minSubtotalCents: 99_999_999, isActive: true });
}, 120_000);
beforeEach(async () => {
  fake = new FakeCheckoutPro();
  CS.setCheckoutProForTests({ gateway: fake, env: ON, observed: SIM_OBSERVED, contracts: null });
  await db.coupon.update({ where: { code: "CHECKOUT10" }, data: { isActive: true } });
});
afterAll(async () => { CS.setCheckoutProForTests({ gateway: null, env: null, observed: null, contracts: null }); await truncateAll(); await db.$disconnect(); });

describe("aplicar o cupom na tela de finalizar", () => {
  it("revisão sem cupom → aplica → o 'Finalizar' com o total velho é RECUSADO (nada gravado) → revisão nova com desconto → pedido e Mercado Pago com o total novo", async () => {
    const t = await newCart();
    const semCupom = await getCheckoutReview(t, null, ZIP, SHIP);
    expect(semCupom.discountCents).toBe(0);

    await Cart.applyCoupon(t, "checkout10");                                        // o que a caixa do checkout chama (só o código)
    const antes = await counts("CHECKOUT10");
    const erro = await finalize(t, semCupom, "a@exemplo.com").then(() => null, (e: unknown) => e);
    expect(erro).toBeInstanceOf(CheckoutChangedError);
    expect((erro as CheckoutChangedError).reason).toBe("price");
    expect(await counts("CHECKOUT10")).toEqual(antes);                              // nem pedido, nem uso, nem reserva

    const comCupom = await getCheckoutReview(t, null, ZIP, SHIP);                   // a tela pede a revisão de novo
    expect(comCupom.coupon?.code).toBe("CHECKOUT10");
    expect(comCupom.couponProblem).toBeNull();
    expect(comCupom.discountCents).toBe(Math.round(comCupom.subtotalCents * 0.1));
    expect(comCupom.totalCents).toBe(semCupom.totalCents! - comCupom.discountCents);

    const placed = await finalize(t, comCupom, "a@exemplo.com");
    const o = await db.order.findUniqueOrThrow({ where: { id: placed.orderId } });
    expect(o).toMatchObject({ totalCents: comCupom.totalCents, discountCents: comCupom.discountCents, couponCode: "CHECKOUT10" });
    await CS.openCheckoutSession(placed.orderId);
    expect(fake.prefs).toHaveLength(1);
    expect(fake.prefs[0].input.amountCents).toBe(comCupom.totalCents);              // o Mercado Pago recebe o total que o cliente revisou
  });

  it("cupom que não vale (mínimo não atingido) é recusado com a frase do carrinho e não muda nada", async () => {
    const t = await newCart();
    const r0 = await getCheckoutReview(t, null, ZIP, SHIP);
    const msg = await Cart.applyCoupon(t, "minimo").then(() => null, (e: Error) => e.message);
    expect(msg).toBe("Cupom válido a partir de R$ 999999.99");
    const r1 = await getCheckoutReview(t, null, ZIP, SHIP);
    expect(r1).toMatchObject({ discountCents: 0, coupon: null, couponProblem: null, totalCents: r0.totalCents });
  });
});

describe("remover ou perder o cupom entre a revisão e o 'Finalizar'", () => {
  it("remove na tela: o 'Finalizar' com o total com desconto é recusado; a revisão nova volta ao total cheio e o pedido sai sem cupom", async () => {
    const t = await newCart(); await Cart.applyCoupon(t, "CHECKOUT10");
    const comCupom = await getCheckoutReview(t, null, ZIP, SHIP);
    expect(comCupom.discountCents).toBeGreaterThan(0);
    await Cart.removeCoupon(t);
    const antes = await counts("CHECKOUT10");
    await expect(finalize(t, comCupom, "b@exemplo.com")).rejects.toBeInstanceOf(CheckoutChangedError);
    expect(await counts("CHECKOUT10")).toEqual(antes);
    const semCupom = await getCheckoutReview(t, null, ZIP, SHIP);
    expect(semCupom).toMatchObject({ discountCents: 0, coupon: null, couponProblem: null });
    const placed = await finalize(t, semCupom, "b@exemplo.com");
    expect(await db.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({ discountCents: 0, couponCode: null, totalCents: semCupom.totalCents });
  });

  it("o dono pausa o cupom depois da revisão: pedido recusado sem gastar o uso; a revisão nova traz o aviso (couponProblem) e o total cheio", async () => {
    const t = await newCart(); await Cart.applyCoupon(t, "CHECKOUT10");
    const comCupom = await getCheckoutReview(t, null, ZIP, SHIP);
    await db.coupon.update({ where: { code: "CHECKOUT10" }, data: { isActive: false } });
    const antes = await counts("CHECKOUT10");
    await expect(finalize(t, comCupom, "c@exemplo.com")).rejects.toBeInstanceOf(CheckoutChangedError);
    expect(await counts("CHECKOUT10")).toEqual(antes);
    const depois = await getCheckoutReview(t, null, ZIP, SHIP);
    expect(depois.coupon).toBeNull();
    expect(depois.discountCents).toBe(0);
    expect(depois.couponProblem).toBe("Cupom inválido ou indisponível.");          // a MESMA frase do carrinho (R-149)
    expect(depois.totalCents).toBe(comCupom.totalCents! + comCupom.discountCents);
  });
});

describe("corrida: aplicar o cupom × finalizar ao mesmo tempo", () => {
  it("em qualquer ordem, ou o pedido sai com EXATAMENTE o total revisado (sem desconto), ou é recusado sem gravar nada", async () => {
    for (let i = 0; i < 4; i++) {
      const t = await newCart();
      const semCupom = await getCheckoutReview(t, null, ZIP, SHIP);
      const antes = await counts("CHECKOUT10");
      const [pedido] = await Promise.allSettled([finalize(t, semCupom, `corrida${i}@exemplo.com`), Cart.applyCoupon(t, "CHECKOUT10")]);
      if (pedido.status === "fulfilled") {
        const o = await db.order.findUniqueOrThrow({ where: { id: pedido.value.orderId } });
        expect(o).toMatchObject({ totalCents: semCupom.totalCents, discountCents: 0, couponCode: null });
        expect(await db.couponRedemption.count({ where: { orderId: o.id } })).toBe(0);
      } else {
        expect(pedido.reason).toBeInstanceOf(CheckoutChangedError);
        expect(await counts("CHECKOUT10")).toEqual(antes);
      }
    }
  });

  it("duas abas: aplica numa e finaliza na outra (revisão sem desconto) → recusado; a outra revisa de novo e finaliza com o desconto", async () => {
    const t = await newCart();
    const abaB = await getCheckoutReview(t, null, ZIP, SHIP);
    await Cart.applyCoupon(t, "CHECKOUT10");                                         // aba A
    await expect(finalize(t, abaB, "d@exemplo.com")).rejects.toBeInstanceOf(CheckoutChangedError);
    const abaBnova = await getCheckoutReview(t, null, ZIP, SHIP);
    const placed = await finalize(t, abaBnova, "d@exemplo.com");
    expect((await db.order.findUniqueOrThrow({ where: { id: placed.orderId } })).totalCents).toBe(abaBnova.totalCents);
  });
});
