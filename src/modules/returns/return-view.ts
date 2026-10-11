/**
 * Apresentação da DEVOLUÇÃO para o CLIENTE (Etapa 25) — pura, testável. Só etapas REAIS (com data registrada) aparecem
 * como feitas; nada de prazo, previsão ou linguagem interna (decisão de estoque, condição, nota, operador ficam fora).
 */
import { RETURN_PUBLIC_STEPS, RETURN_SHIPMENT_STATUS_LABEL, RETURN_STATUS_PUBLIC, REFUND_STATUS_LABEL, type ReturnStatus } from "@config/returns";
import { TRACKING_EVENT_LABEL, type TrackingEventStatus } from "@config/logistics";

export type ReturnViewInput = {
  id: string; status: string; authorizedAt: Date; receivedAt: Date | null; resolvedAt: Date | null; cancelledAt: Date | null;
  items: { quantityExpected: number; quantityReceived: number | null; orderItem: { nameSnapshot: string; packQtySnapshot: number } }[];
  shipment: { id: string; provider: string; serviceName: string | null; trackingCode: string | null; trackingUrl: string | null; status: string; hasLabel: boolean; trackingSyncedAt: Date | null } | null;
};
export type PublicStep = { key: string; label: string; state: "done" | "current" | "todo"; at: Date | null };

const unit = (q: number, pack: number) => (pack > 1 ? `${q} ${q === 1 ? "pacote" : "pacotes"}` : `${q} ${q === 1 ? "unidade" : "unidades"}`);

export function returnSteps(r: Pick<ReturnViewInput, "status" | "authorizedAt" | "receivedAt" | "resolvedAt" | "shipment">): PublicStep[] {
  if (r.status === "cancelled") return [];
  const posted = !!r.shipment && ["posted", "in_transit", "delivered"].includes(r.shipment.status);
  const order = ["authorized", "in_transit", "received", "resolved"] as const;
  const reached = { authorized: true, in_transit: posted || ["in_transit", "received", "inspecting", "resolved"].includes(r.status), received: !!r.receivedAt, resolved: r.status === "resolved" };
  const at: Record<(typeof order)[number], Date | null> = { authorized: r.authorizedAt, in_transit: null, received: r.receivedAt, resolved: r.resolvedAt };
  const current = order.find((k) => !reached[k]) ?? null;
  return RETURN_PUBLIC_STEPS.map((k) => ({ key: k, label: RETURN_STATUS_PUBLIC[k].label, state: reached[k] ? "done" : k === current ? "current" : "todo", at: reached[k] ? at[k] : null }));
}

/** `labelHref`: rota de download da etiqueta (padrão: a da conta; a página pública do pedido usa a dela — R-87). */
export function returnView(r: ReturnViewInput, extra: { events?: { status: string; occurredAt: Date; location: string | null }[]; refunds?: { status: string; amountCents: number; createdAt: Date }[]; labelHref?: (shipmentId: string) => string } = {}) {
  const s = RETURN_STATUS_PUBLIC[r.status as ReturnStatus] ?? RETURN_STATUS_PUBLIC.authorized;
  // "em análise" para o cliente cobre recebida-aguardando e em inspeção (a divisão é operacional)
  const headline = r.status === "inspecting" ? RETURN_STATUS_PUBLIC.inspecting : s;
  return {
    id: r.id, status: r.status, label: headline.label, hint: headline.hint, cancelled: r.status === "cancelled",
    steps: returnSteps(r),
    items: r.items.map((it) => ({ name: it.orderItem.nameSnapshot, expected: unit(it.quantityExpected, it.orderItem.packQtySnapshot),
      received: it.quantityReceived == null ? null : unit(it.quantityReceived, it.orderItem.packQtySnapshot) })),
    shipment: r.shipment ? { provider: r.shipment.provider, service: r.shipment.serviceName, code: r.shipment.trackingCode, url: r.shipment.trackingUrl,
      statusLabel: RETURN_SHIPMENT_STATUS_LABEL[r.shipment.status] ?? "Em atualização", lastSyncAt: r.shipment.trackingSyncedAt,
      labelHref: r.shipment.hasLabel ? (extra.labelHref ?? ((id) => `/minha-conta/devolucoes/etiqueta/${id}`))(r.shipment.id) : null,
      events: (extra.events ?? []).map((e) => ({ at: e.occurredAt, label: TRACKING_EVENT_LABEL[e.status as TrackingEventStatus] ?? "Atualização", location: e.location })) } : null,
    // só estornos REAIS (processando/concluído/pendente) — falha não é mostrada como reembolso
    refunds: (extra.refunds ?? []).filter((x) => x.status !== "failed").map((x) => ({ amountCents: x.amountCents, label: REFUND_STATUS_LABEL[x.status]?.public ?? "", at: x.createdAt })),
  };
}
export type PublicReturn = ReturnType<typeof returnView>;
