/**
 * Etapa 25.3–25.5 — devolução operacional, recebimento, inspeção, estoque, estorno e execução de cancelamento (banco `_test`).
 * Invariantes: solicitação ≠ devolução ≠ recebimento ≠ inspeção ≠ estoque ≠ estorno. Nada volta ao vendável sem decisão;
 * estorno nunca passa do pago; repetir/concorrer nunca duplica.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, customer, estoque, gatewayCalls, leitor, onHand, orderFor, setFailRefund, setupStore } from "./helpers/stage25";
import { changeAfterSalesStatus, createAfterSalesRequest, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { executeCancellation } from "@/modules/after-sales/cancellation.service";
import { authorizeReturn, cancelReturn, createReturnShipment, getReturnForCustomer, inspectReturnItem, readReturnLabel, receiveReturn, resolveQuarantine } from "@/modules/returns/returns.service";
import { confirmManualRefund, requestRefund, returnRefundCeiling, refundSummary } from "@/modules/payments/refunds.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { setLogisticsProvidersForTests } from "@/modules/shipping/logistics.registry";
import { FixtureLogisticsProvider } from "@/integrations/shipping/fixture/fixture-logistics";
import { randomUUID } from "node:crypto";
/** 2ª revisão do #69 (N-5): a reautenticação antes do estorno é obrigatória no serviço; nos testes de serviço ela não pede código. */
const SEM_REAUT = { beforeRefund: async () => {} };

const A = { id: "", email: "ana.25r@exemplo.com" }; const B = { id: "", email: "bia.25r@exemplo.com" };
const k = () => randomUUID();

/** Pedido entregue (qty pacotes) + solicitação de devolução aprovada. */
async function approvedReturn(qty = 5) {
  const o = await orderFor(A.id, A.email, "delivered", qty);
  const req = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "return", reason: "damaged" });
  await changeAfterSalesStatus(admin, { id: req.id, to: "approved", version: 1 });
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } });
  return { ...o, requestId: req.id, orderItemId: item.id, item };
}
async function received(qty = 5, got = qty) {
  const r = await approvedReturn(qty);
  const rc = await authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: qty }] });
  const ri = await db.returnItem.findFirstOrThrow({ where: { returnCaseId: rc.id } });
  await receiveReturn(admin, { returnCaseId: rc.id, version: 1, items: [{ returnItemId: ri.id, quantityReceived: got }] });
  return { ...r, returnCaseId: rc.id, returnItemId: ri.id };
}

beforeAll(async () => {
  await truncateAll(); await setupStore(); A.id = await customer(A.email); B.id = await customer(B.email);
  setLogisticsProvidersForTests([new FixtureLogisticsProvider()]);
}, 120_000);
beforeEach(() => { resetAfterSalesLimiterForTests(A.id); setFailRefund(false); gatewayCalls.refund.length = 0; });
afterAll(async () => { setLogisticsProvidersForTests(null); setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("25.3 — autorizar devolução", () => {
  it("aprovar a solicitação NÃO cria devolução; autorizar cria (idempotente), sem etiqueta, estorno ou estoque", async () => {
    const r = await approvedReturn(5);
    expect(await db.returnCase.count({ where: { afterSalesRequestId: r.requestId } })).toBe(0);
    const stock0 = await onHand();
    const a1 = await authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 2 }] });
    const a2 = await authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 2 }] });
    expect(a1).toMatchObject({ created: true }); expect(a2).toEqual({ id: a1.id, created: false });
    expect(await db.returnShipment.count({ where: { returnCaseId: a1.id } })).toBe(0);
    expect(await db.paymentRefund.count({ where: { orderId: r.orderId } })).toBe(0);
    expect(await onHand()).toBe(stock0);
    expect(await db.auditLog.count({ where: { action: "return.authorized", entityId: a1.id } })).toBe(1);
  });
  it("duas autorizações simultâneas → UMA devolução", async () => {
    const r = await approvedReturn(3);
    const rs = await Promise.allSettled([1, 2, 3].map(() => authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 3 }] })));
    expect(await db.returnCase.count({ where: { afterSalesRequestId: r.requestId } })).toBe(1);
    expect(rs.filter((x) => x.status === "fulfilled" && x.value.created)).toHaveLength(1);
  });
  it("quantidade: 0 < q ≤ comprado − já em devolução; item de outro pedido recusado; solicitação não aprovada recusada", async () => {
    const r = await approvedReturn(2);
    await expect(authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 3 }] })).rejects.toThrow(/máximo 2/);
    await expect(authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 0 }] })).rejects.toThrow();
    const other = await orderFor(A.id, A.email, "paid");
    const otherItem = await db.orderItem.findFirstOrThrow({ where: { orderId: other.orderId } });
    await expect(authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: otherItem.id, quantity: 1 }] })).rejects.toThrow(/Item do pedido/);
    const o = await orderFor(A.id, A.email, "delivered");
    const pend = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "return", reason: "other" });
    const it = await db.orderItem.findFirstOrThrow({ where: { orderId: o.orderId } });
    await expect(authorizeReturn(admin, { requestId: pend.id, items: [{ orderItemId: it.id, quantity: 1 }] })).rejects.toThrow(/Aprove/);
  });
  it("mass assignment: status/estoque/estorno vindos do navegador são recusados; leitor não autoriza", async () => {
    const r = await approvedReturn(1);
    await expect(authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 1 }], status: "resolved" })).rejects.toThrow();
    await expect(authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 1, restock: true }] })).rejects.toThrow();
    await expect(authorizeReturn(leitor, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 1 }] })).rejects.toThrow();
  });
});

