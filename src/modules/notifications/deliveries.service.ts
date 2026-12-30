/**
 * LOG DE ENTREGA + RETRY (Etapa 26). Padrão "outbox": a linha `pending` nasce NA MESMA transação da mensagem; o envio
 * acontece depois do commit. Assim:
 *  - e-mail fora ≠ atendimento fora: a mensagem já está gravada, a falha só vira `failed` (código) e o job tenta de novo;
 *  - retry nunca duplica a mensagem (só reenvia o aviso) e nunca manda o mesmo aviso duas vezes: `event_key` único +
 *    "claim" atômico (UPDATE … WHERE status <> 'sent' AND next_attempt_at <= now()) antes de chamar o provedor;
 *  - sem Resend configurado NÃO fingimos envio: `failed/not_configured` (o adapter de console nem é chamado — ele
 *    registraria o destinatário no log).
 * Nada de destinatário, assunto, corpo ou mensagem do provedor gravado aqui: só template, entidade, status e código.
 */
import { createHash } from "node:crypto";
import { db, Prisma } from "@/lib/db";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { supportConfig } from "@config/support";
import { getEmailSender } from "./notifications.service";
import { publicBaseUrl, staffConversationEmail, supportTemplates, type SupportTemplate } from "./templates";
import { loadEmailBrand } from "./email-brand";
import { staffCustomerLink, staffLinkInAccount, staffTargetForCase } from "@/modules/support/staff-target";
import { isAlertTemplate, renderAlertDelivery } from "@/modules/security-alerts/alerts.service";
import { ORDER_PAID_TEMPLATE, ORDER_PAID_TEMPLATES, isOrderPaidTemplate, sweepMissingOrderNotices, withinMs, isLockOrPoolError, isLockError } from "./order-notices";

type Tx = Prisma.TransactionClient;
export type DeliveryError = "not_configured" | "send_failed" | "no_recipient" | "no_public_url" | "entity_missing";
const RETRYABLE: DeliveryError[] = ["send_failed", "not_configured"];
/** Marca "encerrado por idade" (R-241 B-2): data no fim dos tempos — a linha sai da fila do job e continua visível como `failed`. */
const EXPIRED_AT = new Date("9999-12-31T00:00:00.000Z");
/** Espera até a próxima tentativa depois da `attempts`-ésima: avisos de pedido pago crescem até 24 h; os demais ficam em `minDelayMs`. */
export function retryDelayMs(template: string, attempts: number) {
  if (!isOrderPaidTemplate(template)) return supportConfig.emailRetry.minDelayMs;
  const d = supportConfig.orderNoticeRetry.delaysMs;
  return d[Math.min(Math.max(attempts, 1), d.length) - 1];
}

/**
 * Enfileira (idempotente pelo `eventKey`). Chame DENTRO da transação que criou o fato. `owner_product_doubt` = aviso à LOJA de uma
 * dúvida nova sobre produto (montado em `owner-notices.ts`, sem o texto).
 */
export async function enqueueDelivery(tx: Tx, d: { eventKey: string; template: SupportTemplate | "owner_product_doubt"; entityType: "support_case"; entityId: string }, now = new Date()) {
  // tempos pelo relógio da APLICAÇÃO (o claim compara com ele): misturar com now() do banco deixava a entrega presa
  // em "pending" quando o relógio do Postgres/Docker estava à frente (achado dos testes; mesma classe do risco da 23C.2)
  await tx.notificationDelivery.createMany({ data: [{ ...d, channel: "email", nextAttemptAt: now, createdAt: now, updatedAt: now }], skipDuplicates: true });
}

