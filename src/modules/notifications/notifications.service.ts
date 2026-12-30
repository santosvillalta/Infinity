/**
 * E-mails transacionais. Idempotentes por (pedido, tipo): o mesmo aviso nunca sai duas vezes.
 * Nada de dado interno (custo, margem, tarifa) no conteúdo. Falha de envio não derruba a operação do pedido.
 */
import { db } from "@/lib/db";
import { orderDiscountLabel } from "@/modules/partners/partner-rules";
import { env } from "@config/env";
import { storeDefaults } from "@config/store";
import { PICKUP_EXPRESS_PROVIDER, pickupWhenLabel } from "@config/pickup-express";
import { formatBRL } from "@/lib/money";
import { audit } from "@/modules/audit/audit.service";
import { ResendEmailSender } from "@/integrations/email/resend/resend-sender";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import { OutboxEmailSender } from "@/integrations/email/outbox/outbox-sender";
import { STATUS_PUBLIC, TYPE_LABEL, WITHDRAW_IN_TRANSIT } from "@config/after-sales";
import { afterSalesNextStep, knownDeliveryAt, requestedBeforeDelivery } from "@/modules/after-sales/after-sales-model";
import type { EmailSender } from "./ports/email-sender";
import { buildBrand, renderEmail, withoutContacts, type EmailBlock, type EmailBrand, type EmailSpec, type Inline, type RenderedEmail } from "./email-layout";
import { loadEmailBrand } from "./email-brand";
import { helpBlock, helpInOrderBlock, orderCopy } from "./email-copy";
import { storeContact } from "@/modules/settings/store-contact";
import { getSetting } from "@/modules/settings/settings.service";
import { absoluteUrl } from "@/modules/seo/seo.service";
import { SUPPORT_PAGE_PATH, fiscalNotice } from "@/lib/fiscal-notice";
import { maskEmail, quoteNoticeEmail, quoteNoticeLink } from "@/modules/quotes/quote-notice";
import { reminderTimeLabel } from "@/modules/payments/payment-reminder";
import { isAnonymizedEmail } from "@/lib/anonymized-email";
import { dispatchDaysFor } from "@/modules/shipping/dispatch-days";
import { brand as brandText } from "@config/brand-text";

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
  order_shipped: (n) => `Pedido ${n} enviado: está a caminho`,
  order_delivered: (n) => `Pedido ${n} entregue`,
  order_cancelled: (n) => `Pedido ${n} cancelado`,
  order_refunded: (n) => `Pedido ${n} estornado`,
};

/**
 * R-121 (decisão do dono, 16/10/2026; N-8 da conferência do #68): os avisos que falam do estorno saem SEM o WhatsApp e o e-mail de
 * Empresa — o do estorno e o do cancelamento ("o estorno é feito pelo mesmo meio") — até existirem o alerta e a reautenticação ao
 * mudar esses contatos. Os de reembolso (`sendRefundEmail`) fazem o mesmo por `loadEmailBrand({ contacts: false })`.
 */
const NO_CONTACTS_KINDS: ReadonlySet<OrderEmailKind> = new Set<OrderEmailKind>(["order_refunded", "order_cancelled"]);

/** A linha da nota fiscal sob pedido em trechos (negrito + links): MESMAS palavras de `fiscalNotice.text/html` (um teste compara). */
export function fiscalInline({ whatsappUrl, supportUrl }: { whatsappUrl: string | null | undefined; supportUrl: string }): Inline[] {
  return [{ b: fiscalNotice.lead }, ` ${fiscalNotice.body} ${fiscalNotice.ask} `, ...(whatsappUrl ? ["pelo ", { a: "WhatsApp", href: whatsappUrl }, " ou "] : []),
    "na ", { a: "página de Atendimento", href: supportUrl }, `, ${fiscalNotice.tail}`];
}

/**
 * Aviso do pedido, já no layout da marca (`email-layout`). "Pedido recebido" leva a linha da nota fiscal SOB PEDIDO (MEI;
 * `@/lib/fiscal-notice`) com os canais configurados — WhatsApp só se houver número. Itens: o que já ia (quantidade, nome,
 * opção) e o total; nada interno. Exportado para teste (sem banco).
 */
export type OrderEmailInput = { number: string; totalCents: number; items: { nameSnapshot: string; offerLabelSnapshot: string | null; quantity: number }[];
  tracking?: { code: string | null; provider: string; service?: string | null } | null;
  /** Prazo de entrega escolhido na compra (dias úteis depois do envio) e prazo de despacho — só entram no texto quando existem. */
  etaDays?: number | null; dispatchDays?: number | null;
  /** Retirada na loja: o prazo vira "pronto para retirada" (M1 da revisão do #190). */
  pickup?: boolean;
  /** Retirada expressa: o destaque do link, nunca o código nem o endereço (plano §2.4). */
  pickupExpress?: boolean; pickupCollectedLabel?: string | null;
  /** O botão do pedido (a mesma regra de acesso do R-87: conta → pedido na conta; sem conta → Meus pedidos + código). */
  follow?: NonNullable<EmailSpec["cta"]>;
  /** Arq 51: com desconto, o resumo mostra Produtos, a linha do desconto ("Desconto parceiro RGBTech" ou "Desconto (cupom X)"), o Frete
   *  (se houver) e o Total — para a conta fechar à vista. Sem desconto = só o total (como antes). */
  discount?: { label: string; cents: number; subtotalCents: number; shippingCents: number } | null };
