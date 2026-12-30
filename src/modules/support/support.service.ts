/**
 * ATENDIMENTO (Etapa 26) — comunicação estruturada cliente ↔ Infinity. REGRA PRINCIPAL: comunicação NÃO controla o
 * domínio. Nada aqui cancela pedido, estorna, autoriza/recebe devolução, muda orçamento ou estoque — o atendente usa a
 * tela/serviço próprio (links "Ver pedido"/"Ver pós-venda"). Uma mensagem "quero cancelar" é só texto.
 *
 *  - Cliente: só o PRÓPRIO atendimento (dono no `where`); pedido/devolução resolvidos no servidor a partir do NÚMERO do
 *    pedido do próprio cliente (nunca UUID vindo do navegador). Entrada `.strict()`: status, responsável, prioridade,
 *    nota interna, autor, datas → recusados (mass assignment).
 *  - Texto simples (`cleanMessage`): nada é renderizado como HTML/Markdown/link; corpo NUNCA vai para log, auditoria,
 *    analytics, e-mail ou IA.
 *  - Nota interna = mensagem `internal` da equipe (CHECK no banco): nunca aparece em DTO do cliente, e-mail, analytics.
 *  - Idempotência: `create_key` por cliente e `client_key` por atendimento (clique duplo, retry, timeout → a mesma).
 *  - Concorrência: atendimento travado com FOR UPDATE; chave checada DEPOIS do lock (lição da Etapa 25); mudança de
 *    estado pela equipe com versão otimista — cliente escreveu depois que a página abriu → conflito, nada se perde.
 *  - Mensagem + atualização do atendimento + auditoria + aviso pendente na MESMA transação; envio depois do commit.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { audit } from "@/modules/audit/audit.service";
import { getPrivateFileStorage } from "@/modules/storage/storage.service";
import { deliver, deliveriesFor, enqueueDelivery } from "@/modules/notifications/deliveries.service";
import { canSupportTransition, categoryLabel, intentLabel, OPEN_SUPPORT, SUPPORT_CATEGORIES, SUPPORT_CATEGORY_CODES, SUPPORT_INTENT_CODES, SUPPORT_LEVELS, SUPPORT_STATUS_PUBLIC, SUPPORT_STATUSES,
  supportConfig, supportPriority, PRODUCT_QUESTION, type SupportCategory, type SupportLevel, type SupportStatus } from "@config/support";
import { compareQueue, computePriority, levelRank } from "./priority";
import { cleanMessage, hasUnread, ownerDoubtHourKey, productQuestionSubject, onCustomerMessage, onStaffReply, shouldNotifyCustomer, snippet, staffConversationSubject, staffNoticeDecision, subjectFor, SYSTEM_TEXT, waitingSinceOnCustomerMessage } from "./support-model";
import { staffLinkOf, staffTargetForEntity, type ConversationEntity, type StaffTarget } from "./staff-target";
import { canAccessOrder, type OrderAccess } from "@/modules/orders/order-access";
import { findCustomerQuote } from "@/modules/quotes/quotes.service";
import type { QuoteAccess } from "@/modules/quotes/quote-access";
import { maskEmail } from "@/modules/quotes/quote-notice";
import { findPublicProductRef, publicWhere } from "@/modules/products/products.public-repo";
import { ownerNoticeEmail } from "@/modules/notifications/owner-notices";
import { PRODUCT_THUMB_SELECT, toThumb } from "@/modules/orders/order-thumbs";
export type { ConversationEntity } from "./staff-target";

const CLEAR_OVERRIDE = { priorityOverride: null, priorityOverrideReason: null, priorityOverrideById: null, priorityOverrideAt: null } as const;
/** Resolver encerra a elevação manual (não há mais espera a priorizar) — registrado. */
const auditOverrideCleared = (tx: Prisma.TransactionClient, user: SessionUser, caseId: string, was: string) =>
  audit({ actorType: "user", actorId: user.id, action: "support.priority.override_removed", entityType: "support_case", entityId: caseId, before: { override: was }, after: { override: null, cause: "resolved" } }, tx);
import { InvalidAttachmentError, validateSupportFile, type ValidatedFile } from "./attachment-validate";
import { deletedProductIds } from "@/modules/products/live-product";
import { brand } from "@config/brand-text";

type Tx = Prisma.TransactionClient;
export type IncomingFile = { bytes: Buffer; name?: string | null; declaredType?: string | null };

const createLimiter = createRateLimiter(supportConfig.rate.createPerCustomer);
const messageLimiter = createRateLimiter(supportConfig.rate.messagePerCustomer);
const staffLimiter = createRateLimiter(supportConfig.rate.staffActionsPerUser);
export function resetSupportLimitersForTests(id: string) { createLimiter.reset(`suporte:novo:${id}`); messageLimiter.reset(`suporte:msg:${id}`); staffLimiter.reset(`suporte:equipe:${id}`); }

const isP2002 = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const bodyOrThrow = (raw: string, max?: number) => {
  const b = cleanMessage(raw, max);
  if (!b) throw new ValidationError(`Escreva uma mensagem (de ${supportConfig.messageMin} a ${max ?? supportConfig.messageMax} caracteres).`, "message");
  return b;
};

function validateFiles(files: IncomingFile[]): ValidatedFile[] {
  if (files.length > supportConfig.attachments.maxPerMessage) throw new ValidationError(`Envie no máximo ${supportConfig.attachments.maxPerMessage} arquivos por mensagem.`, "files");
  return files.map((f, i) => {
    try { return validateSupportFile(f); }
    catch (e) { if (e instanceof InvalidAttachmentError) throw new ValidationError(`Arquivo ${i + 1}: ${e.message}`, "files"); throw e; }
  });
}

/** Grava os arquivos ANTES da transação (chave gerada aqui); `cleanup` apaga se o banco recusar — nada órfão. */
async function storeFiles(caseId: string, files: ValidatedFile[]) {
  const storage = getPrivateFileStorage();
  const stored = files.map((f) => ({ ...f, key: `support/${caseId}/${randomUUID()}.${f.ext}` }));
  for (const s of stored) await storage.put(s.key, s.data);
  return { stored, cleanup: async () => { for (const s of stored) await storage.delete(s.key).catch(() => undefined); } };
}
const attachmentRows = (caseId: string, messageId: string, stored: (ValidatedFile & { key: string })[]) =>
  stored.map((s) => ({ caseId, messageId, storageKey: s.key, contentType: s.type, sizeBytes: s.data.length, fileName: s.fileName }));

/** Trava o atendimento (ordem: atendimento → nada mais; pedido/devolução NÃO são travados — atendimento não os altera). */
async function lockCase(tx: Tx, caseId: string) {
  const rows = await tx.$queryRaw<{ id: string; status: SupportStatus; version: number; customer_id: string; customer_last_read_at: Date | null; first_staff_reply_at: Date | null; resolved_at: Date | null;
    waiting_since: Date | null; intent: string | null; category: string; priority_override: SupportLevel | null; origin: string; last_customer_message_at: Date | null;
    quote_id: string | null; order_id: string | null }[]>`
    SELECT id, status, version, customer_id::text, customer_last_read_at, first_staff_reply_at, resolved_at, waiting_since, intent, category, priority_override, origin, last_customer_message_at,
      quote_id::text, order_id::text
    FROM support_cases WHERE id = ${caseId}::uuid FOR UPDATE`;
  if (!rows[0]) throw new NotFoundError("Atendimento");
  return rows[0];
}

/** Envio pós-commit (nunca derruba a ação: falha vira `failed` e o job tenta de novo). */
async function deliverKey(eventKey: string | null) {
  if (!eventKey) return;
  const d = await db.notificationDelivery.findUnique({ where: { eventKey }, select: { id: true } }).catch(() => null);
  if (d) await deliver(d.id).catch(() => undefined);
}

// =============================================================================================== CLIENTE
/**
 * "Falar com o cliente": o que a CONTA vê. Conversas abertas pelo cliente, sempre; as INICIADAS PELA LOJA só quando a conta
 * poderia ver a entidade — pedido feito com a conta (R-87: pedido feito sem conta abre só pela página do pedido, com código) ou
 * orçamento com o e-mail ATUAL da conta (SEC-01). Mesma regra em lista, detalhe, resposta, contadores e anexos.
 */
async function accountCaseWhere(customerId: string): Promise<Prisma.SupportCaseWhereInput> {
  const me = await db.customer.findUnique({ where: { id: customerId }, select: { email: true } });
  return { customerId, OR: [{ origin: { not: "staff" } }, { origin: "staff", quoteId: null, order: { placedWithoutAccount: false } },
    // M-1 da conferência do delta 2 do #99 (LGPD): igualdade EXATA — o `mode: "insensitive"` virava ILIKE e o `_` do e-mail da conta casava com
    // o orçamento de OUTRA pessoa (tela do Atendimento e arquivo do `ops:privacy-export`); os dois e-mails já são gravados em minúsculas
    ...(me ? [{ origin: "staff", quote: { email: me.email.trim().toLowerCase() } }] : [])] };
}
const ACCOUNT_VISIBLE_SQL = Prisma.sql`(sc.origin <> 'staff'
  OR (sc.quote_id IS NULL AND EXISTS (SELECT 1 FROM orders o WHERE o.id = sc.order_id AND NOT o.placed_without_account))
  OR EXISTS (SELECT 1 FROM quotes q JOIN customers cu ON cu.id = sc.customer_id WHERE q.id = sc.quote_id AND lower(q.email) = lower(cu.email)))`;

const createSchema = z.object({
  // 26A.2: tipo da conversa (Dúvida/Problema/Reclamação). Obrigatório para conversas novas; prioridade é SEMPRE do servidor.
  intent: z.enum(SUPPORT_INTENT_CODES),
  category: z.enum(SUPPORT_CATEGORY_CODES),
  orderNumber: z.string().regex(/^\d{1,12}$/).optional(),
  aboutReturn: z.literal("1").optional(),
  message: z.string().max(20_000),
  createKey: z.string().uuid(),
  /** "Tire sua dúvida sobre este produto": SLUG do produto (nunca id); só produto publicado. Assunto e tipo passam a ser do servidor. */
  productSlug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/).optional(),
}).strict();