/** Monta o e-mail do atendimento lendo o estado ATUAL (destinatário resolvido na hora; nada guardado). */
async function renderSupport(template: SupportTemplate, caseId: string, eventKey: string) {
  const c = await db.supportCase.findUnique({ where: { id: caseId }, select: { number: true, category: true, status: true, origin: true, quoteId: true, orderId: true, customerId: true, afterSalesRequestId: true,
    customer: { select: { email: true, deletedAt: true } }, order: { select: { number: true } } } });
  if (!c) return { error: "entity_missing" as const };
  if (!c.customer.email || c.customer.deletedAt) return { error: "no_recipient" as const };
  const base = publicBaseUrl();
  if (!base) return { error: "no_public_url" as const };
  // "Falar com o cliente": destino e link do ALVO da conversa (mesma função do aviso C1 no painel), nunca o texto da mensagem
  if (template === "staff_conversation") {
    if (c.origin !== "staff") return { error: "entity_missing" as const };
    const t = await staffTargetForCase(c);
    if (!t) return { error: "entity_missing" as const };
    if (t.blocked) return { error: "no_recipient" as const };
    return { to: t.recipient, mail: staffConversationEmail({ kind: t.kind, number: t.number, link: staffCustomerLink(t, String(c.number), base, c.customerId), viaCode: !staffLinkInAccount(t, c.customerId),
      afterSalesType: t.afterSalesType, brand: await loadEmailBrand({ contacts: false }) }) };   // e-mail iniciado pela equipe: sem contatos de Empresa (M-3 do #62: vetor de golpe)
  }
  const ctx = { number: String(c.number), category: c.category, orderNumber: c.order ? String(c.order.number) : null, link: `${base}/minha-conta/suporte/${c.number}`, brand: await loadEmailBrand() };
  const mail = template === "support_reply" ? supportTemplates.support_reply({ ...ctx, resolved: eventKey.endsWith(":resolved") }) : supportTemplates[template](ctx);
  return { to: c.customer.email, mail };
}

/**
 * Chave de idempotência do provedor (R-241 B-1): `<event_key>:<hash do conteúdo>`. Mesmo aviso e mesmo conteúdo → o provedor não envia
 * de novo (24 h no Resend); conteúdo diferente (o texto é montado na hora) → chave diferente, o aviso sai ("na dúvida, enviar" — e evita
 * o 409 do provedor para a mesma chave com outro corpo). r288 B3: o conteúdo é TUDO que o provedor recebe — destinatário, assunto, texto,
 * HTML e cabeçalhos (foto trocada entre duas tentativas = chave nova, não 409). Destinatário só entra no hash. Cabe em 256 caracteres.
 */
