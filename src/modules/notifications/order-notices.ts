/**
 * Avisos do PEDIDO PAGO pela fila durável (R-241 parte B-2; docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md).
 *  - A obrigação nasce NA MESMA transação que liquida o pagamento (`enqueueOrderPaidNotices(tx, …)`): cliente (pagamento aprovado),
 *    dono (venda) e parceiro (se ligado). `INSERT … ON CONFLICT DO NOTHING`: chave repetida NUNCA lança erro dentro da transação.
 *  - Depois do commit o envio é tentado na hora (`deliverOrderPaidNotices`), cada aviso independente dos outros; se falhar ou o processo
 *    cair, o job `retry-notifications` cumpre (esperas crescentes até 48 h — `config/support.ts › orderNoticeRetry`).
 *  - Montado na hora do envio, com a MESMA função do e-mail antigo (`buildOrderEmail`): o texto não muda. Pedido que deixou de estar
 *    pago (cancelado, estornado, aguardando) não envia: informação errada é pior que silêncio.
 *  - Nada pessoal é gravado na fila: só template, entidade, status e código.
 */
import { db, Prisma } from "@/lib/db";
import { env } from "@config/env";
import { audit } from "@/modules/audit/audit.service";
import { maskEmail } from "@/modules/quotes/quote-notice";
import { buildOrderEmail, skippedForRemovedSubject } from "./notifications.service";
import { ownerNoticeEmail } from "./owner-notices";
import type { RenderedEmail } from "./email-layout";

type Tx = Prisma.TransactionClient;

export const ORDER_PAID_TEMPLATE = "order_payment_approved";
/** Os três avisos que nascem com o pagamento (mesmas chaves e modelos do aviso de venda já existente). */
export const ORDER_PAID_TEMPLATES = [ORDER_PAID_TEMPLATE, "owner_sale", "owner_partner_sale"] as const;
export const isOrderPaidTemplate = (t: string) => (ORDER_PAID_TEMPLATES as readonly string[]).includes(t);
/** Só estes estados ainda "valem" para avisar que o pagamento foi aprovado. */
const STILL_PAID = ["paid", "preparing", "shipped", "delivered"];

export const orderPaidKeys = (orderId: string) => ({ customer: `order.payment_approved:${orderId}`, owner: `owner.sale:${orderId}`, partner: `owner.partner_sale:${orderId}` });

/**
 * Grava os avisos NA transação do pagamento. Chame só quando o pedido acabou de virar pago e há estoque (como o e-mail de hoje).
 * Sem e-mail do dono configurado → sem aviso de venda ao dono (como hoje); parceiro só com o aviso ligado e algum destinatário.
 */
export async function enqueueOrderPaidNotices(tx: Tx, orderId: string, now = new Date()) {
  const keys = orderPaidKeys(orderId);
  const owner = await ownerNoticeEmail(tx);
  const o = await tx.order.findUnique({ where: { id: orderId }, select: { partner: { select: { notifyEnabled: true, notifyEmail: true } } } });
  const data = [{ eventKey: keys.customer, template: ORDER_PAID_TEMPLATE },
    ...(owner ? [{ eventKey: keys.owner, template: "owner_sale" }] : []),
    ...(o?.partner?.notifyEnabled && (o.partner.notifyEmail || owner) ? [{ eventKey: keys.partner, template: "owner_partner_sale" }] : [])]
    .map((d) => ({ ...d, entityType: "order", entityId: orderId, channel: "email", nextAttemptAt: now, createdAt: now, updatedAt: now }));
  await tx.notificationDelivery.createMany({ data, skipDuplicates: true });
}

/** Tenta enviar agora os avisos do pedido (pós-commit). Cada um por si: a falha de um não segura o outro. Nunca lança. */
export async function deliverOrderPaidNotices(orderId: string) {
  const { deliver } = await import("./deliveries.service");
  const keys = Object.values(orderPaidKeys(orderId));
  const due = await db.notificationDelivery.findMany({ where: { eventKey: { in: keys }, status: { not: "sent" } }, select: { id: true } }).catch(() => []);
  await Promise.allSettled(due.map((d) => deliver(d.id)));
}

export type OrderPaidRendered = { to: string; mail: RenderedEmail } | { alreadySent: true } | { error: "no_recipient" | "entity_missing" };

/** Monta o e-mail ao cliente na hora do envio (estado atual). */
export async function renderOrderPaidNotice(orderId: string): Promise<OrderPaidRendered> {
  // transição: o código antigo já avisou este pedido → não avisa de novo
  if (await db.auditLog.findFirst({ where: { entityType: "order", entityId: orderId, action: "email.sent.payment_approved" }, select: { id: true } })) return { alreadySent: true };
  const o = await db.order.findUnique({ where: { id: orderId }, select: { status: true } });
  if (!o || !STILL_PAID.includes(o.status)) return { error: "entity_missing" };            // cancelado/estornado/aguardando: o aviso deixou de valer
  const built = await buildOrderEmail(orderId, "payment_approved");
  if ("error" in built) {
    if (built.error === "removed_subject") { await skippedForRemovedSubject("order", orderId, "email.sent.payment_approved"); return { error: "no_recipient" }; }
    return { error: built.error === "no_recipient" ? "no_recipient" : "entity_missing" };
  }
  return { to: built.to, mail: built.content };
}

/** Depois de enviado: o mesmo registro de auditoria do envio antigo (nada lê o destinatário em claro). */
export async function recordOrderPaidSent(orderId: string, to: string, senderId: string, externalId: string | null) {
  await audit({ actorType: "system", action: "email.sent.payment_approved", entityType: "order", entityId: orderId, after: { to: maskEmail(to), sender: senderId, externalId, simulated: senderId === "console" && !env.RESEND_API_KEY } });
}
