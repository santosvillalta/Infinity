/**
 * Arq 51 / R-221 — link de parceiro com desconto automático (docs/03-funcionalidades/LINK_PARCEIRO.md). Banco `_test`, SERVIÇOS reais:
 * cadastro pelo painel → clique (cookie assinado) → carrinho com desconto → revisão → pedido com a marca → pagamento simulado → UM aviso.
 * E as falhas do brief: cookie forjado, apelido que não existe, parceiro pausado entre o carrinho e o pagamento, parceiro + cupom digitado,
 * total diferente do revisado, código interno digitado (R-149), cupom só com conta (R-146), cupom que cobre tudo (R-181), pedido mínimo,
 * webhook repetido → um e-mail só, datas, posições, painel (foto, apelido repetido, pausar duas vezes) e o resumo por período.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, customer, setupStore } from "./helpers/stage25";
import { upsertCoupon } from "./helpers/coupons";
import * as Cart from "@/modules/cart/cart.service";
import * as Pay from "@/modules/payments/payments.service";
import { CheckoutChangedError, CheckoutBlockedError, getCheckoutReview, placeOrder, type CheckoutReview } from "@/modules/checkout/checkout.service";
import { encodePartnerCookie } from "@/modules/partners/partner-cookie";
import { partnerForLink, resolvePartnerClick, type PartnerContext } from "@/modules/partners/partners.service";
import { createPartner, getPartnerForPanel, listPartnersForPanel, setPartnerActive, updatePartner } from "@/modules/partners/partners-admin.service";
import { listCouponsForPanel, updateCoupon } from "@/modules/coupons/coupons-admin.service";
import { listOrders } from "@/modules/orders/orders.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { notifyOwnerSale, OWNER_SETTINGS, renderOwnerNotice } from "@/modules/notifications/owner-notices";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { COUPON_UNAVAILABLE } from "@/modules/coupons/coupons.service";

const ZIP = "04567-000";
const SHIP = "internal_table:table";
const OWNER = "dono.parceiro@exemplo.com";
const ALL_ON = { pos_topo: "on", pos_produto: "on", pos_carrinho: "on", pos_checkout: "on", pos_email: "on", pos_pedido: "on" };
const form = (o: Record<string, string> = {}) => ({ name: "RGBTech", slug: "rgbtech", percent: "10", cookieDays: "7", notifyEnabled: "on", notifyEmail: "", startsAt: "", endsAt: "", ...ALL_ON, ...o });
const dados = (email: string) => ({ name: "Cliente Parceiro", email, phone: "11999990000", shippingOptionId: SHIP,
  address: { zip: ZIP, street: "Rua Parceiro", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
const expectedOf = (r: CheckoutReview) => ({ totalCents: r.totalCents!, shippingCents: r.shipping?.priceCents ?? 0,
  lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents ?? 0 })),
  ...(r.partner ? { partnerDiscount: r.partner.applied } : {}) });   // como a tela (checkout-flow): com parceiro na revisão, diz qual desconto foi mostrado (C-3)
const newCart = async (qty = 1) => { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, qty); return t; };
const click = (slug: string, days = 7) => resolvePartnerClick(encodePartnerCookie(slug, days).value);
const review = (t: string, p: PartnerContext | null, customerId: string | null = null) => getCheckoutReview(t, customerId, ZIP, SHIP, p);
const finalize = (t: string, r: CheckoutReview, email: string, p: PartnerContext | null, customerId: string | null = null) =>
  placeOrder(t, customerId, { ...dados(email), idempotencyKey: randomUUID(), expected: expectedOf(r) }, p);
const counts = async () => ({ orders: await db.order.count(), usos: await db.couponRedemption.count(), reservas: await db.stockReservation.count() });
const pay = async (orderId: string) => {
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { totalCents: true } });
  const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: o.totalCents, externalId: `ext-${orderId}` } });
  await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" });
  return p.id;
};
const setOwner = (email: string) => db.setting.upsert({ where: { key: OWNER_SETTINGS.email }, create: { key: OWNER_SETTINGS.email, value: email, type: "string", group: "notifications", label: "x" }, update: { value: email } });
const setMinOrder = (cents: number) => db.setting.upsert({ where: { key: "checkout.min_order_cents" }, create: { key: "checkout.min_order_cents", value: cents, type: "number", group: "checkout", label: "x" }, update: { value: cents } });

const sent: EmailMessage[] = [];
const partnerMails = () => sent.filter((m) => /^Venda pelo link /.test(m.subject));
let partnerId = "";
let n = 0;
const fresh = async () => (await getPartnerForPanel(admin, partnerId, { from: new Date(0), to: new Date(Date.now() + 86_400_000) })).fingerprint;

beforeAll(async () => {
  await truncateAll(); await setupStore();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { sent.push(m); return { id: null }; } });
  await setOwner(OWNER);
  partnerId = (await createPartner(admin, { ...form(), isActive: true })).id;
  await upsertCoupon(admin, { code: "VOLTEI10", type: "percent", value: 15, isActive: true });
  await upsertCoupon(admin, { code: "SOCONTA", type: "percent", value: 20, maxUsesPerCustomer: 1, isActive: true });
  await upsertCoupon(admin, { code: "TUDO", type: "fixed", value: 99_999_999, isActive: true });
}, 120_000);
beforeEach(async () => {
  await setMinOrder(0);
  const p = await db.partner.findUniqueOrThrow({ where: { id: partnerId }, select: { couponId: true } });
  await db.coupon.update({ where: { id: p.couponId }, data: { isActive: true, value: 10, startsAt: null, endsAt: null } });
  await db.partner.update({ where: { id: partnerId }, data: { slug: "rgbtech", notifyEnabled: true, notifyEmail: null, display: {} } });
});
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("o caminho feliz: link → carrinho → checkout → pedido marcado → pago → um aviso", () => {
  it("10% automáticos nos produtos (frete igual), marca congelada no pedido, um aviso do parceiro mesmo com webhook repetido", async () => {
    expect(await partnerForLink("RGBTech")).toEqual({ slug: "rgbtech", cookieDays: 7 });
    const p = await click("rgbtech");
    expect(p).toMatchObject({ slug: "rgbtech", name: "RGBTech", percent: 10 });
    const t = await newCart();
    const semParceiro = await review(t, null);
    const r = await review(t, p);
    expect(r.discountCents).toBe(Math.round(r.subtotalCents * 0.1));
    expect(r.shipping?.priceCents).toBe(semParceiro.shipping?.priceCents);           // frete não muda
    expect(r.totalCents).toBe(semParceiro.totalCents! - r.discountCents);
    expect(r.coupon).toMatchObject({ code: null, partner: { name: "RGBTech", percent: 10 } });   // o código interno NUNCA vai ao navegador
    expect(JSON.stringify(r)).not.toContain("PARCEIRO-");
    expect(r.partner).toMatchObject({ name: "RGBTech", applied: true, overriddenBy: null });

    const buyerEmail = `feliz${++n}@exemplo.com`;
    const placed = await finalize(t, r, buyerEmail, p);
    const o = await db.order.findUniqueOrThrow({ where: { id: placed.orderId } });
    expect(o).toMatchObject({ partnerId, partnerName: "RGBTech", partnerDiscount: true, discountCents: r.discountCents, totalCents: r.totalCents });

    // renomear o parceiro depois NÃO muda o pedido (foto do nome)
    await updatePartner(admin, partnerId, form({ name: "RGB Tech Nova" }), await fresh());
    expect((await db.order.findUniqueOrThrow({ where: { id: placed.orderId } })).partnerName).toBe("RGBTech");
    await updatePartner(admin, partnerId, form(), await fresh());

    const before = partnerMails().length;
    const paymentId = await pay(placed.orderId);
    const mine = partnerMails().slice(before);
    expect(mine).toHaveLength(1);
    expect(mine[0].to).toBe(OWNER);                                                 // sem e-mail do parceiro = e-mail de avisos da loja
    expect(mine[0].text).toContain("Desconto parceiro RGBTech");
    for (const secret of ["Cliente Parceiro", "11999990000", "Rua Parceiro", "04567", "São Paulo"]) expect(mine[0].text + mine[0].html, secret).not.toContain(secret);
    // e-mail "pagamento aprovado" ao cliente com a linha do desconto
    const toBuyer = sent.filter((m) => m.to === buyerEmail);
    expect(toBuyer.length).toBeGreaterThan(0);
    for (const m of toBuyer) expect(m.text, m.subject).toContain("Desconto parceiro RGBTech");

    await Pay.applyPaymentStatus(paymentId, "approved", { source: "manual" });      // webhook repetido
    await notifyOwnerSale(placed.orderId); await notifyOwnerSale(placed.orderId);
    expect(partnerMails().length).toBe(before + 1);
    expect(await db.notificationDelivery.count({ where: { entityId: placed.orderId, template: "owner_partner_sale" } })).toBe(1);
  });
});

describe("cookie e apelido", () => {
  it("cookie forjado, adulterado ou de apelido que não existe → sem desconto, sem faixa, sem marca", async () => {
    const good = encodePartnerCookie("rgbtech", 7).value;
    const [s, e, sig] = good.split(".");
    for (const bad of [`${s}.${Number(e) + 999}.${sig}`, `${s}.${e}.${"x".repeat(sig.length)}`, "rgbtech", "", "lixo.lixo.lixo"]) expect(await resolvePartnerClick(bad), bad).toBeNull();
    expect(await click("naoexiste")).toBeNull();
    expect(await partnerForLink("naoexiste")).toBeNull();
    expect(await partnerForLink("../admin")).toBeNull();
    const t = await newCart();
    const placed = await finalize(t, await review(t, null), `forjado${++n}@exemplo.com`, await resolvePartnerClick(`${s}.${e}.${"x".repeat(sig.length)}`));
    expect(await db.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({ partnerId: null, partnerName: null, partnerDiscount: false, discountCents: 0 });
  });

  it("trocar o apelido: o link antigo para de valer (inclusive cookies já gravados)", async () => {
    const old = encodePartnerCookie("rgbtech", 7).value;
    await updatePartner(admin, partnerId, form({ slug: "rgbtech2" }), await fresh());
    expect(await resolvePartnerClick(old)).toBeNull();
    expect(await partnerForLink("rgbtech2")).not.toBeNull();
  });
});

describe("parceiro pausado, datas e % mudando entre a revisão e o 'Finalizar'", () => {
  it("pausado depois da revisão: pedido recusado sem gravar nada; depois, tudo some (desconto, faixa, marca)", async () => {
    const p = await click("rgbtech");
    const t = await newCart();
    const r = await review(t, p);
    expect(r.discountCents).toBeGreaterThan(0);
    await setPartnerActive(admin, partnerId, false, "qualquer");                      // pausar vence sempre (freio)
    const antes = await counts();
    // o contexto do clique já resolvido (corrida) ou o recalculado (null) — nos dois casos o total muda e o pedido é recusado
    await expect(finalize(t, r, `pausa${++n}@exemplo.com`, p)).rejects.toBeInstanceOf(CheckoutChangedError);
    await expect(finalize(t, r, `pausa${++n}@exemplo.com`, await click("rgbtech"))).rejects.toBeInstanceOf(CheckoutChangedError);
    expect(await counts()).toEqual(antes);
    expect(await click("rgbtech")).toBeNull();
    expect(await partnerForLink("rgbtech")).toBeNull();
    const depois = await review(t, null);
    expect(depois).toMatchObject({ discountCents: 0, partner: null });
  });

  it("% mudou depois da revisão → total diferente do revisado → recusado", async () => {
    const p = await click("rgbtech");
    const t = await newCart();
    const r = await review(t, p);
    await updatePartner(admin, partnerId, form({ percent: "20" }), await fresh());
    await expect(finalize(t, r, `pct${++n}@exemplo.com`, await click("rgbtech"))).rejects.toBeInstanceOf(CheckoutChangedError);
    const r2 = await review(t, await click("rgbtech"));
    expect(r2.discountCents).toBe(Math.round(r2.subtotalCents * 0.2));
  });

  it("agendado (ainda não começou) e encerrado (passou do fim) → como pausado", async () => {
    const p = await db.partner.findUniqueOrThrow({ where: { id: partnerId }, select: { couponId: true } });
    await db.coupon.update({ where: { id: p.couponId }, data: { startsAt: new Date(Date.now() + 86_400_000) } });
    expect(await click("rgbtech")).toBeNull();
    await db.coupon.update({ where: { id: p.couponId }, data: { startsAt: null, endsAt: new Date(Date.now() - 1000) } });
    expect(await click("rgbtech")).toBeNull();
  });
});

describe("um desconto por pedido: parceiro × cupom digitado", () => {
  it("cupom digitado vence; o aviso diz que ele vale no lugar; o pedido continua marcado como do parceiro, sem o desconto dele", async () => {
    const p = await click("rgbtech");
    const t = await newCart();
    await Cart.applyCoupon(t, "voltei10");
    const r = await review(t, p);
    expect(r.coupon).toMatchObject({ code: "VOLTEI10", partner: null });
    expect(r.discountCents).toBe(Math.round(r.subtotalCents * 0.15));
    expect(r.partner).toMatchObject({ applied: false, overriddenBy: "VOLTEI10" });
    const placed = await finalize(t, r, `cupom${++n}@exemplo.com`, p);
    expect(await db.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({ partnerId, partnerName: "RGBTech", partnerDiscount: false, couponCode: "VOLTEI10" });
    // tirou o cupom → volta o desconto do parceiro
    const t2 = await newCart(); await Cart.applyCoupon(t2, "VOLTEI10"); await Cart.removeCoupon(t2);
    expect((await review(t2, p)).partner).toMatchObject({ applied: true, overriddenBy: null });
  });

  it("R-146: cupom só com conta digitado sem conta → não vale (aviso); o desconto do parceiro continua", async () => {
    const p = await click("rgbtech");
    const t = await newCart();
    await Cart.applyCoupon(t, "SOCONTA", (await customer(`conta${++n}@exemplo.com`)));   // aplicado com conta…
    const r = await review(t, p, null);                                              // …mas a revisão é sem sessão
    expect(r.couponProblem).toBeTruthy();
    expect(r.coupon).toMatchObject({ code: null, partner: { name: "RGBTech" } });
    expect(r.discountCents).toBe(Math.round(r.subtotalCents * 0.1));
  });

  it("R-149: digitar o código interno do cupom do parceiro → a MESMA frase de cupom inexistente; e ele nunca vale digitado", async () => {
    const internal = (await db.partner.findUniqueOrThrow({ where: { id: partnerId }, select: { coupon: { select: { code: true } } } })).coupon.code;
    const t = await newCart();
    const msg = await Cart.applyCoupon(t, internal).then(() => null, (e: Error) => e.message);
    const inexistente = await Cart.applyCoupon(await newCart(), "NAOEXISTE99").then(() => null, (e: Error) => e.message);
    expect(msg).toBe(COUPON_UNAVAILABLE);
    expect(msg).toBe(inexistente);
    // mesmo gravado à força no carrinho, sem o cookie não dá desconto
    await db.cart.update({ where: { sessionToken: t }, data: { couponCode: internal } });
    expect((await review(t, null)).discountCents).toBe(0);
  });

  it("R-181: cupom que cobre tudo vence o do parceiro e o total dos produtos nunca fica negativo (só o frete)", async () => {
    const p = await click("rgbtech");
    const t = await newCart();
    await Cart.applyCoupon(t, "TUDO");
    const r = await review(t, p);
    expect(r.discountCents).toBe(r.subtotalCents);
    expect(r.totalCents).toBe(r.shipping?.priceCents);
    expect(r.partner?.overriddenBy).toBe("TUDO");
  });
});

describe("pedido mínimo: o desconto do parceiro NÃO conta (dono, 20/12 — C-1, §15; carrinho e pedido iguais)", () => {
  it("produtos acima do mínimo, mas com o desconto abaixo → aceito; produtos abaixo do mínimo → o carrinho avisa e o pedido é recusado", async () => {
    const p = await click("rgbtech");
    const t = await newCart();
    const semParceiro = await Cart.getCart(t, null, null);
    const antes = await review(t, p); // revisão feita ANTES de o mínimo subir (aba aberta)
    await setMinOrder(semParceiro.subtotalCents);
    expect(await Cart.getCart(t, null, p)).toMatchObject({ belowMinOrder: false, checkoutReady: true });
    expect((await review(t, p)).totalCents).toBe(antes.totalCents);
    await setMinOrder(semParceiro.subtotalCents + 1);
    const cart = await Cart.getCart(t, null, p);
    expect(cart.belowMinOrder).toBe(true);
    expect(cart.checkoutReady).toBe(false);
    expect((await Cart.getCart(t, null, null)).belowMinOrder).toBe(true); // sem o parceiro, a mesma resposta: só os produtos contam
    const r = await review(t, p);
    expect(r.totalCents ?? null).toBeNull(); // a revisão também bloqueia (sem total para pagar)
    const before = await counts();
    await expect(finalize(t, antes, `minimo${++n}@exemplo.com`, p)).rejects.toBeInstanceOf(CheckoutBlockedError);
    expect(await counts()).toEqual(before);
  });
});

describe("depois do pedido criado", () => {
  it("pausar o parceiro antes do pagamento NÃO muda o pedido (cobra o total revisado; a marca e o aviso continuam)", async () => {
    const p = await click("rgbtech");
    const t = await newCart();
    const r = await review(t, p);
    const placed = await finalize(t, r, `antes${++n}@exemplo.com`, p);
    await setPartnerActive(admin, partnerId, false, "x");
    const before = partnerMails().length;
    await pay(placed.orderId);
    expect(await db.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({ totalCents: r.totalCents, discountCents: r.discountCents, partnerDiscount: true, status: "paid" });
    expect(partnerMails().length).toBe(before + 1);
  });

  it("pedido cancelado antes de o aviso sair → o aviso do parceiro não sai (montado na hora, exige pago/preparando)", async () => {
    const p = await click("rgbtech");
    const t = await newCart();
    const placed = await finalize(t, await review(t, p), `cancelado${++n}@exemplo.com`, p);
    await db.order.update({ where: { id: placed.orderId }, data: { status: "cancelled" } });
    expect(await renderOwnerNotice("owner_partner_sale", placed.orderId)).toEqual({ error: "entity_missing" });
  });
});

describe("aviso por e-mail do parceiro", () => {
  it("desligado → nenhum aviso do parceiro (o aviso de venda da loja continua)", async () => {
    await updatePartner(admin, partnerId, form({ notifyEnabled: "" }), await fresh());
    const p = await click("rgbtech");
    const t = await newCart();
    const placed = await finalize(t, await review(t, p), `semaviso${++n}@exemplo.com`, p);
    const before = partnerMails().length;
    await pay(placed.orderId);
    expect(partnerMails().length).toBe(before);
    expect(await db.notificationDelivery.count({ where: { entityId: placed.orderId, template: "owner_partner_sale" } })).toBe(0);
    expect(await db.notificationDelivery.count({ where: { entityId: placed.orderId, template: "owner_sale" } })).toBe(1);
  });

  it("com e-mail do parceiro → vai para ele, sem botão do painel e sem dado do cliente", async () => {
    await updatePartner(admin, partnerId, form({ notifyEmail: "vendas@rgbtech.exemplo.com" }), await fresh());
    const p = await click("rgbtech");
    const t = await newCart();
    const placed = await finalize(t, await review(t, p), `externo${++n}@exemplo.com`, p);
    const before = partnerMails().length;
    await pay(placed.orderId);
    const [m] = partnerMails().slice(before);
    expect(m.to).toBe("vendas@rgbtech.exemplo.com");
    expect(m.text + m.html).not.toContain("/admin/");
    expect(m.text + m.html).not.toContain(`externo${n}@exemplo.com`);
  });
});

describe("posições: só aparência, nunca o valor", () => {
  it("desligar todas as posições não muda o desconto nem o total; o rótulo do pedido vira só 'Desconto'", async () => {
    await updatePartner(admin, partnerId, form({ pos_topo: "", pos_produto: "", pos_carrinho: "", pos_checkout: "", pos_email: "", pos_pedido: "" }), await fresh());
    const p = await click("rgbtech");
    expect(p?.positions).toEqual({ topo: false, cartoes: false, produto: false, carrinho: false, checkout: false, email: false, pedido: false });
    const t = await newCart();
    const r = await review(t, p);
    expect(r.discountCents).toBe(Math.round(r.subtotalCents * 0.1));
    expect(r.partner?.positions.carrinho).toBe(false);
  });
});

describe("painel: cadastro, foto e resumo", () => {
  it("apelido repetido recusado; foto velha recusada; pausar duas vezes = um registro; cupom do parceiro fora de Cupons e não editável lá", async () => {
    await expect(createPartner(admin, { ...form(), isActive: true })).rejects.toMatchObject({ field: "slug" });
    await expect(updatePartner(admin, partnerId, form({ percent: "12" }), "foto-velha")).rejects.toMatchObject({ field: "version" });
    const audits = () => db.auditLog.count({ where: { entityType: "partner", entityId: partnerId, action: "partner.paused" } });
    const a0 = await audits();
    await setPartnerActive(admin, partnerId, false, "x"); await setPartnerActive(admin, partnerId, false, "x");
    expect(await audits()).toBe(a0 + 1);
    await expect(setPartnerActive(admin, partnerId, true, "foto-velha")).rejects.toMatchObject({ field: "version" });
    await setPartnerActive(admin, partnerId, true, await fresh());
    const couponId = (await db.partner.findUniqueOrThrow({ where: { id: partnerId } })).couponId;
    expect((await listCouponsForPanel(admin)).map((c) => c.id)).not.toContain(couponId);
    await expect(updateCoupon(admin, couponId, { code: "X", type: "percent", value: "50" }, "x")).rejects.toMatchObject({ field: "code" });
    expect((await db.coupon.findUniqueOrThrow({ where: { id: couponId } })).value).toBe(10);
  });

  it("teto do %: o mesmo dos cupons (um link repassado em massa nunca dá mais que um cupom)", async () => {
    await expect(updatePartner(admin, partnerId, form({ percent: "51" }), await fresh())).rejects.toMatchObject({ field: "percent" });
    await expect(createPartner(admin, { ...form({ slug: "outro", percent: "90" }), isActive: true })).rejects.toMatchObject({ field: "percent" });
  });

  it("resumo por período (pela data do pagamento) e filtro em Pedidos", async () => {
    const all = { from: new Date(0), to: new Date(Date.now() + 86_400_000) };
    const [row] = (await listPartnersForPanel(admin, all)).filter((p) => p.id === partnerId);
    const paid = await db.order.findMany({ where: { partnerId, status: { in: ["paid", "preparing", "shipped", "delivered"] } }, select: { totalCents: true, discountCents: true, partnerDiscount: true } });
    expect(row.summary.paidOrders).toBe(paid.length);
    expect(row.summary.soldCents).toBe(paid.reduce((s, o) => s + o.totalCents, 0));
    expect(row.summary.partnerDiscountCents).toBe(paid.filter((o) => o.partnerDiscount).reduce((s, o) => s + o.discountCents, 0));
    const none = (await listPartnersForPanel(admin, { from: new Date(0), to: new Date(1) })).find((p) => p.id === partnerId)!;
    expect(none.summary.paidOrders).toBe(0);
    const filtered = await listOrders(admin, { parceiro: partnerId, pageSize: 100 });
    expect(filtered.total).toBe(await db.order.count({ where: { partnerId } }));
    expect(filtered.items.every((o) => o.partnerName)).toBe(true);
    expect((await listOrders(admin, { parceiro: "nao-e-uuid" })).total).toBe(await db.order.count());   // valor estranho = sem filtro
  });
});