export function deliveryIdempotencyKey(eventKey: string, m: { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }) {
  const headers = m.headers ? JSON.stringify(Object.entries(m.headers).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : "-";
  const h = createHash("sha256").update(`${m.to}\n${m.subject}\n${m.text}\n${m.html ?? ""}\n${headers}`).digest("hex").slice(0, 24);
  return `${eventKey.slice(0, 200)}:${h}`;
}

/** Espera curta (injetável nos testes). */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Tenta UMA entrega. `force` (reenvio manual) ignora a espera, nunca o "já enviado". Devolve o status final.
 * Nunca lança por falha do provedor.
 */
export async function deliver(id: string, opts: { force?: boolean; now?: Date; recordRetryMs?: readonly number[]; sendTimeoutMs?: number } = {}): Promise<"sent" | "failed" | "skipped"> {
  const now = opts.now ?? new Date();
  // R-241 B-1: a linha fica reservada por `sendLockMs` (1 h) ENQUANTO o envio acontece. Se o e-mail sair e a gravação de "enviado" não
  // for possível, o job não reenvia na hora; se o envio falhar de verdade, `fail()` traz a linha de volta para `minDelayMs` (5 min).
  const next = new Date(now.getTime() + supportConfig.emailRetry.sendLockMs);
  // claim atômico: duas chamadas simultâneas (pós-commit + job) → só uma passa
  // r298 B1: espera por trava com o mesmo limite de 1 s do aviso depois do pagamento; fila travada → "skipped" (a linha segue vencida e entra na próxima rodada)
  const lockMs = Math.max(1, Math.floor(Number(supportConfig.orderNoticeRetry.afterCommit.lockTimeoutMs)));
  const claimed = await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = ${lockMs}`);                // número da config, nunca entrada externa
    return tx.$queryRaw<{ id: string; template: string; entity_id: string; event_key: string; attempts: number; created_at: Date }[]>`
      UPDATE notification_deliveries SET attempts = attempts + 1, next_attempt_at = ${next}, updated_at = ${now}
      WHERE id = ${id}::uuid AND status <> 'sent' AND (${!!opts.force} OR next_attempt_at <= ${now})
      RETURNING id, template, entity_id::text, event_key, attempts, created_at`;
  }, { timeout: 10_000, maxWait: 2_000 }).catch((e: unknown) => { if (isLockError(e)) return null; throw e; });   // r305 B1: só a trava vira "pulado"; falta de conexão sobe
  if (!claimed) return "skipped";
  const d = claimed[0];
  if (!d) return "skipped";
  const fail = async (code: DeliveryError, provider: string | null = null) => {
    // r291 M2 + r294 B1: o dono é alertado na PRIMEIRA falha do e-mail de pagamento aprovado do cliente (antes: `email.failed` do envio direto), uma vez por AVISO (r298 M1: o registro é o do "pagamento aprovado", não o de outro e-mail do mesmo pedido),
    // sem destinatário. Olha o registro do pedido, não o número da tentativa: uma 1ª tentativa só segurada (estorno em andamento) não conta como falha.
    if (d.template === ORDER_PAID_TEMPLATE && (code === "send_failed" || code === "not_configured")
      && !(await db.auditLog.count({ where: { action: "email.failed", entityType: "order", entityId: d.entity_id, after: { path: ["kind"], equals: "payment_approved" } } }).then((n) => n > 0, () => false)))
      await audit({ actorType: "system", action: "email.failed", entityType: "order", entityId: d.entity_id, after: { kind: "payment_approved", error: code } }).catch(() => undefined);
    await db.notificationDelivery.update({ where: { id: d.id }, data: { status: "failed", lastError: code, provider, nextAttemptAt: new Date(now.getTime() + retryDelayMs(d.template, d.attempts)), updatedAt: new Date() } });
    console.warn(`[entrega] ${d.template} falhou: ${code}`);                       // só template + código (sem PII)
    return "failed" as const;
  };
  // r291 B1: estorno ou cancelamento em andamento → reserva o aviso e volta depois (nada de e-mail; não é falha)
  if (isOrderPaidTemplate(d.template) && (await import("./order-notices").then((m) => m.orderNoticeHold(d.entity_id)))) {
    await db.notificationDelivery.update({ where: { id: d.id }, data: { nextAttemptAt: new Date(now.getTime() + retryDelayMs(d.template, d.attempts)), updatedAt: new Date() } }).catch(() => undefined);
    return "skipped";
  }
  // avisos para o DONO: venda e pedido de orçamento (`owner_*`, módulo próprio, import tardio) e alertas de segurança (`alert_*`, lê a auditoria); o resto é do atendimento
  const r = await (d.template === ORDER_PAID_TEMPLATE ? import("./order-notices").then((m) => m.renderOrderPaidNotice(d.entity_id))
    : d.template.startsWith("owner_")
    ? import("./owner-notices").then((m) => (m.isOwnerTemplate(d.template) ? m.renderOwnerNotice(d.template, d.entity_id) : { error: "entity_missing" as const }))
    : isAlertTemplate(d.template) ? renderAlertDelivery(d.template, d.entity_id, d.event_key)
    // perguntas públicas (PR 2): avisos ao cliente, sem o texto (product-feedback/question-notices.ts)
    // avaliações (PR 3): convite e texto ocultado, sem o texto (product-feedback/review-notices.ts)
    : d.template.startsWith("review_") ? import("@/modules/product-feedback/review-notices").then((m) => (m.isReviewTemplate(d.template) ? m.renderReviewNotice(d.template, d.entity_id, d.created_at) : { error: "entity_missing" as const }))
    : d.template.startsWith("product_question_") ? import("@/modules/product-feedback/question-notices").then((m) => (m.isQuestionTemplate(d.template) ? m.renderQuestionNotice(d.template, d.entity_id) : { error: "entity_missing" as const }))
    : renderSupport(d.template as SupportTemplate, d.entity_id, d.event_key)).catch(() => ({ error: "send_failed" as const }));
  if ("alreadySent" in r) {                                                          // o envio antigo já avisou este pedido: fecha a linha, sem e-mail
    await db.notificationDelivery.update({ where: { id: d.id }, data: { status: "sent", provider: "audit", lastError: null, sentAt: new Date(), updatedAt: new Date() } }).catch(() => undefined);
    return "skipped";
  }
  if ("error" in r && r.error) return fail(r.error);
  if (!("to" in r) || !r.to || !r.mail) return fail("send_failed");
  const sender = getEmailSender();
  if (sender.id === "console") return fail("not_configured", "console");
  // 1) ENVIO: só aqui uma falha é "falha de envio" (recuperável)
  let providerId: string | null = null;
  try {
    providerId = (await withinMs(Math.max(1, Math.min(supportConfig.emailRetry.sendTimeoutMs, opts.sendTimeoutMs ?? Infinity)), sender.send({ to: r.to, ...r.mail, idempotencyKey: deliveryIdempotencyKey(d.event_key, { to: r.to, subject: r.mail.subject, text: r.mail.text, html: r.mail.html, headers: r.mail.headers }) }))).id;      // r294: estourou o prazo = falha de envio (o e-mail PODE ter saído: a chave do provedor barra a repetição)
  } catch {
    return fail("send_failed", sender.id);
  }
  // 2) GRAVAÇÃO de "enviado": o e-mail JÁ SAIU. Nunca volta para o caminho de falha (o job reenviaria); repete só a gravação, UMA vez
  //    e depressa (r288 B1): quem chamou (cliente, aviso do Mercado Pago, tarefa da fila) não fica preso; a reserva + a chave do provedor cobrem o resto.
  const waits = opts.recordRetryMs ?? supportConfig.emailRetry.recordRetryMs;
  for (let i = 0; i <= waits.length; i++) {
    try {
      await db.notificationDelivery.update({ where: { id: d.id }, data: { status: "sent", provider: sender.id, lastError: null, sentAt: new Date(), updatedAt: new Date() } });
      if (d.template === ORDER_PAID_TEMPLATE) await import("./order-notices").then((m) => m.recordOrderPaidSent(d.entity_id, r.to, sender.id, providerId)).catch(() => undefined);
      return "sent";
    } catch {
      if (i < waits.length) await sleep(waits[i]);
    }
  }
  // sem gravar: a linha continua reservada (1 h) e o provedor barra a mesma chave por 24 h; só o template vai para o log (sem destinatário)
  console.error(`[entrega] ${d.template}: e-mail enviado, mas não foi possível gravar "enviado"`);
  return "sent";
}

/**
 * Avisos de pedido pago que passaram do teto de idade sem sair: deixam de ser tentados, ficam `failed` (visíveis) e a auditoria do pedido
 * recebe `notification.expired` (uma vez por aviso). Nada some, nada sai atrasado demais (decisão do dono, 29/12: 48 h).
 */
async function expireStaleOrderNotices(now: Date) {
  const cutoff = new Date(now.getTime() - supportConfig.orderNoticeRetry.maxAgeMs);
  const stale = await db.notificationDelivery.findMany({
    where: { template: { in: [...ORDER_PAID_TEMPLATES] }, createdAt: { lt: cutoff }, nextAttemptAt: { lt: EXPIRED_AT },
      OR: [{ status: "pending" }, { status: "failed", lastError: { in: RETRYABLE } }] },
    take: supportConfig.emailRetry.batch, select: { id: true, template: true, entityId: true } });
  const lockMs = Math.max(1, Math.floor(Number(supportConfig.orderNoticeRetry.afterCommit.lockTimeoutMs)));
  for (const x of stale) {
    // r291 O2: encerrar a linha e registrar o vencimento são UMA coisa só: se o registro falhar nada muda e a próxima rodada repete
    // r298 B1: mesmo limite de 1 s de espera por trava; fila travada → para (as outras tarefas andam) e a próxima rodada repete
    let lockedOut = false;
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = ${lockMs}`);
      await tx.notificationDelivery.update({ where: { id: x.id }, data: { status: "failed", lastError: "send_failed", nextAttemptAt: EXPIRED_AT, updatedAt: now } });
      await audit({ actorType: "system", action: "notification.expired", entityType: "order", entityId: x.entityId, after: { template: x.template } }, tx);
    }, { timeout: 10_000, maxWait: 2_000 }).catch((e: unknown) => { lockedOut = isLockOrPoolError(e); });
    if (lockedOut) break;
  }
}

