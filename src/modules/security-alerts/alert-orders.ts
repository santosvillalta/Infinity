/**
 * Número do pedido de cada ocorrência do alerta "atenção no dinheiro" (M-2 da revisão do #86; docs/05-seguranca/ALERTA_DINHEIRO_QUAL_PEDIDO.md).
 * SÓ LEITURA: a auditoria cita o pedido direto, ou um pagamento, ou uma sessão de checkout; aqui o id vira o número que o dono vê no painel.
 * Quem chama trata a falha (o e-mail sai igual, sem o número): nada aqui pode derrubar o alerta.
 */
import { db } from "@/lib/db";
import { alertConfig } from "@config/security-alerts";
import { orderRefOf, type AuditRow, type OrderRef } from "./alert-rules";

/** id da LINHA DE AUDITORIA → pedido (id + número). Só as `maxOrderLookups` ocorrências mais recentes; ocorrência sem pedido ligado não aparece. */
export async function resolveAlertOrders(events: AuditRow[]): Promise<Record<string, { id: string; number: string }>> {
  const recent = [...events].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, alertConfig.maxOrderLookups);
  const refs = recent.map((e) => ({ auditId: e.id, ref: orderRefOf(e) }));
  const payments = [...new Set(refs.flatMap((r) => (r.ref && "payment" in r.ref ? [r.ref.payment] : [])))];
  const sessions = [...new Set(refs.flatMap((r) => (r.ref && "session" in r.ref ? [r.ref.session] : [])))];
  const [paid, sess] = await Promise.all([
    payments.length ? db.payment.findMany({ where: { id: { in: payments } }, select: { id: true, orderId: true } }) : [],
    sessions.length ? db.checkoutSession.findMany({ where: { id: { in: sessions } }, select: { id: true, orderId: true } }) : [],
  ]);
  const byPayment = new Map(paid.map((p) => [p.id, p.orderId])); const bySession = new Map(sess.map((s) => [s.id, s.orderId]));
  const orderIdOf = (ref: OrderRef): string | undefined => ("orderId" in ref ? ref.orderId : "payment" in ref ? byPayment.get(ref.payment) : bySession.get(ref.session));
  const ids = [...new Set(refs.flatMap((r) => { const id = r.ref ? orderIdOf(r.ref) : undefined; return id ? [id] : []; }))];
  const numbers = new Map((ids.length ? await db.order.findMany({ where: { id: { in: ids } }, select: { id: true, number: true } }) : []).map((o) => [o.id, String(o.number)]));
  const out: Record<string, { id: string; number: string }> = {};
  for (const r of refs) {
    const id = r.ref ? orderIdOf(r.ref) : undefined; const number = id ? numbers.get(id) : undefined;
    if (id && number) out[r.auditId] = { id, number };
  }
  return out;
}
