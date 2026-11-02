/**
 * Retirada expressa, parte B (docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md §2.3, §2.4, §3.2, §7.2): opção no checkout atrás da chave, aceite, linha
 * `pickup_handoffs` na transação do pedido, e código + endereço SÓ com pagamento aprovado e sem bloqueio. Escrito ANTES do código. Banco `_test`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { shippingPriceLabel } from "@/components/store/product/purchase-model";
import { db, truncateAll } from "./setup";
import { admin, available, ctx, setupStore, testGateway } from "./helpers/stage25";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { env } from "@config/env";
import * as Cart from "@/modules/cart/cart.service";
import * as Ship from "@/modules/shipping/shipping.service";
import * as Pay from "@/modules/payments/payments.service";
import { getCheckoutReview, getCheckoutSummary, placeOrder } from "@/modules/checkout/checkout.service";
import { sendOrderEmail, setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { pickupAddressForOrder, pickupCardForOrder, pickupCode } from "@/modules/pickup-express";

vi.mock("@/integrations/shipping/melhorenvio/melhorenvio-provider", () => ({
  MelhorEnvioProvider: class { id = "melhorenvio"; isConfigured() { return true; } async quote() { return [{ providerId: "melhorenvio", serviceCode: "1", displayName: "Correios PAC", priceCents: 2450, priceStatus: "quoted", etaDays: 5, estimated: false }]; } },
}));

const SP = "04567-000"; const RJ = "20040-000"; const EXPRESS = "pickup_express:express"; const SECRET = "s".repeat(32);
const ADDRESS = "Rua da Loja, 100 - Bairro Exemplo, São Paulo/SP";
const addr = { zip: SP, street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const form = (shippingOptionId: string, extra: Record<string, unknown> = {}) => ({ name: "Cliente RE", email: `re.${randomUUID().slice(0, 8)}@exemplo.com`, phone: "11999990000", address: addr, shippingOptionId, ...extra });
const setSetting = (key: string, value: unknown) => db.setting.upsert({ where: { key }, create: { key, value: value as never, type: typeof value === "boolean" ? "boolean" : "string", group: "loja", label: key }, update: { value: value as never } });
const setSwitch = (on: boolean) => setSetting("pickup.express.enabled", on);
const cart = async (packs = 2) => { const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, packs); return t; };
const ids = (s: { shippingOptions: { id: string }[] }) => s.shippingOptions.map((o) => o.id);
const place = async (extra: Record<string, unknown> = { pickupTermsAccepted: true }, option = EXPRESS) => placeOrder(await cart(), null, form(option, extra));
async function pay(orderId: string) {
  const o = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: o.totalCents } });
  await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" });
  return p.id;
}

/** Só 400 unidades livres e o produto aceitando encomenda: o caso em que o estoque físico é o único freio da retirada expressa. */
async function lowStockWithBackorder(fn: () => Promise<void>) {
  const extra = (await available()) - 400;
  await recordMovement(admin, { productId: ctx.productId, type: "out", quantity: extra });
  await db.product.update({ where: { id: ctx.productId }, data: { allowBackorder: true } });
  try { await fn(); } finally {
    await db.product.update({ where: { id: ctx.productId }, data: { allowBackorder: false } });
    await recordMovement(admin, { productId: ctx.productId, type: "in_", quantity: extra });
  }
}