/** Job `retry-notifications`: pendentes esquecidas (processo caiu antes do envio) e falhas recuperáveis. Avisos de pedido pago: até 48 h, esperas crescentes; os demais: teto de tentativas. */
export async function retryDeliveries(now = new Date(), opts: { budgetMs?: number } = {}) {
  await expireStaleOrderNotices(now).catch(() => undefined);
  await sweepMissingOrderNotices(now);                                    // r291: completa o aviso que não chegou a ser gravado (nunca lança)
  const cutoff = new Date(now.getTime() - supportConfig.orderNoticeRetry.maxAgeMs);
  const due = await db.notificationDelivery.findMany({
    where: { nextAttemptAt: { lte: now }, AND: [
      { OR: [{ status: "pending" }, { status: "failed", lastError: { in: RETRYABLE } }] },
      { OR: [{ template: { notIn: [...ORDER_PAID_TEMPLATES] }, attempts: { lt: supportConfig.emailRetry.maxAttempts } }, { template: { in: [...ORDER_PAID_TEMPLATES] }, createdAt: { gte: cutoff } }] }] },
    orderBy: { nextAttemptAt: "asc" }, take: supportConfig.emailRetry.batch, select: { id: true } });
  const out = { sent: 0, failed: 0, skipped: 0 };
  // r288 B1: teto de tempo por rodada (a fila de tarefas roda uma de cada vez). Estourou → o resto fica vencido e entra na próxima rodada (5 min).
  const budget = opts.budgetMs ?? supportConfig.emailRetry.workerBudgetMs; const t0 = Date.now();
  for (const x of due) {
    // r298 O1: o envio leva no máximo o que RESTA do teto da rodada; restando pouco (e já tendo feito algo), o resto fica para a rodada seguinte, sem contar como falha
    const left = budget - (Date.now() - t0);
    if (out.sent + out.failed + out.skipped > 0 && left < supportConfig.emailRetry.minSendMs) break;
    out[await deliver(x.id, { now, sendTimeoutMs: left })] += 1;
  }
  return out;
}

/** Entregas de um atendimento (painel): status e código — nada de destinatário. */
export const deliveriesFor = (caseId: string) => db.notificationDelivery.findMany({ where: { entityType: "support_case", entityId: caseId }, orderBy: { createdAt: "desc" }, take: 20,
  select: { id: true, template: true, status: true, attempts: true, lastError: true, provider: true, sentAt: true, createdAt: true } });

/** Reenvio manual pelo painel (`support.manage`), auditado. Já enviado → recusado (não duplica aviso). */
export async function resendDelivery(user: SessionUser, id: string) {
  requirePermission(user, "support.manage");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundError("Envio");
  const d = await db.notificationDelivery.findUnique({ where: { id }, select: { id: true, status: true, entityId: true, template: true } });
  if (!d) throw new NotFoundError("Envio");
  if (d.status === "sent") throw new ValidationError("Este aviso já foi enviado — nada foi repetido.", "id");
  const r = await deliver(d.id, { force: true });
  await audit({ actorType: "user", actorId: user.id, action: "support.email.resend", entityType: "support_case", entityId: d.entityId, after: { template: d.template, result: r } });
  return r;
}
