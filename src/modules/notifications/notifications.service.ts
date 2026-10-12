/**
 * E-mails transacionais. Idempotentes por (pedido, tipo): o mesmo aviso nunca sai duas vezes.
 * Nada de dado interno (custo, margem, tarifa) no conteúdo. Falha de envio não derruba a operação do pedido.
 */
import { db } from "@/lib/db";
import { env } from "@config/env";
import { formatBRL } from "@/lib/money";
import { audit } from "@/modules/audit/audit.service";
import { ResendEmailSender } from "@/integrations/email/resend/resend-sender";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import { OutboxEmailSender } from "@/integrations/email/outbox/outbox-sender";
import { STATUS_PUBLIC, TYPE_LABEL, WITHDRAW_IN_TRANSIT } from "@config/after-sales";
import { afterSalesNextStep, firstDelivery, requestedBeforeDelivery } from "@/modules/after-sales/after-sales-model";
import type { EmailSender } from "./ports/email-sender";
import { storeContact } from "@/modules/settings/store-contact";
import { getSetting } from "@/modules/settings/settings.service";
import { absoluteUrl } from "@/modules/seo/seo.service";
import { SUPPORT_PAGE_PATH, fiscalNotice } from "@/lib/fiscal-notice";
import { quoteNoticeEmail, quoteNoticeLink } from "@/modules/quotes/quote-notice";
import { reminderTimeLabel } from "@/modules/payments/payment-reminder";

export type OrderEmailKind = "order_placed" | "payment_approved" | "order_shipped" | "order_delivered" | "order_cancelled" | "order_refunded";

let senderOverride: EmailSender | null = null;
export function setEmailSenderForTests(s: EmailSender | null) { senderOverride = s; }
export function getEmailSender(): EmailSender {
  if (senderOverride) return senderOverride;
  if (env.EMAIL_TRANSPORT === "outbox") return new OutboxEmailSender();
  const resend = new ResendEmailSender();
  return resend.isConfigured() ? resend : new ConsoleEmailSender();
}

const SUBJECTS: Record<OrderEmailKind, (n: string) => string> = {
  order_placed: (n) => `Pedido ${n} recebido`,
  payment_approved: (n) => `Pagamento do pedido ${n} aprovado`,
  order_shipped: (n) => `Pedido ${n} enviado`,
  order_delivered: (n) => `Pedido ${n} entregue`,
  order_cancelled: (n) => `Pedido ${n} cancelado`,
  order_refunded: (n) => `Pedido ${n} estornado`,
};

/**
 * Corpo do aviso do pedido. "Pedido recebido" leva a linha da nota fiscal SOB PEDIDO (MEI; `@/lib/fiscal-notice`) com os
 * canais configurados — WhatsApp só se houver número. Exportado para teste (sem banco).
 */
export function orderEmailBody(kind: OrderEmailKind, o: { number: string; totalCents: number; items: { nameSnapshot: string; offerLabelSnapshot: string | null; quantity: number }[]; tracking?: { code: string | null; provider: string } | null },
  channels: { whatsappUrl: string | null; supportUrl: string }) {
  const lines = o.items.map((i) => `${i.quantity}× ${i.nameSnapshot}${i.offerLabelSnapshot ? ` (${i.offerLabelSnapshot})` : ""}`);
  const intro: Record<OrderEmailKind, string> = {
    order_placed: "Recebemos seu pedido e separamos os itens. Assim que o pagamento for confirmado, preparamos o envio.",
    payment_approved: "Seu pagamento foi aprovado. Já vamos preparar o envio.",
    order_shipped: o.tracking?.code ? `Seu pedido foi enviado. Código de rastreio: ${o.tracking.code}.` : "Seu pedido foi enviado.",
    order_delivered: "Seu pedido foi entregue. Qualquer dúvida, é só responder este e-mail.",
    order_cancelled: "Seu pedido foi cancelado. Se houver pagamento confirmado, o estorno é feito pelo mesmo meio.",
    order_refunded: "O estorno do seu pedido foi processado pelo mesmo meio de pagamento.",
  };
  const fiscal = kind === "order_placed";
  const text = [`Pedido ${o.number}`, "", intro[kind], "", ...lines, "", `Total: ${formatBRL(o.totalCents)}`, ...(fiscal ? ["", fiscalNotice.text(channels)] : [])].join("\n");
  const html = `<p>Pedido <b>${o.number}</b></p><p>${intro[kind]}</p><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul><p>Total: <b>${formatBRL(o.totalCents)}</b></p>${fiscal ? `<p>${fiscalNotice.html(channels)}</p>` : ""}`;
  return { text, html };
}

