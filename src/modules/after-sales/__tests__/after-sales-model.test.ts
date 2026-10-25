import { describe, expect, it } from "vitest";
import { afterSalesBanner, canRequest, firstDelivery, knownDeliveryAt, publicHistory, requestedBeforeDelivery, trackingUrl } from "../after-sales-model";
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
  it("R-103 (revisão do PR #48, M-1): pedido estornado, cancelado ou não pago com envio postado NÃO oferece desistência", () => {
    for (const status of ["refunded", "cancelled", "awaiting_payment"] as const) {
      for (const shipmentStatus of ["posted", "in_transit"]) {
        expect(canRequest("return", { ...base, status, shipmentStatus })).toMatchObject({ allowed: false });
        expect(canRequest("return", { ...base, status, shipmentStatus }).beforeDelivery).toBeFalsy();
        expect(canRequest("cancel", { ...base, status, shipmentStatus }).reason ?? "").not.toMatch(/Desistir/);
      }
    }
  });
  it("R-103: \"pedida antes da entrega\" é derivada — criada antes da PRIMEIRA data de entrega (envio ou pedido), só com motivo de desistência", () => {
    const d = (s: string) => new Date(s);
    const req = (createdAt: string, reason = "changed_mind", type = "return") => ({ type, reason, createdAt: d(createdAt) });
    expect(requestedBeforeDelivery(req("2026-10-10T10:00:00Z"), null)).toBe(true);
    expect(requestedBeforeDelivery(req("2026-10-10T10:00:00Z"), d("2026-10-12T10:00:00Z"))).toBe(true);
    expect(requestedBeforeDelivery(req("2026-10-13T10:00:00Z"), d("2026-10-12T10:00:00Z"))).toBe(false);
    expect(requestedBeforeDelivery(req("2026-10-10T10:00:00Z", "changed_mind", "cancel"), null)).toBe(false);
    // revisão do PR #48 (M-2): troca, danificado e produto diferente nunca são desistência a caminho
    for (const reason of ["exchange", "damaged", "wrong_product"]) expect(requestedBeforeDelivery(req("2026-10-10T10:00:00Z", reason), null)).toBe(false);
    // a entrega pelo rastreio (envio) vale mesmo que o pedido só seja marcado "entregue" depois
    const envio = d("2026-10-11T10:00:00Z"); const pedido = d("2026-10-14T10:00:00Z");
    expect(firstDelivery(pedido, envio)).toEqual(envio);
    expect(firstDelivery(null, undefined)).toBeNull();
    expect(requestedBeforeDelivery(req("2026-10-12T10:00:00Z"), firstDelivery(pedido, envio))).toBe(false);
    // revisão independente do #135: fonte única — TODOS os envios, não só o mais recente (reenvio entregue depois do 1º)
    const reenvio = d("2026-10-20T10:00:00Z");
    expect(knownDeliveryAt(null, [{ deliveredAt: reenvio }, { deliveredAt: envio }])).toEqual(envio);
    expect(knownDeliveryAt(pedido, [{ deliveredAt: null }])).toEqual(pedido);
    expect(knownDeliveryAt(null, [])).toBeNull();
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
