/**
 * Painel › Cupons (docs/03-funcionalidades/CUPONS_PAINEL.md): permissão própria, reautenticação, regras no servidor, pausar/reativar,
 * "foto" contra duas abas, clique duplo, usos contados. Pelos SERVIÇOS reais, banco `_test`. A aplicação no carrinho é a de sempre
 * (`validateCoupon`) — aqui só se prova que o cupom criado pela tela vale e que o pausado é recusado.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, customer, estoque, leitor, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus } from "@/modules/payments/payments.service";
import { COUPON_NEEDS_ACCOUNT, COUPON_UNAVAILABLE, validateCoupon } from "@/modules/coupons/coupons.service";
import { createCoupon, getCouponForPanel, listCouponsForPanel, setCouponActive, updateCoupon } from "@/modules/coupons/coupons-admin.service";
import { requireStepUp, StepUpError } from "@/modules/auth/step-up";
import { ForbiddenError } from "@/modules/auth/rbac";
import { ConflictError, ValidationError } from "@/lib/errors";

const NOW = new Date("2026-11-08T12:00:00-03:00");
/** o que o dono vai digitar para o VOLTEI10 (passo a passo do PR) */
const VOLTEI10 = { code: "voltei10", type: "percent", value: "10", minSubtotal: "", maxUses: "", maxUsesPerCustomer: "1", startsAt: "", endsAt: "2027-02-28T23:59", isActive: true };
const form = (o: Record<string, unknown>) => ({ ...VOLTEI10, ...o });
const err = async (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);

