import { describe, expect, it } from "vitest";
import { afterSalesBanner, canRequest, publicHistory, requestedBeforeDelivery, trackingUrl } from "../after-sales-model";
import { nextInfo, steps, timeline, type ViewInput } from "@/modules/customers/order-view";

const base = { shipmentStatus: null, deliveredAt: null, active: [] as { type: string; status: string }[] };

describe("elegibilidade (só quando dá para PEDIR — nunca aprova nada)", () => {
  it("cancelamento: antes de sair; não depois de postado/entregue/encerrado", () => {
    for (const s of ["awaiting_payment", "paid", "preparing"] as const) expect(canRequest("cancel", { ...base, status: s }).allowed).toBe(true);
    expect(canRequest("cancel", { ...base, status: "preparing", shipmentStatus: "label_created" }).allowed).toBe(true);
    expect(canRequest("cancel", { ...base, status: "preparing", shipmentStatus: "posted" }).allowed).toBe(false);
    for (const s of ["shipped", "delivered", "cancelled", "refunded"] as const) expect(canRequest("cancel", { ...base, status: s }).allowed).toBe(false);
  });
  it("devolução: entregue (e, desde o R-103, a caminho); prazo do aviso é informativo (não bloqueia)", () => {
    expect(canRequest("return", { ...base, status: "preparing" }).allowed).toBe(false);
    const now = new Date("2026-09-25T12:00:00Z");
    const recente = canRequest("return", { ...base, status: "delivered", deliveredAt: new Date("2026-09-22T12:00:00Z") }, now);
    expect(recente).toMatchObject({ allowed: true }); expect(recente.note).toBeUndefined();
    const antiga = canRequest("return", { ...base, status: "delivered", deliveredAt: new Date("2026-09-01T12:00:00Z") }, now);
    expect(antiga.allowed).toBe(true); expect(antiga.note).toMatch(/será analisada/);
  });
  it("R-103: pedido a caminho → desistência pelo site (devolução pedida ANTES da entrega)", () => {
    expect(canRequest("return", { ...base, status: "shipped", shipmentStatus: "in_transit" })).toMatchObject({ allowed: true, beforeDelivery: true });
    expect(canRequest("return", { ...base, status: "shipped" })).toMatchObject({ allowed: true, beforeDelivery: true });
    expect(canRequest("return", { ...base, status: "preparing", shipmentStatus: "posted" })).toMatchObject({ allowed: true, beforeDelivery: true });   // postado, pedido ainda "em preparação"
    for (const s of ["returned", "lost"]) expect(canRequest("return", { ...base, status: "shipped", shipmentStatus: s }).allowed).toBe(false);   // atendimento cuida
    for (const s of ["awaiting_payment", "paid", "preparing"] as const) expect(canRequest("return", { ...base, status: s }).allowed).toBe(false);  // ainda não saiu: é cancelamento
    expect(canRequest("return", { ...base, status: "delivered", deliveredAt: new Date() }).beforeDelivery).toBeFalsy();
    expect(canRequest("cancel", { ...base, status: "shipped" }).reason).toMatch(/Desistir da compra/);
    expect(canRequest("cancel", { ...base, status: "preparing", shipmentStatus: "posted" }).reason).toMatch(/Desistir da compra/);
  });
  it("R-103: \"pedida antes da entrega\" é derivada — criada antes da data de entrega, ou pedido ainda não entregue", () => {
    const d = (s: string) => new Date(s);
    expect(requestedBeforeDelivery("return", d("2026-10-10T10:00:00Z"), null)).toBe(true);
    expect(requestedBeforeDelivery("return", d("2026-10-10T10:00:00Z"), d("2026-10-12T10:00:00Z"))).toBe(true);
    expect(requestedBeforeDelivery("return", d("2026-10-13T10:00:00Z"), d("2026-10-12T10:00:00Z"))).toBe(false);
    expect(requestedBeforeDelivery("cancel", d("2026-10-10T10:00:00Z"), null)).toBe(false);
  });
  it("já existe solicitação ativa do mesmo tipo → não mostra de novo", () => {
    expect(canRequest("cancel", { ...base, status: "paid", active: [{ type: "cancel", status: "under_review" }] }).allowed).toBe(false);
    expect(canRequest("cancel", { ...base, status: "paid", active: [{ type: "cancel", status: "rejected" }] }).allowed).toBe(true);
  });
});

describe("apresentação sem inventar", () => {
  it("histórico do cliente: só natureza do fato + data (nada de nota/autor)", () => {
    const h = publicHistory([{ action: "after_sales.created", createdAt: new Date(1), after: {} }, { action: "after_sales.status.under_review", createdAt: new Date(2), after: { note: "x" } }, { action: "email.sent.after_sales.open", createdAt: new Date(3), after: {} }]);
    expect(h.map((x) => x.label)).toEqual(["Solicitação recebida", "Em análise"]);
    expect(afterSalesBanner({ type: "cancel", status: "under_review" })?.title).toBe("Cancelamento: em análise");
  });
  it("rastreio: sem transportadora confirmada na lista segura não há link (sem open redirect)", () => {
    expect(trackingUrl("Correios", "AB123456789BR")).toBeNull();
    expect(trackingUrl("https://site-malicioso.example", "x")).toBeNull();
  });
  it("preparação não ganha horário; envio sem rastreio não vira 'em trânsito'; entrega só com data real", () => {
    const o: ViewInput = { status: "preparing", placedAt: new Date(1), paidAt: new Date(2), shippedAt: null, deliveredAt: null, cancelledAt: null,
      payment: { status: "approved", method: "pix" }, shipment: null, shippingSelected: null };
    expect(timeline(o).map((e) => e.label)).toEqual(["Pedido realizado", "Pagamento confirmado"]);
    expect(steps(o).find((s) => s.key === "preparing")?.state).toBe("current");
    const enviado: ViewInput = { ...o, status: "shipped", shippedAt: new Date(3), shipment: { status: "posted", trackingCode: null, provider: "X", serviceName: "Y", postedAt: new Date(3), deliveredAt: null } };
    expect(nextInfo(enviado)).toBe("Seu pedido foi enviado.");
    expect(timeline(enviado).map((e) => e.label)).toEqual(["Pedido realizado", "Pagamento confirmado", "Pedido enviado"]);
  });
});