let sent: { to: string; text: string; html: string; subject: string }[] = [];
beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setSetting("store.pickup_address", ADDRESS);
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m: { to: string; text: string; html: string; subject: string }) => { sent.push(m); return { id: null }; } } as never);
}, 180_000);
beforeEach(async () => {
  Pay.setGatewayForTests(testGateway); Ship.clearShippingCache(); sent = [];
  env.PICKUP_CODE_SECRET = SECRET; await setSwitch(true);
});
afterAll(async () => { env.PICKUP_CODE_SECRET = undefined; Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("cotação atrás da chave (§2.1, §7.6)", () => {
  it("chave DESLIGADA: a opção não existe e o identificador forjado é recusado", async () => {
    await setSwitch(false); const t = await cart();
    expect(ids(await getCheckoutSummary(t, null, SP))).not.toContain(EXPRESS);
    await expect(placeOrder(t, null, form(EXPRESS, { pickupTermsAccepted: true }))).rejects.toThrow(/não está mais disponível/);
  });
  it("chave ligada SEM segredo: não existe (falha fechada)", async () => {
    env.PICKUP_CODE_SECRET = undefined;
    expect(ids(await getCheckoutSummary(await cart(), null, SP))).not.toContain(EXPRESS);
  });
  it("sem endereço de retirada configurado: não existe", async () => {
    await setSetting("store.pickup_address", "");
    try { expect(ids(await getCheckoutSummary(await cart(), null, SP))).not.toContain(EXPRESS); }
    finally { await setSetting("store.pickup_address", ADDRESS); }
  });
  it("ligada: primeira da lista, em SP capital, grátis, sem subsídio e SEM o endereço; fora de SP não aparece", async () => {
    const t = await cart();
    const s = await getCheckoutSummary(t, null, SP);
    const o = s.shippingOptions[0];
    expect(o).toMatchObject({ id: EXPRESS, priceCents: 0, priceStatus: "free" });
    expect(o.storeSubsidyCents).toBeUndefined();
    expect(JSON.stringify(s.shippingOptions)).not.toContain("Rua da Loja");
    expect(ids(await getCheckoutSummary(t, null, RJ))).not.toContain(EXPRESS);
  });
  it("desligar a chave vale NA HORA, mesmo com a cotação em cache", async () => {
    const t = await cart();
    expect(ids(await getCheckoutSummary(t, null, SP))).toContain(EXPRESS);
    await setSwitch(false);
    expect(ids(await getCheckoutSummary(t, null, SP))).not.toContain(EXPRESS);
  });
  it("item pesado demais: some e diz o motivo; o resto das entregas continua", async () => {
    const before = await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { weightGrams: true } });
    await db.product.update({ where: { id: ctx.productId }, data: { weightGrams: 60_000 } });
    try {
      const s = await getCheckoutSummary(await cart(), null, SP);
      expect(ids(s)).not.toContain(EXPRESS); expect(ids(s).length).toBeGreaterThan(0);
      expect(s.pickupNotice).toMatch(/retirada expressa não vale/i);
    } finally { await db.product.update({ where: { id: ctx.productId }, data: before }); }
  });
  it("sem estoque físico (venda sob encomenda): some, e a compra forjada é recusada", async () => {
    await lowStockWithBackorder(async () => {
      const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 5);   // 400 livres, pede 500
      const s = await getCheckoutSummary(t, null, SP);
      expect(ids(s)).not.toContain(EXPRESS);
      expect(s.pickupNotice).toMatch(/estoque/i);
      await expect(placeOrder(t, null, form(EXPRESS, { pickupTermsAccepted: true }))).rejects.toThrow(/não está mais disponível/);
    });
  });
  it("concorrência pela última peça, com item que aceita encomenda: só um pedido expresso nasce", async () => {
    await lowStockWithBackorder(async () => {
      const race = await Promise.all([1, 2].map(async (n) => {
        const c = await db.customer.create({ data: { email: `re.race${n}.${randomUUID().slice(0, 6)}@exemplo.com`, name: "Cliente RE", phone: "11999990000" } });
        const t = Cart.newCartToken(); await Cart.addItem(t, c.id, ctx.off100, 4);   // cada um pede os 400 livres
        return { t, c };
      }));
      const out = await Promise.allSettled(race.map(({ t, c }) => placeOrder(t, c.id, { ...form(EXPRESS, { pickupTermsAccepted: true }), email: c.email })));
      expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const won = out.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ orderId: string }>;
      await db.stockReservation.updateMany({ where: { orderId: won.value.orderId, status: "active" }, data: { status: "released" } });
    });
  });
});

describe("pedido: aceite e linha da retirada na mesma transação (§2.3, §7.1)", () => {
  it("sem o 'Entendi': recusa e nada é gravado", async () => {
    const n = await db.order.count();
    await expect(place({})).rejects.toThrow(/Entendi/);
    expect(await db.order.count()).toBe(n);
  });
  it("com o aceite: linha pendente, data do aceite, prazo próprio (sem despacho)", async () => {
    const r = await place();
    const h = await db.pickupHandoff.findUniqueOrThrow({ where: { orderId: r.orderId } });
    expect(h).toMatchObject({ status: "pending", codeVersion: 1, failedAttempts: 0, collectedAt: null });
    expect(h.termsAcceptedAt).toBeInstanceOf(Date);
    expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).shippingSelected).toMatchObject({ provider: "pickup_express", dispatchDays: null, costCents: 0 });
  });
  it("repetir o pedido (duplo clique): mesmo pedido, uma linha só", async () => {
    const t = await cart(); const key = randomUUID(); const f = form(EXPRESS, { pickupTermsAccepted: true, idempotencyKey: key });
    const [a, b] = await Promise.all([placeOrder(t, null, f), placeOrder(t, null, f)]);
    expect(a.orderId).toBe(b.orderId);
    expect(await db.pickupHandoff.count({ where: { orderId: a.orderId } })).toBe(1);
  });
  it("entrega comum não cria linha e ignora o aceite", async () => {
    const r = await place({ pickupTermsAccepted: true }, "melhorenvio:1");
    expect(await db.pickupHandoff.count({ where: { orderId: r.orderId } })).toBe(0);
    expect(await pickupCardForOrder(r.orderId)).toBeNull();
  });
  it("a revisão recota a opção e não fala de despacho", async () => {
    const r = await getCheckoutReview(await cart(), null, SP, EXPRESS);
    expect(r.shipping).toMatchObject({ id: EXPRESS, priceCents: 0, dispatchDays: null });
  });
});