/** Envia um aviso do pedido. Idempotente: registra em audit_logs e não repete o mesmo tipo. */
export async function sendOrderEmail(orderId: string, kind: OrderEmailKind) {
  const already = await db.auditLog.findFirst({ where: { entityType: "order", entityId: orderId, action: `email.sent.${kind}` } });
  if (already) return { sent: false, reason: "já enviado" };
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, totalCents: true, customerSnapshot: true, items: { select: { nameSnapshot: true, offerLabelSnapshot: true, quantity: true } }, shipments: { select: { trackingCode: true, provider: true }, orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!order) return { sent: false, reason: "pedido inexistente" };
  const to = (order.customerSnapshot as { email?: string }).email;
  if (!to) return { sent: false, reason: "sem e-mail" };
  // configurações fora do ar não calam o "Pedido recebido": sai sem o WhatsApp, com a página de Atendimento (revisão do PR #35)
  const contact = kind === "order_placed" ? await storeContact().catch(() => null) : null;
  const content = orderEmailBody(kind, { number: String(order.number), totalCents: order.totalCents, items: order.items, tracking: order.shipments[0] ? { code: order.shipments[0].trackingCode, provider: order.shipments[0].provider } : null },
    { whatsappUrl: contact?.whatsappUrl ?? null, supportUrl: absoluteUrl(SUPPORT_PAGE_PATH) });
  const sender = getEmailSender();
  try {
    const r = await sender.send({ to, subject: SUBJECTS[kind](String(order.number)), ...content });
    await audit({ actorType: "system", action: `email.sent.${kind}`, entityType: "order", entityId: orderId, after: { to, sender: sender.id, externalId: r.id, simulated: sender.id === "console" && !env.RESEND_API_KEY } });
    return { sent: true, sender: sender.id };
  } catch (e) {
    await audit({ actorType: "system", action: "email.failed", entityType: "order", entityId: orderId, after: { kind, error: String(e).slice(0, 200) } });
    return { sent: false, reason: "falha no envio" };
  }
}

/**
 * Código de acesso (24B.2): login/criação de conta ou consulta de pedido sem conta. O código NUNCA vai para log nem
 * auditoria; o destinatário também não é registrado aqui. Falha de envio devolve `false` (a tela mostra mensagem neutra).
 */
export async function sendAccessCodeEmail(to: string, code: string, purpose: "login" | "order_lookup" | "quote_access" | "quote_list", minutes: number, number?: string): Promise<boolean> {
  const what = purpose === "login" ? "entrar na sua conta Infinity"
    : purpose === "quote_list" ? "ver seus orçamentos na Infinity"
    : purpose === "quote_access" ? `consultar o orçamento ${number ?? ""}`.trim() : `consultar o pedido ${number ?? ""}`.trim();
  const text = [`Seu código para ${what}:`, "", code, "", `Ele vale por ${minutes} minutos e só pode ser usado uma vez.`, "Se você não pediu este código, ignore este e-mail."].join("\n");
  const html = `<p>Seu código para ${what}:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${code}</p><p>Ele vale por ${minutes} minutos e só pode ser usado uma vez.</p><p>Se você não pediu este código, ignore este e-mail.</p>`;
  // o código fica FORA do assunto: o adapter de console registra o assunto no log
  try { await getEmailSender().send({ to, subject: "Seu código de acesso à Infinity", text, html }); return true; }
  catch (e) { console.warn(`[e-mail] falha ao enviar código de acesso: ${(e as Error)?.name ?? "erro"}`); return false; }
}

/**
 * Pós-venda (24B.3): aviso ao cliente quando a solicitação é recebida e quando a situação muda. Idempotente por
 * (solicitação, situação) via audit_logs — o mesmo aviso nunca sai duas vezes. Falha de envio é registrada e NÃO
 * desfaz a solicitação. Sem nota interna no texto; sem destinatário no log.
 */