export function orderEmail(kind: OrderEmailKind, o: OrderEmailInput, channels: { whatsappUrl: string | null; supportUrl: string }, brand?: EmailBrand): RenderedEmail {
  const copy = orderCopy(kind, { tracking: o.tracking, etaDays: o.etaDays, dispatchDays: o.dispatchDays, pickup: o.pickup, pickupExpress: o.pickupExpress, pickupCollectedLabel: o.pickupCollectedLabel, supportUrl: channels.supportUrl });
  const subject = SUBJECTS[kind](o.number);
  const marca = brand ?? buildBrand({ whatsappUrl: channels.whatsappUrl });
  return renderEmail({ subject, title: subject, brand: NO_CONTACTS_KINDS.has(kind) ? withoutContacts(marca) : marca, blocks: [
    { kind: "p", text: copy.intro },
    ...copy.before,
    { kind: "items", rows: o.items.map((i) => ({ name: i.nameSnapshot, option: i.offerLabelSnapshot, qty: i.quantity })), totals: [...(o.discount && o.discount.cents > 0 ? [
      { label: "Produtos", value: formatBRL(o.discount.subtotalCents) },
      { label: o.discount.label, value: `−${formatBRL(o.discount.cents)}` },
      ...(o.discount.shippingCents > 0 ? [{ label: "Frete", value: formatBRL(o.discount.shippingCents) }] : []),
    ] : []), { label: "Total", value: formatBRL(o.totalCents), strong: true }] },
    ...(kind === "order_placed" ? [{ kind: "note", text: fiscalInline(channels) } as const] : []),
    ...copy.after,
  ], cta: o.follow ? { ...o.follow, label: kind === "order_placed" ? "Ver pedido e pagar" : "Ver pedido" } : undefined });
}

/** Texto e HTML do aviso do pedido (assinatura antiga, usada em testes). */
export function orderEmailBody(kind: OrderEmailKind, o: Parameters<typeof orderEmail>[1], channels: Parameters<typeof orderEmail>[2], brand?: EmailBrand) {
  const { text, html } = orderEmail(kind, o, channels, brand);
  return { text, html };
}

/**
 * Prazo de despacho do pedido para o e-mail: o que o checkout MOSTROU e gravou no pedido (`shippingSelected.dispatchDays`, R-183); pedido
 * anterior a isso → a regra de hoje (`dispatchDaysFor`). Sem prazo, ou falha de leitura → `null` (o e-mail não cita número nenhum).
 */
async function orderDispatchDays(shippingSelected: unknown, items: { productId: string }[]): Promise<number | null> {
  const saved = (shippingSelected as { dispatchDays?: unknown } | null)?.dispatchDays;
  if (typeof saved === "number" && Number.isFinite(saved) && saved > 0) return saved;
  if (saved === null) return null;                          // o checkout gravou "sem prazo": não inventa outro
  return dispatchDaysFor(items.map((i) => i.productId)).catch(() => null);
}

/**
 * LGPD, PR-L2 (R-08 §14.5): destino no domínio anonimizado (titular removido) → o aviso é PULADO e registrado como pulado
 * (`email.skipped.*`, motivo `titular_removido`), nunca como `email.failed` (que vira ruído nos alertas). Nada é enviado.
 */
export async function skippedForRemovedSubject(entityType: string, entityId: string, sentAction: string) {
  await audit({ actorType: "system", action: sentAction.replace(/^email\.sent\./, "email.skipped."), entityType, entityId, after: { reason: "titular_removido" } }).catch(() => undefined);
  return { sent: false as const, reason: "titular removido" };
}

/**
 * Monta o aviso do pedido (destinatário + conteúdo) lendo o estado ATUAL. Uma função só para os dois caminhos — `sendOrderEmail` e a
 * fila (R-241 B-2) — para o texto nunca divergir. `removed_subject` = titular removido/anonimizado (nada sai).
 */
export type BuiltOrderEmail = { error: "entity_missing" | "no_recipient" | "removed_subject" } | { to: string; content: RenderedEmail };
export async function buildOrderEmail(orderId: string, kind: OrderEmailKind): Promise<BuiltOrderEmail> {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, totalCents: true, subtotalCents: true, shippingCents: true, discountCents: true, couponCode: true, partnerName: true, partnerDiscount: true, partner: { select: { display: true } }, customerSnapshot: true, shippingSelected: true, pickupHandoff: { select: { collectedAt: true } }, ...FOLLOW_SELECT, items: { select: { nameSnapshot: true, offerLabelSnapshot: true, quantity: true, productId: true } }, shipments: { select: { trackingCode: true, provider: true, serviceName: true }, orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!order) return { error: "entity_missing" };
  const to = (order.customerSnapshot as { email?: string }).email;
  if (!to) return { error: "no_recipient" };
  if (isAnonymizedEmail(to)) return { error: "removed_subject" };
  // configurações fora do ar não calam o aviso: sai sem os contatos de Empresa (WhatsApp, e-mail), com a página de Atendimento (revisão do PR #35)
  const contact = await storeContact().catch(() => null);
  const eta = (order.shippingSelected as { etaDays?: unknown } | null)?.etaDays;
  const provider = (order.shippingSelected as { provider?: unknown } | null)?.provider;
  const pickup = provider === "pickup"; const pickupExpress = provider === PICKUP_EXPRESS_PROVIDER;
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const content = orderEmail(kind, { number: String(order.number), totalCents: order.totalCents, items: order.items,
    tracking: order.shipments[0] ? { code: order.shipments[0].trackingCode, provider: order.shipments[0].provider, service: order.shipments[0].serviceName } : null,
    etaDays: typeof eta === "number" && Number.isFinite(eta) && eta >= 0 ? eta : null, dispatchDays: kind === "payment_approved" || kind === "order_placed" ? await orderDispatchDays(order.shippingSelected, order.items) : null, pickup, pickupExpress, pickupCollectedLabel: order.pickupHandoff?.collectedAt ? pickupWhenLabel(order.pickupHandoff.collectedAt) : null,
    follow: followUp(site, String(order.number), order), discount: order.discountCents > 0 ? { label: orderDiscountLabel(order, "email"), cents: order.discountCents, subtotalCents: order.subtotalCents, shippingCents: order.shippingCents } : null },
    { whatsappUrl: contact?.whatsappUrl ?? null, supportUrl: absoluteUrl(SUPPORT_PAGE_PATH) }, buildBrand(contact));
  return { to, content };
}

