import { describe, expect, it } from "vitest";
import { deadlineText, deliveryLabel, headline, itemLine, paymentLabel, pendingAction, steps, timeline, type ViewInput } from "../order-view";

const T0 = new Date("2026-09-10T12:00:00Z");
const base: ViewInput = { status: "awaiting_payment", placedAt: T0, paidAt: null, shippedAt: null, deliveredAt: null, cancelledAt: null, payment: null, shipment: null, shippingSelected: { displayName: "Envio", etaDays: 3, priceStatus: "quoted" } };
const at = (h: number) => new Date(T0.getTime() + h * 3_600_000);

describe("24B.2 — situação do pedido para o cliente", () => {
  it("aguardando pagamento: ação destacada; envio só depois; nada marcado como feito além do pedido", () => {
    expect(headline(base)).toEqual({ label: "Aguardando pagamento", tone: "warning" });
    expect(pendingAction(base)?.label).toBe("Pagamento pendente");
    expect(paymentLabel(base).label).toBe("Pendente");
    expect(deliveryLabel(base).label).toBe("Após o pagamento");
    expect(steps(base).map((s) => s.state)).toEqual(["done", "current", "todo", "todo", "todo"]);
    expect(timeline(base).map((e) => e.label)).toEqual(["Pedido realizado"]);
  });
  it("em preparação: pago ✓, preparação em andamento; 'em preparação' NÃO vira evento com data (não existe data real)", () => {
    const o: ViewInput = { ...base, status: "preparing", paidAt: at(2), payment: { status: "approved", method: "pix" } };
    expect(headline(o).label).toBe("Em preparação");
    expect(paymentLabel(o)).toMatchObject({ label: "Pago", method: "PIX" });
    expect(deliveryLabel(o).label).toBe("Aguardando envio");
    expect(steps(o).map((s) => s.state)).toEqual(["done", "done", "current", "todo", "todo"]);
    expect(timeline(o).map((e) => e.label)).toEqual(["Pedido realizado", "Pagamento confirmado"]);
    expect(pendingAction(o)).toBeNull();
  });
  it("em transporte com rastreio real; entregue só quando há data de entrega", () => {
    const s: ViewInput = { ...base, status: "shipped", paidAt: at(2), shippedAt: at(26), payment: { status: "approved", method: "pix" },
      shipment: { status: "in_transit", trackingCode: "TESTE123BR", provider: "X", serviceName: "Y", postedAt: at(26), deliveredAt: null } };
    expect(headline(s).label).toBe("Em transporte");
    expect(deliveryLabel(s).label).toBe("Em trânsito");
    expect(steps(s).map((x) => x.state)).toEqual(["done", "done", "done", "done", "current"]);
    expect(timeline(s).map((e) => e.label)).toEqual(["Pedido realizado", "Pagamento confirmado", "Postado na transportadora"]);
    const d: ViewInput = { ...s, status: "delivered", deliveredAt: at(90), shipment: { ...s.shipment!, status: "delivered", deliveredAt: at(90) } };
    expect(headline(d)).toEqual({ label: "Entregue", tone: "success" });
    expect(timeline(d).at(-1)?.label).toBe("Entregue");
    expect(deadlineText(d)).toBeNull();
  });
  it("cancelado interrompe as etapas seguintes; nunca 'grátis' nem previsão inventada", () => {
    const c: ViewInput = { ...base, status: "cancelled", cancelledAt: at(40), payment: { status: "cancelled", method: "boleto" } };
    expect(headline(c).label).toBe("Cancelado");
    expect(steps(c).slice(1).map((s) => s.state)).toEqual(["stopped", "stopped", "stopped", "stopped"]);
    expect(deadlineText(c)).toBeNull();
    expect(deadlineText({ ...base, shippingSelected: { etaDays: null } })).toBeNull();
    expect(deadlineText(base)).toMatch(/Até 3 dias úteis/);
  });
  it("itens pelo snapshot: pacotes × embalagem e total físico; unitário conta unidades", () => {
    expect(itemLine({ quantity: 2, packQtySnapshot: 500, offerLabelSnapshot: "500 unidades" })).toEqual({ qty: "2 pacotes × 500 unidades", units: "1.000 unidades" });
    expect(itemLine({ quantity: 3, packQtySnapshot: 1, offerLabelSnapshot: "Unidade" })).toEqual({ qty: "3 unidades", units: null });
  });
});
