/**
 * Etapa 24B.3 — pós-venda: solicitação ≠ decisão ≠ efeito. Idempotência, concorrência com a expedição, IDOR, mass assignment,
 * nenhum efeito em estoque/pagamento/envio, histórico sem nota interna, e-mail uma vez e falha de e-mail sem corromper nada.
 * Banco `_test`; e-mails capturados por um sender de teste.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import type { EmailMessage } from "@/modules/notifications/ports/email-sender";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";
import { createAfterSalesRequest, changeAfterSalesStatus, listCustomerAfterSales, getAfterSales, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { getCustomerOrderDetail, listCustomerOrderSummaries } from "@/modules/customers/customer-account.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000301", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const leitor: SessionUser = { id: "00000000-0000-4000-8000-000000000302", email: "l@x", name: "l", roles: ["financeiro"], permissions: [...roles.financeiro] };
const sent: EmailMessage[] = [];
let failEmail = false;
let off100 = ""; let productId = "";
const A = { id: "", email: "ana.pos@exemplo.com" }; const B = { id: "", email: "bia.pos@exemplo.com" };

async function orderFor(c: { id: string; email: string }, state: "awaiting_payment" | "paid" | "preparing" | "delivered" = "paid") {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
  const o = await placeOrder(t, c.id, { name: "Cliente Teste", email: c.email, phone: "11999990000", address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
  if (state !== "awaiting_payment") {
    await db.order.update({ where: { id: o.orderId }, data: { status: "paid", paidAt: new Date() } });
    await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "approved", amountCents: 1 } });
    if (state === "preparing" || state === "delivered") await changeOrderStatus(admin, o.orderId, "preparing");
    if (state === "delivered") {
      await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: "TESTE123BR", markShipped: true });
      await changeOrderStatus(admin, o.orderId, "delivered");
    }
  }
  return o;
}
const snapshot = async (orderId: string) => ({
  order: await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, cancelledAt: true } }),
  payments: await db.payment.findMany({ where: { orderId }, select: { status: true } }),
  shipments: await db.shipment.findMany({ where: { orderId }, select: { status: true } }),
  stock: await db.product.findUniqueOrThrow({ where: { id: productId }, select: { stockOnHandCached: true, stockReservedCached: true } }),
  movements: await db.inventoryMovement.count({ where: { productId } }),
});

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests({ id: "teste", isConfigured: () => true, send: async (m) => { if (failEmail) throw new Error("smtp fora"); sent.push(m); return { id: null }; } });
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } }); productId = pix.id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix.id, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  await addImage(admin, pix.id, { url: "/uploads/x.jpg", alt: "x" });
  await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 100_000 });
  await setProductStatus(admin, pix.id, "active");
  await db.setting.upsert({ where: { key: "store.origin_zip" }, create: { key: "store.origin_zip", value: "01001-000", type: "string", group: "loja", label: "CEP" }, update: { value: "01001-000" } });
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
  for (const c of [A, B]) c.id = (await db.customer.create({ data: { email: c.email, name: "Cliente Teste", isGuest: false, emailVerifiedAt: new Date() } })).id;
}, 120_000);
beforeEach(() => { sent.length = 0; failEmail = false; resetAfterSalesLimiterForTests(A.id); resetAfterSalesLimiterForTests(B.id); });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("24B.3 — cancelamento solicitado", () => {
  it("cria para análise, SEM mexer em pedido, pagamento, envio ou estoque; e-mail uma vez; auditado", async () => {
    const o = await orderFor(A, "preparing");
    const before = await snapshot(o.orderId);
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind", details: "Comprei por engano." });
    expect(r.status).toBe("created");
    expect(await snapshot(o.orderId)).toEqual(before);                                    // solicitação ≠ cancelamento
    const row = await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(row).toMatchObject({ status: "open", type: "cancel", customerId: A.id, internalNote: null });
    expect(sent.filter((m) => /cancelamento/.test(m.subject))).toHaveLength(1);
    expect(await db.auditLog.count({ where: { entityType: "after_sales_request", entityId: r.id, action: "after_sales.created" } })).toBe(1);
  });
  it("clique duplo / envios simultâneos → UMA solicitação", async () => {
    const o = await orderFor(A, "paid");
    const rs = await Promise.all(Array.from({ length: 5 }, () => createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "delay" })));
    expect(new Set(rs.map((r) => r.id)).size).toBe(1);
    expect(rs.filter((r) => r.status === "created")).toHaveLength(1);
    expect(await db.afterSalesRequest.count({ where: { order: { number: BigInt(o.orderNumber) } } })).toBe(1);
  });
  it("pedido já postado/entregue não permite pedir cancelamento", async () => {
    const o = await orderFor(A, "delivered");
    await expect(createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "other" })).rejects.toThrow(/enviado|postado/);
  });
  it("concorrência com a expedição: nunca nasce solicitação de cancelamento DEPOIS de o pedido ser postado", async () => {
    for (let k = 0; k < 4; k++) {
      const o = await orderFor(A, "preparing");
      await Promise.allSettled([
        createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" }),
        registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: `CONC${k}BR`, markShipped: true }),
      ]);
      const req = await db.afterSalesRequest.findFirst({ where: { orderId: o.orderId } });
      if (req) {
        const a = await db.auditLog.findFirstOrThrow({ where: { entityId: req.id, action: "after_sales.created" } });
        expect(["paid", "preparing"]).toContain((a.after as { orderStatus: string }).orderStatus);   // estava elegível quando foi criada
      }
    }
  });
  it("Cliente B não solicita nem enxerga nada do pedido de A; número do pedido não dá acesso", async () => {
    const o = await orderFor(A, "paid");
    await expect(createAfterSalesRequest(B.id, { orderNumber: o.orderNumber, type: "cancel", reason: "other" })).rejects.toThrow(/Pedido/);
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "other" });
    expect(await listCustomerAfterSales(B.id, o.orderId)).toEqual([]);
    expect(await getCustomerOrderDetail(B.id, o.orderNumber)).toBeNull();
    expect((await listCustomerAfterSales(A.id, o.orderId)).map((x) => x.id)).toEqual([r.id]);
  });
  it("mass assignment: status, aprovação, reembolso, estoque, nota interna vindos do cliente são recusados", async () => {
    const o = await orderFor(A, "paid");
    for (const extra of [{ status: "approved" }, { approved: true }, { refundAmount: 100 }, { restock: true }, { internalNote: "x" }, { shipmentStatus: "cancelled" }, { customerId: B.id }]) {
      await expect(createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "other", ...extra })).rejects.toThrow();
    }
    await expect(createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "refund", reason: "other" })).rejects.toThrow();   // tipo fora da lista
    await expect(createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "damaged" })).rejects.toThrow(/motivo/);   // motivo de outro tipo
    expect(await db.afterSalesRequest.count({ where: { orderId: o.orderId } })).toBe(0);
  });
});

describe("24B.3 — devolução solicitada", () => {
  it("só depois de entregue; nenhum estoque volta; nenhum estorno; pedido de outra pessoa recusado", async () => {
    const naoEntregue = await orderFor(A, "paid");
    await expect(createAfterSalesRequest(A.id, { orderNumber: naoEntregue.orderNumber, type: "return", reason: "damaged" })).rejects.toThrow(/entregue/);
    const o = await orderFor(A, "delivered");
    const before = await snapshot(o.orderId);
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "return", reason: "incompatible" });
    expect(r.status).toBe("created");
    expect((await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "return", reason: "incompatible" })).status).toBe("existing");
    // aprovar e concluir também não mexem em nada: o efeito é outro fluxo, humano
    const v1 = (await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.id } })).version;
    await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: v1, note: "Cliente enviou fotos por e-mail." });
    await changeAfterSalesStatus(admin, { id: r.id, to: "completed", version: v1 + 1 });
    expect(await snapshot(o.orderId)).toEqual(before);
    expect(before.payments.every((p) => p.status === "approved")).toBe(true);
    await expect(createAfterSalesRequest(B.id, { orderNumber: o.orderNumber, type: "return", reason: "other" })).rejects.toThrow(/Pedido/);
  });
});

describe("24B.3 — painel e histórico", () => {
  it("transições válidas, concorrência otimista, auditoria com antes/depois; leitor não decide; cliente não vê nota interna", async () => {
    const o = await orderFor(A, "paid");
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "payment_issue" });
    await expect(changeAfterSalesStatus(leitor, { id: r.id, to: "under_review", version: 1 })).rejects.toThrow();
    await changeAfterSalesStatus(admin, { id: r.id, to: "under_review", version: 1, note: "NOTA-INTERNA-SECRETA" });
    await expect(changeAfterSalesStatus(admin, { id: r.id, to: "rejected", version: 1 })).rejects.toThrow(/outra pessoa/);   // versão antiga
    await expect(changeAfterSalesStatus(admin, { id: r.id, to: "completed", version: 2 })).rejects.toThrow(/Não é possível/);   // pula etapa
    await changeAfterSalesStatus(admin, { id: r.id, to: "rejected", version: 2 });
    const a = await db.auditLog.findFirstOrThrow({ where: { entityId: r.id, action: "after_sales.status.under_review" } });
    expect(a).toMatchObject({ actorId: admin.id, before: { status: "open" }, after: { status: "under_review", orderId: o.orderId, hasNote: true } });
    const pub = await listCustomerAfterSales(A.id, o.orderId);
    expect(pub[0].history.map((h) => h.label)).toEqual(["Solicitação recebida", "Em análise", "Não aprovada"]);
    expect(JSON.stringify(pub)).not.toMatch(/NOTA-INTERNA|internalNote|actor/);
    expect(JSON.stringify(await getCustomerOrderDetail(A.id, o.orderNumber))).not.toMatch(/NOTA-INTERNA|internalNote/);
    expect((await getAfterSales(admin, r.id)).internalNote).toBe("NOTA-INTERNA-SECRETA");   // o painel vê
    // um e-mail por situação (recebida, em análise, não aprovada)
    expect(sent.filter((m) => m.to === A.email && /cancelamento/.test(m.subject)).map((m) => m.subject)).toHaveLength(3);
  });
  it("falha de e-mail não desfaz a solicitação nem a decisão; nada de PII/texto do cliente no console", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((k) => vi.spyOn(console, k));
    failEmail = true;
    const o = await orderFor(A, "paid");
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "other", details: "TEXTO-DO-CLIENTE-PRIVADO" });
    expect(r.status).toBe("created");
    await changeAfterSalesStatus(admin, { id: r.id, to: "under_review", version: 1 });
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("under_review");
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "email.failed" } })).toBeGreaterThan(0);
    const out = JSON.stringify(spies.flatMap((s) => s.mock.calls)); spies.forEach((s) => s.mockRestore());
    expect(out).not.toMatch(/TEXTO-DO-CLIENTE|ana\.pos@exemplo/);
    const audits = JSON.stringify(await db.auditLog.findMany({ where: { entityId: r.id } }));
    expect(audits).not.toMatch(/TEXTO-DO-CLIENTE|ana\.pos@exemplo/);
  });
});

describe("24B.3 — visão do cliente", () => {
  it("card traz a solicitação ativa sem N+1; detalhe traz elegibilidade, próxima informação e rastreio real", async () => {
    const o = await orderFor(A, "delivered");
    const d = (await getCustomerOrderDetail(A.id, o.orderNumber))!;
    expect(d.nextInfo).toBe("Seu pedido foi entregue.");
    expect(d.tracking).toMatchObject({ code: "TESTE123BR", url: null });                     // sem transportadora na lista segura → sem link
    expect(d.eligibility.cancel.allowed).toBe(false); expect(d.eligibility.return.allowed).toBe(true);
    await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "return", reason: "damaged" });
    const list = await listCustomerOrderSummaries(A.id, 1);
    expect(list.items.find((i) => i.number === o.orderNumber)?.afterSales?.title).toBe("Devolução: solicitação recebida");
    const pending = await orderFor(B, "awaiting_payment");
    const dp = (await getCustomerOrderDetail(B.id, pending.orderNumber))!;
    expect(dp.nextInfo).toBe("Estamos aguardando a confirmação do pagamento."); expect(dp.tracking).toBeNull();
    expect(dp.timeline.map((e) => e.label)).toEqual(["Pedido realizado"]);                 // nada inventado
  });
});