/** Envia um aviso do pedido. Idempotente: registra em audit_logs e não repete o mesmo tipo. */
export async function sendOrderEmail(orderId: string, kind: OrderEmailKind) {
  const already = await db.auditLog.findFirst({ where: { entityType: "order", entityId: orderId, action: `email.sent.${kind}` } });
  if (already) return { sent: false, reason: "já enviado" };
  const built = await buildOrderEmail(orderId, kind);
  if ("error" in built) {
    if (built.error === "entity_missing") return { sent: false, reason: "pedido inexistente" };
    if (built.error === "no_recipient") return { sent: false, reason: "sem e-mail" };
    return skippedForRemovedSubject("order", orderId, `email.sent.${kind}`);
  }
  const { to, content } = built;
  const sender = getEmailSender();
  try {
    const r = await sender.send({ to, ...content });
    // LGPD G-16 (PR-L0b, R-08_L4 §5): só o destinatário MASCARADO na auditoria — nada lê `after.to` como prova (a idempotência olha a ação)
    await audit({ actorType: "system", action: `email.sent.${kind}`, entityType: "order", entityId: orderId, after: { to: maskEmail(to), sender: sender.id, externalId: r.id, simulated: sender.id === "console" && !env.RESEND_API_KEY } });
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
type AccessCodePurpose = "login" | "google_login" | "order_lookup" | "quote_access" | "quote_list";
const ACCESS_CODE_SUBJECT = `Seu código de acesso ${brandText.to}`;
/** O código fica FORA do assunto: o adapter de console registra o assunto no log. Exportado para teste (sem banco). */
export function accessCodeEmail(code: string, purpose: AccessCodePurpose, minutes: number, number?: string, brand?: EmailBrand): RenderedEmail {
  const what = purpose === "login" ? `entrar na sua conta ${brandText.name}`
    : purpose === "google_login" ? `entrar com o Google na sua conta ${brandText.name}`
    : purpose === "quote_list" ? `ver seus orçamentos ${brandText.in}`
    : purpose === "quote_access" ? `consultar o orçamento ${number ?? ""}`.trim() : `consultar o pedido ${number ?? ""}`.trim();
  const uses = purpose === "login" ? "Com ele você entra na sua conta e acompanha seus pedidos."
    // M-1 (LOGIN_GOOGLE.md §10): fora do Gmail, o Google não garante que o e-mail ainda é da mesma pessoa — por isso o código
    : purpose === "google_login" ? `Alguém escolheu "Entrar com o Google" usando este e-mail. Como ele não é do Gmail, ${brandText.the} confere que você ainda recebe mensagens nele antes de abrir a conta. Se não foi você, ignore: ninguém entra sem este código. Se alguém pedir este código a você (por mensagem, e-mail ou ao telefone), essa pessoa está tentando entrar na SUA conta: nunca o repasse.`
    : purpose === "quote_list" ? "Com ele você vê os seus orçamentos."
    : purpose === "quote_access" ? `Com ele você vê o orçamento ${number ?? ""}, sem precisar criar conta.`.replace(" ,", ",")
    : `Com ele você vê o pedido ${number ?? ""}, sem criar conta.`.replace(" ,", ",");
  // sem leitura de Empresa (envio fora da resposta): a ajuda é só a página de Atendimento, endereço fixo do site
  const support = `${env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")}${SUPPORT_PAGE_PATH}`;
  return renderEmail({ subject: ACCESS_CODE_SUBJECT, title: ACCESS_CODE_SUBJECT, brand, blocks: [
    { kind: "p", text: `Seu código para ${what}:` }, { kind: "code", code },
    { kind: "p", text: uses },
    { kind: "p", text: `Digite o código na página onde você o pediu. Ele vale por ${minutes} minutos e só pode ser usado uma vez.` },
    { kind: "p", text: `Não compartilhe este código com ninguém: a equipe ${brandText.of} nunca pede o seu código.` },
    { kind: "p", text: "Se você não pediu este código, ignore este e-mail." }, helpBlock(support)] });
}

/**
 * Este envio é FORA da resposta (`void sendAccessCodeEmail` em customer-auth.service: o tempo não denuncia nada) e o fluxo — e os
 * testes — esperam o e-mail logo após a emissão do código. Por isso NADA é lido do banco antes de chamar o remetente: o rodapé
 * dos e-mails de código e de segurança sai sem os contatos de Empresa (só a marca), sempre igual, e o envio começa na mesma volta.
 */
export async function sendAccessCodeEmail(to: string, code: string, purpose: AccessCodePurpose, minutes: number, number?: string): Promise<boolean> {
  if (isAnonymizedEmail(to)) return false;   // LGPD, PR-L2: nada sai para o domínio anonimizado
  try { await getEmailSender().send({ to, ...accessCodeEmail(code, purpose, minutes, number) }); return true; }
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
      shipments: { select: { deliveredAt: true } } } } } });
  if (!r) return { sent: false, reason: "inexistente" };
  const action = `email.sent.after_sales.${r.status}`;
  if (await db.auditLog.findFirst({ where: { entityType: "after_sales_request", entityId: r.id, action } })) return { sent: false, reason: "já enviado" };
  const to = (r.order.customerSnapshot as { email?: string }).email;
  if (!to) return { sent: false, reason: "sem e-mail" };
  if (isAnonymizedEmail(to)) return skippedForRemovedSubject("after_sales_request", r.id, action);
  // R-103: desistência com o pedido a caminho (devolução pedida antes da entrega)
  const before = requestedBeforeDelivery(r, knownDeliveryAt(r.order.deliveredAt, r.order.shipments));
  const tipo = before ? WITHDRAW_IN_TRANSIT.emailType : TYPE_LABEL[r.type as "cancel" | "return"] ?? "Solicitação";
  const s = STATUS_PUBLIC[r.status as keyof typeof STATUS_PUBLIC];
  const n = String(r.order.number);
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const follow = followUp(site, n, r.order);
  // R-87, condição (c): na confirmação, o próximo passo e (devolução) de onde mandar fotos — só canais configurados.
  // Contato da loja por import dinâmico (o catálogo não entra na cadeia estática das notificações).
  let steps: string[] = [];
  if (r.status === "open") {
    // contato da loja só na devolução (a linha das fotos) — o cancelamento não precisa dele (nada a carregar a mais)
    const contact = r.type === "return" && !before ? await import("@/modules/catalog/catalog.service").then((m) => m.storeContact()).catch(() => null) : null;
    const ns = afterSalesNextStep(r.type, { whatsappUrl: contact?.whatsappUrl ?? null, email: contact?.email ?? null, supportUrl: `${site}/institucional/contato` }, true, before);
    steps = [ns.next, ...(ns.photos ? [ns.photos] : [])];
  }
  const mail = afterSalesEmail({ number: n, tipo, label: s.label, hint: s.hint, steps, follow, brand: await loadEmailBrand(), supportUrl: absoluteUrl(SUPPORT_PAGE_PATH) });
  const sender = getEmailSender();
  try {
    await sender.send({ to, ...mail });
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
export const RETURN_TEXT: Record<ReturnEmailEvent, { subject: string; body: string[] }> = {
  authorized: { subject: "devolução autorizada", body: ["Sua devolução foi autorizada. O próximo passo é enviar o produto de volta — veja como na página do pedido.", "O próximo passo é com você: siga as instruções da página do pedido (botão abaixo) para embalar e postar o produto. Não envie nada antes de ler as instruções."] },
  label_ready: { subject: "etiqueta de devolução disponível", body: ["A etiqueta para enviar o produto de volta está disponível na página do pedido.", "Siga as instruções da página do pedido para embalar e postar o produto de volta."] },
  received: { subject: "devolução recebida", body: ["Recebemos o produto devolvido. Ele vai passar por análise; avisamos quando concluir.", "Você não precisa fazer nada agora. Se algo mudar, avisamos por e-mail quando a análise terminar."] },
  resolved: { subject: "análise da devolução concluída", body: ["A análise do produto devolvido foi concluída.", "O resultado está na página do pedido (botão abaixo)."] },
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

/**
 * "Acompanhe …" como BOTÃO (mesma regra e mesmo destino da linha acima; a versão texto continua com a linha de sempre).
 * Sem conta, a frase que explica o número do pedido e o código vai acima do botão.
 */
export function followUp(site: string, n: string, o: FollowOrder): NonNullable<EmailSpec["cta"]> {
  const textLine = followLine(site, n, o);
  return followsInAccount(o)
    ? { label: "Acompanhar pedido", href: `${site}/minha-conta/pedidos/${n}`, textLine }
    : { label: "Acompanhar pedido", href: `${site}/meus-pedidos`, textLine, hint: `Acompanhe com o número do pedido (${n}) e um código enviado a este e-mail.` };
}

/**
 * Aviso do pedido que só leva uma frase e o "acompanhe" (devolução e reembolso). `helpInOrder` (e-mails do R-121): a ajuda é a página
 * do pedido, não a página de Atendimento, que mostra o WhatsApp e o e-mail de Empresa (M-3 da revisão do #68).
 */
export function orderNoticeEmail(i: { number: string; subject: string; body: string | string[]; follow: NonNullable<EmailSpec["cta"]>; brand?: EmailBrand; supportUrl?: string; helpInOrder?: boolean }): RenderedEmail {
  const subject = `Pedido ${i.number}: ${i.subject}`;
  const paragraphs = (Array.isArray(i.body) ? i.body : [i.body]).map((text): EmailBlock => ({ kind: "p", text }));
  const help = i.helpInOrder ? [helpInOrderBlock()] : i.supportUrl ? [helpBlock(i.supportUrl)] : [];
  return renderEmail({ subject, title: subject, brand: i.brand, blocks: [...paragraphs, ...help], cta: i.follow });
}

/** Pós-venda (cancelamento/devolução solicitados e mudanças de situação). Exportado para teste (sem banco). */
export function afterSalesEmail(i: { number: string; tipo: string; label: string; hint: string; steps: string[]; follow: NonNullable<EmailSpec["cta"]>; brand?: EmailBrand; supportUrl?: string }): RenderedEmail {
  return renderEmail({ subject: `Pedido ${i.number}: ${i.tipo.toLowerCase()} — ${i.label.toLowerCase()}`, title: `Pedido ${i.number} — ${i.tipo.toLowerCase()}`, brand: i.brand, blocks: [
    { kind: "p", text: [{ b: `${i.label}.` }, ` ${i.hint}`] },
    ...i.steps.map((x): EmailBlock => ({ kind: "p", text: x })),
    { kind: "p", text: "Solicitar não altera o pedido sozinho: nada é cancelado, estornado ou devolvido sem a análise da nossa equipe." },
    { kind: "p", text: "Você recebe um e-mail a cada mudança nesta solicitação e pode acompanhar o andamento pelo botão abaixo." },
    ...(i.supportUrl ? [helpBlock(i.supportUrl)] : [])], cta: i.follow });
}

/** `contacts: false` (e-mails do estorno — R-121): o rodapé sai só com a marca, sem o WhatsApp e o e-mail de Empresa. */
async function sendOnce(entityType: string, entityId: string, action: string, orderNumber: string, to: string | undefined, subject: string, bodyText: string | string[], order: FollowOrder, opts: { contacts?: boolean } = {}) {
  if (await db.auditLog.findFirst({ where: { entityType, entityId, action } })) return { sent: false, reason: "já enviado" };
  if (!to) return { sent: false, reason: "sem e-mail" };
  if (isAnonymizedEmail(to)) return skippedForRemovedSubject(entityType, entityId, action);
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const mail = orderNoticeEmail({ number: orderNumber, subject, body: bodyText, follow: followUp(site, orderNumber, order), brand: await loadEmailBrand(opts), ...(opts.contacts === false ? { helpInOrder: true } : { supportUrl: absoluteUrl(SUPPORT_PAGE_PATH) }) });
  const sender = getEmailSender();
  try {
    await sender.send({ to, ...mail });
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

/** Frase do aviso de reembolso (exportada para a prévia dos e-mails e os testes). */
export function refundNotice(event: RefundEmailEvent, amountCents: number) {
  return {
    subject: event === "requested" ? "reembolso iniciado" : "reembolso concluído",
    body: event === "requested"
      ? [`Iniciamos um reembolso de ${formatBRL(amountCents)} pelo mesmo meio de pagamento. Avisamos quando for concluído.`, "Você não precisa fazer nada: avisamos por e-mail quando ele for concluído."]
      : [`O reembolso de ${formatBRL(amountCents)} foi concluído pelo mesmo meio de pagamento.`, "O prazo para aparecer na fatura ou no extrato depende do seu banco ou operadora. Se o valor não aparecer, use a ajuda da página do pedido."],
  };
}

export async function sendRefundEmail(refundId: string, event: RefundEmailEvent) {
  const r = await db.paymentRefund.findUnique({ where: { id: refundId }, select: { id: true, amountCents: true, order: { select: { number: true, customerSnapshot: true, ...FOLLOW_SELECT } } } });
  if (!r) return { sent: false, reason: "inexistente" };
  const t = refundNotice(event, r.amountCents);
  return sendOnce("payment_refund", r.id, `email.sent.refund.${event}`, String(r.order.number), (r.order.customerSnapshot as { email?: string }).email, t.subject, t.body, r.order, { contacts: false });
}

/**
 * Lembrete de pagamento (docs/04-pagamentos/LEMBRETE_PAGAMENTO.md): só o número do pedido e o horário — nenhum valor. O link
 * segue a regra do R-87 (`followsInAccount`): conta → página do pedido na conta; senão → "Meus pedidos" com o número
 * preenchido (o código por e-mail abre a página do pedido). No layout único da marca (PR #68): as MESMAS frases, na mesma
 * ordem, e o endereço vira botão (a versão texto continua com o endereço por extenso). Exportado para teste (sem banco).
 */
export function paymentReminderEmail(o: { number: string; name: string | null; endsAt: Date; inAccount: boolean; site: string; brand?: EmailBrand }): RenderedEmail {
  const first = o.name?.trim().split(/\s+/)[0] ?? "";
  const hello = first ? `Olá, ${first}!` : "Olá!";
  const when = `Seus itens estão separados até ${reminderTimeLabel(o.endsAt)} (horário de Brasília). Falta só concluir o pagamento.`;
  const url = o.inAccount ? `${o.site}/minha-conta/pedidos/${o.number}` : `${o.site}/meus-pedidos?numero=${o.number}`;
  const how = o.inAccount ? "Para pagar, abra o pedido na sua conta:" : "Para pagar, abra o link abaixo e informe o e-mail da compra; enviaremos um código para ele.";
  const paid = "Se você já pagou, não pague de novo: a confirmação pode levar alguns minutos e aparece na página do pedido.";
  const late = "Se esse horário passar sem o pagamento, os itens voltam para a venda; se você pagar depois, conferimos se ainda temos tudo e, se faltar algum item, falamos com você antes de enviar.";
  const only = "Este é o único lembrete deste pedido.";
  const subject = `Pedido ${o.number}: falta só o pagamento`;
  return renderEmail({ subject, title: subject, brand: o.brand ?? buildBrand(null, o.site), blocks: [{ kind: "p", text: hello }, { kind: "p", text: when }],
    cta: { label: "Pagar pedido", href: url, hint: how, textLine: `${how}\n${url}` }, after: `${late} ${paid} ${only}` });
}

/**
 * Envia o lembrete JÁ DECIDIDO e marcado por `payment-reminder.service` (a marca vem antes: no máximo uma vez). Aqui só monta,
 * envia e registra `email.sent.payment_reminder` ou `email.failed` (sem destinatário na falha). Nunca lança.
 */
export async function sendPaymentReminderEmail(orderId: string, endsAt: Date) {
  const o = await db.order.findUnique({ where: { id: orderId }, select: { number: true, customerSnapshot: true, ...FOLLOW_SELECT } });
  const snap = (o?.customerSnapshot ?? {}) as { email?: string; name?: string };
  if (!o || !snap.email) return { sent: false, reason: "sem e-mail" };
  if (isAnonymizedEmail(snap.email)) return skippedForRemovedSubject("order", orderId, "email.sent.payment_reminder");
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const mail = paymentReminderEmail({ number: String(o.number), name: snap.name ?? null, endsAt, inAccount: followsInAccount(o), site, brand: await loadEmailBrand() });
  const sender = getEmailSender();
  let r: { id: string | null };
  try { r = await sender.send({ to: snap.email, ...mail }); } catch (e) {
    await audit({ actorType: "system", action: "email.failed", entityType: "order", entityId: orderId, after: { kind: "payment_reminder", error: String(e).slice(0, 200) } }).catch(() => undefined);
    return { sent: false, reason: "falha no envio" };
  }
  // enviado: uma falha ao registrar não vira "falhou" (a marca do lembrete já impede um segundo)
  await audit({ actorType: "system", action: "email.sent.payment_reminder", entityType: "order", entityId: orderId, after: { to: maskEmail(snap.email), sender: sender.id, externalId: r.id, endsAt: endsAt.toISOString(), simulated: sender.id === "console" && !env.RESEND_API_KEY } }).catch(() => undefined);
  return { sent: true, sender: sender.id };
}

/**
 * E-mails de segurança da conta do cliente (senha). Mesmas regras do código de acesso: código fora do assunto,
 * nada de código/senha/destinatário em log ou auditoria; falha de envio vira `false` (a tela é sempre neutra).
 */
export type AccountSecurityEmail =
  | { kind: "verify_email"; code: string; minutes: number }
  | { kind: "password_reset"; code: string; minutes: number }
  | { kind: "signup_existing" }
  | { kind: "password_changed" }
  /** M-1 (LOGIN_GOOGLE.md §10): a 1ª entrada pelo Google numa conta que já existia */
  | { kind: "google_linked" }
  // LGPD, PR-L3 (R-08 §15): "Seus dados e privacidade" em Minha conta. `target` = o e-mail novo MASCARADO; `url` = link do próprio site
  | { kind: "account_delete"; code: string; minutes: number }
  | { kind: "email_change_current"; code: string; minutes: number; target: string }
  | { kind: "email_change_new"; code: string; minutes: number; target: string }
  | { kind: "email_change_taken" }
  | { kind: "email_changed_old"; target: string; url: string; until: string }
  | { kind: "email_changed_new" }
  | { kind: "email_change_reverted" }
  | { kind: "deletion_requested"; date: string; url: string }
  | { kind: "deletion_done" }
  | { kind: "deletion_blocked" }
  | { kind: "data_exported" }
  // revisão do #103 (6362086644): código para baixar os dados (ALTA-1), exclusão cancelada (B-A3, M-1) e o aviso ao e-mail novo no desfazer (M-4)
  | { kind: "data_export"; code: string; minutes: number }
  | { kind: "deletion_cancelled" }
  | { kind: "email_change_reverted_new" };

const SECURITY_SUBJECTS: Record<AccountSecurityEmail["kind"], string> = {
  verify_email: `Confirme seu e-mail ${brandText.in}`,
  password_reset: `Redefinição de senha ${brandText.in}`,
  signup_existing: `Você já tem conta ${brandText.in}`,
  password_changed: `Sua senha ${brandText.of} foi alterada`,
  google_linked: `Sua conta ${brandText.of} foi acessada com o Google`,
  account_delete: `Código para excluir sua conta ${brandText.in}`,
  email_change_current: `Pedido para trocar o e-mail da sua conta ${brandText.name}`,
  email_change_new: `Confirme seu novo e-mail ${brandText.in}`,
  email_change_taken: `Tentativa de usar este e-mail ${brandText.in}`,
  email_changed_old: `O e-mail da sua conta ${brandText.name} foi trocado`,
  email_changed_new: `E-mail trocado na sua conta ${brandText.name}`,
  email_change_reverted: `Desfizemos a troca de e-mail da sua conta ${brandText.name}`,
  deletion_requested: "Recebemos seu pedido de exclusão da conta",
  deletion_done: `Exclusão concluída: sua conta ${brandText.in} foi excluída`,
  deletion_blocked: "Não conseguimos concluir a exclusão da sua conta",
  data_exported: `Você baixou os seus dados ${brandText.in}`,
  data_export: `Código para baixar os seus dados ${brandText.in}`,
  deletion_cancelled: "Exclusão da conta cancelada",
  email_change_reverted_new: "A troca de e-mail para este endereço foi desfeita",
};

/** LGPD, PR-L3: os textos dos e-mails da tela "Seus dados e privacidade" (R-08 §15). Exportado para teste (sem banco). */
function privacyAccountParas(m: AccountSecurityEmail, site: string): string[] | null {
  const forgot = `${site}/esqueci-minha-senha`;
  const valid = (min: number) => `Ele vale por ${min} minutos, só pode ser usado uma vez e só funciona no aparelho em que você pediu.`;
  // B-4 da revisão do #103 (V-50): o CPF/CNPJ, o nome e o endereço da compra ficam NOS PEDIDOS guardados — o texto diz isso
  // B-6 da revisão 6366557509: o mesmo aviso de golpe do código do Google
  const scam = "Se alguém pedir este código a você (por mensagem, e-mail ou ao telefone), essa pessoa está tentando mexer na SUA conta: nunca o repasse.";
  const kept = "Os pedidos e as notas fiscais, com o nome, o CPF/CNPJ e o endereço da compra, ficam guardados até o fim do 5º ano depois da compra, sem acesso pelo site, porque a lei exige.";
  switch (m.kind) {
    case "account_delete": return ["Use este código para confirmar o pedido de exclusão da sua conta:", `§${m.code}`, valid(m.minutes),
      "Depois de confirmar, a exclusão fica marcada para daqui a 7 dias, e você pode cancelar até lá.",
      `Se não foi você, ignore este código e troque a senha em ${forgot} (isso encerra todas as sessões abertas).`, scam];
    case "email_change_current": return [`Alguém pediu para trocar o e-mail da sua conta ${brandText.name} para ${m.target}.`, "Se foi você, use este código:", `§${m.code}`, valid(m.minutes),
      `Se não foi você, ignore este código: sem ele, o e-mail não muda. E troque a senha agora em ${forgot} (isso encerra todas as sessões abertas).`, scam];
    case "email_change_new": return [`Use este código para confirmar que este e-mail é seu e passar a usá-lo na sua conta ${brandText.name}:`, `§${m.code}`, valid(m.minutes),
      "Se você não pediu, ignore este e-mail: nada muda sem o código."];
    case "email_change_taken": return [`Alguém tentou trocar o e-mail de uma conta ${brandText.of} para este endereço, mas ele já é usado na loja. Nada mudou.`,
      `Se foi você, entre com este e-mail em ${site}/entrar (ou use "Esqueci minha senha").`, "Se não foi você, ignore este e-mail."];
    case "email_changed_old": return [`O e-mail da sua conta ${brandText.name} foi trocado para ${m.target}. A partir de agora, os avisos da conta e dos pedidos vão para o novo endereço.`,
      "Se foi você, não precisa fazer nada.",
      `Não foi você? Use o botão "Não fui eu" abaixo até ${m.until}: a troca é desfeita, todas as sessões são encerradas e você cria uma senha nova pelo "Esqueci minha senha".`,
      "Antes de usar o botão, não crie conta nem faça compra com este e-mail: isso impede desfazer a troca sozinho (aí só o nosso atendimento resolve)."];
    case "email_changed_new": return [`Pronto: este passa a ser o e-mail da sua conta ${brandText.name}. Use-o para entrar e para acompanhar seus pedidos.`,
      "Se você entrava com o Google usando o e-mail antigo, agora entre com uma conta Google deste e-mail ou crie uma senha em \"Esqueci minha senha\"."];
    case "email_change_reverted": return [`Desfizemos a troca de e-mail da sua conta ${brandText.name}: ela voltou a usar este endereço.`,
      `Por segurança, todas as sessões foram encerradas e a senha foi apagada. Crie uma senha nova em ${forgot}.`, "Se precisar de ajuda, fale com o nosso atendimento."];
    case "deletion_requested": return [`Recebemos o pedido para excluir a sua conta ${brandText.in}. A exclusão está marcada para ${m.date}.`,
      "Até lá, sua conta continua funcionando. Para cancelar, use o botão abaixo (não precisa entrar na conta) ou vá em Minha conta → Privacidade.",
      `Na exclusão, apagamos do seu cadastro o nome, o telefone, o CPF/CNPJ, os endereços salvos e a senha. ${kept}`,
      `Se você não pediu, cancele pelo botão e troque sua senha em ${forgot}.`];
    case "deletion_done": return [`A exclusão da sua conta ${brandText.in} foi concluída. Apagamos do seu cadastro o nome, o telefone, o CPF/CNPJ, os endereços salvos e a senha.`, kept,
      "Este é o último e-mail sobre a sua conta. Se quiser comprar de novo, é só criar uma conta nova: ela começa vazia."];
    case "deletion_blocked": return ["Na data marcada, ainda havia pedido, pagamento, devolução ou conversa em andamento na sua conta, e por isso a exclusão não foi feita. Nada foi apagado.",
      "Quando tudo terminar (e passados 7 dias da entrega), peça de novo em Minha conta → Privacidade, ou fale com o nosso atendimento."];
    case "data_exported": return [`O arquivo com os seus dados acabou de ser baixado na sua conta ${brandText.name}.`, "Se foi você, não precisa fazer nada.",
      `Se não foi você, alguém pode estar com acesso à sua conta: troque sua senha agora em ${forgot} (isso encerra todas as sessões abertas) e fale com o nosso atendimento.`];
    case "data_export": return ["Use este código para baixar o arquivo com os seus dados:", `§${m.code}`, valid(m.minutes),
      "O arquivo traz o que a sua conta mostra (o CPF/CNPJ só com o final). O arquivo completo, com as anotações da equipe, é pedido pelo atendimento.",
      `Se não foi você, não informe este código e troque a senha em ${forgot} (isso encerra todas as sessões abertas).`, scam];
    case "deletion_cancelled": return [`A exclusão da sua conta ${brandText.in} foi cancelada: nada será apagado e a conta continua como estava.`,
      `Se não foi você que cancelou, alguém pode estar com acesso à sua conta: troque a senha em ${forgot} (isso encerra todas as sessões abertas) e fale com o nosso atendimento.`];
    case "email_change_reverted_new": return [`A troca do e-mail de uma conta ${brandText.of} para este endereço foi desfeita pelo dono do e-mail anterior ("Não fui eu"). Este endereço não é mais o da conta.`,
      "Se foi você que trocou o e-mail e não reconhece esse pedido, fale com o nosso atendimento."];
    default: return null;
  }
}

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
  if (isAnonymizedEmail(q.email)) {   // LGPD, PR-L2: titular removido — pulado, com o envio identificado (o painel lê pelo `sentAt`)
    await audit({ actorType: "system", action: "email.skipped.quote_notice", entityType: "quote", entityId: quoteId, after: { kind, sentAt, reason: "titular_removido" } }).catch(() => undefined);
    return { sent: false, reason: "titular removido" };
  }
  if (q.status !== "sent" || q.sentAt?.toISOString() !== sentAt) return { sent: false, reason: "envio substituído" };   // reaberto/reenviado no meio
  // revisão do PR #55 (BAIXA-2): com a consulta pública fechada (interruptor de rollback), o link não abriria nada — nenhum
  // e-mail sai; o motivo fica no histórico e no painel. Lido direto do env: importar `customer-auth.service` criaria ciclo.
  if (env.QUOTE_PUBLIC_ACCESS === "closed") {
    await audit({ actorType: "system", action: "email.skipped.quote_notice", entityType: "quote", entityId: quoteId, after: { kind, sentAt, reason: "consulta_fechada" } });
    return { sent: false, reason: "consulta fechada" };
  }
  const storeName = await getSetting("store.name", storeDefaults.name).catch(() => storeDefaults.name);
  const number = String(q.number);
  const content = quoteNoticeEmail({ number, validUntil: q.validUntil, updated: ev.updated, link: quoteNoticeLink(env.NEXT_PUBLIC_SITE_URL, number), storeName, brand: await loadEmailBrand(), supportUrl: absoluteUrl(SUPPORT_PAGE_PATH) });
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

/** E-mail de segurança da conta já no layout da marca. O código vai em destaque e FORA do assunto. Exportado para teste (sem banco). */
export function accountSecurityMail(m: AccountSecurityEmail, site: string, brand?: EmailBrand): RenderedEmail {
  const ignore = "Se não foi você, ignore este e-mail — nada muda sem o código.";
  const privacy = privacyAccountParas(m, site);
  if (privacy) {
    const subject = SECURITY_SUBJECTS[m.kind];
    const cta = m.kind === "email_changed_old" ? { label: "Não fui eu", href: m.url } : m.kind === "deletion_requested" ? { label: "Cancelar a exclusão", href: m.url } : undefined;
    const tail = "code" in m ? [`Não compartilhe este código com ninguém: a equipe ${brandText.of} nunca pede o seu código.`] : [];
    return renderEmail({ subject, title: subject, brand, cta,
      blocks: [...[...privacy, ...tail].map((p): EmailBlock => p.startsWith("§") ? { kind: "code", code: p.slice(1) } : { kind: "p", text: p }), helpBlock(`${site}${SUPPORT_PAGE_PATH}`)] });
  }
  const paras: string[] = m.kind === "verify_email"
    ? ["Use este código para confirmar seu e-mail e ativar sua conta:", `§${m.code}`, `Ele vale por ${m.minutes} minutos e só pode ser usado uma vez.`, "Depois de confirmar, sua conta fica ativa e você acompanha seus pedidos por ela.", "Não compartilhe este código com ninguém.", ignore]
    : m.kind === "password_reset"
      ? ["Use este código para criar uma nova senha:", `§${m.code}`, `Ele vale por ${m.minutes} minutos e só pode ser usado uma vez. Se fechou a página, informe o código em ${site}/redefinir-senha`, "Ao redefinir, todas as sessões abertas são encerradas.", `Escolha uma senha que você não usa em outros sites. ${brandText.The} nunca pede a sua senha por e-mail, WhatsApp ou telefone.`, "Não compartilhe este código com ninguém.", "Se você não pediu, ignore este e-mail: sua senha continua a mesma."]
      : m.kind === "signup_existing"
        ? [`Alguém tentou criar uma conta ${brandText.in} com este e-mail, mas ele já tem conta.`, `Para entrar: ${site}/entrar`, `Esqueceu a senha? ${site}/esqueci-minha-senha`, "Se foi você mesmo que tentou, não precisa fazer nada: é só entrar com a sua conta.", "Se não foi você, ignore este e-mail. Nenhuma alteração foi feita."]
        : m.kind === "google_linked"
          ? [`Sua conta ${brandText.of} acabou de ser acessada pela primeira vez com "Entrar com o Google", usando este e-mail.`, "Se foi você, não precisa fazer nada. Das próximas vezes, entre com o Google de novo: se o seu e-mail não for do Gmail, mandamos um código para ele a cada entrada.", `Se não foi você: troque a senha da sua conta Google e a do seu e-mail (quem entra neles consegue entrar na loja), crie uma senha nova ${brandText.in} em ${site}/esqueci-minha-senha (isso encerra todas as sessões abertas) e fale com o nosso atendimento.`, `${brandText.The} nunca pede a sua senha por e-mail, WhatsApp ou telefone.`]
        : [`A senha da sua conta ${brandText.name} acabou de ser alterada.`, "Se foi você, não precisa fazer nada.", `Se não foi você, redefina agora: ${site}/esqueci-minha-senha — e fale com o nosso atendimento.`, `${brandText.The} nunca pede a sua senha por e-mail, WhatsApp ou telefone.`, `Atendimento: ${site}${SUPPORT_PAGE_PATH}`];
  const subject = SECURITY_SUBJECTS[m.kind];
  const help = m.kind === "password_changed" ? [] : [helpBlock(`${site}${SUPPORT_PAGE_PATH}`)];     // a "senha alterada" já leva o link de Atendimento no próprio texto
  return renderEmail({ subject, title: subject, brand, blocks: [...paras.map((p): EmailBlock => p.startsWith("§") ? { kind: "code", code: p.slice(1) } : { kind: "p", text: p }), ...help] });
}

/** Fora da resposta, como o código de acesso (ver acima): sem leitura de configurações antes do envio, sem contatos no rodapé. */
export async function sendAccountSecurityEmail(to: string, m: AccountSecurityEmail): Promise<boolean> {
  if (isAnonymizedEmail(to)) return false;   // LGPD, PR-L2: nada sai para o domínio anonimizado
  try { await getEmailSender().send({ to, ...accountSecurityMail(m, env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")) }); return true; }
  catch (e) { console.warn(`[e-mail] falha ao enviar aviso da conta (${m.kind}): ${(e as Error)?.name ?? "erro"}`); return false; }
}