describe("25.3 — envio reverso", () => {
  it("etiqueta pelo provider: UMA por devolução (clique duplo/concorrência), privada, só o dono baixa", async () => {
    const r = await approvedReturn(1);
    const rc = await authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 1 }] });
    const rs = await Promise.allSettled([k(), k(), k()].map((key) => createReturnShipment(admin, { mode: "provider", returnCaseId: rc.id, providerId: "fixture", idempotencyKey: key })));
    expect(rs.every((x) => x.status === "fulfilled")).toBe(true);
    const live = await db.returnShipment.findMany({ where: { returnCaseId: rc.id, status: { not: "cancelled" } } });
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ source: "test_fixture", trackingCode: expect.stringMatching(/^REVTESTE[0-9A-F]{6}BR$/) });
    expect(live[0].labelStorageKey).toMatch(/^returns\//);
    const mine = await readReturnLabel({ customerId: A.id }, live[0].id);
    expect(mine?.contentType).toBe("application/pdf"); expect(mine?.body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(await readReturnLabel({ customerId: B.id }, live[0].id)).toBeNull();               // IDOR
    const pub = await getReturnForCustomer(A.id, r.orderId);
    expect(JSON.stringify(pub)).not.toMatch(/labelStorageKey|returns\/|internalNote/);
    expect(await getReturnForCustomer(B.id, r.orderId)).toEqual([]);
  });
});