export async function sendAfterSalesEmail(requestId: string) {
  const r = await db.afterSalesRequest.findUnique({ where: { id: requestId }, select: { id: true, type: true, status: true, reason: true, createdAt: true,
    order: { select: { number: true, customerSnapshot: true, placedWithoutAccount: true, deliveredAt: true, customer: { select: { emailVerifiedAt: true } },
      shipments: { select: { deliveredAt: true }, orderBy: { createdAt: "desc" }, take: 1 } } } } });
  if (!r) return { sent: false, reason: "inexistente" };
  const action = `email.sent.after_sales.${r.status}`;
  if (await db.auditLog.findFirst({ where: { entityType: "after_sales_request", entityId: r.id, action } })) return { sent: false, reason: "já enviado" };
  const to = (r.order.customerSnapshot as { email?: string }).email;
  if (!to) return { sent: false, reason: "sem e-mail" };
  // R-103: desistência com o pedido a caminho (devolução pedida antes da entrega)
  const before = requestedBeforeDelivery(r, firstDelivery(r.order.shipments[0]?.deliveredAt, r.order.deliveredAt));
  const tipo = before ? WITHDRAW_IN_TRANSIT.emailType : TYPE_LABEL[r.type as "cancel" | "return"] ?? "Solicitação";
  const s = STATUS_PUBLIC[r.status as keyof typeof STATUS_PUBLIC];
  const n = String(r.order.number);
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const follow = followLine(site, n, r.order);
  // R-87, condição (c): na confirmação, o próximo passo e (devolução) de onde mandar fotos — só canais configurados.
  // Contato da loja por import dinâmico (o catálogo não entra na cadeia estática das notificações).
  let steps: string[] = [];
  if (r.status === "open") {
    // contato da loja só na devolução (a linha das fotos) — o cancelamento não precisa dele (nada a carregar a mais)
    const contact = r.type === "return" && !before ? await import("@/modules/catalog/catalog.service").then((m) => m.storeContact()).catch(() => null) : null;
    const ns = afterSalesNextStep(r.type, { whatsappUrl: contact?.whatsappUrl ?? null, email: contact?.email ?? null, supportUrl: `${site}/institucional/contato` }, true, before);
    steps = [ns.next, ...(ns.photos ? [ns.photos] : [])];
  }
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const text = [`Pedido ${n} — ${tipo.toLowerCase()}`, "", `${s.label}. ${s.hint}`, ...steps.flatMap((x) => ["", x]), "", "Solicitar não altera o pedido sozinho: nada é cancelado, estornado ou devolvido sem a análise da nossa equipe.", "", follow].join("\n");
  const html = `<p>Pedido <b>${n}</b> — ${tipo.toLowerCase()}</p><p><b>${s.label}.</b> ${s.hint}</p>${steps.map((x) => `<p>${esc(x)}</p>`).join("")}<p>Solicitar não altera o pedido sozinho: nada é cancelado, estornado ou devolvido sem a análise da nossa equipe.</p><p>${esc(follow)}</p>`;
  const sender = getEmailSender();
  try {
    await sender.send({ to, subject: `Pedido ${n}: ${tipo.toLowerCase()} — ${s.label.toLowerCase()}`, text, html });
    await audit({ actorType: "system", action, entityType: "after_sales_request", entityId: r.id, after: { sender: sender.id, simulated: sender.id === "console" && !env.RESEND_API_KEY } });
    return { sent: true };
  } catch (e) {
    await audit({ actorType: "system", action: "email.failed", entityType: "after_sales_request", entityId: r.id, after: { status: r.status, error: (e as Error)?.name ?? "erro" } }).catch(() => undefined);
    return { sent: false, reason: "falha no envio" };
  }
}

/**
 * Etapa 25 — devolução e estorno. Um e-mail por (entidade, evento), idempotente pela auditoria; só fatos REAIS
 * (nada de prazo de reembolso ou de chegada); sem nota interna, valor de outro pedido, código de rastreio completo em log.
 * Falha de envio: auditada (sem destinatário) e NÃO desfaz a operação.
 */
export type ReturnEmailEvent = "authorized" | "label_ready" | "received" | "resolved";
export type RefundEmailEvent = "requested" | "completed";
const RETURN_TEXT: Record<ReturnEmailEvent, { subject: string; body: string }> = {
  authorized: { subject: "devolução autorizada", body: "Sua devolução foi autorizada. O próximo passo é enviar o produto de volta — veja como na página do pedido." },
  label_ready: { subject: "etiqueta de devolução disponível", body: "A etiqueta para enviar o produto de volta está disponível na página do pedido." },
  received: { subject: "devolução recebida", body: "Recebemos o produto devolvido. Ele vai passar por análise; avisamos quando concluir." },
  resolved: { subject: "análise da devolução concluída", body: "A análise do produto devolvido foi concluída. Se houver reembolso, você recebe outro aviso quando ele for processado." },
};

