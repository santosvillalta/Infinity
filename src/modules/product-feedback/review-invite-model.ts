/**
 * REGRAS PURAS do convite para avaliar (R-218 — docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md §2, decisão 1). Sem banco: recebe os FATOS do pedido.
 *  - Quando: 7 dias depois da 1ª entrega conhecida (`knownDeliveryAt`: confirmação da equipe ou QUALQUER envio; a retirada na loja grava `deliveredAt`);
 *    sem data de entrega, 10 dias depois do ENVIO. Só até `inviteWindowDays` depois do dia marcado. Nunca antes de o interruptor ser ligado (`since`).
 *  - Quem nunca recebe: pedido não pago, não enviado, cancelado, estornado, com cancelamento/devolução pedidos (qualquer situação menos "recusada") ou
 *    devolução operacional (menos "cancelada"), ou com estorno que não seja "falhou" (nada devolvido). Dúvida = não convida (lado seguro).
 */
import { knownDeliveryAt } from "@/modules/after-sales/after-sales-model";
import { productReviews as cfg } from "@config/product-feedback";

const DAY = 86_400_000;
export type InviteOrderFacts = {
  status: string;
  deliveredAt: Date | null;
  shippedAt: Date | null;
  shipments: readonly { deliveredAt: Date | null; postedAt: Date | null }[];
  afterSales: readonly { type: string; status: string }[];
  returnCases: readonly { status: string }[];
  refunds: readonly { status: string }[];
};
export type InviteBlock = "not_paid" | "cancelled" | "refunded" | "not_shipped" | "in_return" | "refund_pending";
export type InviteSkip = InviteBlock | "no_date" | "not_yet" | "too_late" | "before_switch";

/** O que impede o convite pelo ESTADO do pedido (sem olhar datas). `null` = pode. */
export function inviteBlock(f: InviteOrderFacts): InviteBlock | null {
  if (f.status === "awaiting_payment") return "not_paid";
  if (f.status === "cancelled") return "cancelled";
  if (f.status === "refunded") return "refunded";
  if (f.status !== "shipped" && f.status !== "delivered") return "not_shipped";            // paid, preparing e qualquer valor novo/desconhecido
  if (f.afterSales.some((a) => (a.type === "return" || a.type === "cancel") && a.status !== "rejected") || f.returnCases.some((r) => r.status !== "cancelled")) return "in_return";
  if (f.refunds.some((r) => r.status !== "failed")) return "refund_pending";                // em andamento, desconhecido, manual ou concluído (parcial)
  return null;
}

export type InviteTiming = { kind: "delivered" | "shipped"; anchor: Date; dueAt: Date };
/** Data-base e o dia marcado do convite. `null` = não há nenhuma data (nem entrega, nem envio). */
export function inviteTiming(f: Pick<InviteOrderFacts, "deliveredAt" | "shippedAt" | "shipments">): InviteTiming | null {
  const delivered = knownDeliveryAt(f.deliveredAt, f.shipments);
  if (delivered) return { kind: "delivered", anchor: delivered, dueAt: new Date(delivered.getTime() + cfg.inviteAfterDays * DAY) };
  const shipped = [f.shippedAt, ...f.shipments.map((s) => s.postedAt)].filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
  return shipped ? { kind: "shipped", anchor: shipped, dueAt: new Date(shipped.getTime() + cfg.inviteFallbackAfterShipDays * DAY) } : null;
}

export type InviteDecision = { ok: true; timing: InviteTiming } | { ok: false; reason: InviteSkip };
/** `since`: quando o dono ligou o convite. Sem ele (ou pedido anterior a ele) nunca convida. */
export function inviteDecision(f: InviteOrderFacts, now: Date, since: Date | null): InviteDecision {
  const block = inviteBlock(f);
  if (block) return { ok: false, reason: block };
  const t = inviteTiming(f);
  if (!t) return { ok: false, reason: "no_date" };
  if (!since || t.anchor.getTime() < since.getTime()) return { ok: false, reason: "before_switch" };
  if (t.dueAt.getTime() > now.getTime()) return { ok: false, reason: "not_yet" };
  if (now.getTime() - t.dueAt.getTime() > cfg.inviteWindowDays * DAY) return { ok: false, reason: "too_late" };
  return { ok: true, timing: t };
}

/**
 * Pode AVALIAR pelo link? A mesma elegibilidade do convite, sem a espera de 7 dias (o link só existe depois do convite) e com o prazo de avaliação
 * (`windowDays`, 365). `deliveredAt` = a entrega conhecida; sem ela, a data estimada (envio + 10 dias), que só vale depois de passada.
 */
export function reviewByLinkProof(f: InviteOrderFacts, now: Date): { ok: true; deliveredAt: Date } | { ok: false; reason: InviteSkip } {
  const block = inviteBlock(f);
  if (block) return { ok: false, reason: block };
  const t = inviteTiming(f);
  if (!t) return { ok: false, reason: "no_date" };
  const at = t.kind === "delivered" ? t.anchor : t.dueAt;
  if (at.getTime() > now.getTime()) return { ok: false, reason: "not_yet" };
  if (now.getTime() - t.anchor.getTime() > cfg.windowDays * DAY) return { ok: false, reason: "too_late" };
  return { ok: true, deliveredAt: at };
}
