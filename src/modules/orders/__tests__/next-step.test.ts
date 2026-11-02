/**
 * Prévia UI/UX, item 2 — "próxima ação" no topo do pedido do painel. A mesma regra da Operação de hoje (`nextActionFor`),
 * mais o lado seguro: com exceção de pagamento, pagamento sem resultado confirmado ou pedido de cancelamento do cliente,
 * a próxima ação é resolver ISSO — nunca preparar/expedir, e nunca cobrar de novo.
 */
import { describe, expect, it } from "vitest";
import { NEXT_STEP_SECTION, NEXT_STEP_TARGETS, nextActionFor, nextStepLinkLabel, orderNextStep } from "../next-step";

const base = { status: "paid", hasShipment: false, tracking: null, paymentUnconfirmed: false, openExceptions: 0, cancelHold: false,
  heldCharge: false, chargeBlock: null as string | null, refundBlock: null as string | null, refundUnconfirmed: false };

describe("próxima ação do pedido (painel)", () => {
  it("segue a Operação de hoje e leva à seção certa", () => {
    expect(orderNextStep({ ...base, status: "paid" })).toEqual({ label: "Separar e preparar", target: "situacao" });
    expect(orderNextStep({ ...base, status: "preparing" })).toEqual({ label: "Registrar expedição", target: "expedicao" });
    expect(orderNextStep({ ...base, status: "preparing", hasShipment: true })).toEqual({ label: "Postar e informar rastreio", target: "expedicao" });
    expect(orderNextStep({ ...base, status: "preparing", hasShipment: true, tracking: "BR1" })).toEqual({ label: "Marcar como enviado", target: "expedicao" });
    expect(orderNextStep({ ...base, status: "shipped", hasShipment: true, tracking: "BR1" })).toEqual({ label: "Acompanhar entrega", target: "expedicao" });
  });

  it("aguardando pagamento: só informa (sem botão que leve a cobrar de novo)", () => {
    expect(orderNextStep({ ...base, status: "awaiting_payment" })).toEqual({ label: "Aguardar pagamento", target: null });
  });

  it("lado seguro: exceção, pagamento não confirmado e cancelamento pedido vêm antes de preparar/expedir", () => {
    expect(orderNextStep({ ...base, status: "paid", openExceptions: 1 })).toEqual({ label: "Resolver a exceção de pagamento", target: "excecoes" });
    expect(orderNextStep({ ...base, status: "awaiting_payment", paymentUnconfirmed: true })).toEqual({ label: "Verificar o pagamento no Mercado Pago", target: "pagamento" });
    expect(orderNextStep({ ...base, status: "preparing", cancelHold: true })).toEqual({ label: "Ver o pedido de cancelamento do cliente", target: "solicitacao" });
  });

  it("pedido encerrado: sem próxima ação", () => {
    for (const status of ["delivered", "cancelled", "refunded"]) expect(orderNextStep({ ...base, status })).toBeNull();
  });

  it("a Operação de hoje continua com os mesmos textos (fonte única)", () => {
    expect(nextActionFor("paid", false, null, true)).toBe("Despachar — prazo vencido");
    expect(nextActionFor("delivered", true, "BR1", false)).toBe("Nenhuma");
  });
});

/**
 * Revisão do PR #54, MÉDIA-1 — com cobrança RETIDA do Checkout Pro, disputa / cobrança que deixou de passar na conferência
 * (barreira do serviço) ou estorno sem resultado confirmado, o topo manda CONFERIR — nunca "Aguardar pagamento" nem
 * "Separar e preparar" / "Registrar expedição" / "Marcar como enviado".
 */
