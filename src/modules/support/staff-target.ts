/**
 * "Falar com o cliente" — o ALVO de uma conversa iniciada pela loja, numa função só (docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md
 * §2): para quem vai o aviso (o mesmo e-mail que o painel mostra no aviso C1), qual link o cliente recebe (conta × código) e o que
 * impede a conversa. Usado pelo serviço do Atendimento e pela entrega do e-mail — nunca dois cálculos.
 */
import { db, type Prisma } from "@/lib/db";
import { quotePublicAccessOpen } from "@/modules/customers/customer-auth.service";
import { TYPE_LABEL } from "@config/after-sales";
import { isAnonymizedEmail } from "@/lib/anonymized-email";

/** Parte 2 (§10): `after_sales` = a solicitação de pós-venda (cancelamento ou devolução), que cobre a devolução e o estorno dela. */
export type ConversationEntity = { kind: "quote" | "order" | "after_sales"; id: string };
export type StaffTarget = {
  /** `number` = o número do orçamento ou do PEDIDO (na pós-venda, o pedido da solicitação) */
  kind: "quote" | "order" | "after_sales"; entityId: string; number: string;
  /** pós-venda: o pedido e o tipo da solicitação */
  orderId?: string; afterSalesType?: "cancel" | "return";
  /** e-mail do aviso: orçamento → e-mail ATUAL do orçamento; pedido → e-mail do cliente do pedido */
  recipient: string;
  /** cliente do caso (orçamento: o do e-mail do orçamento, se existir — senão é criado como visitante ao abrir a conversa) */
  customerId: string | null;
  /** a conversa abre pela CONTA (Atendimento) — senão, pela página da entidade com código */
  inAccount: boolean;
  blocked: string | null;
  quoteKind?: "products" | "maintenance";
  label: string; adminHref: string;
};

type Client = Prisma.TransactionClient | typeof db;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const STAFF_BLOCKED = {
  deleted: "Conta do cliente excluída — não é possível falar com ele pelo site.",
  quoteClosed: "A consulta de orçamentos do site está fechada: o cliente não teria como abrir a mensagem. Combine com ele diretamente.",
} as const;
const normEmail = (e: string) => e.trim().toLowerCase();

export async function staffTargetForEntity(entity: ConversationEntity, client: Client = db): Promise<StaffTarget | null> {
  if (!UUID.test(entity.id)) return null;
  if (entity.kind === "quote") {
    const q = await client.quote.findUnique({ where: { id: entity.id }, select: { id: true, number: true, email: true, kind: true } });
    if (!q) return null;
    const email = normEmail(q.email);
    const c = await client.customer.findUnique({ where: { email }, select: { id: true, emailVerifiedAt: true, deletedAt: true } });
    const n = String(q.number);
    // LGPD, PR-L2 (§14.5): orçamento de quem foi anonimizado — nunca religa o caso nem cria visitante com o e-mail anonimizado
    const removed = !!c?.deletedAt || isAnonymizedEmail(email);
    return { kind: "quote", entityId: q.id, number: n, recipient: email, customerId: c?.id ?? null, inAccount: !!c?.emailVerifiedAt && !removed,
      blocked: removed ? STAFF_BLOCKED.deleted : !quotePublicAccessOpen() ? STAFF_BLOCKED.quoteClosed : null,
      quoteKind: q.kind === "maintenance" ? "maintenance" : "products", label: `Orçamento #${n}`, adminHref: `/admin/orcamentos/${q.id}` };
  }
  if (entity.kind === "after_sales") {
    const r = await client.afterSalesRequest.findUnique({ where: { id: entity.id }, select: { id: true, type: true, orderId: true,
      order: { select: { number: true, placedWithoutAccount: true, customerId: true, customer: { select: { email: true, emailVerifiedAt: true, deletedAt: true } } } } } });
    if (!r) return null;
    const n = String(r.order.number); const type = r.type === "cancel" ? "cancel" : "return";
    // destino, conta (R-87) e bloqueio: os do PEDIDO da solicitação — a mesma regra do aviso do pedido
    return { kind: "after_sales", entityId: r.id, orderId: r.orderId, afterSalesType: type, number: n, recipient: normEmail(r.order.customer.email), customerId: r.order.customerId,
      inAccount: !r.order.placedWithoutAccount && !!r.order.customer.emailVerifiedAt && !r.order.customer.deletedAt,
      blocked: r.order.customer.deletedAt ? STAFF_BLOCKED.deleted : null, label: `${TYPE_LABEL[type]} do pedido #${n}`, adminHref: `/admin/pos-venda/${r.id}` };
  }
  const o = await client.order.findUnique({ where: { id: entity.id }, select: { id: true, number: true, placedWithoutAccount: true, customerId: true,
    customer: { select: { email: true, emailVerifiedAt: true, deletedAt: true } } } });
  if (!o) return null;
  const n = String(o.number);
  // R-87: só o pedido feito COM a conta (e e-mail comprovado) abre pela conta — a mesma regra dos e-mails do pedido
  return { kind: "order", entityId: o.id, number: n, recipient: normEmail(o.customer.email), customerId: o.customerId,
    inAccount: !o.placedWithoutAccount && !!o.customer.emailVerifiedAt && !o.customer.deletedAt,
    blocked: o.customer.deletedAt ? STAFF_BLOCKED.deleted : null, label: `Pedido #${n}`, adminHref: `/admin/pedidos/${o.id}` };
}