describe("código e endereço só com pagamento APROVADO e sem bloqueio (§3.2)", () => {
  const leak = (card: unknown, code: string) => { const s = JSON.stringify(card); return s.includes(code) || s.includes("Rua da Loja"); };
  it("aguardando pagamento: nem código nem endereço", async () => {
    const r = await place();
    const card = await pickupCardForOrder(r.orderId);
    expect(card).toMatchObject({ state: "awaiting" });
    expect(leak(card, pickupCode(SECRET, r.orderId))).toBe(false);
  });
  it("pago: código, endereço e mensagem do WhatsApp com o nº do pedido e SEM o código", async () => {
    const r = await place(); await pay(r.orderId);
    const card = await pickupCardForOrder(r.orderId);
    if (card?.state !== "ready") throw new Error(`esperava ready, veio ${card?.state}`);
    expect(card.code).toBe(pickupCode(SECRET, r.orderId, 1));
    expect(card.address).toBe(ADDRESS);
    expect(card.whatsappText).toContain(`pedido nº ${r.orderNumber}`);
    expect(card.whatsappText).toContain("link de acompanhamento");
    expect(card.whatsappText).not.toContain(card.code);
  });
  it("exceção de estoque aberta (R-37): não revela", async () => {
    const r = await place(); const paymentId = await pay(r.orderId);
    await db.paymentException.create({ data: { orderId: r.orderId, paymentId, kind: "paid_without_stock", detail: {} } });
    const card = await pickupCardForOrder(r.orderId);
    expect(card).toMatchObject({ state: "review" });
    expect(leak(card, pickupCode(SECRET, r.orderId))).toBe(false);
  });
  it("estorno parcial no pagamento que liquidou: não revela", async () => {
    const r = await place(); const paymentId = await pay(r.orderId);
    await db.payment.update({ where: { id: paymentId }, data: { status: "partially_refunded" } });
    expect(await pickupCardForOrder(r.orderId)).toMatchObject({ state: "review" });
  });
  it("cancelamento pedido e em andamento: não revela", async () => {
    const r = await place(); await pay(r.orderId);
    const o = await db.order.findUniqueOrThrow({ where: { id: r.orderId } });
    await db.afterSalesRequest.create({ data: { orderId: r.orderId, customerId: o.customerId, type: "cancel", reason: "changed_mind" } });
    expect(await pickupCardForOrder(r.orderId)).toMatchObject({ state: "review" });
  });
  it("pedido cancelado: sem cartão", async () => {
    const r = await place();
    await db.order.update({ where: { id: r.orderId }, data: { status: "cancelled", cancelledAt: new Date() } });
    expect(await pickupCardForOrder(r.orderId)).toBeNull();
  });
  it("segredo perdido depois do pagamento: não mostra código nenhum (falha fechada)", async () => {
    const r = await place(); await pay(r.orderId);
    env.PICKUP_CODE_SECRET = undefined;
    expect(await pickupCardForOrder(r.orderId)).toMatchObject({ state: "review" });
  });
  it("chave desligada depois do pagamento: o pedido pago continua com o código (§7.4)", async () => {
    const r = await place(); await pay(r.orderId);
    await setSwitch(false);
    expect(await pickupCardForOrder(r.orderId)).toMatchObject({ state: "ready" });
  });
  it("e-mail de pagamento aprovado: destaque do link, sem código nem endereço", async () => {
    const r = await place(); await pay(r.orderId);
    await sendOrderEmail(r.orderId, "payment_approved");
    const m = sent.find((x) => x.subject.includes(r.orderNumber) && /aprovado|confirmado/i.test(x.subject));
    if (!m) throw new Error("e-mail não enviado");
    const code = pickupCode(SECRET, r.orderId);
    for (const body of [m.text, m.html]) {
      expect(body).toMatch(/LINK DE ACOMPANHAMENTO/);
      expect(body).not.toContain(code);
      expect(body).not.toContain("Rua da Loja");
    }
  });
});

