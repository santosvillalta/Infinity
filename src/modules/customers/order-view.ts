/**
 * Apresentação do pedido para o CLIENTE (24B.2) — puro, testável. Mantém separados pedido × pagamento × envio (como no
 * banco) e só mostra o que ACONTECEU: nenhum evento, data ou previsão é estimado. Sem dado interno (custo, notas, etc.).
 */
export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
export type ViewInput = {
  status: "awaiting_payment" | "paid" | "preparing" | "shipped" | "delivered" | "cancelled" | "refunded";
  placedAt: Date; paidAt: Date | null; shippedAt: Date | null; deliveredAt: Date | null; cancelledAt: Date | null;
  payment: { status: string; method: string } | null;
  shipment: { status: string; trackingCode: string | null; provider: string; serviceName: string; postedAt: Date | null; deliveredAt: Date | null } | null;
  shippingSelected: { displayName?: string; etaDays?: number | null; priceStatus?: string } | null;
};
export type Step = { key: "placed" | "payment" | "preparing" | "shipped" | "delivered"; label: string; state: "done" | "current" | "todo" | "stopped"; detail: string | null };
export type TimelineEvent = { at: Date; label: string };

const METHOD: Record<string, string> = { pix: "PIX", boleto: "Boleto", credit_card: "Cartão de crédito", debit_card: "Cartão de débito" };
const SHIPMENT: Record<string, string> = { pending: "A preparar", label_created: "Etiqueta criada", posted: "Postado", in_transit: "Em trânsito", delivered: "Entregue", returned: "Devolvido ao remetente", lost: "Extraviado" };

/** Situação principal do card: uma frase + tom (a cor nunca é o único sinal: sempre há texto). */
export function headline(o: ViewInput): { label: string; tone: Tone } {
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
  if (o.status === "paid" || o.status === "preparing") return { label: "Aguardando envio", tone: "neutral" };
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
    s("payment", "Pagamento", paid, o.status === "awaiting_payment", paid ? "Pago" : o.status === "awaiting_payment" ? "Pendente" : null),
    s("preparing", "Preparação", prepDone, paid && !shipped && !stopped),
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
  switch (o.status) {
    case "awaiting_payment": return o.payment?.status === "in_analysis" ? "Seu pagamento está em análise. Avisaremos por e-mail quando for confirmado." : "Estamos aguardando a confirmação do pagamento.";
    case "paid": case "preparing": return "Pagamento confirmado. Estamos preparando seu pedido para o envio.";
    case "shipped": return o.shipment?.trackingCode ? "Seu pedido foi enviado. Use o código de rastreio para acompanhar." : "Seu pedido foi enviado.";
    case "delivered": return "Seu pedido foi entregue.";
    case "cancelled": return "Este pedido foi cancelado.";
    case "refunded": return "O pagamento deste pedido foi estornado.";
  }
}

/** Ação que depende do cliente (destacada no card). Só pagamento pendente hoje. */
export function pendingAction(o: ViewInput): { label: string; hint: string } | null {
  if (o.status === "awaiting_payment" && o.payment?.status !== "in_analysis") return { label: "Pagamento pendente", hint: "Conclua o pagamento para prepararmos o envio." };
  return null;
}

/** Prazo: só o que a transportadora informou na cotação ("até N dias úteis"), nunca uma data inventada. */
export function deadlineText(o: ViewInput): string | null {
  const d = o.shippingSelected?.etaDays;
  if (d == null || o.status === "delivered" || o.status === "cancelled" || o.status === "refunded") return null;
  return d === 0 ? "Retirada/entrega no mesmo dia (prazo informado na compra)" : `Até ${d} ${d === 1 ? "dia útil" : "dias úteis"} após o envio (prazo informado na compra)`;
}

/** Itens: "2 pacotes × 500 unidades · 1.000 unidades" ou "3 unidades" — a partir do SNAPSHOT do pedido. */
export function itemLine(i: { quantity: number; packQtySnapshot: number; offerLabelSnapshot: string | null }): { qty: string; units: string | null } {
  if (i.packQtySnapshot > 1) return { qty: `${i.quantity.toLocaleString("pt-BR")} ${i.quantity === 1 ? "pacote" : "pacotes"} × ${i.offerLabelSnapshot ?? `${i.packQtySnapshot} unidades`}`, units: `${(i.quantity * i.packQtySnapshot).toLocaleString("pt-BR")} unidades` };
  return { qty: `${i.quantity.toLocaleString("pt-BR")} ${i.quantity === 1 ? "unidade" : "unidades"}`, units: null };
}

/** Pedidos "em andamento" (para destacar no painel da conta). */
export const isActive = (o: Pick<ViewInput, "status">) => ["awaiting_payment", "paid", "preparing", "shipped"].includes(o.status);
