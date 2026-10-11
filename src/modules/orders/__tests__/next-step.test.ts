/**
 * Prévia UI/UX, item 2 — "próxima ação" no topo do pedido do painel. A mesma regra da Operação de hoje (`nextActionFor`),
 * mais o lado seguro: com exceção de pagamento, pagamento sem resultado confirmado ou pedido de cancelamento do cliente,
 * a próxima ação é resolver ISSO — nunca preparar/expedir, e nunca cobrar de novo.
 */
import { describe, expect, it } from "vitest";
import { nextActionFor, orderNextStep } from "../next-step";

const base = { status: "paid", hasShipment: false, tracking: null, paymentUnconfirmed: false, openExceptions: 0, cancelHold: false };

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