describe("nenhum 'Grátis' na retirada expressa (decisão 15 do dono)", () => {
  const GRATIS = /gr[aá]tis/i; const LABEL = "Corrida por sua conta"; const HINT = "Você chama e paga o Uber, 99 ou motoboy direto no app";
  it("cotação, revisão, pedido gravado e e-mails falam da corrida, nunca de grátis", async () => {
    const t = await cart();
    const o = (await getCheckoutSummary(t, null, SP)).shippingOptions[0];
    expect(o.id).toBe(EXPRESS); expect(shippingPriceLabel(o)).toBe(LABEL); expect(o.note).toContain(HINT); expect(JSON.stringify(o)).not.toMatch(GRATIS);
    const rv = await getCheckoutReview(t, null, SP, EXPRESS);
    expect(shippingPriceLabel(rv.shipping!)).toBe(LABEL); expect(JSON.stringify(rv.shipping)).not.toMatch(GRATIS);
    const r = await placeOrder(t, null, form(EXPRESS, { pickupTermsAccepted: true }));
    const sel = (await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).shippingSelected as { priceLabel?: string; priceStatus: "free" };
    expect(shippingPriceLabel({ priceCents: 0, priceStatus: sel.priceStatus, priceLabel: sel.priceLabel })).toBe(LABEL);
    await pay(r.orderId); await sendOrderEmail(r.orderId, "payment_approved");
    const mine = sent.filter((m) => m.subject.includes(r.orderNumber));
    expect(mine.length).toBeGreaterThan(0);
    for (const m of mine) { expect(m.text).not.toMatch(GRATIS); expect(m.html).not.toMatch(GRATIS); }
  });
  it("R-190: com o frete grátis da loja ligado, a opção continua sem 'Grátis' e sem subsídio", async () => {
    const before = await db.shippingMethod.findMany({ where: { provider: "internal_table" }, select: { id: true, config: true } });
    await db.shippingMethod.updateMany({ where: { provider: "internal_table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 1000, etaDays: 3 }], freeAboveCents: 1 } } });
    Ship.clearShippingCache();
    try {
      const o = (await getCheckoutSummary(await cart(), null, SP)).shippingOptions.find((x) => x.id === EXPRESS);
      if (!o) throw new Error("opção sumiu");
      expect(shippingPriceLabel(o)).toBe(LABEL); expect(o.storeSubsidyCents).toBeUndefined();
    } finally { for (const m of before) await db.shippingMethod.update({ where: { id: m.id }, data: { config: m.config as never } }); Ship.clearShippingCache(); }
  });
  it("as outras opções continuam como sempre: retirada na loja segue 'Grátis'", () => {
    expect(shippingPriceLabel({ priceCents: 0, priceStatus: "free" })).toBe("Grátis");
  });
  it("estático: nenhum texto da funcionalidade diz grátis", () => {
    for (const dir of ["src/components/store/pickup-express", "src/integrations/shipping/pickup-express", "src/modules/pickup-express"])
      for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isFile()) expect(readFileSync(p, "utf8"), p).not.toMatch(GRATIS); }
    expect(readFileSync("src/components/admin/pickup-handoff-panel.tsx", "utf8")).not.toMatch(GRATIS);
  });
});

describe("'Retirar na loja' antigo (§10.11)", () => {
  it("o endereço sai do checkout e só aparece no pedido com o pagamento aprovado", async () => {
    const s = await getCheckoutSummary(await cart(), null, SP);
    const old = s.shippingOptions.find((o) => o.id === "pickup:pickup");
    if (!old) throw new Error("retirada antiga sumiu");
    expect(old.note ?? "").not.toContain("Rua da Loja");
    const r = await place({}, "pickup:pickup");
    expect(await pickupAddressForOrder(r.orderId)).toBeNull();
    await pay(r.orderId);
    expect(await pickupAddressForOrder(r.orderId)).toBe(ADDRESS);
    expect(await pickupCardForOrder(r.orderId)).toBeNull();
  });
  it("não se aplica a entrega comum", async () => {
    const r = await place({}, "melhorenvio:1"); await pay(r.orderId);
    expect(await pickupAddressForOrder(r.orderId)).toBeNull();
  });
});