let A = "";
beforeAll(async () => { await truncateAll(); await setupStore(); A = await customer("conta-a@exemplo.com"); }, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("permissão própria (coupons.write, só o Administrador)", () => {
  it("Estoque, Atendimento e Financeiro não criam, não editam, não pausam e não listam", async () => {
    for (const u of [estoque, atendimento, leitor]) {
      expect(await err(createCoupon(u, form({ code: "NEGADO" }), NOW))).toBeInstanceOf(ForbiddenError);
      expect(await err(listCouponsForPanel(u))).toBeInstanceOf(ForbiddenError);
      expect(await err(updateCoupon(u, "00000000-0000-4000-8000-000000000999", form({}), "x", NOW))).toBeInstanceOf(ForbiddenError);
      expect(await err(setCouponActive(u, "00000000-0000-4000-8000-000000000999", false, "x"))).toBeInstanceOf(ForbiddenError);
    }
    expect(await db.coupon.count({ where: { code: "NEGADO" } })).toBe(0);
  });

  it("reautenticação: criar/editar e reativar pedem o código; pausar não; a permissão vem antes do código", async () => {
    const semJanela = { ...admin, sessionId: "s1", stepUpAt: null, mfaEnabled: true };
    expect(await err(requireStepUp(semJanela, null, "coupon.save"))).toBeInstanceOf(StepUpError);
    expect(await err(requireStepUp(semJanela, null, "coupon.resume"))).toBeInstanceOf(StepUpError);
    expect(await err(requireStepUp(semJanela, null, "coupon.pause"))).toBeNull();
    expect(await err(requireStepUp({ ...admin, sessionId: "s1", stepUpAt: new Date(), mfaEnabled: true }, null, "coupon.save"))).toBeNull();
    expect(await err(requireStepUp({ ...admin, sessionId: "s1", stepUpAt: null, mfaEnabled: false }, null, "coupon.save"))).toBeInstanceOf(StepUpError);
    expect(await err(requireStepUp({ ...estoque, sessionId: "s2", stepUpAt: new Date(), mfaEnabled: true }, null, "coupon.save"))).toBeInstanceOf(ForbiddenError);
  });
});

describe("regras no servidor", () => {
  const recusa = async (o: Record<string, unknown>, field: string) => {
    const e = await err(createCoupon(admin, form(o), NOW));
    expect(e).toBeInstanceOf(ValidationError); expect((e as ValidationError).field).toBe(field);
  };
  it("porcentagem de 1 a 50; valor fixo de R$ 1 a R$ 500 e com compra mínima MAIOR que o valor; frete grátis sem valor", async () => {
    await recusa({ code: "P0", value: "0" }, "code");                  // código curto demais (3+)
    await recusa({ code: "PCT0", value: "0" }, "value");
    await recusa({ code: "PCT51", value: "51" }, "value");
    await recusa({ code: "PCTX", value: "10,5" }, "value");
    await recusa({ code: "FIX1", type: "fixed", value: "20,00", minSubtotal: "" }, "minSubtotal");
    await recusa({ code: "FIX2", type: "fixed", value: "20,00", minSubtotal: "20,00" }, "minSubtotal");
    await recusa({ code: "FIX3", type: "fixed", value: "600,00", minSubtotal: "1000,00" }, "value");
    await recusa({ code: "FIX4", type: "fixed", value: "0,50", minSubtotal: "10,00" }, "value");
    await recusa({ code: "FRETE1", type: "free_shipping", value: "5" }, "value");
    const ok = await createCoupon(admin, form({ code: "FIXOK", type: "fixed", value: "20,00", minSubtotal: "20,01", maxUsesPerCustomer: "" }), NOW);
    expect([ok.value, ok.minSubtotalCents]).toEqual([2000, 2001]);
  });
  it("código: sem espaço, só letras/números/hífen; gravado em maiúsculas; único sem diferença de maiúscula/minúscula", async () => {
    await recusa({ code: "VOLTEI 10" }, "code");
    await recusa({ code: "ÇUPOM" }, "code");
    await recusa({ code: "A_B%C" }, "code");
    const c = await createCoupon(admin, form({ code: " bemvindo " }), NOW);
    expect(c.code).toBe("BEMVINDO");
    await recusa({ code: "BemVindo" }, "code");
  });
  it("datas coerentes: fim no futuro, depois do começo, no máximo 3 anos; usos por cliente ≤ limite total", async () => {
    await recusa({ code: "DT1", endsAt: "2026-11-01T10:00" }, "endsAt");
    await recusa({ code: "DT2", startsAt: "2027-03-01T00:00", endsAt: "2027-02-28T23:59" }, "endsAt");
    await recusa({ code: "DT3", endsAt: "2207-02-28T23:59" }, "endsAt");
    await recusa({ code: "DT4", endsAt: "28/02/2027" }, "endsAt");
    await recusa({ code: "US1", maxUses: "1", maxUsesPerCustomer: "2" }, "maxUsesPerCustomer");
    await recusa({ code: "US2", maxUses: "-1" }, "maxUses");
  });
});

describe("VOLTEI10 criado pela tela → carrinho → pausar → recusado → reativar", () => {
  let id = "";
  it("o cupom do cartão: 10% para cliente com conta, recusado sem conta, fim 28/02/2027 23:59 em Brasília, auditado", async () => {
    const c = await createCoupon(admin, VOLTEI10, NOW); id = c.id;
    expect(c).toMatchObject({ code: "VOLTEI10", type: "percent", value: 10, minSubtotalCents: 0, maxUses: null, maxUsesPerCustomer: 1, startsAt: null, isActive: true });
    expect(c.endsAt!.toISOString()).toBe("2027-03-01T02:59:00.000Z");
    expect(await validateCoupon("voltei10", 10_000, A, NOW)).toMatchObject({ valid: true, discountCents: 1000 });
    expect(await validateCoupon("voltei10", 10_000, null, NOW)).toEqual({ valid: false, reason: COUPON_NEEDS_ACCOUNT });
    expect(await validateCoupon("voltei10", 10_000, A, new Date("2027-03-01T03:00:00Z"))).toEqual({ valid: false, reason: COUPON_UNAVAILABLE });
    expect(await db.auditLog.count({ where: { entityType: "coupon", entityId: id, action: "coupon.created", actorId: admin.id } })).toBe(1);
  });

  it("pausar: recusado na hora com a frase de sempre; clique duplo = um registro só; reativar volta a valer", async () => {
    const fp = (await getCouponForPanel(admin, id, NOW)).fingerprint;
    await Promise.all([setCouponActive(admin, id, false, fp), setCouponActive(admin, id, false, fp)]);
    expect(await validateCoupon("VOLTEI10", 10_000, A, NOW)).toEqual({ valid: false, reason: COUPON_UNAVAILABLE });
    expect(await db.auditLog.count({ where: { entityId: id, action: "coupon.paused" } })).toBe(1);
    const t = Cart.newCartToken(); await Cart.addItem(t, null, (await db.productOffer.findFirstOrThrow({ where: { packQty: 100, product: { sku: "PIX-P39-OUT" } } })).id, 1);
    expect(await err(Cart.applyCoupon(t, "voltei10", A))).toBeTruthy();
    const fp2 = (await getCouponForPanel(admin, id, NOW)).fingerprint;
    await setCouponActive(admin, id, true, fp2);
    expect((await validateCoupon("VOLTEI10", 10_000, A, NOW)).valid).toBe(true);
  });

  it("editar: muda o que é seguro; código não muda; foto velha (outra aba) é recusada; tipo trava depois de usado", async () => {
    const view = await getCouponForPanel(admin, id, NOW);
    const e1 = await err(updateCoupon(admin, id, form({ code: "OUTRO" }), view.fingerprint, NOW));
    expect((e1 as ValidationError).field).toBe("code");
    await updateCoupon(admin, id, form({ value: "15" }), view.fingerprint, NOW);
    expect((await db.coupon.findUniqueOrThrow({ where: { id } })).value).toBe(15);
    const stale = await err(updateCoupon(admin, id, form({ value: "12" }), view.fingerprint, NOW));
    expect(stale).toBeInstanceOf(ConflictError);
    expect((await db.coupon.findUniqueOrThrow({ where: { id } })).value).toBe(15);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "coupon.updated" } });
    expect([(log.before as { value: number }).value, (log.after as { value: number }).value]).toEqual([10, 15]);

    // um pedido pago com o cupom → aparece nos usos; o tipo trava
    const t = Cart.newCartToken(); await Cart.addItem(t, null, (await db.productOffer.findFirstOrThrow({ where: { packQty: 100, product: { sku: "PIX-P39-OUT" } } })).id, 1);
    await Cart.applyCoupon(t, "VOLTEI10", A);
    const { orderId } = await placeOrder(t, A, { name: "Cliente A", email: "conta-a@exemplo.com", phone: "11999990000", shippingOptionId: "internal_table:table",
      address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
    const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(o.discountCents).toBeGreaterThan(0);
    let v = await getCouponForPanel(admin, id);
    expect(v.usage).toMatchObject({ paidOrders: 0, pendingOrders: 1, paidDiscountCents: 0, heldUses: 1 });
    const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: o.totalCents, externalId: `ext-${orderId}` } });
    await applyPaymentStatus(p.id, "approved", { source: "manual" });
    v = await getCouponForPanel(admin, id);
    expect(v.usage).toMatchObject({ paidOrders: 1, pendingOrders: 0, paidDiscountCents: o.discountCents });
    const e2 = await err(updateCoupon(admin, id, form({ type: "fixed", value: "10,00", minSubtotal: "50,00" }), v.fingerprint, NOW));
    expect((e2 as ValidationError).field).toBe("type");
    // o 2º uso do mesmo cliente segue recusado (1 por cliente)
    expect(await validateCoupon("VOLTEI10", 10_000, A)).toEqual({ valid: false, reason: "Você já usou este cupom" });
    // a lista mostra o mesmo
    const row = (await listCouponsForPanel(admin)).find((c) => c.id === id)!;
    expect(row.usage.paidOrders).toBe(1);
  });

  it("duas abas salvando ao mesmo tempo com a mesma foto → uma grava, a outra é recusada", async () => {
    const v = await getCouponForPanel(admin, id, NOW);
    const rs = await Promise.allSettled([updateCoupon(admin, id, form({ value: "11" }), v.fingerprint, NOW), updateCoupon(admin, id, form({ value: "13" }), v.fingerprint, NOW)]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((rs.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
  });

  it("clique duplo em Criar → um cupom só", async () => {
    const rs = await Promise.allSettled([createCoupon(admin, form({ code: "DUPLO" }), NOW), createCoupon(admin, form({ code: "duplo" }), NOW)]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((rs.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ValidationError);
    expect(await db.coupon.count({ where: { code: "DUPLO" } })).toBe(1);
  });
});

describe("revisão r221", () => {
  it("B-1: PAUSAR vence mesmo com a foto velha (freio de emergência); REATIVAR com foto velha é recusado", async () => {
    const c = await createCoupon(admin, form({ code: "FREIO" }), NOW);
    const old = (await getCouponForPanel(admin, c.id, NOW)).fingerprint;
    await updateCoupon(admin, c.id, form({ code: "FREIO", value: "12" }), old, NOW);          // outra aba mudou o valor
    await setCouponActive(admin, c.id, false, old);                                              // foto velha: pausa assim mesmo
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).isActive).toBe(false);
    expect(await err(setCouponActive(admin, c.id, true, old))).toBeInstanceOf(ConflictError);
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).isActive).toBe(false);
  });

  it("B-2: editar cupom VENCIDO sem mexer no fim é aceito; trocar o fim por outra data passada é recusado", async () => {
    const c = await createCoupon(admin, form({ code: "VENCEU", endsAt: "2026-12-01T23:59" }), NOW);
    const depois = new Date("2026-12-05T12:00:00-03:00");
    const fp = (await getCouponForPanel(admin, c.id, depois)).fingerprint;
    await updateCoupon(admin, c.id, form({ code: "VENCEU", endsAt: "2026-12-01T23:59", maxUses: "5" }), fp, depois);
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).maxUses).toBe(5);
    const fp2 = (await getCouponForPanel(admin, c.id, depois)).fingerprint;
    const e = await err(updateCoupon(admin, c.id, form({ code: "VENCEU", endsAt: "2026-12-03T23:59" }), fp2, depois));
    expect((e as ValidationError).field).toBe("endsAt");
  });

  it("B-3: editar o cupom não muda o desconto nem o total de pedidos já feitos", async () => {
    const c = await createCoupon(admin, form({ code: "ANTIGO", maxUsesPerCustomer: "" }), NOW);
    const t = Cart.newCartToken(); await Cart.addItem(t, null, (await db.productOffer.findFirstOrThrow({ where: { packQty: 100, product: { sku: "PIX-P39-OUT" } } })).id, 1);
    await Cart.applyCoupon(t, "ANTIGO", A);
    const { orderId } = await placeOrder(t, A, { name: "Cliente A", email: "conta-a@exemplo.com", phone: "11999990000", shippingOptionId: "internal_table:table",
      address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
    const before = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { discountCents: true, totalCents: true, couponCode: true } });
    expect(before.discountCents).toBeGreaterThan(0);
    await updateCoupon(admin, c.id, form({ code: "ANTIGO", value: "40", maxUsesPerCustomer: "" }), (await getCouponForPanel(admin, c.id, NOW)).fingerprint, NOW);
    await setCouponActive(admin, c.id, false, (await getCouponForPanel(admin, c.id, NOW)).fingerprint);
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { discountCents: true, totalCents: true, couponCode: true } })).toEqual(before);
  });
});
