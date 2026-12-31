import { describe, expect, it } from "vitest";
import { canPrepareShipment } from "../shipment-prep";

const ok = { status: "paid", pickup: false, cancelRequested: false, stockBlocked: false };

describe("quando o pedido ainda aceita preparar o envio (quadros de preço e de etiqueta)", () => {
  it("pago, em preparação ou enviado; entregue, cancelado e não pago não", () => {
    for (const s of ["paid", "preparing", "shipped"]) expect(canPrepareShipment({ ...ok, status: s }), s).toBe(true);
    for (const s of ["awaiting_payment", "delivered", "cancelled", "refunded"]) expect(canPrepareShipment({ ...ok, status: s }), s).toBe(false);
  });
  it("retirada e pagamento sem estoque bloqueiam", () => {
    expect(canPrepareShipment({ ...ok, pickup: true })).toBe(false);
    expect(canPrepareShipment({ ...ok, stockBlocked: true })).toBe(false);
  });
  it("cancelamento em andamento bloqueia antes do envio; depois de enviado não", () => {
    expect(canPrepareShipment({ ...ok, cancelRequested: true })).toBe(false);
    expect(canPrepareShipment({ ...ok, status: "shipped", cancelRequested: true })).toBe(true);
  });
});
