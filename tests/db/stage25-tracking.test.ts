/**
 * Etapa 25.2 — sincronização de rastreio (banco `_test`, provider de teste injetado — nada sai da máquina).
 * Dedupe, falha preservando o último estado, cooldown atômico, capacidade ausente, timeout, só-para-frente, pedido intocado.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, customer, leitor, orderFor, setupStore } from "./helpers/stage25";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { registerShipment } from "@/modules/orders/orders.service";
import { setLogisticsProvidersForTests } from "@/modules/shipping/logistics.registry";
import { refreshTrackingAsAdmin, resetTrackingLimiterForTests, setTrackingTimeoutForTests, syncPendingTracking, syncTracking, trackingEventsFor } from "@/modules/shipping/tracking.service";
import { FixtureLogisticsProvider } from "@/integrations/shipping/fixture/fixture-logistics";
import { MelhorEnvioLogistics } from "@/integrations/shipping/melhorenvio/melhorenvio-logistics";
import type { LogisticsProvider } from "@/modules/shipping/ports/logistics-provider";

const A = { id: "", email: "ana.25t@exemplo.com" };
let calls = 0;
const counting: LogisticsProvider = Object.assign(new FixtureLogisticsProvider(), { id: "contador" });
const origTrack = counting.track!.bind(counting);
counting.track = async (ref, signal) => { calls += 1; return origTrack(ref, signal); };

async function shippedWith(code: string, provider = "contador") {
  const o = await orderFor(A.id, A.email, "preparing");
  const s = await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: code, markShipped: true, trackingProvider: provider });
  return { ...o, shipmentId: s.id };
}

beforeAll(async () => {
  await truncateAll(); await setupStore(); A.id = await customer(A.email);
  setLogisticsProvidersForTests([counting, new MelhorEnvioLogistics()]);
}, 120_000);
beforeEach(() => { calls = 0; resetTrackingLimiterForTests(admin.id); });
afterAll(async () => { setLogisticsProvidersForTests(null); setTrackingTimeoutForTests(null); setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("25.2 — sincronização", () => {
  it("grava eventos normalizados, avança o ENVIO, não mexe no PEDIDO; re-sincronizar não duplica", async () => {
    const o = await shippedWith("TRK1ENTREGUEBR");
    const r1 = await syncTracking({ kind: "shipment", id: o.shipmentId }, { force: true });
    expect(r1).toMatchObject({ status: "synced", added: 4, total: 4 });
    const s = await db.shipment.findUniqueOrThrow({ where: { id: o.shipmentId } });
    expect(s).toMatchObject({ status: "delivered", trackingError: null });
    expect(s.trackingSyncedAt).not.toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("shipped");   // pedido intocado (reconciliador desligado)
    const r2 = await syncTracking({ kind: "shipment", id: o.shipmentId }, { force: true });
    expect(r2).toMatchObject({ status: "synced", added: 0, total: 4 });                                 // dedupe no banco
    const evs = await trackingEventsFor({ kind: "shipment", id: o.shipmentId });
    expect(evs.map((e) => e.status)).toEqual(["delivered", "out_for_delivery", "in_transit", "posted"]);
    expect(evs.every((e) => e.source === "test_fixture")).toBe(true);
  });
  it("falha do provider: mantém eventos e situação anteriores, grava só o CÓDIGO do erro", async () => {
    const o = await shippedWith("TRK2BR");
    await syncTracking({ kind: "shipment", id: o.shipmentId }, { force: true });
    const before = await db.shipment.findUniqueOrThrow({ where: { id: o.shipmentId } });
    await db.shipment.update({ where: { id: o.shipmentId }, data: { trackingCode: "TRK2FALHABR" } });   // provider passa a falhar
    const r = await syncTracking({ kind: "shipment", id: o.shipmentId }, { force: true });
    expect(r).toEqual({ status: "failed", error: "unavailable" });
    const after = await db.shipment.findUniqueOrThrow({ where: { id: o.shipmentId } });
    expect(after).toMatchObject({ status: before.status, trackingError: "unavailable" });
    expect(after.trackingSyncedAt?.getTime()).toBe(before.trackingSyncedAt?.getTime());               // último sucesso preservado
    expect(await db.shipmentTrackingEvent.count({ where: { shipmentId: o.shipmentId } })).toBe(2);
  });
  it("cooldown atômico: 5 chamadas simultâneas → UMA chamada ao provider", async () => {
    const o = await shippedWith("TRK3BR");
    const rs = await Promise.all(Array.from({ length: 5 }, () => syncTracking({ kind: "shipment", id: o.shipmentId })));
    expect(calls).toBe(1);
    expect(rs.filter((r) => r.status === "synced")).toHaveLength(1);
    expect(rs.filter((r) => r.status === "cooldown")).toHaveLength(4);
  });
  it("provider sem capacidade/inexistente: nada é chamado; motivo registrado", async () => {
    const o = await shippedWith("TRK4BR");
    await db.shipment.update({ where: { id: o.shipmentId }, data: { trackingProvider: "melhorenvio" } });
    expect(await syncTracking({ kind: "shipment", id: o.shipmentId }, { force: true })).toEqual({ status: "failed", error: "unsupported" });
    await db.shipment.update({ where: { id: o.shipmentId }, data: { trackingProvider: "sumiu" } });
    expect(await syncTracking({ kind: "shipment", id: o.shipmentId }, { force: true })).toEqual({ status: "failed", error: "not_configured" });
    expect(calls).toBe(0);
  });
  it("timeout: o serviço corta mesmo se o adapter não responder", async () => {
    setTrackingTimeoutForTests(300);
    try {
      const o = await shippedWith("TRK5LENTOBR");
      const t0 = Date.now();
      expect(await syncTracking({ kind: "shipment", id: o.shipmentId }, { force: true })).toEqual({ status: "failed", error: "timeout" });
      expect(Date.now() - t0).toBeLessThan(5_000);
    } finally { setTrackingTimeoutForTests(null); }
  });
  it("sem código ou sem provider: nada acontece", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    const s = await registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: "SEMPROV1BR" });
    expect(await syncTracking({ kind: "shipment", id: s.id })).toEqual({ status: "no_provider" });
  });
  it("expedição só aceita provider de rastreio disponível NESTE ambiente (ME não rastreia → recusado)", async () => {
    const o = await orderFor(A.id, A.email, "preparing");
    await expect(registerShipment(admin, o.orderId, { provider: "Transportadora (teste)", serviceName: "Envio (teste)", trackingCode: "Z1BR", trackingProvider: "melhorenvio" })).rejects.toThrow(/indisponível/);
  });
  it("botão do painel: exige orders.status, audita o resultado (sem código de rastreio no log)", async () => {
    const o = await shippedWith("TRK6BR");
    await expect(refreshTrackingAsAdmin(leitor, { kind: "shipment", id: o.shipmentId })).rejects.toThrow();
    const r = await refreshTrackingAsAdmin(atendimento, { kind: "shipment", id: o.shipmentId });
    expect(r.status).toBe("synced");
    const a = await db.auditLog.findFirstOrThrow({ where: { action: "shipment.tracking.refresh", entityId: o.shipmentId } });
    expect(JSON.stringify(a)).not.toContain("TRK6BR");
  });
  it("job: sincroniza os vivos e respeita o cooldown na 2ª rodada", async () => {
    await shippedWith("TRK7BR");
    const first = await syncPendingTracking();
    expect(first.synced).toBeGreaterThan(0);
    const second = await syncPendingTracking();
    expect(second.synced).toBe(0);
  });
});