/**
 * R-87: acompanhar pela conta só quando o pedido é DA conta (feito com ela e cliente com e-mail comprovado — o cliente que só entra
 * pelo Google não tem senha: revisão do PR #58, BAIXA-5); senão, "Meus pedidos" (consulta com código → página do pedido, onde
 * ficam pagamento, solicitações, devolução e etiqueta). Mesma regra em todos os e-mails.
 */
type FollowOrder = { placedWithoutAccount: boolean; customer: { emailVerifiedAt: Date | null } };
const FOLLOW_SELECT = { placedWithoutAccount: true, customer: { select: { emailVerifiedAt: true } } } as const;
/** A regra única do R-87 nos e-mails: o pedido é acompanhado (e pago) pela conta? */
const followsInAccount = (o: FollowOrder) => !o.placedWithoutAccount && !!o.customer.emailVerifiedAt;
function followLine(site: string, n: string, o: FollowOrder) {
  return followsInAccount(o) ? `Acompanhe em ${site}/minha-conta/pedidos/${n}` : `Acompanhe em ${site}/meus-pedidos com o número do pedido (${n}) e um código enviado a este e-mail.`;
}

async function sendOnce(entityType: string, entityId: string, action: string, orderNumber: string, to: string | undefined, subject: string, bodyText: string, order: FollowOrder) {
  if (await db.auditLog.findFirst({ where: { entityType, entityId, action } })) return { sent: false, reason: "já enviado" };
  if (!to) return { sent: false, reason: "sem e-mail" };
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const follow = followLine(site, orderNumber, order);
  const sender = getEmailSender();
  try {
    await sender.send({ to, subject: `Pedido ${orderNumber}: ${subject}`, text: [`Pedido ${orderNumber}`, "", bodyText, "", follow].join("\n"),
      html: `<p>Pedido <b>${orderNumber}</b></p><p>${bodyText}</p><p>${follow.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>` });
    await audit({ actorType: "system", action, entityType, entityId, after: { sender: sender.id, simulated: sender.id === "console" && !env.RESEND_API_KEY } });
    return { sent: true };
  } catch (e) {
    await audit({ actorType: "system", action: "email.failed", entityType, entityId, after: { event: action, error: (e as Error)?.name ?? "erro" } }).catch(() => undefined);
    return { sent: false, reason: "falha no envio" };
  }
}

export async function sendReturnEmail(returnCaseId: string, event: ReturnEmailEvent) {
  const r = await db.returnCase.findUnique({ where: { id: returnCaseId }, select: { id: true, order: { select: { number: true, customerSnapshot: true, ...FOLLOW_SELECT } } } });
  if (!r) return { sent: false, reason: "inexistente" };
  const t = RETURN_TEXT[event];
  return sendOnce("return_case", r.id, `email.sent.return.${event}`, String(r.order.number), (r.order.customerSnapshot as { email?: string }).email, t.subject, t.body, r.order);
}

export async function sendRefundEmail(refundId: string, event: RefundEmailEvent) {
  const r = await db.paymentRefund.findUnique({ where: { id: refundId }, select: { id: true, amountCents: true, order: { select: { number: true, customerSnapshot: true, ...FOLLOW_SELECT } } } });
  if (!r) return { sent: false, reason: "inexistente" };
  const body = event === "requested"
    ? `Iniciamos um reembolso de ${formatBRL(r.amountCents)} pelo mesmo meio de pagamento. Avisamos quando for concluído.`
    : `O reembolso de ${formatBRL(r.amountCents)} foi concluído pelo mesmo meio de pagamento. O prazo para aparecer no extrato depende do seu banco ou operadora.`;
  return sendOnce("payment_refund", r.id, `email.sent.refund.${event}`, String(r.order.number), (r.order.customerSnapshot as { email?: string }).email,
    event === "requested" ? "reembolso iniciado" : "reembolso concluído", body, r.order);
}

/**
 * E-mails de segurança da conta do cliente (senha). Mesmas regras do código de acesso: código fora do assunto,
 * nada de código/senha/destinatário em log ou auditoria; falha de envio vira `false` (a tela é sempre neutra).
 */
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Lembrete de pagamento (docs/04-pagamentos/LEMBRETE_PAGAMENTO.md): só o número do pedido e o horário — nenhum valor. O link
 * segue a regra do R-87 (`followsInAccount`): conta → página do pedido na conta; senão → "Meus pedidos" com o número
 * preenchido (o código por e-mail abre a página do pedido). Exportado para teste (sem banco).
 */
