/**
 * Apresentação do pedido para o CLIENTE (24B.2) — puro, testável. Mantém separados pedido × pagamento × envio (como no
 * banco) e só mostra o que ACONTECEU: nenhum evento, data ou previsão é estimado. Sem dado interno (custo, notas, etc.).
 */
import { CHARGE_IN_PROGRESS_TEXT } from "@config/checkout-pro";
import { PICKUP_EXPRESS_PROVIDER } from "@config/pickup-express";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
export type ViewInput = {
  status: "awaiting_payment" | "paid" | "preparing" | "shipped" | "delivered" | "cancelled" | "refunded";
  placedAt: Date; paidAt: Date | null; shippedAt: Date | null; deliveredAt: Date | null; cancelledAt: Date | null;
  /** `creationStatus` (R-37): `requesting`/`unknown` = cobrança sendo confirmada — nunca "pendente", "recusado" ou "pago". */
  payment: { status: string; method: string; creationStatus?: string } | null;
  shipment: { status: string; trackingCode: string | null; provider: string; serviceName: string; postedAt: Date | null; deliveredAt: Date | null } | null;
  /** `dispatchDays` (R-183): prazo de despacho mostrado no checkout; pedido anterior não tem. */
  shippingSelected: { provider?: string; displayName?: string; etaDays?: number | null; priceStatus?: string; dispatchDays?: number | null } | null;
  /** R-37: dinheiro recebido fora do fluxo normal (exceção aberta) — mensagem humana, sem prometer envio. */
  attention?: "stock_review" | "paid_on_cancelled" | null;
  /** Cobrança vista no Mercado Pago e RETIDA pela conferência (ex.: `held_method`, CP-07): o dinheiro pode já ter saído — o cliente nunca é convidado a pagar de novo. */
  chargeHeld?: boolean;
};

/** Tipo de exceção aberta → situação mostrada ao cliente (pura; a leitura vem do serviço). */
export function attentionOf(open: { kind: string }[] | undefined): ViewInput["attention"] {
  if (open?.some((e) => e.kind === "paid_without_stock")) return "stock_review";
  if (open?.some((e) => e.kind === "paid_on_cancelled_order")) return "paid_on_cancelled";
  return null;
}
const confirming = (o: ViewInput) => o.status === "awaiting_payment" && (o.payment?.creationStatus === "requesting" || o.payment?.creationStatus === "unknown");
/** Cobrança RETIDA: NÃO é "confirmando" (retida por meio nunca vira pagamento do pedido — R-101): é "a equipe confere", o texto aprovado da página do pedido. */
const held = (o: ViewInput) => o.status === "awaiting_payment" && o.chargeHeld === true;
const HELD_NEXT_INFO = `${CHARGE_IN_PROGRESS_TEXT.held.title} Não pague de novo.`;
const STOCK_REVIEW_TEXT = "Recebemos seu pagamento. Estamos verificando a disponibilidade de um item e vamos falar com você antes do envio.";
const PAID_ON_CANCELLED_TEXT = "Recebemos um pagamento para este pedido cancelado. Nossa equipe vai entrar em contato para resolver.";
export type Step = { key: "placed" | "payment" | "preparing" | "shipped" | "delivered"; label: string; state: "done" | "current" | "todo" | "stopped"; detail: string | null };
export type TimelineEvent = { at: Date; label: string };

const METHOD: Record<string, string> = { pix: "PIX", boleto: "Boleto", credit_card: "Cartão de crédito", debit_card: "Cartão de débito", account_money: "Saldo do Mercado Pago" };
const SHIPMENT: Record<string, string> = { pending: "A preparar", label_created: "Etiqueta criada", posted: "Postado", in_transit: "Em trânsito", delivered: "Entregue", returned: "Devolvido ao remetente", lost: "Extraviado" };

/** Situação principal do card: uma frase + tom (a cor nunca é o único sinal: sempre há texto). */
export function headline(o: ViewInput): { label: string; tone: Tone } {
  if (held(o)) return { label: "Pagamento em conferência", tone: "info" };
  if (confirming(o)) return { label: "Confirmando pagamento", tone: "info" };
  if (o.attention === "stock_review" && (o.status === "paid" || o.status === "preparing")) return { label: "Pagamento recebido — em análise", tone: "warning" };
  if (o.attention === "paid_on_cancelled" && o.status === "cancelled") return { label: "Cancelado — pagamento recebido", tone: "warning" };
  switch (o.status) {
    case "awaiting_payment": return o.payment?.status === "in_analysis" ? { label: "Pagamento em análise", tone: "info" } : { label: "Aguardando pagamento", tone: "warning" };
    case "paid": return { label: "Pagamento confirmado", tone: "info" };
    case "preparing": return { label: "Em preparação", tone: "info" };
    case "shipped": return o.shipment?.status === "in_transit" ? { label: "Em transporte", tone: "info" } : { label: "Enviado", tone: "info" };
    case "delivered": return { label: "Entregue", tone: "success" };
    case "cancelled": return { label: "Cancelado", tone: "neutral" };
    case "refunded": return { label: "Estornado", tone: "neutral" };
  }
}