describe("próxima ação × pendências de dinheiro (revisão do PR #54)", () => {
  const held = { label: "Conferir a cobrança retida no Mercado Pago", target: "mercadopago" };
  const dispute = { label: "Resolver a disputa no Mercado Pago", target: "mercadopago" };
  const refund = { label: "Conferir o estorno sem resultado confirmado", target: "pagamento" };
  const refundBlock = { label: "Conferir o estorno antes de expedir", target: "pagamento" };

  it("cobrança RETIDA: no pedido aguardando não é 'Aguardar pagamento'; no pago não é 'Separar e preparar'", () => {
    expect(orderNextStep({ ...base, status: "awaiting_payment", heldCharge: true })).toEqual(held);
    expect(orderNextStep({ ...base, status: "paid", heldCharge: true })).toEqual(held);
    // dinheiro possivelmente recebido em pedido já cancelado: antes não havia próxima ação
    expect(orderNextStep({ ...base, status: "cancelled", heldCharge: true })).toEqual(held);
  });

  it("disputa aberta ou cobrança que deixou de passar na conferência: nunca 'Separar e preparar' nem 'Marcar como enviado'", () => {
    expect(orderNextStep({ ...base, status: "paid", chargeBlock: "provider_dispute" })).toEqual(dispute);
    expect(orderNextStep({ ...base, status: "preparing", hasShipment: true, tracking: "BR1", chargeBlock: "provider_dispute" })).toEqual(dispute);
    expect(orderNextStep({ ...base, status: "delivered", chargeBlock: "provider_dispute" })).toEqual(dispute);   // contestação depois da entrega
    expect(orderNextStep({ ...base, status: "paid", chargeBlock: "charge_revalidation_failed" })).toEqual(held);
  });

  it("estorno sem resultado confirmado: nunca 'Separar e preparar', 'Registrar expedição' nem 'Marcar como enviado'", () => {
    expect(orderNextStep({ ...base, status: "paid", refundUnconfirmed: true })).toEqual(refund);
    expect(orderNextStep({ ...base, status: "preparing", refundUnconfirmed: true })).toEqual(refund);
    expect(orderNextStep({ ...base, status: "preparing", hasShipment: true, tracking: "BR1", refundUnconfirmed: true })).toEqual(refund);
    expect(orderNextStep({ ...base, status: "delivered", refundUnconfirmed: true })).toEqual(refund);
  });

  it("barreira de estorno do R-38: vale no pedido pago ou em preparação (onde barra); no estornado não pede nada", () => {
    expect(orderNextStep({ ...base, status: "paid", refundBlock: "refund_effects_pending" })).toEqual(refundBlock);
    expect(orderNextStep({ ...base, status: "preparing", hasShipment: true, refundBlock: "possibly_fully_refunded" })).toEqual(refundBlock);
    expect(orderNextStep({ ...base, status: "refunded", refundBlock: "payment_refunded" })).toBeNull();
  });

  it("ordem: exceção e pagamento não confirmado primeiro; disputa antes da retida; dinheiro antes do cancelamento pedido", () => {
    expect(orderNextStep({ ...base, openExceptions: 1, heldCharge: true, chargeBlock: "provider_dispute", refundUnconfirmed: true })).toMatchObject({ target: "excecoes" });
    expect(orderNextStep({ ...base, status: "awaiting_payment", paymentUnconfirmed: true, heldCharge: true })).toMatchObject({ label: "Verificar o pagamento no Mercado Pago" });
    expect(orderNextStep({ ...base, chargeBlock: "provider_dispute", heldCharge: true, refundUnconfirmed: true })).toEqual(dispute);
    expect(orderNextStep({ ...base, status: "preparing", refundUnconfirmed: true, refundBlock: "possibly_fully_refunded" })).toEqual(refund);
    expect(orderNextStep({ ...base, status: "preparing", heldCharge: true, cancelHold: true })).toEqual(held);
  });

  it("BAIXA-3: o nome acessível do botão diz que ele leva à seção (o texto visível vem primeiro)", () => {
    expect(nextStepLinkLabel({ label: "Separar e preparar", target: "situacao" })).toBe("Separar e preparar — ir para a seção “Situação”");
    expect(nextStepLinkLabel({ label: dispute.label, target: "mercadopago" })).toBe("Resolver a disputa no Mercado Pago — ir para a seção “Pagamento pelo Mercado Pago”");
    expect([...NEXT_STEP_TARGETS].sort()).toEqual(["excecoes", "expedicao", "mercadopago", "pagamento", "retirada", "situacao", "solicitacao"]);
    for (const t of NEXT_STEP_TARGETS) expect(NEXT_STEP_SECTION[t]).toBeTruthy();
  });
});