describe("25.4 — recebimento e inspeção", () => {
  it("receber NÃO mexe em estoque nem estorna; divergência (esperado 5, chegou 4) registrada como veio", async () => {
    const stock0 = await onHand();
    const r = await received(5, 4);
    const ri = await db.returnItem.findUniqueOrThrow({ where: { id: r.returnItemId } });
    expect(ri).toMatchObject({ quantityExpected: 5, quantityReceived: 4 });
    expect((await db.returnCase.findUniqueOrThrow({ where: { id: r.returnCaseId } })).status).toBe("received");
    expect(await onHand()).toBe(stock0 - 500);                                                 // só a venda do pedido novo (5 × 100)
    expect(await db.paymentRefund.count({ where: { orderId: r.orderId } })).toBe(0);
  });
  it("receber duas vezes (retry/2 abas) não duplica; recebido > comprado recusado", async () => {
    const r = await approvedReturn(2);
    const rc = await authorizeReturn(admin, { requestId: r.requestId, items: [{ orderItemId: r.orderItemId, quantity: 2 }] });
    const ri = await db.returnItem.findFirstOrThrow({ where: { returnCaseId: rc.id } });
    await expect(receiveReturn(admin, { returnCaseId: rc.id, version: 1, items: [{ returnItemId: ri.id, quantityReceived: 9 }] })).rejects.toThrow(/maior que a comprada/);
    const rs = await Promise.all([1, 2].map(() => receiveReturn(admin, { returnCaseId: rc.id, version: 1, items: [{ returnItemId: ri.id, quantityReceived: 2 }] })));
    expect(rs.filter((x) => x.changed)).toHaveLength(1);
    expect(await db.auditLog.count({ where: { action: "return.received", entityId: rc.id } })).toBe(1);
  });
  it("inspeção sem decisão não mexe no estoque; restock cria UM movimento `return_` (retry não duplica); danificado não soma", async () => {
    const r = await received(5, 4);
    const before = await onHand();
    await inspectReturnItem(admin, { returnItemId: r.returnItemId, condition: "opened", decisions: [], idempotencyKey: k() });
    expect(await onHand()).toBe(before);
    const key = k();
    await inspectReturnItem(admin, { returnItemId: r.returnItemId, condition: "opened", decisions: [{ kind: "restock", quantity: 2 }, { kind: "damaged", quantity: 1 }], idempotencyKey: key });
    await inspectReturnItem(admin, { returnItemId: r.returnItemId, condition: "opened", decisions: [{ kind: "restock", quantity: 2 }, { kind: "damaged", quantity: 1 }], idempotencyKey: key });
    expect(await onHand()).toBe(before + 200);                                                  // 2 pacotes × 100 unidades, uma vez só
    expect(await db.inventoryMovement.count({ where: { referenceType: "return_decision" } })).toBeGreaterThanOrEqual(1);
    expect((await db.returnCase.findUniqueOrThrow({ where: { id: r.returnCaseId } })).status).toBe("inspecting");   // 1 sem decisão
    await expect(inspectReturnItem(admin, { returnItemId: r.returnItemId, decisions: [{ kind: "restock", quantity: 2 }], idempotencyKey: k() })).rejects.toThrow(/mais que o recebido/);
    await inspectReturnItem(admin, { returnItemId: r.returnItemId, decisions: [{ kind: "quarantine", quantity: 1 }], idempotencyKey: k() });
    expect((await db.returnCase.findUniqueOrThrow({ where: { id: r.returnCaseId } })).status).toBe("resolved");
    expect(await onHand()).toBe(before + 200);                                                  // quarentena NÃO é vendável
  });
  it("duas inspeções simultâneas com chaves diferentes nunca passam do recebido", async () => {
    const r = await received(3, 3);
    const before = await onHand();
    const rs = await Promise.allSettled([k(), k(), k()].map((key) => inspectReturnItem(admin, { returnItemId: r.returnItemId, decisions: [{ kind: "restock", quantity: 2 }], idempotencyKey: key })));
    expect(rs.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await onHand()).toBe(before + 200);
  });
  it("quarentena: liberar gera movimento; descartar não; nunca mais do que está em quarentena; estoque precisa de inventory.write", async () => {
    const r = await received(3, 3);
    await inspectReturnItem(admin, { returnItemId: r.returnItemId, decisions: [{ kind: "quarantine", quantity: 3 }], idempotencyKey: k() });
    const before = await onHand();
    await expect(resolveQuarantine(atendimento, { returnItemId: r.returnItemId, kind: "quarantine_release", quantity: 1, idempotencyKey: k() })).rejects.toThrow();   // sem inventory.write
    await expect(resolveQuarantine(estoque, { returnItemId: r.returnItemId, kind: "quarantine_release", quantity: 1, idempotencyKey: k() })).rejects.toThrow();      // sem orders.status
    const key = k();
    await resolveQuarantine(admin, { returnItemId: r.returnItemId, kind: "quarantine_release", quantity: 1, idempotencyKey: key });
    await resolveQuarantine(admin, { returnItemId: r.returnItemId, kind: "quarantine_release", quantity: 1, idempotencyKey: key });
    await resolveQuarantine(admin, { returnItemId: r.returnItemId, kind: "quarantine_discard", quantity: 1, idempotencyKey: k() });
    expect(await onHand()).toBe(before + 100);
    await expect(resolveQuarantine(admin, { returnItemId: r.returnItemId, kind: "quarantine_release", quantity: 2, idempotencyKey: k() })).rejects.toThrow(/Só há 1/);
  });
  it("atendimento inspeciona (condição/danificado) mas não devolve ao vendável", async () => {
    const r = await received(2, 2);
    await expect(inspectReturnItem(atendimento, { returnItemId: r.returnItemId, decisions: [{ kind: "restock", quantity: 1 }], idempotencyKey: k() })).rejects.toThrow();
    await inspectReturnItem(atendimento, { returnItemId: r.returnItemId, condition: "damaged", decisions: [{ kind: "damaged", quantity: 2 }], idempotencyKey: k() });
  });
  it("devolução recebida não pode ser cancelada; autorizada pode (sem etiqueta de provider real)", async () => {
    const r = await received(1, 1);
    await expect(cancelReturn(admin, { returnCaseId: r.returnCaseId, version: 2 })).rejects.toThrow(/recebida/);
    const r2 = await approvedReturn(1);
    const rc = await authorizeReturn(admin, { requestId: r2.requestId, items: [{ orderItemId: r2.orderItemId, quantity: 1 }] });
    expect(await cancelReturn(admin, { returnCaseId: rc.id, version: 1 })).toEqual({ changed: true });
  });
});