export function paymentReminderEmail(o: { number: string; name: string | null; endsAt: Date; inAccount: boolean; site: string }) {
  const first = o.name?.trim().split(/\s+/)[0] ?? "";
  const hello = first ? `Olá, ${first}!` : "Olá!";
  const when = `Seus itens estão separados até ${reminderTimeLabel(o.endsAt)} (horário de Brasília). Falta só concluir o pagamento.`;
  const url = o.inAccount ? `${o.site}/minha-conta/pedidos/${o.number}` : `${o.site}/meus-pedidos?numero=${o.number}`;
  const how = o.inAccount ? "Para pagar, abra o pedido na sua conta:" : "Para pagar, abra o link abaixo e informe o e-mail da compra; enviaremos um código para ele.";
  const paid = "Se você já pagou, não pague de novo: a confirmação pode levar alguns minutos e aparece na página do pedido.";
  const only = "Este é o único lembrete deste pedido.";
  const text = [hello, "", when, "", how, url, "", paid, "", only].join("\n");
  const html = `<p>${escapeHtml(hello)}</p><p>${when}</p><p>${how}<br><a href="${url}">${url}</a></p><p>${paid}</p><p>${only}</p>`;
  return { subject: `Pedido ${o.number}: falta só o pagamento`, text, html };
}

/**
 * Envia o lembrete JÁ DECIDIDO e marcado por `payment-reminder.service` (a marca vem antes: no máximo uma vez). Aqui só monta,
 * envia e registra `email.sent.payment_reminder` ou `email.failed` (sem destinatário na falha). Nunca lança.
 */
export async function sendPaymentReminderEmail(orderId: string, endsAt: Date) {
  const o = await db.order.findUnique({ where: { id: orderId }, select: { number: true, customerSnapshot: true, ...FOLLOW_SELECT } });
  const snap = (o?.customerSnapshot ?? {}) as { email?: string; name?: string };
  if (!o || !snap.email) return { sent: false, reason: "sem e-mail" };
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const mail = paymentReminderEmail({ number: String(o.number), name: snap.name ?? null, endsAt, inAccount: followsInAccount(o), site });
  const sender = getEmailSender();
  let r: { id: string | null };
  try { r = await sender.send({ to: snap.email, ...mail }); } catch (e) {
    await audit({ actorType: "system", action: "email.failed", entityType: "order", entityId: orderId, after: { kind: "payment_reminder", error: String(e).slice(0, 200) } }).catch(() => undefined);
    return { sent: false, reason: "falha no envio" };
  }
  // enviado: uma falha ao registrar não vira "falhou" (a marca do lembrete já impede um segundo)
  await audit({ actorType: "system", action: "email.sent.payment_reminder", entityType: "order", entityId: orderId, after: { to: snap.email, sender: sender.id, externalId: r.id, endsAt: endsAt.toISOString(), simulated: sender.id === "console" && !env.RESEND_API_KEY } }).catch(() => undefined);
  return { sent: true, sender: sender.id };
}

export type AccountSecurityEmail =
  | { kind: "verify_email"; code: string; minutes: number }
  | { kind: "password_reset"; code: string; minutes: number }
  | { kind: "signup_existing" }
  | { kind: "password_changed" };

const SECURITY_SUBJECTS: Record<AccountSecurityEmail["kind"], string> = {
  verify_email: "Confirme seu e-mail na Infinity",
  password_reset: "Redefinição de senha na Infinity",
  signup_existing: "Você já tem conta na Infinity",
  password_changed: "Sua senha da Infinity foi alterada",
};

/**
 * B-10 (decisão do dono, 11/10): aviso de "orçamento pronto" (1º envio) ou "atualizado" (reenvio) ao e-mail do orçamento,
 * DEPOIS de gravado o envio. Um aviso por envio — identificado pelo `sentAt` do envio; repetir não manda de novo. Sem
 * valores nem token (o link pede o código no mesmo e-mail). Falha do provedor fica registrada e NÃO desfaz o envio. A
 * auditoria guarda o tipo e o envio, nunca o endereço.
 */
