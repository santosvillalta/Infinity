/**
 * Regras PURAS de pós-venda (24B.3) — elegibilidade e apresentação. Mesma função para a tela e para o servidor
 * (que reavalia dentro da transação com o pedido travado). Não inventa política: só diz QUANDO dá para PEDIR.
 *  - cancelamento: pedido ainda não saiu (aguardando pagamento, pago ou em preparação, e sem envio postado);
 *  - devolução: pedido entregue. Qualquer prazo é informativo — a decisão é de uma pessoa, na análise.
 */
import { ACTIVE_AFTER_SALES, afterSalesConfig, STATUS_PUBLIC, TRACKING_LINKS, TYPE_LABEL, type AfterSalesStatus, type AfterSalesType } from "@config/after-sales";

export type EligibilityInput = {
  status: "awaiting_payment" | "paid" | "preparing" | "shipped" | "delivered" | "cancelled" | "refunded";
  shipmentStatus: string | null; deliveredAt: Date | null;
  active: { type: string; status: string }[];
};
export type Eligibility = { allowed: boolean; reason: string | null; note?: string };

const NOT_SHIPPED = ["pending", "label_created"];

export function canRequest(type: AfterSalesType, o: EligibilityInput, now = new Date()): Eligibility {
  if (o.active.some((a) => a.type === type && (ACTIVE_AFTER_SALES as readonly string[]).includes(a.status)))
    return { allowed: false, reason: `Já existe uma solicitação de ${TYPE_LABEL[type].toLowerCase()} em andamento para este pedido.` };
  if (type === "cancel") {
    if (!["awaiting_payment", "paid", "preparing"].includes(o.status)) return { allowed: false, reason: "O pedido já foi enviado, entregue ou encerrado. Fale com o atendimento." };
    if (o.shipmentStatus && !NOT_SHIPPED.includes(o.shipmentStatus)) return { allowed: false, reason: "O pedido já foi postado. Fale com o atendimento." };
    return { allowed: true, reason: null };
  }
  if (o.status !== "delivered" && o.shipmentStatus !== "delivered") return { allowed: false, reason: "A devolução pode ser solicitada depois que o pedido é entregue." };
  const days = o.deliveredAt ? Math.floor((now.getTime() - o.deliveredAt.getTime()) / 86_400_000) : null;
  return { allowed: true, reason: null,
    note: days != null && days > afterSalesConfig.returnNoticeDays
      ? `A entrega foi há ${days} dias — acima dos ${afterSalesConfig.returnNoticeDays} dias do aviso de devolução. Você pode pedir mesmo assim: a solicitação será analisada.`
      : undefined };
}

/** Frase de "o que está acontecendo" para o cliente a partir da solicitação ativa mais recente. */
export function afterSalesBanner(r: { type: string; status: string } | null): { title: string; hint: string } | null {
  if (!r) return null;
  const s = STATUS_PUBLIC[r.status as AfterSalesStatus]; const t = TYPE_LABEL[r.type as AfterSalesType] ?? "Solicitação";
  return s ? { title: `${t}: ${s.label.toLowerCase()}`, hint: s.hint } : null;
}

/** Link externo de rastreio SÓ para transportadora conhecida e código válido (host fixo; nada vindo do usuário na URL além do código validado). */
export function trackingUrl(provider: string | null, code: string | null): string | null {
  if (!provider || !code) return null;
  const t = TRACKING_LINKS.find((x) => x.provider.test(provider) && x.code.test(code));
  return t ? t.url(encodeURIComponent(code)) : null;
}

/** Histórico visível ao cliente: só a natureza do fato e a data — nunca nota interna, autor ou motivo interno. */
export function publicHistory(audits: { action: string; createdAt: Date; after: unknown }[]): { at: Date; label: string }[] {
  return audits.flatMap((a) => {
    if (a.action === "after_sales.created") return [{ at: a.createdAt, label: "Solicitação recebida" }];
    const m = /^after_sales\.status\.(\w+)$/.exec(a.action);
    const s = m ? STATUS_PUBLIC[m[1] as AfterSalesStatus] : null;
    return s ? [{ at: a.createdAt, label: s.label }] : [];
  });
}