export function paymentLabel(o: ViewInput): { label: string; tone: Tone; method: string | null } {
  const method = o.payment ? METHOD[o.payment.method] ?? null : null;
  const s = o.payment?.status;
  if (held(o)) return { label: "Em conferência", tone: "info", method };
  if (confirming(o)) return { label: "Confirmando", tone: "info", method };
  if (o.status === "awaiting_payment" && o.payment?.creationStatus === "failed") return { label: "Pendente", tone: "warning", method };
  if (s === "approved" || (!s && o.paidAt)) return { label: "Pago", tone: "success", method };
  if (s === "in_analysis") return { label: "Em análise", tone: "info", method };
  if (s === "rejected") return { label: "Recusado", tone: "danger", method };
  if (s === "refunded" || s === "partially_refunded" || o.status === "refunded") return { label: "Estornado", tone: "neutral", method };
  if (s === "cancelled" || o.status === "cancelled") return { label: "Cancelado", tone: "neutral", method };
  if (o.status === "awaiting_payment") return { label: "Pendente", tone: "warning", method };
  return { label: "—", tone: "neutral", method };
}

export function deliveryLabel(o: ViewInput): { label: string; tone: Tone } {
  if (o.shipment) return { label: SHIPMENT[o.shipment.status] ?? "Em atualização", tone: o.shipment.status === "delivered" ? "success" : ["returned", "lost"].includes(o.shipment.status) ? "danger" : "info" };
  if (o.status === "delivered") return { label: "Entregue", tone: "success" };
  if (o.attention === "stock_review" && (o.status === "paid" || o.status === "preparing")) return { label: "Em análise", tone: "warning" };
  if (o.status === "paid" || o.status === "preparing") return { label: o.shippingSelected?.provider === PICKUP_EXPRESS_PROVIDER ? "Aguardando retirada" : "Aguardando envio", tone: "neutral" };
  if (o.status === "awaiting_payment") return { label: "Após o pagamento", tone: "neutral" };
  if (o.status === "cancelled" || o.status === "refunded") return { label: "Não será enviado", tone: "neutral" };
  return { label: "—", tone: "neutral" };
}

/** Etapas: o que já aconteceu (✓), o que está acontecendo (●), o que falta (○). Cancelado/estornado interrompe. */
export function steps(o: ViewInput): Step[] {
  const stopped = o.status === "cancelled" || o.status === "refunded";
  const paid = !!o.paidAt || o.payment?.status === "approved" || ["paid", "preparing", "shipped", "delivered"].includes(o.status);
  const shipped = !!o.shippedAt || !!o.shipment?.postedAt || ["shipped", "delivered"].includes(o.status);
  const delivered = !!o.deliveredAt || o.status === "delivered";
  const prepDone = shipped;
  const s = (key: Step["key"], label: string, done: boolean, current: boolean, detail: string | null = null): Step =>
    ({ key, label, state: done ? "done" : stopped ? "stopped" : current ? "current" : "todo", detail });
  return [
    s("placed", "Pedido realizado", true, false),
    s("payment", "Pagamento", paid, o.status === "awaiting_payment", paid ? "Pago" : held(o) ? "Em conferência" : confirming(o) ? "Confirmando" : o.status === "awaiting_payment" ? "Pendente" : null),
    s("preparing", "Preparação", prepDone, paid && !shipped && !stopped, o.attention === "stock_review" && !stopped ? "Em análise" : null),
    s("shipped", "Envio", shipped, false, shipped && o.shipment ? SHIPMENT[o.shipment.status] ?? null : null),
    s("delivered", "Entrega", delivered, shipped && !delivered),
  ];
}