export type CreateCaseResult = { number: string; created: boolean };

export async function createSupportCase(customerId: string, raw: unknown, files: IncomingFile[] = []): Promise<CreateCaseResult> {
  const i = createSchema.parse(raw);
  const existing = await db.supportCase.findUnique({ where: { customerId_createKey: { customerId, createKey: i.createKey } }, select: { number: true } });
  if (existing) return { number: String(existing.number), created: false };                 // retry/clique duplo
  const body = bodyOrThrow(i.message);
  const valid = validateFiles(files);
  if (i.productSlug) return createProductQuestion(customerId, { ...i, productSlug: i.productSlug }, body, valid);
  const cat = SUPPORT_CATEGORIES.find((c) => c.code === i.category)!;
  // pedido do PRÓPRIO cliente, pelo número — inexistente ou alheio = mesma resposta
  const order = i.orderNumber ? await db.order.findFirst({ where: { number: BigInt(i.orderNumber), customerId }, select: { id: true, number: true } }) : null;
  if (i.orderNumber && !order) throw new NotFoundError("Pedido");
  if (cat.needsOrder && !order) throw new ValidationError("Escolha o pedido relacionado a este assunto.", "orderNumber");
  let afterSalesRequestId: string | null = null; let returnCaseId: string | null = null;
  if (order && (i.aboutReturn || i.category === "return" || i.category === "refund")) {
    const rc = await db.returnCase.findFirst({ where: { orderId: order.id, customerId }, orderBy: { createdAt: "desc" }, select: { id: true, afterSalesRequestId: true } });
    if (rc) { returnCaseId = rc.id; afterSalesRequestId = rc.afterSalesRequestId; }
  }
  if (order && !afterSalesRequestId && (i.category === "cancel" || i.category === "return" || i.category === "refund")) {
    const req = await db.afterSalesRequest.findFirst({ where: { orderId: order.id, customerId, type: i.category === "cancel" ? "cancel" : "return" }, orderBy: { createdAt: "desc" }, select: { id: true } });
    afterSalesRequestId = req?.id ?? null;
  }
  if (!createLimiter.hit(`suporte:novo:${customerId}`).allowed) throw new ValidationError("Você abriu muitos atendimentos seguidos. Responda em um atendimento existente ou tente mais tarde.", "message");
  const caseId = randomUUID();
  const orderNumber = order ? String(order.number) : null;
  const isReturn = !!returnCaseId && (!!i.aboutReturn || i.category === "return");
  const { stored, cleanup } = await storeFiles(caseId, valid);
  const eventKey = `support.case.created:${caseId}`;
  try {
    const number = await db.$transaction(async (tx) => {
      const now = new Date();
      const c = await tx.supportCase.create({ data: { id: caseId, customerId, intent: i.intent, waitingSince: now, category: i.category, subject: subjectFor(i.category, orderNumber, isReturn),
        origin: isReturn ? "return" : order ? "order" : "account", orderId: order?.id ?? null, afterSalesRequestId, returnCaseId, createKey: i.createKey,
        lastMessageAt: now, lastCustomerMessageAt: now, customerLastReadAt: now, createdAt: now, updatedAt: now }, select: { number: true } });
      const m = await tx.supportMessage.create({ data: { caseId, authorType: "customer", body, clientKey: i.createKey, createdAt: now }, select: { id: true } });
      if (stored.length) await tx.supportAttachment.createMany({ data: attachmentRows(caseId, m.id, stored) });
      await audit({ actorType: "customer", actorId: customerId, action: "support.case.created", entityType: "support_case", entityId: caseId,
        after: { intent: i.intent, category: i.category, origin: isReturn ? "return" : order ? "order" : "account", hasOrder: !!order, attachments: stored.length } }, tx);   // sem corpo
      await enqueueDelivery(tx, { eventKey, template: "support_case_created", entityType: "support_case", entityId: caseId }, now);
      return String(c.number);
    });
    await deliverKey(eventKey);
    return { number, created: true };
  } catch (e) {
    await cleanup();
    if (isP2002(e)) {                                                                     // corrida de dois envios iguais
      const again = await db.supportCase.findUnique({ where: { customerId_createKey: { customerId, createKey: i.createKey } }, select: { number: true } });
      if (again) return { number: String(again.number), created: false };
    }
    throw e;
  }
}

/**
 * Dúvida sobre um PRODUTO (PR 1 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.1). Mesmo núcleo da conversa
 * comum (idempotência, limite, auditoria sem corpo, aviso ao cliente na mesma transação) com: produto resolvido pelo slug entre os
 * PUBLICADOS (rascunho, excluído ou inexistente = a mesma recusa), assunto e tipo FIXOS do servidor (o que vier em category/intent é
 * ignorado), sem pedido (CHECK no banco), e o aviso ao DONO — sem o texto, no máximo um por hora — enfileirado na mesma transação.
 */
async function createProductQuestion(customerId: string, i: { createKey: string; productSlug: string; orderNumber?: string; aboutReturn?: "1" }, body: string, valid: ValidatedFile[]): Promise<CreateCaseResult> {
  if (i.orderNumber || i.aboutReturn) throw new ValidationError("A dúvida sobre um produto não pode ser ligada a um pedido. Para falar de um pedido, use a página dele.", "orderNumber");
  const product = await findPublicProductRef(i.productSlug);
  if (!product) throw new NotFoundError("Produto");
  if (!createLimiter.hit(`suporte:novo:${customerId}`).allowed) throw new ValidationError("Você abriu muitos atendimentos seguidos. Responda em um atendimento existente ou tente mais tarde.", "message");
  const caseId = randomUUID();
  const { stored, cleanup } = await storeFiles(caseId, valid);
  const eventKey = `support.case.created:${caseId}`;
  const notifyOwner = !!(await ownerNoticeEmail());                                             // sem e-mail de avisos configurado = sem aviso
  const { category, intent } = PRODUCT_QUESTION;
  let ownerKey: string | null = null;
  try {
    const number = await db.$transaction(async (tx) => {
      const now = new Date();
      ownerKey = notifyOwner ? ownerDoubtHourKey(now) : null;                                    // no máximo 1 aviso por hora (chave única na fila)
      if ((await deletedProductIds(tx, [product.id])).size) throw new NotFoundError("Produto");   // R-227: os arquivos enviados são limpos pelo catch
      const c = await tx.supportCase.create({ data: { id: caseId, customerId, intent, waitingSince: now, category, subject: productQuestionSubject(product.name),
        origin: "product", productId: product.id, createKey: i.createKey, lastMessageAt: now, lastCustomerMessageAt: now, customerLastReadAt: now, createdAt: now, updatedAt: now }, select: { number: true } });
      const m = await tx.supportMessage.create({ data: { caseId, authorType: "customer", body, clientKey: i.createKey, createdAt: now }, select: { id: true } });
      if (stored.length) await tx.supportAttachment.createMany({ data: attachmentRows(caseId, m.id, stored) });
      await audit({ actorType: "customer", actorId: customerId, action: "support.case.created", entityType: "support_case", entityId: caseId,
        after: { intent, category, origin: "product", hasOrder: false, hasProduct: true, attachments: stored.length } }, tx);   // sem corpo
      await enqueueDelivery(tx, { eventKey, template: "support_case_created", entityType: "support_case", entityId: caseId }, now);
      if (ownerKey) await enqueueDelivery(tx, { eventKey: ownerKey, template: "owner_product_doubt", entityType: "support_case", entityId: caseId }, now);
      return String(c.number);
    });
    await deliverKey(eventKey);
    await deliverKey(ownerKey);
    return { number, created: true };
  } catch (e) {
    await cleanup();
    if (isP2002(e)) {                                                                     // corrida de dois envios iguais
      const again = await db.supportCase.findUnique({ where: { customerId_createKey: { customerId, createKey: i.createKey } }, select: { number: true } });
      if (again) return { number: String(again.number), created: false };
    }
    throw e;
  }
}

const replySchema = z.object({ caseNumber: z.string().regex(/^\d{1,12}$/), message: z.string().max(20_000), clientKey: z.string().uuid() }).strict();

/** Cliente responde ao PRÓPRIO atendimento. Resolvido → reabre (política simples: sempre reabre; documentada). */
export async function addCustomerMessage(customerId: string, raw: unknown, files: IncomingFile[] = []) {
  const i = replySchema.parse(raw);
  const c = await db.supportCase.findFirst({ where: { number: BigInt(i.caseNumber), ...(await accountCaseWhere(customerId)) }, select: { id: true } });
  if (!c) throw new NotFoundError("Atendimento");
  return appendCustomerMessage(c, customerId, i, files);
}

