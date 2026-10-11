/**
 * PRÓXIMA AÇÃO de um pedido — FONTE ÚNICA (Operação de hoje e topo da página do pedido no painel). Pura: só descreve; quem
 * decide o que pode acontecer continua sendo o serviço (transições, bloqueio de expedição, estorno).
 */

/** Texto da Operação de hoje (por situação do pedido e do envio). */
export function nextActionFor(status: string, hasShipment: boolean, tracking: string | null, late: boolean): string {
  if (status === "awaiting_payment") return "Aguardar pagamento";
  if (status === "paid") return late ? "Despachar — prazo vencido" : "Separar e preparar";
  if (status === "preparing") return !hasShipment ? "Registrar expedição" : !tracking ? "Postar e informar rastreio" : "Marcar como enviado";
  if (status === "shipped") return "Acompanhar entrega";
  return "Nenhuma";
}

/** Seção da página do pedido para onde o botão leva (âncora); `null` = só informa, sem botão. */
export type NextStepTarget = "excecoes" | "pagamento" | "solicitacao" | "situacao" | "expedicao";
export type NextStep = { label: string; target: NextStepTarget | null };

/**
 * Topo do pedido no painel. Lado seguro primeiro: exceção de pagamento aberta, pagamento sem resultado confirmado e pedido
 * de cancelamento do cliente (expedição retida) vêm ANTES de preparar/expedir. "Aguardando pagamento" só informa — nenhum
 * botão leva a cobrar de novo. Pedido encerrado → `null`.
 */
export function orderNextStep(o: { status: string; hasShipment: boolean; tracking: string | null; paymentUnconfirmed: boolean; openExceptions: number; cancelHold: boolean }): NextStep | null {
  if (o.openExceptions > 0) return { label: "Resolver a exceção de pagamento", target: "excecoes" };
  if (o.paymentUnconfirmed) return { label: "Verificar o pagamento no Mercado Pago", target: "pagamento" };
  if (o.cancelHold) return { label: "Ver o pedido de cancelamento do cliente", target: "solicitacao" };
  const label = nextActionFor(o.status, o.hasShipment, o.tracking, false);
  switch (o.status) {
    case "awaiting_payment": return { label, target: null };
    case "paid": return { label, target: "situacao" };
    case "preparing": case "shipped": return { label, target: "expedicao" };
    default: return null;
  }
}