describe("25.5 — estorno", () => {
  it("estorno de devolução: só após recebimento; teto = itens RECEBIDOS; parcial; não repõe estoque", async () => {
    const r0 = await approvedReturn(4);
    const rc0 = await authorizeReturn(admin, { requestId: r0.requestId, items: [{ orderItemId: r0.orderItemId, quantity: 4 }] });
    await expect(requestRefund(admin, { orderId: r0.orderId, reason: "return", returnCaseId: rc0.id, idempotencyKey: k() })).rejects.toThrow(/recebimento/);
    const r = await received(4, 3);
    const ceiling = (await returnRefundCeiling(r.returnCaseId)).cents;
    // 3 de 4 recebidos; devolução no prazo de arrependimento → + a parte proporcional do frete de ida (R$ 25,00 — R-107)
    const items = Math.floor((r.item.totalCents * 3) / 4);
    expect(ceiling).toBe(items + Math.floor((2500 * items) / r.item.totalCents));
    const stock = await onHand();
    await expect(requestRefund(admin, { orderId: r.orderId, reason: "return", returnCaseId: r.returnCaseId, amountCents: ceiling + 1, idempotencyKey: k() })).rejects.toThrow(/máximo/);
    const p1 = await requestRefund(admin, { orderId: r.orderId, reason: "return", returnCaseId: r.returnCaseId, amountCents: 1000, idempotencyKey: k() });
    expect(p1).toMatchObject({ status: "succeeded", amountCents: 1000 });
    const p2 = await requestRefund(admin, { orderId: r.orderId, reason: "return", returnCaseId: r.returnCaseId, idempotencyKey: k() });   // o resto do teto
    expect(p2.amountCents).toBe(ceiling - 1000);
    await expect(requestRefund(admin, { orderId: r.orderId, reason: "return", returnCaseId: r.returnCaseId, idempotencyKey: k() })).rejects.toThrow(/disponível/);
    expect(await onHand()).toBe(stock);                                                         // estorno ≠ reposição
    expect((await db.payment.findFirstOrThrow({ where: { orderId: r.orderId } })).status).toBe("partially_refunded");
  });
  it("clique duplo (mesma chave) = UM estorno no gateway; concorrência com chaves diferentes nunca passa do pago", async () => {
    const o = await orderFor(A.id, A.email, "paid", 2);
    const key = k();
    const [x, y] = await Promise.all([1, 2].map(() => requestRefund(admin, { orderId: o.orderId, reason: "adjustment", amountCents: 3000, idempotencyKey: key })));
    expect(x.refundId).toBe(y.refundId);
    expect(gatewayCalls.refund).toHaveLength(1);
    const paid = (await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).amountCents;
    const rs = await Promise.allSettled([1, 2, 3].map(() => requestRefund(admin, { orderId: o.orderId, reason: "adjustment", amountCents: paid - 3000, idempotencyKey: k() })));
    expect(rs.filter((z) => z.status === "fulfilled")).toHaveLength(1);
    const s = (await refundSummary(o.orderId))!;
    expect(s.active).toBe(paid);
  });
  it("falha do gateway: nada devolvido, teto liberado; sem gateway configurado → pendente manual (nunca sucesso inventado)", async () => {
    const o = await orderFor(A.id, A.email, "paid");
    setFailRefund(true);
    const f = await requestRefund(admin, { orderId: o.orderId, reason: "adjustment", amountCents: 500, idempotencyKey: k() });
    expect(f.status).toBe("failed");
    expect((await refundSummary(o.orderId))!.active).toBe(0);
    setFailRefund(false);
    await db.payment.updateMany({ where: { orderId: o.orderId }, data: { externalId: null } });     // sem id no gateway → manual
    const m = await requestRefund(admin, { orderId: o.orderId, reason: "adjustment", amountCents: 700, idempotencyKey: k() });
    expect(m.status).toBe("manual_pending");
    expect((await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).status).toBe("approved");   // nada concluído
    await expect(confirmManualRefund(atendimento, m.refundId)).rejects.toThrow(/refunds.execute/);           // 26A.0: atendimento não confirma dinheiro
    await confirmManualRefund(admin, m.refundId); await confirmManualRefund(admin, m.refundId);
    expect((await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } })).status).toBe("partially_refunded");
    expect(await db.auditLog.count({ where: { action: "refund.manual_confirmed" } })).toBeGreaterThanOrEqual(1);
  });
  it("trigger do banco barra estorno além do pago mesmo sem o serviço", async () => {
    const o = await orderFor(A.id, A.email, "paid");
    const p = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    await expect(db.paymentRefund.create({ data: { paymentId: p.id, orderId: o.orderId, amountCents: p.amountCents + 1, status: "succeeded", mode: "manual", reason: "adjustment", idempotencyKey: k() } })).rejects.toThrow(/ultrapassaria/);
  });
  it("RBAC: sem refunds.execute não estorna", async () => {
    const o = await orderFor(A.id, A.email, "paid");
    await expect(requestRefund(estoque, { orderId: o.orderId, reason: "adjustment", idempotencyKey: k() })).rejects.toThrow();
    await expect(requestRefund(atendimento, { orderId: o.orderId, reason: "adjustment", idempotencyKey: k() })).rejects.toThrow(/refunds.execute/); // 26A.0
  });
});