/** Núcleo da mensagem do cliente (conta ou página da entidade): quem chama já provou o acesso ao caso `c`. */
async function appendCustomerMessage(c: { id: string }, customerId: string, i: { message: string; clientKey: string }, files: IncomingFile[]) {
  if (await db.supportMessage.findUnique({ where: { caseId_clientKey: { caseId: c.id, clientKey: i.clientKey } }, select: { id: true } })) return { duplicate: true, reopened: false };
  const body = bodyOrThrow(i.message);
  const valid = validateFiles(files);
  if (!messageLimiter.hit(`suporte:msg:${customerId}`).allowed) throw new ValidationError("Muitas mensagens seguidas. Aguarde alguns minutos e tente de novo.", "message");
  const { stored, cleanup } = await storeFiles(c.id, valid);
  try {
    return await db.$transaction(async (tx) => {
      const cur = await lockCase(tx, c.id);
      if (cur.customer_id !== customerId) throw new NotFoundError("Atendimento");
      if (await tx.supportMessage.findUnique({ where: { caseId_clientKey: { caseId: c.id, clientKey: i.clientKey } }, select: { id: true } })) {
        await cleanup(); return { duplicate: true, reopened: false };
      }
      if (stored.length) {
        const count = await tx.supportAttachment.count({ where: { caseId: c.id } });
        if (count + stored.length > supportConfig.attachments.maxPerCase) throw new ValidationError(`Cada atendimento aceita até ${supportConfig.attachments.maxPerCase} arquivos (já há ${count}).`, "files");
      }
      const now = new Date(); const eff = onCustomerMessage(cur.status);
      if (eff.reopened) await tx.supportMessage.create({ data: { caseId: c.id, authorType: "system", systemCode: "reopened_by_customer", body: SYSTEM_TEXT.reopened_by_customer, createdAt: now } });
      const m = await tx.supportMessage.create({ data: { caseId: c.id, authorType: "customer", body, clientKey: i.clientKey, createdAt: new Date(now.getTime() + 1) }, select: { id: true } });
      if (stored.length) await tx.supportAttachment.createMany({ data: attachmentRows(c.id, m.id, stored) });
      await tx.supportCase.update({ where: { id: c.id }, data: { status: eff.to, resolvedAt: null, ...(eff.reopened ? { reopenedCount: { increment: 1 } } : {}),
        waitingSince: waitingSinceOnCustomerMessage(cur.status, cur.waiting_since, now),
        lastMessageAt: now, lastCustomerMessageAt: now, customerLastReadAt: new Date(now.getTime() + 1), version: { increment: 1 }, updatedAt: now } });
      if (eff.reopened) await audit({ actorType: "customer", actorId: customerId, action: "support.case.reopened", entityType: "support_case", entityId: c.id, before: { status: cur.status }, after: { status: eff.to, by: "customer" } }, tx);
      return { duplicate: false, reopened: eff.reopened };
    });
  } catch (e) {
    await cleanup();
    if (isP2002(e)) return { duplicate: true, reopened: false };
    throw e;
  }
}

export type CustomerCaseSummary = { number: string; subject: string; categoryLabel: string; intentLabel: string | null; status: SupportStatus; statusLabel: string; statusTone: "neutral" | "info" | "success";
  lastMessageAt: Date; createdAt: Date; unread: boolean; orderNumber: string | null; aboutReturn: boolean;
  /** 26A.2: última mensagem da conversa (quem + trecho curto) — só mensagens públicas do PRÓPRIO atendimento */
  last: { from: string; text: string } | null };

export async function listCustomerCases(customerId: string, rawPage: unknown = 1) {
  const page = Math.min(500, Math.max(1, Number.parseInt(String(rawPage ?? "1"), 10) || 1));
  const size = supportConfig.customerPageSize;
  const [total, rows] = await Promise.all([
    accountCaseWhere(customerId).then((where) => db.supportCase.count({ where })),
    accountCaseWhere(customerId).then((where) => db.supportCase.findMany({ where, orderBy: { lastMessageAt: "desc" }, skip: (page - 1) * size, take: size,
      select: { id: true, number: true, subject: true, category: true, intent: true, status: true, lastMessageAt: true, lastStaffMessageAt: true, customerLastReadAt: true, createdAt: true,
        returnCaseId: true, order: { select: { number: true } } } })),
  ]);
  const last = rows.length ? await db.$queryRaw<{ case_id: string; author_type: string; body: string }[]>`
    SELECT DISTINCT ON (case_id) case_id::text, author_type, body FROM support_messages
    WHERE case_id IN (${Prisma.join(rows.map((r) => Prisma.sql`${r.id}::uuid`))}) AND visibility = 'public' AND author_type <> 'system'
    ORDER BY case_id, created_at DESC` : [];
  const lastBy = new Map(last.map((l) => [l.case_id, l]));
  const items: CustomerCaseSummary[] = rows.map((r) => {
    const st = SUPPORT_STATUS_PUBLIC[r.status as SupportStatus]; const l = lastBy.get(r.id);
    return { number: String(r.number), subject: r.subject, categoryLabel: categoryLabel(r.category), intentLabel: intentLabel(r.intent), status: r.status as SupportStatus, statusLabel: st.label, statusTone: st.tone,
      lastMessageAt: r.lastMessageAt, createdAt: r.createdAt, unread: hasUnread(r.lastStaffMessageAt, r.customerLastReadAt), orderNumber: r.order ? String(r.order.number) : null, aboutReturn: !!r.returnCaseId,
      last: l ? { from: l.author_type === "customer" ? "Você" : `Equipe ${brand.name}`, text: snippet(l.body) } : null };
  });
  return { items, total, page, pages: Math.max(1, Math.ceil(total / size)) };
}

/** Quantos atendimentos do cliente têm resposta da equipe ainda não lida (por CONVERSA — "Nova resposta" em cada item). */
export async function customerUnreadCount(customerId: string): Promise<number> {
  const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM support_cases sc
    WHERE sc.customer_id = ${customerId}::uuid AND sc.last_staff_message_at IS NOT NULL AND sc.last_staff_message_at > COALESCE(sc.customer_last_read_at, '-infinity'::timestamptz)
      AND ${ACCOUNT_VISIBLE_SQL}`;
  return n;
}

/**
 * INDICADOR GLOBAL da navegação (26A): conversas com resposta da equipe chegada DEPOIS da última visita à lista e
 * ainda não lidas. Entrar na lista apaga o global; cada conversa continua "Nova resposta" até ser aberta; nova
 * mensagem depois disso acende o global de novo. Tudo no servidor (nada de estado só no navegador).
 */
export async function customerSupportIndicator(customerId: string): Promise<number> {
  const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM support_cases sc JOIN customers c ON c.id = sc.customer_id
    WHERE sc.customer_id = ${customerId}::uuid AND sc.last_staff_message_at IS NOT NULL
      AND sc.last_staff_message_at > GREATEST(COALESCE(sc.customer_last_read_at, '-infinity'::timestamptz), COALESCE(c.support_inbox_seen_at, '-infinity'::timestamptz))
      AND ${ACCOUNT_VISIBLE_SQL}`;
  return n;
}

/** O cliente abriu a LISTA do atendimento (monotônico: GREATEST). Só a própria conta — o id vem da sessão. */
export async function markCustomerInboxSeen(customerId: string, now = new Date()) {
  await db.$executeRaw`UPDATE customers SET support_inbox_seen_at = GREATEST(COALESCE(support_inbox_seen_at, '-infinity'::timestamptz), ${now}) WHERE id = ${customerId}::uuid`;
}

type AttachmentDTO = { id: string; fileName: string; contentType: string; sizeBytes: number; isImage: boolean };
const toAttachment = (a: { id: string; fileName: string; contentType: string; sizeBytes: number }): AttachmentDTO => ({ ...a, isImage: a.contentType.startsWith("image/") });

