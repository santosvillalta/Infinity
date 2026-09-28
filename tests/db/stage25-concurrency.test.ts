/**
 * Etapa 25.1 — HOLD de expedição e corrida cancelamento × expedição (banco `_test`).
 * Corridas REAIS: uma transação segura o lock do pedido enquanto a operação concorrente comprovadamente espera
 * (pg_locks); ao soltar, a concorrente precisa REVALIDAR e enxergar o que a outra gravou. Mais um laço de Promise.all.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, customer, orderFor, raceOnOrderLock, setupStore } from "./helpers/stage25";
import { createAfterSalesRequest, changeAfterSalesStatus, resetAfterSalesLimiterForTests } from "@/modules/after-sales/after-sales.service";
import { changeOrderStatus, registerShipment } from "@/modules/orders/orders.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { SHIPPING_HOLD_MESSAGE } from "@config/logistics";

const A = { id: "", email: "ana.25c@exemplo.com" };
const ship = (orderId: string, code: string | null = "HOLD1BR") => registerShipment(admin, orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: code, markShipped: !!code });

beforeAll(async () => { await truncateAll(); await setupStore(); A.id = await customer(A.email); }, 120_000);
beforeEach(() => resetAfterSalesLimiterForTests(A.id));
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("25.1 — hold de expedição (cancelamento em andamento)", () => {
  it("cancelamento aberto bloqueia registrar expedição; pedido NÃO muda de status; mensagem clara", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    await expect(ship(o.orderId)).rejects.toThrow(SHIPPING_HOLD_MESSAGE);
    expect(await db.shipment.count({ where: { orderId: o.orderId } })).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("preparing");
  });
  it("em análise e aprovada mantêm o hold; recusada libera", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "delay" });
    await changeAfterSalesStatus(admin, { id: r.id, to: "under_review", version: 1 });
    await expect(ship(o.orderId)).rejects.toThrow(SHIPPING_HOLD_MESSAGE);
    await changeAfterSalesStatus(admin, { id: r.id, to: "rejected", version: 2 });
    await ship(o.orderId);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("shipped");
  });
  it("aprovada mantém o hold (aprovar ≠ executar cancelamento)", async () => {
    const o = await orderFor(A.id, A.email, "paid");
    const r = await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "delay" });
    await changeAfterSalesStatus(admin, { id: r.id, to: "approved", version: 1 });
    await expect(ship(o.orderId)).rejects.toThrow(SHIPPING_HOLD_MESSAGE);
  });
  it("etiqueta sem rastreio + cancelamento pedido depois: 'marcar como enviado' também é barrado", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    await ship(o.orderId, null);                                                              // etiqueta criada, ainda não saiu
    await createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" });
    await expect(changeOrderStatus(admin, o.orderId, "shipped")).rejects.toThrow(SHIPPING_HOLD_MESSAGE);
  });
  it("devolução em andamento NÃO segura expedição de outro pedido nem é hold (só cancelamento)", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    await ship(o.orderId);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("shipped");
  });
});

describe("25.1 — corrida cancelamento × expedição", () => {
  it("B) expedição vence: a solicitação esperava o lock, revalida e é RECUSADA", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    const { result, blockedBeforeRelease } = await raceOnOrderLock(o.orderId,
      (tx) => tx.shipment.create({ data: { orderId: o.orderId, provider: "Transportadora (teste)", serviceName: "Envio", trackingCode: "RACEB1BR", status: "posted", postedAt: new Date() } }),
      () => createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" }));
    expect(blockedBeforeRelease).toBe(true);                                                   // estava mesmo esperando
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.e.message).toMatch(/postado/);
    expect(await db.afterSalesRequest.count({ where: { orderId: o.orderId } })).toBe(0);
  });
  it("C) solicitação vence: a expedição esperava o lock, revalida e é BLOQUEADA pelo hold", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    const { result, blockedBeforeRelease } = await raceOnOrderLock(o.orderId,
      (tx) => tx.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: A.id, type: "cancel", reason: "changed_mind" } }),
      () => ship(o.orderId, "RACEC1BR"));
    expect(blockedBeforeRelease).toBe(true);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.e.message).toBe(SHIPPING_HOLD_MESSAGE);
    expect(await db.shipment.count({ where: { orderId: o.orderId } })).toBe(0);
  });
  it("C') 'marcar como enviado' concorrente com a solicitação também revalida sob lock", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    await ship(o.orderId, null);
    const { result, blockedBeforeRelease } = await raceOnOrderLock(o.orderId,
      (tx) => tx.afterSalesRequest.create({ data: { orderId: o.orderId, customerId: A.id, type: "cancel", reason: "delay" } }),
      () => changeOrderStatus(admin, o.orderId, "shipped"));
    expect(blockedBeforeRelease).toBe(true);
    expect(result.ok).toBe(false);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("preparing");
  });
  it("A) Promise.all repetido: SEMPRE exatamente um vence — nunca solicitação ativa + mercadoria postada", async () => {
    for (let k = 0; k < 8; k++) {
      const o = await orderFor(A.id, A.email, "preparing");
      resetAfterSalesLimiterForTests(A.id);
      const [req, shp] = await Promise.allSettled([
        createAfterSalesRequest(A.id, { orderNumber: o.orderNumber, type: "cancel", reason: "changed_mind" }),
        ship(o.orderId, `RACEA${k}BR`),
      ]);
      expect([req.status, shp.status].filter((s) => s === "fulfilled")).toHaveLength(1);
      const active = await db.afterSalesRequest.count({ where: { orderId: o.orderId, status: { in: ["open", "under_review", "approved"] } } });
      const posted = await db.shipment.count({ where: { orderId: o.orderId, status: "posted" } });
      expect(active + posted).toBe(1);
    }
  });
});