/** Só eventos com data REAL registrada. "Em preparação" não tem data no sistema → não vira evento. */
export function timeline(o: ViewInput): TimelineEvent[] {
  const ev: TimelineEvent[] = [{ at: o.placedAt, label: "Pedido realizado" }];
  if (o.paidAt) ev.push({ at: o.paidAt, label: "Pagamento confirmado" });
  const sent = o.shipment?.postedAt ?? o.shippedAt;
  if (sent) ev.push({ at: sent, label: o.shipment?.trackingCode ? "Postado na transportadora" : "Pedido enviado" });
  const deliv = o.shipment?.deliveredAt ?? o.deliveredAt;
  if (deliv) ev.push({ at: deliv, label: "Entregue" });
  if (o.cancelledAt) ev.push({ at: o.cancelledAt, label: o.status === "refunded" ? "Pedido estornado" : "Pedido cancelado" });
  return ev.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** "O que está acontecendo" em uma frase (topo do detalhe) — só a partir do que o sistema REGISTROU. */
export function nextInfo(o: ViewInput): string {
  if (held(o)) return HELD_NEXT_INFO;
  if (confirming(o)) return "Estamos confirmando seu pagamento. Não é preciso pagar de novo.";
  if (o.attention === "stock_review" && (o.status === "paid" || o.status === "preparing")) return STOCK_REVIEW_TEXT;
  if (o.attention === "paid_on_cancelled" && o.status === "cancelled") return PAID_ON_CANCELLED_TEXT;
  switch (o.status) {
    case "awaiting_payment": return o.payment?.status === "in_analysis" ? "Seu pagamento está em análise. Avisaremos por e-mail quando for confirmado." : "Estamos aguardando a confirmação do pagamento.";
    case "paid": case "preparing": return o.shippingSelected?.provider === PICKUP_EXPRESS_PROVIDER ? "Pagamento confirmado. Veja nesta página como retirar." : "Pagamento confirmado. Estamos preparando seu pedido para o envio.";
    case "shipped": return o.shipment?.trackingCode ? "Seu pedido foi enviado. Use o código de rastreio para acompanhar." : "Seu pedido foi enviado.";
    case "delivered": return "Seu pedido foi entregue.";
    case "cancelled": return "Este pedido foi cancelado.";
    case "refunded": return "O pagamento deste pedido foi estornado.";
  }
}

/** Ação que depende do cliente (destacada no card). Só pagamento pendente hoje. */
export function pendingAction(o: ViewInput): { label: string; hint: string } | null {
  if (held(o) || confirming(o)) return null;                       // nada a fazer: "não é preciso pagar de novo"
  if (o.status === "awaiting_payment" && o.payment?.status !== "in_analysis") return { label: "Pagamento pendente", hint: "Conclua o pagamento para prepararmos o envio." };
  return null;
}

/**
 * Prazo: só o informado na compra, nunca uma data inventada. R-183: antes do envio, o despacho (o maior prazo dos itens, gravado no
 * pedido) vem junto do transporte; depois do envio, só o transporte.
 */
export function deadlineText(o: ViewInput): string | null {
  if (o.status === "delivered" || o.status === "cancelled" || o.status === "refunded") return null;
  const d = o.shippingSelected?.etaDays; const disp = o.shippingSelected?.dispatchDays;
  const days = (n: number) => `${n} ${n === 1 ? "dia útil" : "dias úteis"}`;
  // M1 da revisão do #190: retirada usa a palavra do checkout ("pronto para retirar"); M2: o transporte é estimativa da transportadora
  if (disp && disp > 0 && o.shippingSelected?.provider === "pickup") return `Pronto para retirar em até ${days(disp)} após o pagamento (prazo informado na compra)`;
  const transport = d == null ? null : d === 0 ? "entrega no mesmo dia do envio" : `entrega estimada em até ${days(d)} após o envio`;
  if (disp && disp > 0 && o.status !== "shipped") return `Despacho em até ${days(disp)} após o pagamento${transport ? `; ${transport}` : ""} (prazos informados na compra)`;
  if (d == null) return null;
  return d === 0 ? "Retirada/entrega no mesmo dia (prazo informado na compra)" : `Até ${days(d)} após o envio (prazo informado na compra)`;
}

/** Itens: "2 pacotes × 500 unidades · 1.000 unidades" ou "3 unidades" — a partir do SNAPSHOT do pedido. */
export function itemLine(i: { quantity: number; packQtySnapshot: number; offerLabelSnapshot: string | null }): { qty: string; units: string | null } {
  if (i.packQtySnapshot > 1) return { qty: `${i.quantity.toLocaleString("pt-BR")} ${i.quantity === 1 ? "pacote" : "pacotes"} × ${i.offerLabelSnapshot ?? `${i.packQtySnapshot} unidades`}`, units: `${(i.quantity * i.packQtySnapshot).toLocaleString("pt-BR")} unidades` };
  return { qty: `${i.quantity.toLocaleString("pt-BR")} ${i.quantity === 1 ? "unidade" : "unidades"}`, units: null };
}

/** Pedidos "em andamento" (para destacar no painel da conta). */
export const isActive = (o: Pick<ViewInput, "status">) => ["awaiting_payment", "paid", "preparing", "shipped"].includes(o.status);