/** Mensagens da página (as N mais recentes em ordem cronológica) + anexos numa consulta só (sem N+1). */
async function loadThread(caseId: string, visibility: "public" | "all", all: boolean) {
  const take = all ? supportConfig.threadPageSize * 5 : supportConfig.threadPageSize;
  const rows = await db.supportMessage.findMany({ where: { caseId, ...(visibility === "public" ? { visibility: "public" } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: take + 1,
    select: { id: true, authorType: true, visibility: true, body: true, systemCode: true, createdAt: true, authorUser: { select: { name: true } } } });
  const more = rows.length > take;
  const msgs = rows.slice(0, take).reverse();
  const files = msgs.length ? await db.supportAttachment.findMany({ where: { messageId: { in: msgs.map((m) => m.id) } }, orderBy: { createdAt: "asc" },
    select: { id: true, messageId: true, fileName: true, contentType: true, sizeBytes: true } }) : [];
  return { more, msgs, files };
}

export type CustomerMessageDTO = { id: string; author: "customer" | "staff" | "system"; authorLabel: string; body: string; at: Date; attachments: AttachmentDTO[] };

/** Detalhe do PRÓPRIO atendimento: só mensagens públicas; equipe = "Equipe Infinity" (sem nome de funcionário). */
export async function getCustomerCase(customerId: string, numberRaw: string, opts: { all?: boolean } = {}) {
  if (!/^\d{1,12}$/.test(numberRaw)) return null;
  const c = await db.supportCase.findFirst({ where: { number: BigInt(numberRaw), ...(await accountCaseWhere(customerId)) },
    select: { id: true, number: true, subject: true, category: true, intent: true, status: true, createdAt: true, lastMessageAt: true, lastStaffMessageAt: true, customerLastReadAt: true,
      order: { select: { number: true } }, returnCaseId: true, product: { select: PRODUCT_REF_SELECT } } });
  if (!c) return null;
  const { more, msgs, files } = await loadThread(c.id, "public", !!opts.all);
  const st = SUPPORT_STATUS_PUBLIC[c.status as SupportStatus];
  const messages: CustomerMessageDTO[] = msgs.map((m) => ({ id: m.id, author: m.authorType as CustomerMessageDTO["author"],
    authorLabel: m.authorType === "customer" ? "Você" : m.authorType === "staff" ? `Equipe ${brand.name}` : brand.name,
    body: m.authorType === "system" ? SYSTEM_TEXT[m.systemCode ?? ""] ?? "Atualização do atendimento." : m.body, at: m.createdAt,
    attachments: files.filter((f) => f.messageId === m.id).map(toAttachment) }));
  return { id: c.id, number: String(c.number), subject: c.subject, categoryLabel: categoryLabel(c.category), intentLabel: intentLabel(c.intent), status: c.status as SupportStatus, statusLabel: st.label, statusHint: st.hint, statusTone: st.tone,
    createdAt: c.createdAt, orderNumber: c.order ? String(c.order.number) : null, aboutReturn: !!c.returnCaseId, unread: hasUnread(c.lastStaffMessageAt, c.customerLastReadAt),
    product: c.product ? customerProductRef(c.product) : null,
    messages, hasOlder: more, attachmentsLimit: supportConfig.attachments.maxPerMessage };
}

/** Produto da dúvida (só nome, código e foto — nada de preço, estoque ou custo). */
const PRODUCT_REF_SELECT = { id: true, name: true, sku: true, slug: true, status: true, deletedAt: true, ...PRODUCT_THUMB_SELECT } as const;
type ProductRefRow = { id: string; name: string; sku: string; slug: string; status: string; deletedAt: Date | null; category: { name: string } | null; images: { url: string }[] };
const isPublished = (p: ProductRefRow) => p.status === publicWhere.status && p.deletedAt === null;
/** Para o CLIENTE: o link para a loja só existe enquanto o produto estiver publicado (sem id interno). */
const customerProductRef = (p: ProductRefRow) => ({ name: p.name, sku: p.sku, slug: isPublished(p) ? p.slug : null, thumb: toThumb(p) });
/** Para a EQUIPE: id (link do painel) e a situação, sem custo nem estoque. */
const staffProductRef = (p: ProductRefRow) => ({ id: p.id, name: p.name, sku: p.sku, slug: p.slug, published: isPublished(p), thumb: toThumb(p) });

/** Marca como lido (monotônico: GREATEST — leitura antiga nunca "desmarca" uma mais nova). */
export async function markCustomerRead(customerId: string, caseId: string, now = new Date()) {
  await db.$executeRaw`UPDATE support_cases SET customer_last_read_at = GREATEST(COALESCE(customer_last_read_at, '-infinity'::timestamptz), ${now})
    WHERE id = ${caseId}::uuid AND customer_id = ${customerId}::uuid`;
}

/**
 * Pedidos do próprio cliente para o campo "pedido relacionado" (sem UUID na tela): os mais recentes + o pedido que
 * veio do atalho da página do pedido (`?pedido=`), mesmo que seja mais antigo — só se for DESTE cliente.
 * (Bug achado no E2E: cliente com mais de 20 pedidos perdia a pré-seleção vinda de um pedido antigo.)
 */
export async function supportContextOptions(customerId: string, requested?: string) {
  const select = { number: true, placedAt: true, returnCases: { select: { id: true }, take: 1 } } as const;
  const orders = await db.order.findMany({ where: { customerId }, orderBy: { placedAt: "desc" }, take: supportConfig.orderOptions, select });
  if (requested && /^\d{1,12}$/.test(requested) && !orders.some((o) => String(o.number) === requested)) {
    const extra = await db.order.findFirst({ where: { customerId, number: BigInt(requested) }, select });
    if (extra) orders.unshift(extra);
  }
  return orders.map((o) => ({ number: String(o.number), placedAt: o.placedAt, hasReturn: o.returnCases.length > 0 }));
}

/** Cartão do produto na tela "Tire sua dúvida": só produto PUBLICADO, pelo slug; formato inválido ou fora da loja = null. */
export async function productForQuestion(slugRaw: unknown) {
  const slug = typeof slugRaw === "string" && /^[a-z0-9-]{2,120}$/.test(slugRaw) ? slugRaw : null;
  if (!slug) return null;
  const p = await db.product.findFirst({ where: { slug, ...publicWhere }, select: PRODUCT_REF_SELECT });
  return p ? customerProductRef(p) : null;
}

/** Atendimento EM ABERTO do cliente sobre um pedido (para o atalho "continuar atendimento" no pedido). */
export async function openCaseForOrder(customerId: string, orderNumber: string) {
  if (!/^\d{1,12}$/.test(orderNumber)) return null;
  const c = await db.supportCase.findFirst({ where: { ...(await accountCaseWhere(customerId)), status: { in: [...OPEN_SUPPORT] }, order: { number: BigInt(orderNumber), customerId } }, orderBy: { lastMessageAt: "desc" },
    select: { number: true, status: true, lastStaffMessageAt: true, customerLastReadAt: true } });
  return c ? { number: String(c.number), statusLabel: SUPPORT_STATUS_PUBLIC[c.status as SupportStatus].label, unread: hasUnread(c.lastStaffMessageAt, c.customerLastReadAt) } : null;
}

/** Anexo: só do PRÓPRIO atendimento e de mensagem pública. Qualquer outro caso → null (404 genérico). */
export async function readCustomerAttachment(customerId: string, id: string) {
  if (!z.string().uuid().safeParse(id).success) return null;
  const a = await db.supportAttachment.findFirst({ where: { id, case: await accountCaseWhere(customerId), message: { visibility: "public" } }, select: { storageKey: true, contentType: true, fileName: true } });
  if (!a) return null;
  const body = await getPrivateFileStorage().get(a.storageKey);
  return body ? { body, contentType: a.contentType, fileName: a.fileName } : null;
}

// =============================================================================================== EQUIPE
const staffHit = (user: SessionUser) => { if (!staffLimiter.hit(`suporte:equipe:${user.id}`).allowed) throw new ValidationError("Muitas ações seguidas. Aguarde alguns minutos.", "message"); };

const staffReplySchema = z.object({ caseId: z.string().uuid(), message: z.string().max(20_000), k: z.string().uuid(), resolve: z.literal("1").optional() }).strict();

/** Resposta PÚBLICA da equipe (o cliente vê e recebe aviso por e-mail). Não altera nenhum domínio operacional. */
export async function staffReply(user: SessionUser, raw: unknown) {
  requirePermission(user, "support.reply");
  const i = staffReplySchema.parse(raw);
  if (i.resolve) requirePermission(user, "support.manage");
  const body = bodyOrThrow(i.message);
  staffHit(user);
  let eventKey: string | null = null;
  const out = await db.$transaction(async (tx) => {
    const cur = await lockCase(tx, i.caseId);
    if (await tx.supportMessage.findUnique({ where: { caseId_clientKey: { caseId: i.caseId, clientKey: i.k } }, select: { id: true } })) return { duplicate: true, notified: false, staffConversation: cur.origin === "staff" };
    const now = new Date(); const eff = onStaffReply(!!i.resolve);
    // M-3: o limite de mensagens da equipe por conversa vale também pela resposta no Atendimento (conversa iniciada pela loja)
    if (cur.origin === "staff" && await staffCaseDayLimitReached(tx, i.caseId, now)) return { limited: "per_case_day" as const, entity: limitEntityOf(cur) };
    const m = await tx.supportMessage.create({ data: { caseId: i.caseId, authorType: "staff", authorUserId: user.id, visibility: "public", body, clientKey: i.k, createdAt: now }, select: { id: true } });
    if (eff.to === "resolved") await tx.supportMessage.create({ data: { caseId: i.caseId, authorType: "system", systemCode: "resolved", body: SYSTEM_TEXT.resolved, createdAt: new Date(now.getTime() + 1) } });
    await tx.supportCase.update({ where: { id: i.caseId }, data: { status: eff.to, resolvedAt: eff.to === "resolved" ? now : null, lastMessageAt: now, lastStaffMessageAt: now, waitingSince: null,
      ...(eff.to === "resolved" ? CLEAR_OVERRIDE : {}),
      firstStaffReplyAt: cur.first_staff_reply_at ?? now, staffLastReadAt: now, version: { increment: 1 }, updatedAt: now } });
    if (eff.to !== cur.status) await audit({ actorType: "user", actorId: user.id, action: `support.status.${eff.to}`, entityType: "support_case", entityId: i.caseId, before: { status: cur.status }, after: { status: eff.to, via: "reply" } }, tx);
    if (eff.to === "resolved" && cur.priority_override) await auditOverrideCleared(tx, user, i.caseId, cur.priority_override);
    let notify: boolean;
    if (cur.origin === "staff") {
      // "Falar com o cliente": aviso pela regra da conversa da loja (§3), sem o texto; resolver não força e-mail
      notify = await staffNotice(tx, i.caseId, cur, now);
      if (notify) { eventKey = `support.staff_conversation:${m.id}`; await enqueueDelivery(tx, { eventKey, template: "staff_conversation", entityType: "support_case", entityId: i.caseId }, now); }
    } else {
      const prev = await tx.notificationDelivery.findFirst({ where: { entityType: "support_case", entityId: i.caseId, template: "support_reply" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
      notify = eff.to === "resolved" || shouldNotifyCustomer(prev?.createdAt, cur.customer_last_read_at);
      if (notify) {
        eventKey = `support.reply.staff:${m.id}${eff.to === "resolved" ? ":resolved" : ""}`;
        await enqueueDelivery(tx, { eventKey, template: "support_reply", entityType: "support_case", entityId: i.caseId }, now);
      }
    }
    return { duplicate: false, notified: notify, staffConversation: cur.origin === "staff" };
  }).catch((e) => { if (isP2002(e)) return { duplicate: true, notified: false, staffConversation: false }; throw e; });
  if ("limited" in out && out.limited) return refuseStaffLimit(user, out.entity ?? { type: "support_case", id: i.caseId }, out.limited);
  await deliverKey(eventKey);
  return out;
}

const noteSchema = z.object({ caseId: z.string().uuid(), note: z.string().max(20_000), k: z.string().uuid() }).strict();

/** NOTA INTERNA: só equipe; não muda estado, não conta como resposta, nunca vai ao cliente/e-mail/analytics. */
export async function addInternalNote(user: SessionUser, raw: unknown) {
  requirePermission(user, "support.reply");
  const i = noteSchema.parse(raw);
  const body = cleanMessage(i.note, supportConfig.noteMax);
  if (!body) throw new ValidationError(`Escreva a nota (até ${supportConfig.noteMax} caracteres).`, "note");
  staffHit(user);
  return db.$transaction(async (tx) => {
    await lockCase(tx, i.caseId);
    if (await tx.supportMessage.findUnique({ where: { caseId_clientKey: { caseId: i.caseId, clientKey: i.k } }, select: { id: true } })) return { duplicate: true };
    const m = await tx.supportMessage.create({ data: { caseId: i.caseId, authorType: "staff", authorUserId: user.id, visibility: "internal", body, clientKey: i.k }, select: { id: true } });
    await tx.supportCase.update({ where: { id: i.caseId }, data: { updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "support.note.added", entityType: "support_case", entityId: i.caseId, after: { messageId: m.id } }, tx);   // sem o texto
    return { duplicate: false };
  }).catch((e) => { if (isP2002(e)) return { duplicate: true }; throw e; });
}

const statusSchema = z.object({ caseId: z.string().uuid(), to: z.enum(SUPPORT_STATUSES), version: z.coerce.number().int().min(1) }).strict();

/** Mudança MANUAL de estado (resolver, reabrir, aguardando cliente/equipe). Versão otimista: nada muda por cima de mensagem nova. */
export async function changeSupportStatus(user: SessionUser, raw: unknown) {
  requirePermission(user, "support.manage");
  const i = statusSchema.parse(raw);
  staffHit(user);
  let eventKey: string | null = null;
  await db.$transaction(async (tx) => {
    const cur = await lockCase(tx, i.caseId);
    if (cur.version !== i.version) throw new ConflictError("O atendimento mudou desde que você abriu a página (por exemplo, o cliente escreveu). Atualize e revise antes de mudar a situação.", "version");
    if (!canSupportTransition(cur.status, i.to)) throw new ValidationError("Essa mudança de situação não é permitida.", "to");
    const now = new Date(); const reopening = cur.status === "resolved";
    await tx.supportCase.update({ where: { id: i.caseId }, data: { status: i.to, resolvedAt: i.to === "resolved" ? now : null, ...(reopening ? { reopenedCount: { increment: 1 } } : {}),
      waitingSince: i.to === "waiting_staff" ? now : null, ...(i.to === "resolved" ? CLEAR_OVERRIDE : {}), version: { increment: 1 }, updatedAt: now } });
    if (i.to === "resolved" || reopening) await tx.supportMessage.create({ data: { caseId: i.caseId, authorType: "system", systemCode: i.to === "resolved" ? "resolved" : "reopened_by_staff", body: i.to === "resolved" ? SYSTEM_TEXT.resolved : SYSTEM_TEXT.reopened_by_staff, createdAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: reopening ? "support.case.reopened" : `support.status.${i.to}`, entityType: "support_case", entityId: i.caseId, before: { status: cur.status }, after: { status: i.to, by: "staff" } }, tx);
    if (i.to === "resolved" && cur.priority_override) await auditOverrideCleared(tx, user, i.caseId, cur.priority_override);
    if (i.to === "resolved" && cur.origin !== "staff") {
      eventKey = `support.case.resolved:${i.caseId}:${now.getTime()}`;
      await enqueueDelivery(tx, { eventKey, template: "support_case_resolved", entityType: "support_case", entityId: i.caseId }, now);
    }
  });
  await deliverKey(eventKey);
  return { to: i.to };
}

/** Usuários que podem receber atendimento (ativos com `support.reply`). */
export async function assignableUsers() {
  return db.user.findMany({ where: { isActive: true, roles: { some: { role: { permissions: { some: { permission: { code: "support.reply" } } } } } } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

const assignSchema = z.object({ caseId: z.string().uuid(), assignee: z.union([z.literal("me"), z.literal("none"), z.string().uuid()]) }).strict();

/** Atribuição manual (sem algoritmo, sem round-robin). "Atribuir a mim" = support.reply; outra pessoa/remover = support.manage. */
export async function assignSupportCase(user: SessionUser, raw: unknown) {
  const i = assignSchema.parse(raw);
  requirePermission(user, i.assignee === "me" ? "support.reply" : "support.manage");
  const to = i.assignee === "me" ? user.id : i.assignee === "none" ? null : i.assignee;
  if (to && !(await assignableUsers()).some((u) => u.id === to)) throw new ValidationError("Essa pessoa não pode receber atendimentos.", "assignee");
  staffHit(user);
  return db.$transaction(async (tx) => {
    await lockCase(tx, i.caseId);
    const cur = await tx.supportCase.findUniqueOrThrow({ where: { id: i.caseId }, select: { assignedToId: true } });
    if (cur.assignedToId === to) return { changed: false };
    await tx.supportCase.update({ where: { id: i.caseId }, data: { assignedToId: to, updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "support.assigned", entityType: "support_case", entityId: i.caseId, before: { assignedToId: cur.assignedToId }, after: { assignedToId: to } }, tx);
    return { changed: true };
  });
}

const escalateSchema = z.object({
  caseId: z.string().uuid(),
  level: z.enum(SUPPORT_LEVELS.filter((l) => l !== "normal") as unknown as ["attention", "high", "urgent"]),
  reason: z.string().max(1000),
}).strict();

/**
 * 26A.2 — ELEVAR a prioridade (só sobe). O nível pedido precisa ser MAIOR que o calculado AGORA, no servidor, sob lock
 * (a tela pode estar velha). Motivo curto obrigatório (texto simples), auditado. Resolvido não se eleva.
 * `support.reply` basta: elevar não esconde nada e não altera domínio.
 */
export async function escalateSupportPriority(user: SessionUser, raw: unknown, now = new Date()) {
  requirePermission(user, "support.reply");
  const i = escalateSchema.parse(raw);
  const reason = cleanReason(i.reason);
  staffHit(user);
  return db.$transaction(async (tx) => {
    const cur = await lockCase(tx, i.caseId);
    if (cur.status === "resolved") throw new ValidationError("Atendimento resolvido não tem prioridade para elevar. Reabra se precisar.", "level");
    const p = computePriority({ intent: cur.intent, category: cur.category, status: cur.status, waitingSince: cur.waiting_since, override: null, now });
    if (levelRank(i.level) <= levelRank(p.calculated)) throw new ValidationError("A prioridade calculada já está neste nível ou acima — não é preciso elevar.", "level");
    await tx.supportCase.update({ where: { id: i.caseId }, data: { priorityOverride: i.level, priorityOverrideReason: reason, priorityOverrideById: user.id, priorityOverrideAt: now, updatedAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: "support.priority.escalated", entityType: "support_case", entityId: i.caseId,
      before: { override: cur.priority_override, calculated: p.calculated }, after: { override: i.level, reason } }, tx);   // motivo é da EQUIPE (não do cliente)
    return { level: i.level };
  });
}

/** Remove a elevação manual: volta à prioridade CALCULADA (que continua existindo; nunca fica abaixo dela). */
export async function removeSupportEscalation(user: SessionUser, raw: unknown) {
  requirePermission(user, "support.manage");
  const i = z.object({ caseId: z.string().uuid() }).strict().parse(raw);
  staffHit(user);
  return db.$transaction(async (tx) => {
    const cur = await lockCase(tx, i.caseId);
    if (!cur.priority_override) return { changed: false };
    await tx.supportCase.update({ where: { id: i.caseId }, data: { ...CLEAR_OVERRIDE, updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "support.priority.override_removed", entityType: "support_case", entityId: i.caseId, before: { override: cur.priority_override }, after: { override: null } }, tx);
    return { changed: true };
  });
}

function cleanReason(raw: string) {
  const r = raw.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, " ").replace(/\s+/g, " ").trim();
  const { min, max } = supportPriority.escalationReason;
  if (r.length < min || r.length > max) throw new ValidationError(`Explique o motivo em poucas palavras (${min} a ${max} caracteres).`, "reason");
  return r;
}

/** Leitura da EQUIPE (um marcador para a equipe toda — "alguém da equipe já viu"). */
export async function markStaffRead(user: SessionUser, caseId: string, now = new Date()) {
  requirePermission(user, "support.read");
  await db.$executeRaw`UPDATE support_cases SET staff_last_read_at = GREATEST(COALESCE(staff_last_read_at, '-infinity'::timestamptz), ${now}) WHERE id = ${caseId}::uuid`;
}

export const supportQueueFilter = z.object({
  status: z.enum(["waiting_staff", "waiting_customer", "resolved", "abertos", "todos"]).catch("waiting_staff"),
  categoria: z.enum(SUPPORT_CATEGORY_CODES).optional().catch(undefined),
  resp: z.union([z.literal("me"), z.literal("none"), z.string().uuid()]).optional().catch(undefined),
  pedido: z.string().regex(/^\d{1,12}$/).optional().catch(undefined),
  periodo: z.enum(["7", "30", "90"]).optional().catch(undefined),
  /** "Falar com o cliente": abertos pelos clientes × iniciados pela loja; dentro da loja, por vínculo */
  origem: z.enum(["clientes", "loja"]).catch("clientes"),
  vinculo: z.enum(["pedidos", "orcamentos", "pos-venda", "devolucoes"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(500).catch(1),
});

const LINK_WHERE: Record<"pedidos" | "orcamentos" | "pos-venda" | "devolucoes", Prisma.SupportCaseWhereInput> = {
  orcamentos: { quoteId: { not: null } },
  pedidos: { orderId: { not: null }, afterSalesRequestId: null, returnCaseId: null },
  "pos-venda": { afterSalesRequestId: { not: null }, returnCaseId: null },
  devolucoes: { returnCaseId: { not: null } },
};
const originWhere = (f: { origem: "clientes" | "loja"; vinculo?: keyof typeof LINK_WHERE }): Prisma.SupportCaseWhereInput =>
  f.origem === "loja" ? { origin: "staff", ...(f.vinculo ? LINK_WHERE[f.vinculo] : {}) } : { origin: { not: "staff" } };

const PRIORITY_SELECT = { intent: true, category: true, status: true, waitingSince: true, priorityOverride: true } as const;
const priorityOf = (r: { intent: string | null; category: string; status: string; waitingSince: Date | null; priorityOverride: string | null }, now: Date) =>
  computePriority({ intent: r.intent, category: r.category, status: r.status as SupportStatus, waitingSince: r.waitingSince, override: r.priorityOverride as SupportLevel | null, now });

/**
 * Fila do painel (26A.2): quem precisa de resposta, sobre o quê, há quanto tempo, com que prioridade e POR QUÊ.
 * "Precisa responder" (waiting_staff) é ordenada pelo MOTOR (prioridade efetiva ↓, espera ↓, número ↑): a ordenação roda na
 * aplicação sobre uma consulta LEVE dos abertos (5 colunas, sem thread) e só a página carrega detalhes — sem N+1.
 * Acima de `maxOpenForInMemorySort` abertos, materializar (documentado). Demais visões: mais recentes primeiro (banco).
 */
export async function listSupportQueue(user: SessionUser, raw: unknown, now = new Date()) {
  requirePermission(user, "support.read");
  const f = supportQueueFilter.parse(raw ?? {});
  const byStatus: Prisma.SupportCaseWhereInput = f.status === "abertos" ? { status: { in: [...OPEN_SUPPORT] } } : f.status === "todos" ? {} : { status: f.status };
  const scope = originWhere(f);
  const where: Prisma.SupportCaseWhereInput = { ...byStatus, ...scope,
    ...(f.categoria ? { category: f.categoria } : {}),
    ...(f.resp === "me" ? { assignedToId: user.id } : f.resp === "none" ? { assignedToId: null } : f.resp ? { assignedToId: f.resp } : {}),
    ...(f.pedido ? { order: { number: BigInt(f.pedido) } } : {}),
    ...(f.periodo ? { lastMessageAt: { gte: new Date(now.getTime() - Number(f.periodo) * 86_400_000) } } : {}) };
  const size = supportConfig.queuePageSize;
  const [total, counts, originWaiting] = await Promise.all([db.supportCase.count({ where }), db.supportCase.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    Promise.all([db.supportCase.count({ where: { status: "waiting_staff", origin: { not: "staff" } } }), db.supportCase.count({ where: { status: "waiting_staff", origin: "staff" } })])]);
  let pageIds: string[];
  if (f.status === "waiting_staff") {
    const light = await db.supportCase.findMany({ where, take: supportPriority.maxOpenForInMemorySort, select: { id: true, number: true, ...PRIORITY_SELECT } });
    pageIds = light.map((r) => ({ id: r.id, number: r.number, waitingSince: r.waitingSince, p: priorityOf(r, now) })).sort(compareQueue)
      .slice((f.page - 1) * size, f.page * size).map((r) => r.id);
  } else {
    pageIds = (await db.supportCase.findMany({ where, orderBy: [{ lastMessageAt: "desc" }, { number: "desc" }], skip: (f.page - 1) * size, take: size, select: { id: true } })).map((r) => r.id);
  }
  const rows = pageIds.length ? await db.supportCase.findMany({ where: { id: { in: pageIds } },
    select: { id: true, number: true, subject: true, lastMessageAt: true, lastCustomerMessageAt: true, staffLastReadAt: true, createdAt: true, ...PRIORITY_SELECT,
      customer: { select: { name: true } }, order: { select: { id: true, number: true } }, quote: { select: { id: true, number: true } }, afterSalesRequest: { select: { id: true, type: true } }, origin: true,
      assignedTo: { select: { id: true, name: true } }, returnCaseId: true } }) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const last = rows.length ? await db.$queryRaw<{ case_id: string; author_type: string; body: string }[]>`
    SELECT DISTINCT ON (case_id) case_id::text, author_type, body FROM support_messages
    WHERE case_id IN (${Prisma.join(rows.map((r) => Prisma.sql`${r.id}::uuid`))}) AND visibility = 'public' AND author_type <> 'system'
    ORDER BY case_id, created_at DESC` : [];
  const lastBy = new Map(last.map((l) => [l.case_id, l]));
  return { filter: f, total, page: f.page, pages: Math.max(1, Math.ceil(total / size)),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<SupportStatus, number>>,
    originWaiting: { clientes: originWaiting[0], loja: originWaiting[1] },
    items: pageIds.map((id) => byId.get(id)!).filter(Boolean).map((r) => { const l = lastBy.get(r.id); const p = priorityOf(r, now);
      return { id: r.id, number: String(r.number), subject: r.subject, categoryLabel: categoryLabel(r.category), intentLabel: intentLabel(r.intent), status: r.status as SupportStatus,
        priority: p, lastMessageAt: r.lastMessageAt, waitingSince: r.waitingSince, customerName: r.customer.name, orderNumber: r.order ? String(r.order.number) : null,
        aboutReturn: !!r.returnCaseId, assignee: r.assignedTo, unread: hasUnread(r.lastCustomerMessageAt, r.staffLastReadAt), fromStore: r.origin === "staff", link: staffLinkOf(r),
        last: l ? { from: l.author_type === "customer" ? "Cliente" : "Equipe", text: snippet(l.body) } : null }; }) };
}

/** Resumo para menu/visão geral: quantos precisam de resposta e quantos estão em prioridade alta/urgente (motor). */
export async function supportQueueSummary(now = new Date()) {
  const light = await db.supportCase.findMany({ where: { status: "waiting_staff" }, take: supportPriority.maxOpenForInMemorySort, select: PRIORITY_SELECT });
  const levels = light.map((r) => priorityOf(r, now).level);
  return { waiting: light.length, urgent: levels.filter((l) => l === "urgent").length, high: levels.filter((l) => l === "high").length };
}
/** Detalhe para a EQUIPE: contexto resumido (dado por permissão), conversa, notas internas, entregas e histórico. */
export async function getSupportCaseForStaff(user: SessionUser, numberRaw: string, opts: { all?: boolean; now?: Date } = {}) {
  requirePermission(user, "support.read");
  if (!/^\d{1,12}$/.test(numberRaw)) throw new NotFoundError("Atendimento");
  const canCustomer = hasPermission(user, "customers.read"); const canOrder = hasPermission(user, "orders.read");
  const c = await db.supportCase.findUnique({ where: { number: BigInt(numberRaw) }, select: {
    id: true, number: true, subject: true, category: true, status: true, priority: true, origin: true, version: true, createdAt: true, updatedAt: true, resolvedAt: true, reopenedCount: true,
    lastCustomerMessageAt: true, staffLastReadAt: true, firstStaffReplyAt: true, intent: true, waitingSince: true,
    priorityOverride: true, priorityOverrideReason: true, priorityOverrideAt: true, priorityOverrideBy: { select: { name: true } },
    customer: { select: { name: true, email: true } }, assignedTo: { select: { id: true, name: true } },
    order: { select: { id: true, number: true, status: true, totalCents: true, placedAt: true } }, quote: { select: { id: true, number: true } },
    afterSalesRequest: { select: { id: true, type: true, status: true } }, returnCase: { select: { id: true, status: true } }, product: { select: PRODUCT_REF_SELECT } } });
  if (!c) throw new NotFoundError("Atendimento");
  const [{ more, msgs, files }, deliveries, history, assignees] = await Promise.all([
    loadThread(c.id, "all", !!opts.all), deliveriesFor(c.id),
    db.auditLog.findMany({ where: { entityType: "support_case", entityId: c.id }, orderBy: { createdAt: "asc" }, take: 200, select: { action: true, actorType: true, actorId: true, before: true, after: true, createdAt: true } }),
    assignableUsers(),
  ]);
  const names = new Map(assignees.map((u) => [u.id, u.name]));
  const missing = history.map((h) => h.actorId).filter((x): x is string => !!x && !names.has(x));
  if (missing.length) for (const u of await db.user.findMany({ where: { id: { in: missing } }, select: { id: true, name: true } })) names.set(u.id, u.name);
  const toMsg = (m: (typeof msgs)[number]) => ({ id: m.id, author: m.authorType as "customer" | "staff" | "system", internal: m.visibility === "internal",
    authorLabel: m.authorType === "customer" ? c.customer.name || "Cliente" : m.authorType === "staff" ? m.authorUser?.name ?? "Equipe" : "Sistema",
    body: m.authorType === "system" ? SYSTEM_TEXT_STAFF[m.systemCode ?? ""] ?? "Atualização" : m.body, at: m.createdAt, attachments: files.filter((f) => f.messageId === m.id).map(toAttachment) });
  return {
    id: c.id, number: String(c.number), subject: c.subject, category: c.category as SupportCategory, categoryLabel: categoryLabel(c.category), status: c.status as SupportStatus,
    intentLabel: intentLabel(c.intent), waitingSince: c.waitingSince,
    priority: computePriority({ intent: c.intent, category: c.category, status: c.status as SupportStatus, waitingSince: c.waitingSince, override: c.priorityOverride as SupportLevel | null, now: opts.now ?? new Date() }),
    escalation: c.priorityOverride ? { level: c.priorityOverride as SupportLevel, reason: c.priorityOverrideReason ?? "", at: c.priorityOverrideAt, by: c.priorityOverrideBy?.name ?? "Equipe" } : null,
    origin: c.origin, link: staffLinkOf(c), version: c.version, createdAt: c.createdAt, resolvedAt: c.resolvedAt, reopenedCount: c.reopenedCount, firstStaffReplyAt: c.firstStaffReplyAt,
    unread: hasUnread(c.lastCustomerMessageAt, c.staffLastReadAt),
    customer: { name: c.customer.name, email: canCustomer ? c.customer.email : null },
    order: c.order ? { number: String(c.order.number), ...(canOrder ? { id: c.order.id, status: c.order.status, totalCents: c.order.totalCents, placedAt: c.order.placedAt } : {}) } : null,
    afterSales: c.afterSalesRequest && canOrder ? c.afterSalesRequest : null, returnCase: c.returnCase && canOrder ? c.returnCase : null,
    product: c.product ? staffProductRef(c.product) : null,
    assignee: c.assignedTo, assignees,
    messages: msgs.filter((m) => m.visibility === "public").map(toMsg), notes: msgs.filter((m) => m.visibility === "internal").map(toMsg), hasOlder: more,
    deliveries, history: history.map((h) => ({ ...h, actorName: h.actorType === "customer" ? "Cliente" : h.actorId ? names.get(h.actorId) ?? "—" : "Sistema" })),
  };
}

const SYSTEM_TEXT_STAFF: Record<string, string> = { reopened_by_customer: "Reaberto por nova mensagem do cliente.", reopened_by_staff: "Reaberto pela equipe.", resolved: "Marcado como resolvido." };

/** Anexo para a equipe (`support.read`). */
export async function readStaffAttachment(user: SessionUser, id: string) {
  requirePermission(user, "support.read");
  if (!z.string().uuid().safeParse(id).success) return null;
  const a = await db.supportAttachment.findUnique({ where: { id }, select: { storageKey: true, contentType: true, fileName: true } });
  if (!a) return null;
  const body = await getPrivateFileStorage().get(a.storageKey);
  return body ? { body, contentType: a.contentType, fileName: a.fileName } : null;
}

/** Contador para o menu / visão geral: atendimentos aguardando a equipe (fato objetivo, sem SLA). */
export const waitingStaffCount = () => db.supportCase.count({ where: { status: "waiting_staff" } });

// =============================================================================================== LOJA INICIA ("Falar com o cliente")
/*
 * Conversa iniciada pela LOJA a partir de uma entidade (parte 1: orçamento e pedido) — docs/03-funcionalidades/FALAR_COM_O_CLIENTE.md.
 * UMA conversa por entidade (índice único parcial no banco); o caso é resolvido no servidor pela entidade, nunca por id do
 * navegador. Aviso por e-mail SEM o texto (§2), pela regra própria (§3). Nada aqui altera orçamento, pedido ou pagamento.
 */
type StaffCaseRow = { id: string; number: bigint; status: string; customerId: string };
const STAFF_CASE_SELECT = { id: true, number: true, status: true, customerId: true } as const;
const staffCaseWhere = (e: ConversationEntity): Prisma.SupportCaseWhereInput =>
  ({ origin: "staff", ...(e.kind === "quote" ? { quoteId: e.id } : e.kind === "after_sales" ? { afterSalesRequestId: e.id, returnCaseId: null }
    : { orderId: e.id, afterSalesRequestId: null, returnCaseId: null }) });
const ENTITY_NAME = { quote: "Orçamento", order: "Pedido", after_sales: "Solicitação" } as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const staffCaseFor = (e: ConversationEntity, client: Tx | typeof db = db): Promise<StaffCaseRow | null> =>
  client.supportCase.findFirst({ where: staffCaseWhere(e), select: STAFF_CASE_SELECT });

/** Decide o aviso da conversa da loja (§3) sob o lock do caso: último aviso desta conversa × leitura e resposta do cliente. */
async function staffNotice(tx: Tx, caseId: string, cur: { customer_last_read_at: Date | null; last_customer_message_at: Date | null }, now: Date) {
  const prev = await tx.notificationDelivery.findFirst({ where: { entityType: "support_case", entityId: caseId, template: "staff_conversation" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return staffNoticeDecision({ lastNoticeAt: prev?.createdAt ?? null, lastCustomerMessageAt: cur.last_customer_message_at, customerLastReadAt: cur.customer_last_read_at, now }).notify;
}

// M-3 da revisão do PR #62 — freios contra golpe em nome da Infinity, contados no BANCO em 24 h corridas (config/support.ts).
type StaffLimit = "new_per_user" | "new_global" | "per_case_day";
const DAY_MS = 24 * 3_600_000;
const STAFF_LIMITS = supportConfig.staffConversation.limits;
const STAFF_LIMIT_MAX: Record<StaffLimit, number> = { new_per_user: STAFF_LIMITS.newPerUserDay, new_global: STAFF_LIMITS.newGlobalDay, per_case_day: STAFF_LIMITS.staffMessagesPerCaseDay };
const STAFF_LIMIT_TEXT: Record<StaffLimit, (max: number) => string> = {
  new_per_user: (m) => `Limite diário de conversas novas atingido (${m} por pessoa em 24 h). Se for preciso falar com mais clientes hoje, fale com o dono da loja.`,
  new_global: (m) => `Limite diário de conversas novas da loja atingido (${m} em 24 h). Fale com o dono da loja.`,
  per_case_day: (m) => `Limite de ${m} mensagens da equipe por dia nesta conversa atingido. Continue amanhã ou combine com o cliente por outro canal.`,
};
type LimitEntity = { type: string; id: string };
const limitEntityOf = (cur: { id: string; quote_id: string | null; order_id: string | null }): LimitEntity =>
  cur.quote_id ? { type: "quote", id: cur.quote_id } : cur.order_id ? { type: "order", id: cur.order_id } : { type: "support_case", id: cur.id };

/** Conversas NOVAS na janela (pela auditoria de abertura). Na transação, serializado por uma trava curta: duas aberturas ao mesmo tempo não passam juntas do teto. */
async function newConversationLimit(client: Tx | typeof db, userId: string, now: Date, lock: boolean): Promise<StaffLimit | null> {
  if (lock) await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('support_staff_new_case', 0))`;
  const since = new Date(now.getTime() - DAY_MS);
  if (await client.auditLog.count({ where: { action: "support.case.started_by_staff", actorId: userId, createdAt: { gte: since } } }) >= STAFF_LIMITS.newPerUserDay) return "new_per_user";
  if (await client.auditLog.count({ where: { action: "support.case.started_by_staff", createdAt: { gte: since } } }) >= STAFF_LIMITS.newGlobalDay) return "new_global";
  return null;
}
/** Mensagens PÚBLICAS da equipe nesta conversa na janela (sob o lock do caso). Notas internas e mensagens do cliente não contam. */
const staffCaseDayLimitReached = async (tx: Tx, caseId: string, now: Date) =>
  (await tx.supportMessage.count({ where: { caseId, authorType: "staff", visibility: "public", createdAt: { gte: new Date(now.getTime() - DAY_MS) } } })) >= STAFF_LIMITS.staffMessagesPerCaseDay;
/** Recusa auditada (fora da transação, que não gravou nada) — a trilha que o alerta ao dono pode ler. */
async function refuseStaffLimit(user: SessionUser, entity: LimitEntity, limit: StaffLimit): Promise<never> {
  const max = STAFF_LIMIT_MAX[limit];
  await audit({ actorType: "user", actorId: user.id, action: "support.staff_conversation.limit_reached", entityType: entity.type, entityId: entity.id, after: { limit, max } });
  throw new ValidationError(STAFF_LIMIT_TEXT[limit](max), "message");
}

/** Cliente do caso de orçamento: o do e-mail do orçamento; sem cadastro, nasce como VISITANTE (como o checkout faz). */
async function ensureQuoteCustomer(t: StaffTarget): Promise<string> {
  if (t.customerId) return t.customerId;
  const q = await db.quote.findUniqueOrThrow({ where: { id: t.entityId }, select: { name: true, phone: true } });
  try { return (await db.customer.create({ data: { email: t.recipient, name: q.name, phone: q.phone, isGuest: true }, select: { id: true } })).id; }
  catch (e) { if (isP2002(e)) return (await db.customer.findUniqueOrThrow({ where: { email: t.recipient }, select: { id: true } })).id; throw e; }
}

const staffMessageSchema = z.object({ message: z.string().max(20_000), k: z.string().uuid() }).strict();

/**
 * Mensagem da EQUIPE a partir da entidade: abre a conversa (ou reaproveita a existente) e grava a mensagem pública; o aviso
 * entra na fila na MESMA transação e sai depois do commit. Corrida de dois atendentes abrindo ao mesmo tempo: o índice único
 * barra o segundo, que refaz e reaproveita o caso do primeiro.
 */
export async function sendStaffConversationMessage(user: SessionUser, entity: ConversationEntity, raw: unknown, opts: { now?: Date } = {}) {
  requirePermission(user, "support.reply");
  const i = staffMessageSchema.parse(raw);
  const t = await staffTargetForEntity(entity);
  if (!t) throw new NotFoundError(ENTITY_NAME[entity.kind] ?? "Pedido");
  if (t.blocked) throw new ValidationError(t.blocked, "message");
  const body = bodyOrThrow(i.message);
  staffHit(user);
  const entityRef: LimitEntity = { type: t.kind, id: t.entityId };
  // M-3: conversa NOVA acima do teto é recusada antes de criar qualquer coisa (nem o cliente visitante do orçamento)
  if (!(await staffCaseFor(entity))) { const pre = await newConversationLimit(db, user.id, opts.now ?? new Date(), false); if (pre) return refuseStaffLimit(user, entityRef, pre); }
  const customerId = t.kind === "quote" ? await ensureQuoteCustomer(t) : t.customerId!;
  const to = maskEmail(t.recipient);   // auditoria: o destino MASCARADO, nunca o texto
  let eventKey: string | null = null;
  const attempt = () => db.$transaction(async (tx) => {
    let c = await staffCaseFor(entity, tx); let created = false;
    const now = opts.now ?? new Date();
    if (!c) {
      const limited = await newConversationLimit(tx, user.id, now, true);
      if (limited) return { limited };
      c = await tx.supportCase.create({ data: { customerId, origin: "staff", intent: "question", status: "waiting_customer", waitingSince: null,
        category: t.quoteKind === "maintenance" ? "maintenance" : "other", subject: staffConversationSubject(t.kind, t.number, t.afterSalesType),
        // pós-venda (parte 2): o pedido da solicitação + a solicitação (o índice único é por solicitação)
        ...(t.kind === "quote" ? { quoteId: t.entityId } : t.kind === "after_sales" ? { orderId: t.orderId, afterSalesRequestId: t.entityId } : { orderId: t.entityId }),
        lastMessageAt: now, createdAt: now, updatedAt: now }, select: STAFF_CASE_SELECT });
      created = true;
      await audit({ actorType: "user", actorId: user.id, action: "support.case.started_by_staff", entityType: "support_case", entityId: c.id, after: { link: t.kind, entityId: t.entityId, to } }, tx);
    }
    const cur = await lockCase(tx, c.id);
    if (await tx.supportMessage.findUnique({ where: { caseId_clientKey: { caseId: c.id, clientKey: i.k } }, select: { id: true } }))
      return { caseNumber: String(c.number), created: false, duplicate: true, notified: false };
    if (await staffCaseDayLimitReached(tx, c.id, now)) return { limited: "per_case_day" as const };
    // M-1: a conversa de orçamento acompanha o e-mail ATUAL do orçamento — o caso passa ao cliente desse e-mail (auditado). É o
    // primeiro aviso a esse endereço: a leitura do cliente anterior não conta como "viu".
    const relinked = t.kind === "quote" && cur.customer_id !== customerId;
    // B-1 do #94 (LGPD, PR-L2 §14.8): o corte é lido SOB a trava do caso — o `now` acima vem de antes dela, e uma mensagem do dono
    // anterior gravada nesse meio-tempo (com relógio maior) entraria no arquivo do dono novo. Nada grava no caso sem esta trava.
    const prior = relinked ? await tx.supportMessage.aggregate({ where: { caseId: c.id }, _max: { createdAt: true } }) : null;
    if (relinked) await tx.supportCase.update({ where: { id: c.id }, data: { customerId, customerLastReadAt: null } });
    if (cur.status === "resolved") await tx.supportMessage.create({ data: { caseId: c.id, authorType: "system", systemCode: "reopened_by_staff", body: SYSTEM_TEXT.reopened_by_staff, createdAt: now } });
    const m = await tx.supportMessage.create({ data: { caseId: c.id, authorType: "staff", authorUserId: user.id, visibility: "public", body, clientKey: i.k, createdAt: new Date(now.getTime() + 1) }, select: { id: true, createdAt: true } });
    if (relinked) {
      await audit({ actorType: "user", actorId: user.id, action: "support.case.customer_relinked", entityType: "support_case", entityId: c.id,
        // a conversa é do dono novo a partir da mensagem `desdeMensagem` (a que causou a troca); `anterioresAte` = a mais nova que JÁ
        // existia (lida sob a trava) — a exportação (LGPD) leva só as posteriores a ela, mais a própria `desdeMensagem`. `desde` fica
        // para quem lê a auditoria antiga (PR-L1, revisão do #94)
        before: { customerId: cur.customer_id }, after: { customerId, cause: "quote_email_changed", desde: m.createdAt.toISOString(), desdeMensagem: m.id,
          anterioresAte: prior?._max.createdAt?.toISOString() ?? null } }, tx);
    }
    await tx.supportCase.update({ where: { id: c.id }, data: { status: "waiting_customer", resolvedAt: null, waitingSince: null, lastMessageAt: now, lastStaffMessageAt: now,
      firstStaffReplyAt: cur.first_staff_reply_at ?? now, staffLastReadAt: now, ...(cur.status === "resolved" ? { reopenedCount: { increment: 1 } } : {}), version: { increment: 1 }, updatedAt: now } });
    const notify = relinked || await staffNotice(tx, c.id, cur, now);
    if (notify) { eventKey = `support.staff_conversation:${m.id}`; await enqueueDelivery(tx, { eventKey, template: "staff_conversation", entityType: "support_case", entityId: c.id }, now); }
    await audit({ actorType: "user", actorId: user.id, action: "support.staff_message", entityType: "support_case", entityId: c.id, after: { link: t.kind, notified: notify, to } }, tx);   // sem o texto
    return { caseNumber: String(c.number), created, duplicate: false, notified: notify };
  });
  let out: Awaited<ReturnType<typeof attempt>>;
  try { out = await attempt(); } catch (e) { if (!isP2002(e)) throw e; eventKey = null; out = await attempt(); }   // corrida na criação ou na chave: refaz e reaproveita
  if (out.limited) return refuseStaffLimit(user, entityRef, out.limited);
  await deliverKey(eventKey);
  return out;
}

export type StaffConversationMessage = { id: string; author: "customer" | "staff" | "system"; authorLabel: string; body: string; at: Date };

/** Bloco "Conversa com o cliente" do painel: destino (C1), bloqueio, a conversa DESTA entidade e o último aviso. */
export async function getStaffConversation(user: SessionUser, entity: ConversationEntity) {
  requirePermission(user, "support.read");
  const t = await staffTargetForEntity(entity);
  if (!t) throw new NotFoundError(ENTITY_NAME[entity.kind] ?? "Pedido");
  const c = await db.supportCase.findFirst({ where: staffCaseWhere(entity), select: { ...STAFF_CASE_SELECT, customer: { select: { name: true } } } });
  const [thread, notice] = c ? await Promise.all([loadThread(c.id, "public", false),
    db.notificationDelivery.findFirst({ where: { entityType: "support_case", entityId: c.id, template: "staff_conversation" }, orderBy: { createdAt: "desc" }, select: { status: true, createdAt: true, sentAt: true, lastError: true, attempts: true } })]) : [null, null];
  const messages: StaffConversationMessage[] = (thread?.msgs ?? []).map((m) => ({ id: m.id, author: m.authorType as StaffConversationMessage["author"],
    authorLabel: m.authorType === "customer" ? c?.customer.name || "Cliente" : m.authorType === "staff" ? m.authorUser?.name ?? "Equipe" : "Sistema",
    body: m.authorType === "system" ? SYSTEM_TEXT_STAFF[m.systemCode ?? ""] ?? "Atualização" : m.body, at: m.createdAt }));
  return {
    label: t.label, recipient: hasPermission(user, "customers.read") ? t.recipient : maskEmail(t.recipient) ?? "e-mail do cliente",
    inAccount: t.inAccount, blocked: t.blocked, canWrite: hasPermission(user, "support.reply"),
    case: c ? { id: c.id, number: String(c.number), status: c.status as SupportStatus } : null, messages, hasOlder: !!thread?.more, notice,
  };
}

// ------------------------------------------------------------------ lado do cliente (página do pedido / consulta do orçamento)
/** Parte 2: `after_sales` = a solicitação de pós-venda, sempre COM o pedido do acesso (a solicitação tem de ser deste pedido). */
export type CustomerEntityRef = { kind: "order"; orderId: string } | { kind: "quote"; quoteNumber: string } | { kind: "after_sales"; orderId: string; requestId: string };
export type CustomerEntityAccess = { order?: OrderAccess; quote?: QuoteAccess };

/** Caso da loja da entidade SÓ para quem tem o acesso da página: cookie assinado do pedido ou conta dona (R-71); código/conta do e-mail do orçamento (SEC-01). */
async function staffCaseForCustomer(ref: CustomerEntityRef, access: CustomerEntityAccess) {
  if (ref.kind === "order") {
    if (!(await canAccessOrder(ref.orderId, access.order ?? {}))) return null;
    return staffCaseFor({ kind: "order", id: ref.orderId.toLowerCase() });
  }
  if (ref.kind === "after_sales") {
    if (!UUID_RE.test(ref.requestId) || !(await canAccessOrder(ref.orderId, access.order ?? {}))) return null;
    // a solicitação tem de ser DESTE pedido: o acesso de um pedido nunca abre a conversa de outro
    const r = await db.afterSalesRequest.findFirst({ where: { id: ref.requestId.toLowerCase(), orderId: ref.orderId.toLowerCase() }, select: { id: true } });
    return r ? staffCaseFor({ kind: "after_sales", id: r.id }) : null;
  }
  const q = await findCustomerQuote({ quoteNumber: ref.quoteNumber }, access.quote ?? {});   // consulta aberta + acesso, ou null
  return q ? staffCaseFor({ kind: "quote", id: q.id }) : null;
}

/** Conversa da loja na página da entidade (só mensagens públicas; "Equipe Infinity"). Abrir marca como lida. */
export async function getEntityConversationForCustomer(ref: CustomerEntityRef, access: CustomerEntityAccess, now = new Date()) {
  const c = await staffCaseForCustomer(ref, access);
  if (!c) return null;
  const { more, msgs } = await loadThread(c.id, "public", false);
  await db.$executeRaw`UPDATE support_cases SET customer_last_read_at = GREATEST(COALESCE(customer_last_read_at, '-infinity'::timestamptz), ${now}) WHERE id = ${c.id}::uuid`;
  const st = SUPPORT_STATUS_PUBLIC[c.status as SupportStatus];
  return { caseNumber: String(c.number), statusLabel: st.label, hasOlder: more, maxChars: supportConfig.messageMax,
    messages: msgs.map((m) => ({ id: m.id, author: m.authorType as CustomerMessageDTO["author"], authorLabel: m.authorType === "customer" ? "Você" : m.authorType === "staff" ? `Equipe ${brand.name}` : brand.name,
      body: m.authorType === "system" ? SYSTEM_TEXT[m.systemCode ?? ""] ?? "Atualização do atendimento." : m.body, at: m.createdAt })) };
}

/**
 * Parte 2: as conversas da loja sobre as SOLICITAÇÕES de pós-venda deste pedido, para a página do pedido (mesmo acesso da
 * página). Uma por solicitação que tem conversa; abrir marca como lida, como no pedido.
 */
export async function afterSalesConversationsForCustomer(orderId: string, access: CustomerEntityAccess, now = new Date()) {
  if (!UUID_RE.test(orderId) || !(await canAccessOrder(orderId, access.order ?? {}))) return [];
  const cases = await db.supportCase.findMany({ where: { origin: "staff", orderId: orderId.toLowerCase(), afterSalesRequestId: { not: null }, returnCaseId: null },
    orderBy: { createdAt: "asc" }, select: { afterSalesRequest: { select: { id: true, type: true } } } });
  const out: { requestId: string; typeLabel: string; conv: NonNullable<Awaited<ReturnType<typeof getEntityConversationForCustomer>>> }[] = [];
  for (const c of cases) {
    if (!c.afterSalesRequest) continue;
    const conv = await getEntityConversationForCustomer({ kind: "after_sales", orderId, requestId: c.afterSalesRequest.id }, access, now);
    if (conv) out.push({ requestId: c.afterSalesRequest.id, typeLabel: c.afterSalesRequest.type === "cancel" ? "cancelamento" : "devolução", conv });
  }
  return out;
}

const entityReplySchema = z.object({ message: z.string().max(20_000), clientKey: z.string().uuid() }).strict();

/** Resposta do cliente pela página da entidade (parte 1: só texto). Sem o acesso da página → "não encontrado". */
export async function addEntityCustomerMessage(ref: CustomerEntityRef, access: CustomerEntityAccess, raw: unknown) {
  const i = entityReplySchema.parse(raw);
  const c = await staffCaseForCustomer(ref, access);
  if (!c) throw new NotFoundError("Conversa");
  return appendCustomerMessage(c, c.customerId, i, []);
}
