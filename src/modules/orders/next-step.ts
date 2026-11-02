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

/** Seções da página do pedido para onde o botão leva (âncora) — o nome é o que o leitor de tela ouve no botão. */
export const NEXT_STEP_SECTION = {
  excecoes: "Exceção de pagamento",
  pagamento: "Pagamento",
  mercadopago: "Pagamento pelo Mercado Pago",
  solicitacao: "Solicitação do cliente",
  situacao: "Situação",
  expedicao: "Expedição",
  retirada: "Entrega ao motorista",
} as const;
export type NextStepTarget = keyof typeof NEXT_STEP_SECTION;
export const NEXT_STEP_TARGETS = Object.keys(NEXT_STEP_SECTION) as NextStepTarget[];
/** `target: null` = só informa, sem botão. */
export type NextStep = { label: string; target: NextStepTarget | null };

/** Nome acessível do botão: o texto visível primeiro e, depois, que ele só LEVA à seção (revisão do PR #54, BAIXA-3). */
export function nextStepLinkLabel(step: { label: string; target: NextStepTarget }): string {
  return `${step.label} — ir para a seção “${NEXT_STEP_SECTION[step.target]}”`;
}

/**
 * Entrada do topo. As pendências de dinheiro vêm do SERVIÇO (`orderMoneyAttention`, com os mesmos predicados que barram o
 * pedido): `chargeBlock`/`refundBlock` = códigos das barreiras de expedição do banco (Checkout Pro / R-38),
 * `refundUnconfirmed` = estorno sem resultado confirmado, `heldCharge` = cobrança RETIDA do Checkout Pro (R-89).
 */
export type NextStepInput = {
  status: string; hasShipment: boolean; tracking: string | null; paymentUnconfirmed: boolean; openExceptions: number; cancelHold: boolean;
  heldCharge: boolean; chargeBlock: string | null; refundBlock: string | null; refundUnconfirmed: boolean;
};

/**
 * Topo do pedido no painel. Lado seguro primeiro: pendência de DINHEIRO (exceção de pagamento, pagamento sem resultado
 * confirmado, disputa, cobrança retida, estorno sem resultado confirmado, barreira de estorno) e pedido de cancelamento do
 * cliente vêm ANTES de preparar/expedir — o topo manda conferir (dois casos de resultado não confirmado ainda caem no texto
 * normal: sessão do Checkout Pro `unknown`/`creating` e estorno `processing` recente — UIUX_FOTOS_CONTA_PROXIMA_ACAO.md). "Aguardando
 * pagamento" só informa — nenhum botão leva a cobrar de novo. Pedido encerrado sem pendência → `null`.
 */
export function orderNextStep(o: NextStepInput): NextStep | null {
  if (o.openExceptions > 0) return { label: "Resolver a exceção de pagamento", target: "excecoes" };
  if (o.paymentUnconfirmed) return { label: "Verificar o pagamento no Mercado Pago", target: "pagamento" };
  if (o.chargeBlock === "provider_dispute") return { label: "Resolver a disputa no Mercado Pago", target: "mercadopago" };
  // retida pela conferência (R-89) ou cobrança ligada que deixou de passar nela (`charge_revalidation_failed`)
  if (o.heldCharge || o.chargeBlock) return { label: "Conferir a cobrança retida no Mercado Pago", target: "mercadopago" };
  if (o.refundUnconfirmed) return { label: "Conferir o estorno sem resultado confirmado", target: "pagamento" };
  // a barreira de estorno do R-38 só barra preparar/expedir; no pedido estornado ela é sempre verdadeira e não pede nada
  if (o.refundBlock && (o.status === "paid" || o.status === "preparing")) return { label: "Conferir o estorno antes de expedir", target: "pagamento" };
  if (o.cancelHold) return { label: "Ver o pedido de cancelamento do cliente", target: "solicitacao" };
  const label = nextActionFor(o.status, o.hasShipment, o.tracking, false);
  switch (o.status) {
    case "awaiting_payment": return { label, target: null };
    case "paid": return { label, target: "situacao" };
    case "preparing": case "shipped": return { label, target: "expedicao" };
    default: return null;
  }
}
