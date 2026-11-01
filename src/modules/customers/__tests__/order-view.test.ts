import { describe, expect, it } from "vitest";
import { CHARGE_IN_PROGRESS_TEXT } from "@config/checkout-pro";
import { attentionOf, deadlineText, deliveryLabel, headline, itemLine, nextInfo, paymentLabel, pendingAction, steps, timeline, type ViewInput } from "../order-view";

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
    // R-183: antes do envio, despacho + transporte; enviado → só o transporte; despacho sem prazo de frete → só o despacho
    const disp: ViewInput = { ...base, status: "paid", shippingSelected: { etaDays: 3, dispatchDays: 15 } };
    expect(deadlineText(disp)).toBe("Despacho em até 15 dias úteis após o pagamento; entrega estimada em até 3 dias úteis após o envio (prazos informados na compra)");
    // M1 da revisão do #190: retirada fala em "pronto para retirar" (a palavra do checkout), nunca "despacho"
    expect(deadlineText({ ...disp, shippingSelected: { provider: "pickup", etaDays: null, dispatchDays: 15 } })).toBe("Pronto para retirar em até 15 dias úteis após o pagamento (prazo informado na compra)");
    expect(deadlineText({ ...disp, status: "shipped" })).toBe("Até 3 dias úteis após o envio (prazo informado na compra)");
    expect(deadlineText({ ...disp, shippingSelected: { etaDays: null, dispatchDays: 1 } })).toBe("Despacho em até 1 dia útil após o pagamento (prazos informados na compra)");
  });
  it("itens pelo snapshot: pacotes × embalagem e total físico; unitário conta unidades", () => {
    expect(itemLine({ quantity: 2, packQtySnapshot: 500, offerLabelSnapshot: "500 unidades" })).toEqual({ qty: "2 pacotes × 500 unidades", units: "1.000 unidades" });
    expect(itemLine({ quantity: 3, packQtySnapshot: 1, offerLabelSnapshot: "Unidade" })).toEqual({ qty: "3 unidades", units: null });
  });
});

describe("R-37 — pagamento sendo confirmado / recebido fora do fluxo normal (cliente)", () => {
  it("cobrança com resultado desconhecido: 'Estamos confirmando seu pagamento' — nunca 'Pendente', 'Recusado' ou 'Pago'; sem ação de pagar", () => {
    const o: ViewInput = { ...base, payment: { status: "pending", method: "pix", creationStatus: "unknown" } };
    expect(headline(o).label).toBe("Confirmando pagamento");
    expect(paymentLabel(o).label).toBe("Confirmando");
    expect(nextInfo(o)).toBe("Estamos confirmando seu pagamento. Não é preciso pagar de novo.");
    expect(pendingAction(o)).toBeNull();
    expect(steps(o)[1].detail).toBe("Confirmando");
  });
  it("pago sem estoque (em análise): não promete envio", () => {
    const o: ViewInput = { ...base, status: "paid", paidAt: at(1), payment: { status: "approved", method: "pix", creationStatus: "created" }, attention: attentionOf([{ kind: "paid_without_stock" }]) };
    expect(headline(o)).toEqual({ label: "Pagamento recebido — em análise", tone: "warning" });
    expect(deliveryLabel(o).label).toBe("Em análise");
    expect(nextInfo(o)).not.toMatch(/preparando/i);
    expect(nextInfo(o)).toMatch(/antes do envio/);
  });
  it("pagamento recebido em pedido cancelado: mensagem humana, sem detalhe interno", () => {
    const o: ViewInput = { ...base, status: "cancelled", cancelledAt: at(1), payment: { status: "approved", method: "pix" }, attention: attentionOf([{ kind: "paid_on_cancelled_order" }]) };
    expect(headline(o).label).toBe("Cancelado — pagamento recebido");
    expect(nextInfo(o)).toMatch(/entrar em contato/);
    expect(attentionOf([{ kind: "unmatched_provider_payment" }])).toBeNull();          // cobrança sem vínculo é assunto interno
  });
  it("cobrança RETIDA pela conferência (held_method / CP-07): sem 'Pagamento pendente' nem ação de pagar — 'Ver detalhes', nunca convite a pagar de novo", () => {
    const o: ViewInput = { ...base, payment: { status: "rejected", method: "credit_card", creationStatus: "created" }, chargeHeld: true };
    expect(pendingAction(o)).toBeNull();
    // M-2 da revisão do #160: texto aprovado da página do pedido (a equipe confere) — NUNCA "estamos confirmando" (retida por meio não vira pagamento)
    expect(headline(o).label).toBe("Pagamento em conferência");
    expect(nextInfo(o)).toBe(`${CHARGE_IN_PROGRESS_TEXT.held.title} Não pague de novo.`);
    expect(nextInfo(o)).not.toMatch(/confirmando/i);
    expect(paymentLabel(o).label).toBe("Em conferência");
    expect(steps(o).find((s) => s.key === "payment")?.detail).toBe("Em conferência");
    // sem cobrança retida, o comportamento de sempre
    expect(pendingAction({ ...base, chargeHeld: false })?.label).toBe("Pagamento pendente");
    // retida só vale enquanto aguarda pagamento: pedido pago não muda
    const paid: ViewInput = { ...base, status: "paid", paidAt: at(1), payment: { status: "approved", method: "pix" }, chargeHeld: true };
    expect(headline(paid).label).toBe("Pagamento confirmado");
  });
  it("tentativa recusada (cartão): o pedido segue aguardando e o cliente pode tentar de novo", () => {
    const o: ViewInput = { ...base, payment: { status: "rejected", method: "credit_card", creationStatus: "created" } };
    expect(headline(o).label).toBe("Aguardando pagamento");
    expect(pendingAction(o)?.label).toBe("Pagamento pendente");
  });
});