export async function sendQuoteNoticeEmail(quoteId: string, ev: { sentAt: Date; updated: boolean }) {
  const kind = ev.updated ? "updated" : "ready";
  const sentAt = ev.sentAt.toISOString();
  const already = await db.auditLog.findFirst({ where: { entityType: "quote", entityId: quoteId, action: "email.sent.quote_notice", after: { path: ["sentAt"], equals: sentAt } }, select: { id: true } });
  if (already) return { sent: false, reason: "já enviado" };
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { number: true, email: true, validUntil: true, status: true, sentAt: true } });
  if (!q) return { sent: false, reason: "orçamento inexistente" };
  if (q.status !== "sent" || q.sentAt?.toISOString() !== sentAt) return { sent: false, reason: "envio substituído" };   // reaberto/reenviado no meio
  // revisão do PR #55 (BAIXA-2): com a consulta pública fechada (interruptor de rollback), o link não abriria nada — nenhum
  // e-mail sai; o motivo fica no histórico e no painel. Lido direto do env: importar `customer-auth.service` criaria ciclo.
  if (env.QUOTE_PUBLIC_ACCESS === "closed") {
    await audit({ actorType: "system", action: "email.skipped.quote_notice", entityType: "quote", entityId: quoteId, after: { kind, sentAt, reason: "consulta_fechada" } });
    return { sent: false, reason: "consulta fechada" };
  }
  const storeName = await getSetting("store.name", "Infinity Technology").catch(() => "Infinity Technology");
  const number = String(q.number);
  const content = quoteNoticeEmail({ number, validUntil: q.validUntil, updated: ev.updated, link: quoteNoticeLink(env.NEXT_PUBLIC_SITE_URL, number), storeName });
  const sender = getEmailSender();
  let r: Awaited<ReturnType<typeof sender.send>>;
  try {
    r = await sender.send({ to: q.email, ...content });
  } catch (e) {
    await audit({ actorType: "system", action: "email.failed", entityType: "quote", entityId: quoteId, after: { kind: `quote_notice.${kind}`, sentAt, error: String(e).slice(0, 200) } });
    return { sent: false, reason: "falha no envio" };
  }
  // BAIXA-1: o provedor aceitou o e-mail — uma falha daqui em diante (só a auditoria) NÃO vira "falhou"; o painel mostra "não
  // registrado" e o servidor registra a falha sem o endereço
  await audit({ actorType: "system", action: "email.sent.quote_notice", entityType: "quote", entityId: quoteId, after: { kind, sentAt, sender: sender.id, externalId: r.id, simulated: sender.id === "console" && !env.RESEND_API_KEY } })
    .catch((e) => console.error(`[orcamento] aviso enviado, mas a auditoria falhou: ${(e as Error)?.name ?? "erro"}`));
  return { sent: true, kind };
}

export async function sendAccountSecurityEmail(to: string, m: AccountSecurityEmail): Promise<boolean> {
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const ignore = "Se não foi você, ignore este e-mail — nada muda sem o código.";
  const paras: string[] = m.kind === "verify_email"
    ? ["Use este código para confirmar seu e-mail e ativar sua conta:", `§${m.code}`, `Ele vale por ${m.minutes} minutos e só pode ser usado uma vez.`, ignore]
    : m.kind === "password_reset"
      ? ["Use este código para criar uma nova senha:", `§${m.code}`, `Ele vale por ${m.minutes} minutos e só pode ser usado uma vez. Se fechou a página, informe o código em ${site}/redefinir-senha`, "Ao redefinir, todas as sessões abertas são encerradas.", "Se você não pediu, ignore este e-mail: sua senha continua a mesma."]
      : m.kind === "signup_existing"
        ? ["Alguém tentou criar uma conta na Infinity com este e-mail, mas ele já tem conta.", `Para entrar: ${site}/entrar`, `Esqueceu a senha? ${site}/esqueci-minha-senha`, "Se não foi você, ignore este e-mail. Nenhuma alteração foi feita."]
        : ["A senha da sua conta Infinity acabou de ser alterada.", `Se não foi você, redefina agora: ${site}/esqueci-minha-senha — e fale com o nosso atendimento.`];
  const text = paras.map((p) => p.replace(/^§/, "")).join("\n\n");
  const html = paras.map((p) => p.startsWith("§") ? `<p style="font-size:24px;font-weight:bold;letter-spacing:4px">${p.slice(1)}</p>` : `<p>${p}</p>`).join("");
  try { await getEmailSender().send({ to, subject: SECURITY_SUBJECTS[m.kind], text, html }); return true; }
  catch (e) { console.warn(`[e-mail] falha ao enviar aviso da conta (${m.kind}): ${(e as Error)?.name ?? "erro"}`); return false; }
}