describe("25.5 — executar cancelamento", () => {
  it("não pago: cancela o pedido, libera reserva, conclui a solicitação; repetir é no-op", async () => {
    const o = await orderFor(A.id, A.email, "awaiting_payment");
    const req = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    await expect(executeCancellation(admin, { requestId: req.id, idempotencyKey: k() }, SEM_REAUT)).rejects.toThrow(/Aprove/);
    await changeAfterSalesStatus(admin, { id: req.id, to: "approved", version: 1 });
    expect(await executeCancellation(admin, { requestId: req.id, idempotencyKey: k() }, SEM_REAUT)).toEqual({ kind: "cancelled" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("cancelled");
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("completed");
    expect(await db.stockReservation.count({ where: { orderId: o.orderId, status: "active" } })).toBe(0);
    expect(await executeCancellation(admin, { requestId: req.id, idempotencyKey: k() }, SEM_REAUT)).toEqual({ kind: "already_done" });
  });
  it("pago, não expedido: estorno TOTAL pelo ledger → pedido estornado, venda volta ao estoque (mercadoria não saiu)", async () => {
    const o = await orderFor(A.id, A.email, "preparing", 2);
    const stockPaid = await onHand();
    const req = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "delay" });
    await changeAfterSalesStatus(admin, { id: req.id, to: "approved", version: 1 });
    const key = k();
    const out = await executeCancellation(admin, { requestId: req.id, idempotencyKey: key }, SEM_REAUT);
    expect(out).toMatchObject({ kind: "refund", refund: { status: "succeeded" } });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("refunded");
    expect(await onHand()).toBe(stockPaid + 200);
    expect((await db.afterSalesRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("completed");
    expect(await executeCancellation(admin, { requestId: req.id, idempotencyKey: key }, SEM_REAUT)).toEqual({ kind: "already_done" });
    expect(gatewayCalls.refund).toHaveLength(1);
  });
  it("mercadoria já saiu: execução recusada (caminho = devolução); estorno de pedido expedido não repõe estoque", async () => {
    const o = await orderFor(A.id, A.email, "shipped");
    const req = await db.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: A.id, type: "cancel", reason: "other", status: "approved" } });   // corrida antiga simulada
    await expect(executeCancellation(admin, { requestId: req.id, idempotencyKey: k() }, SEM_REAUT)).rejects.toThrow(/devolução/);
    const stock = await onHand();
    await requestRefund(admin, { orderId: o.orderId, reason: "adjustment", idempotencyKey: k() });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("refunded");
    expect(await onHand()).toBe(stock);
  });
});