/** Alvo pela conversa (entrega do e-mail): o vínculo do caso da loja (a solicitação de pós-venda vem antes do pedido dela). */
export async function staffTargetForCase(c: { quoteId: string | null; orderId: string | null; afterSalesRequestId?: string | null }, client: Client = db) {
  if (c.afterSalesRequestId) return staffTargetForEntity({ kind: "after_sales", id: c.afterSalesRequestId }, client);
  if (c.quoteId) return staffTargetForEntity({ kind: "quote", id: c.quoteId }, client);
  if (c.orderId) return staffTargetForEntity({ kind: "order", id: c.orderId }, client);
  return null;
}

/**
 * M-1 da revisão do PR #62: a conversa abre pela CONTA só se o cliente do CASO for o do e-mail atual da entidade. O caso de
 * orçamento passa ao cliente do e-mail novo na próxima mensagem da equipe; até lá (ex.: aviso na fila e e-mail trocado antes da
 * entrega), o link é o do código — nunca uma conta que ainda não vê a conversa.
 */
export const staffLinkInAccount = (t: Pick<StaffTarget, "inAccount" | "customerId">, caseCustomerId: string) => t.inAccount && t.customerId === caseCustomerId;

/** Link do aviso: conta → a conversa no Atendimento; sem conta → a página que pede o código (nunca um link que dispense o código). */
export function staffCustomerLink(t: Pick<StaffTarget, "kind" | "number" | "inAccount" | "customerId">, caseNumber: string, base: string, caseCustomerId: string) {
  if (staffLinkInAccount(t, caseCustomerId)) return `${base}/minha-conta/suporte/${caseNumber}`;
  return t.kind === "quote" ? `${base}/orcamento?numero=${t.number}` : `${base}/meus-pedidos?numero=${t.number}`;
}

/** Vínculo para o painel (lista e detalhe do Atendimento). */
export function staffLinkOf(c: { origin: string; quote: { id: string; number: bigint } | null; order: { id: string; number: bigint } | null; afterSalesRequest?: { id: string; type: string } | null }) {
  if (c.origin !== "staff") return null;
  if (c.afterSalesRequest && c.order)
    return { label: `${TYPE_LABEL[c.afterSalesRequest.type === "cancel" ? "cancel" : "return"]} do pedido #${c.order.number}`, href: `/admin/pos-venda/${c.afterSalesRequest.id}` };
  if (c.quote) return { label: `Orçamento #${c.quote.number}`, href: `/admin/orcamentos/${c.quote.id}` };
  if (c.order) return { label: `Pedido #${c.order.number}`, href: `/admin/pedidos/${c.order.id}` };
  return null;
}
