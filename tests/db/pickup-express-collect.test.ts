/**
 * Retirada expressa, parte C (docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md §3, §4.3, §7.2): o código digitado é a ÚNICA prova de entrega. Sem ele nada vira
 * "entregue"; 5 erros bloqueiam; clique duplo e concorrência têm efeito único; o código nunca volta ao painel nem à auditoria. Escrito ANTES do código. Banco `_test`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore, testGateway } from "./helpers/stage25";
import { env } from "@config/env";
import * as Cart from "@/modules/cart/cart.service";
import * as Ship from "@/modules/shipping/shipping.service";
import * as Pay from "@/modules/payments/payments.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { changeOrderStatus, listOrders, lockOrder, registerShipment } from "@/modules/orders/orders.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { collectPickup, markPickupReady, pickupCardForOrder, pickupCode, pickupPanelForOrder, pickupWaitingCount, resetPickupCode } from "@/modules/pickup-express";
import { saleNoticeEmail } from "@/modules/notifications/owner-notices";
import type { SessionUser } from "@/modules/auth/rbac";

vi.mock("@/integrations/shipping/melhorenvio/melhorenvio-provider", () => ({ MelhorEnvioProvider: class { id = "melhorenvio"; isConfigured() { return false; } async quote() { return []; } } }));

const SECRET = "s".repeat(32); const EXPRESS = "pickup_express:express";
const addr = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const setSetting = (key: string, value: unknown) => db.setting.upsert({ where: { key }, create: { key, value: value as never, type: typeof value === "boolean" ? "boolean" : "string", group: "loja", label: key }, update: { value: value as never } });
async function paidOrder(packs = 2, opts: { pay?: boolean } = {}) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, packs);
  const r = await placeOrder(t, null, { name: "Cliente RE", email: `re.${randomUUID().slice(0, 8)}@exemplo.com`, phone: "11999990000", address: addr, shippingOptionId: EXPRESS, pickupTermsAccepted: true });
  let paymentId = "";
  if (opts.pay !== false) {
    const p = await db.payment.create({ data: { orderId: r.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: r.totalCents } });
    await Pay.applyPaymentStatus(p.id, "approved", { source: "manual" }); paymentId = p.id;
  }
  return { id: r.orderId, number: r.orderNumber, code: pickupCode(SECRET, r.orderId, 1), paymentId };
}
const wrongOf = (code: string) => (code === "493817" ? "493818" : "493817");
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { pickupHandoff: true, shipments: true } });
const audits = (id: string, action: string) => db.auditLog.findMany({ where: { entityType: "order", entityId: id, action } });

let sent: { subject: string; text: string; html: string }[] = [];
beforeAll(async () => {
  await truncateAll(); await setupStore();
  await setSetting("store.pickup_address", "Rua da Loja, 100 - São Paulo/SP");
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m: { subject: string; text: string; html: string }) => { sent.push(m); return { id: null }; } } as never);
  await db.user.upsert({ where: { id: admin.id }, create: { id: admin.id, email: admin.email, name: admin.name, passwordHash: "x" }, update: {} });
}, 180_000);
beforeEach(async () => { Pay.setGatewayForTests(testGateway); Ship.clearShippingCache(); sent = []; env.PICKUP_CODE_SECRET = SECRET; await setSetting("pickup.express.enabled", true); });
afterAll(async () => { env.PICKUP_CODE_SECRET = undefined; Pay.setGatewayForTests(null); setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("código certo: entrega, prova e efeitos (§4.3)", () => {
  it("vira entregue com data e quem confirmou, sem envio de mentira; o cliente vê; o e-mail não traz o código", async () => {
    const o = await paidOrder();
    const r = await collectPickup(admin, o.id, `${o.code.slice(0, 3)} ${o.code.slice(3)}`);
    expect(r.outcome).toBe("collected");
    const a = await order(o.id);
    expect(a.status).toBe("delivered");
    expect(a.deliveredAt).toBeInstanceOf(Date); expect(a.shippedAt).toEqual(a.deliveredAt);
    expect(a.shipments).toEqual([]);
    expect(a.pickupHandoff).toMatchObject({ status: "collected", collectedByUserId: admin.id });
    expect(a.pickupHandoff!.collectedAt).toEqual(a.deliveredAt);
    expect(await pickupCardForOrder(o.id)).toEqual({ state: "collected", collectedAt: a.deliveredAt });
    const log = await audits(o.id, "order.pickup.collected");
    expect(log).toHaveLength(1); expect(log[0].actorId).toBe(admin.id);
    expect(JSON.stringify(log[0])).not.toContain(o.code);
    const mail = sent.find((m) => m.subject.includes(`Pedido ${o.number} entregue`));
    if (!mail) throw new Error("e-mail de entrega não enviado");
    expect(mail.text).toMatch(/Retirado em \d\d\/\d\d às \d\d:\d\d, confirmado com o código/);
    expect(mail.text).not.toContain(o.code);
  });
  it("trava do R-38: a mercadoria conta como saída (estorno exige devolução)", async () => {
    const o = await paidOrder(); await collectPickup(admin, o.id, o.code);
    expect(await Pay.orderHasLeftStock(o.id)).toBe(true);
  });
  it("depois de 'Separei os itens' também entrega", async () => {
    const o = await paidOrder(); await markPickupReady(admin, o.id);
    const b = await order(o.id);
    expect(b.status).toBe("preparing"); expect(b.pickupHandoff).toMatchObject({ status: "ready" }); expect(b.pickupHandoff!.readyAt).toBeInstanceOf(Date);
    expect((await collectPickup(admin, o.id, o.code)).outcome).toBe("collected");
  });
});

describe("clique duplo e concorrência (§7.2)", () => {
  it("segundo clique: 'já entregue', sem repetir efeito", async () => {
    const o = await paidOrder(); await collectPickup(admin, o.id, o.code);
    const first = (await order(o.id)).deliveredAt;
    expect((await collectPickup(admin, o.id, o.code)).outcome).toBe("already");
    expect((await order(o.id)).deliveredAt).toEqual(first);
    expect(await audits(o.id, "order.pickup.collected")).toHaveLength(1);
    expect(sent.filter((m) => m.subject.includes(`Pedido ${o.number} entregue`))).toHaveLength(1);
  });
  it("duas abas ao mesmo tempo: uma entrega só", async () => {
    const o = await paidOrder();
    const out = (await Promise.all([collectPickup(admin, o.id, o.code), collectPickup(admin, o.id, o.code)])).map((r) => r.outcome).sort();
    expect(out).toEqual(["already", "collected"]);
    expect(await audits(o.id, "order.pickup.collected")).toHaveLength(1);
  });
  it("tentativas erradas simultâneas: conta todas, sem perder nenhuma", async () => {
    const o = await paidOrder(); const w = wrongOf(o.code);
    await Promise.all([1, 2, 3].map(() => collectPickup(admin, o.id, w)));
    expect((await order(o.id)).pickupHandoff!.failedAttempts).toBe(3);
  });
  it("cancelamento pedido enquanto a entrega espera a trava: recusa (corrida determinística)", async () => {
    const o = await paidOrder(); const row = await order(o.id);
    let attempt: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await lockOrder(tx, o.id);                                       // a solicitação de cancelamento também trava o pedido
      attempt = collectPickup(admin, o.id, o.code).then(() => "entregou", (e: Error) => e.message);
      await new Promise((r) => setTimeout(r, 300));
      await tx.afterSalesRequest.create({ data: { orderId: o.id, customerId: row.customerId, type: "cancel", reason: "changed_mind" } });
    });
    expect(await attempt).not.toBe("entregou");
    expect((await order(o.id)).status).toBe("paid");
  });
});

describe("código errado (§3.1)", () => {
  it("conta, avisa quantas, e a auditoria não guarda o que foi digitado", async () => {
    const o = await paidOrder(); const w = wrongOf(o.code);
    expect(await collectPickup(admin, o.id, w)).toMatchObject({ outcome: "wrong", attempts: 1, locked: false });
    const a = await order(o.id);
    expect(a.status).toBe("paid"); expect(a.pickupHandoff!.failedAttempts).toBe(1);
    const log = await audits(o.id, "order.pickup.code_failed");
    expect(log).toHaveLength(1); expect(JSON.stringify(log[0])).not.toContain(w);
  });
  it("5 erros bloqueiam: nem o código certo entrega", async () => {
    const o = await paidOrder(); const w = wrongOf(o.code);
    for (let i = 1; i <= 4; i++) expect(await collectPickup(admin, o.id, w)).toMatchObject({ outcome: "wrong", attempts: i, locked: false });
    expect(await collectPickup(admin, o.id, w)).toMatchObject({ outcome: "wrong", attempts: 5, locked: true });
    expect((await order(o.id)).pickupHandoff!.lockedAt).toBeInstanceOf(Date);
    expect((await collectPickup(admin, o.id, o.code)).outcome).toBe("locked");
    expect((await order(o.id)).status).toBe("paid");
  });
  it("texto que não tem 6 dígitos é recusado e não gasta tentativa", async () => {
    const o = await paidOrder();
    for (const bad of ["12345", "abcdef", "", "1234567"]) await expect(collectPickup(admin, o.id, bad)).rejects.toThrow(/6 dígitos/);
    expect((await order(o.id)).pickupHandoff!.failedAttempts).toBe(0);
  });
});

describe("bloqueios: sem entrega e sem gastar tentativa (§3.2)", () => {
  it("pagamento não aprovado", async () => {
    const o = await paidOrder(2, { pay: false });
    await expect(collectPickup(admin, o.id, o.code)).rejects.toThrow(/pagamento/i);
    expect((await order(o.id)).status).toBe("awaiting_payment");
  });
  it("exceção de estoque aberta, estorno parcial e cancelamento em andamento", async () => {
    const a = await paidOrder();
    await db.paymentException.create({ data: { orderId: a.id, paymentId: a.paymentId, kind: "paid_without_stock", detail: {} } });
    await expect(collectPickup(admin, a.id, a.code)).rejects.toThrow();
    const b = await paidOrder();
    await db.payment.update({ where: { id: b.paymentId }, data: { status: "partially_refunded" } });
    await expect(collectPickup(admin, b.id, b.code)).rejects.toThrow();
    const c = await paidOrder(); const row = await order(c.id);
    await db.afterSalesRequest.create({ data: { orderId: c.id, customerId: row.customerId, type: "cancel", reason: "changed_mind" } });
    await expect(collectPickup(admin, c.id, c.code)).rejects.toThrow();
    for (const o of [a, b, c]) { const r = await order(o.id); expect(r.status).toBe("paid"); expect(r.pickupHandoff!.failedAttempts).toBe(0); }
  });
  it("segredo perdido: recusa sem contar tentativa (a culpa não é do motorista)", async () => {
    const o = await paidOrder(); env.PICKUP_CODE_SECRET = undefined;
    await expect(collectPickup(admin, o.id, o.code)).rejects.toThrow();
    expect((await order(o.id)).pickupHandoff!.failedAttempts).toBe(0);
  });
  it("pedido que não é de retirada expressa", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ctx.off100, 2);
    const r = await placeOrder(t, null, { name: "Cliente RE", email: `re.${randomUUID().slice(0, 8)}@exemplo.com`, phone: "11999990000", address: addr, shippingOptionId: "internal_table:table" }).catch(() => null);
    if (r) await expect(collectPickup(admin, r.orderId, "123456")).rejects.toThrow(/retirada expressa/i);
  });
  it("sem a permissão orders.status: recusa, e nada muda", async () => {
    const o = await paidOrder();
    const viewer = { ...admin, id: randomUUID(), permissions: ["orders.read"] } as SessionUser;
    await expect(collectPickup(viewer, o.id, o.code)).rejects.toThrow();
    await expect(resetPickupCode(viewer, o.id)).rejects.toThrow();
    expect((await order(o.id)).status).toBe("paid");
  });
});

describe("aviso de venda ao dono (§4.1)", () => {
  it("assunto com o horário; sem código, sem cliente", async () => {
    const m = saleNoticeEmail({ number: "1234", pickupWhen: "a partir de 14h40", deadline: null, totalCents: 1000, shipping: null, city: null, uf: null, adminUrl: "https://x/admin/pedidos/1", items: [] });
    expect(m.subject).toBe("⚡ Retirada expressa nº 1234 — cliente pode chegar a partir de 14h40");
    expect(m.text).toContain("Sem código, a peça não sai");
  });
});

describe("não há outro caminho para 'entregue' (§4.3)", () => {
  it("o botão genérico e a expedição recusam pedido de retirada expressa; 'em preparação' continua", async () => {
    const o = await paidOrder();
    await expect(registerShipment(admin, o.id, { provider: "Correios", serviceName: "PAC", trackingCode: null, markShipped: false })).rejects.toThrow(/Conferir código/);
    await expect(changeOrderStatus(admin, o.id, "shipped")).rejects.toThrow();
    await changeOrderStatus(admin, o.id, "preparing");
    await expect(changeOrderStatus(admin, o.id, "shipped")).rejects.toThrow(/Conferir código/);
    expect((await order(o.id)).status).toBe("preparing");
  });
});

describe("valor alto (§10.8)", () => {
  it("acima de R$ 1.500: sem confirmar com o cliente, não entrega; com a marca, entrega e grava quem confirmou", async () => {
    const o = await paidOrder(32);
    await expect(collectPickup(admin, o.id, o.code)).rejects.toThrow(/WhatsApp/);
    expect((await order(o.id)).pickupHandoff!.failedAttempts).toBe(0);
    expect((await collectPickup(admin, o.id, o.code, { highValueConfirmed: true })).outcome).toBe("collected");
    const h = (await order(o.id)).pickupHandoff!;
    expect(h.highValueConfirmedBy).toBe(admin.id); expect(h.highValueConfirmedAt).toBeInstanceOf(Date);
  });
});

describe("gerar código novo (§3.3)", () => {
  it("o antigo deixa de valer na hora, zera e desbloqueia; o cliente vê o novo; fica na auditoria sem nenhum código", async () => {
    const o = await paidOrder(); const w = wrongOf(o.code);
    for (let i = 0; i < 5; i++) await collectPickup(admin, o.id, w);
    await resetPickupCode(admin, o.id);
    const h = (await order(o.id)).pickupHandoff!;
    expect(h).toMatchObject({ codeVersion: 2, failedAttempts: 0, lockedAt: null });
    const fresh = pickupCode(SECRET, o.id, 2);
    const card = await pickupCardForOrder(o.id);
    if (card?.state !== "ready") throw new Error("esperava ready");
    expect(card.code).toBe(fresh);
    const log = await audits(o.id, "order.pickup.code_reset");
    expect(log).toHaveLength(1); expect(JSON.stringify(log[0])).not.toContain(fresh); expect(JSON.stringify(log[0])).not.toContain(o.code);
    if (fresh !== o.code) expect((await collectPickup(admin, o.id, o.code)).outcome).toBe("wrong");
    expect((await collectPickup(admin, o.id, fresh)).outcome).toBe("collected");
  });
  it("pedido já retirado: recusa", async () => {
    const o = await paidOrder(); await collectPickup(admin, o.id, o.code);
    await expect(resetPickupCode(admin, o.id)).rejects.toThrow();
  });
});

describe("painel: fila e bloco (§4.1, §4.2)", () => {
  it("o dono nunca vê o código; bloco diz tentativas, bloqueio e motivo", async () => {
    const o = await paidOrder(); const w = wrongOf(o.code);
    await collectPickup(admin, o.id, w);
    const p = await pickupPanelForOrder(admin, o.id);
    expect(JSON.stringify(p)).not.toContain(o.code);
    expect(p).toMatchObject({ attempts: 1, attemptsLeft: 4, locked: false, blockedReason: null, collected: null, highValue: false });
    const row = await order(o.id);
    await db.afterSalesRequest.create({ data: { orderId: o.id, customerId: row.customerId, type: "cancel", reason: "changed_mind" } });
    expect((await pickupPanelForOrder(admin, o.id))?.blockedReason).toBeTruthy();
  });
  it("retirado: data e nome de quem confirmou; pedido comum: sem bloco", async () => {
    const o = await paidOrder(); await collectPickup(admin, o.id, o.code);
    const p = await pickupPanelForOrder(admin, o.id);
    expect(p?.collected?.at).toBeInstanceOf(Date); expect(p?.collected?.by).toBe(admin.name);
    expect(await pickupPanelForOrder(admin, randomUUID())).toBeNull();
  });
  it("fila: contador e filtro só com retirada paga e não entregue", async () => {
    const before = await pickupWaitingCount(admin);
    const a = await paidOrder(); await paidOrder(2, { pay: false });
    expect(await pickupWaitingCount(admin)).toBe(before + 1);
    const l = await listOrders(admin, { retirada: "expressa", pageSize: 100 });
    expect(l.items.map((i) => i.id)).toContain(a.id);
    expect(l.total).toBe(before + 1);
    await collectPickup(admin, a.id, a.code);
    expect(await pickupWaitingCount(admin)).toBe(before);
  });
});
