/**
 * PERGUNTAS PÚBLICAS da página do produto (PR 2 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.2, §4, §5, §6).
 *  - Cliente com conta pergunta; a pergunta só vai à loja DEPOIS que a equipe responde (CHECK no banco), sem o nome de quem perguntou.
 *  - Texto público: `text-guard` recusa no envio telefone, e-mail, @usuário, CPF/CNPJ, link e palavrão (com a explicação).
 *  - Entrada `.strict()`: produto pelo SLUG (só publicado), nunca id; status/resposta/motivo vindos do navegador = recusados.
 *  - Limites: memória (rajada) + banco (por dia, pendentes por produto, fila da loja toda). Idempotência por `create_key`.
 *  - Equipe: `product_feedback.moderate`; trava da linha (FOR UPDATE) + versão otimista; motivo de recusa só da lista fechada.
 *  - E-mails: ao dono no máximo 1 por hora; ao cliente "respondida"/"não publicada" — NUNCA o texto (R-120).
 *  - Toda mudança gera auditoria SEM o texto (só id, situação, motivo).
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { REMOVED_TEXT } from "@/lib/anonymized-email";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { audit } from "@/modules/audit/audit.service";
import { findPublicProductRef } from "@/modules/products/products.public-repo";
import { ownerNoticeEmail } from "@/modules/notifications/owner-notices";
import { deliver } from "@/modules/notifications/deliveries.service";
import { cleanMessage, productQuestionSubject } from "@/modules/support/support-model";
import { PRODUCT_QUESTION } from "@config/support";
import { PRODUCT_QUESTIONS_SETTING, productQuestions as cfg, QUESTION_MOVED_TEXT, QUESTION_REJECT_CODES, QUESTION_STATUS_CUSTOMER, rejectReasonLabel, type QuestionStatus } from "@config/product-feedback";
import { guardPublicText } from "./text-guard";

type Tx = Prisma.TransactionClient;
const askLimiter = createRateLimiter(cfg.rate.perHour);
export function resetQuestionLimitersForTests(customerId: string) { askLimiter.reset(`perguntas:${customerId}`); }
const isP2002 = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const DAY = 86_400_000;

/** Interruptor (§12): ligado só quando o dono liga no painel. */
export { productQuestionsEnabled } from "./flags";
import { productQuestionsEnabled } from "./flags";
import { assertProductsAlive, deletedProductIds } from "@/modules/products/live-product";

/** Chave do aviso ao dono: uma por hora (UTC). As perguntas seguintes da hora ficam só na fila do painel. */
export const ownerQuestionHourKey = (now: Date) => `owner.product_question:${now.toISOString().slice(0, 13)}`;

/** Fila de avisos (mesma tabela do Atendimento): `event_key` único = nunca duplica; envio depois do commit. */
async function enqueue(tx: Tx, eventKey: string, template: string, entityId: string, now: Date) {
  await tx.notificationDelivery.createMany({ data: [{ eventKey, template, entityType: "product_question", entityId, channel: "email", nextAttemptAt: now, createdAt: now, updatedAt: now }], skipDuplicates: true });
}
async function deliverKey(eventKey: string | null) {
  if (!eventKey) return;
  const d = await db.notificationDelivery.findUnique({ where: { eventKey }, select: { id: true } }).catch(() => null);
  if (d) await deliver(d.id).catch(() => undefined);
}

// =============================================================================================== CLIENTE
const askSchema = z.object({
  productSlug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/),
  body: z.string().max(cfg.bodyMax),
  createKey: z.string().uuid(),
}).strict();

export async function askProductQuestion(customerId: string, raw: unknown): Promise<{ number: string; created: boolean }> {
  const i = askSchema.parse(raw);
  const existing = await db.productQuestion.findUnique({ where: { customerId_createKey: { customerId, createKey: i.createKey } }, select: { number: true } });
  if (existing) return { number: String(existing.number), created: false };                                // retry / clique duplo
  if (!(await productQuestionsEnabled())) throw new ValidationError("As perguntas públicas ainda não estão abertas. Use \"Tire sua dúvida sobre este produto\".", "body");
  const body = cleanMessage(i.body, cfg.bodyMax);
  if (!body || body.length < cfg.bodyMin) throw new ValidationError(`Escreva a pergunta com ${cfg.bodyMin} a ${cfg.bodyMax} caracteres.`, "body");
  const guard = guardPublicText(body);
  if (guard.message) throw new ValidationError(guard.message, "body");
  const product = await findPublicProductRef(i.productSlug);
  if (!product) throw new NotFoundError("Produto");
  if (!askLimiter.hit(`perguntas:${customerId}`).allowed) throw new ValidationError("Você enviou muitas perguntas seguidas. Aguarde um pouco e tente de novo.", "body");
  const now = new Date();
  const id = randomUUID();
  const ownerKey = (await ownerNoticeEmail()) ? ownerQuestionHourKey(now) : null;
  try {
    const number = await db.$transaction(async (tx) => {
      // B-2 da revisão do #171: contar e gravar sob trava POR CLIENTE — envios simultâneos da mesma pessoa esperam a vez e não passam do limite
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`product_question_ask|${customerId}`}, 0))`;
      if ((await deletedProductIds(tx, [product.id])).size) throw new NotFoundError("Produto");   // R-227: excluído enquanto a pergunta era enviada
      const [day, sameProduct, storePending] = await Promise.all([
        tx.productQuestion.count({ where: { customerId, createdAt: { gte: new Date(now.getTime() - DAY) } } }),
        tx.productQuestion.count({ where: { customerId, productId: product.id, status: "pending" } }),
        tx.productQuestion.count({ where: { status: "pending" } }),
      ]);
      if (day >= cfg.rate.perDayDb) throw new ValidationError("Você chegou ao limite de perguntas de hoje. Tente amanhã ou use \"Tire sua dúvida sobre este produto\".", "body");
      if (sameProduct >= cfg.rate.pendingPerProductDb) throw new ValidationError("Você já tem perguntas sobre este produto esperando resposta. Aguarde a Infinity responder.", "body");
      if (storePending >= cfg.maxPendingStore) throw new ValidationError("Muitas perguntas aguardando resposta agora. Tente mais tarde ou use \"Tire sua dúvida sobre este produto\".", "body");
      const q = await tx.productQuestion.create({ data: { id, productId: product.id, customerId, body, createKey: i.createKey, createdAt: now, updatedAt: now }, select: { number: true } });
      await audit({ actorType: "customer", actorId: customerId, action: "product_question.asked", entityType: "product_question", entityId: id, after: { productId: product.id } }, tx);
      if (ownerKey) await enqueue(tx, ownerKey, "owner_product_question", id, now);
      return String(q.number);
    });
    await deliverKey(ownerKey);
    return { number, created: true };
  } catch (e) {
    if (isP2002(e)) {
      const again = await db.productQuestion.findUnique({ where: { customerId_createKey: { customerId, createKey: i.createKey } }, select: { number: true } });
      if (again) return { number: String(again.number), created: false };
    }
    throw e;
  }
}

/** "Minhas perguntas" (conta): só as do PRÓPRIO cliente. */
export async function listMyQuestions(customerId: string) {
  const rows = await db.productQuestion.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: 100,
    select: { number: true, body: true, status: true, answerBody: true, rejectReason: true, createdAt: true, answeredAt: true,
      product: { select: { name: true, slug: true, status: true, deletedAt: true } }, supportCase: { select: { number: true } } } });
  // B-1 da revisão do #171: a particular não mostra texto nem "Apagar" aqui — o texto está na conversa, que segue as regras do Atendimento
  return rows.map((r) => ({ number: String(r.number), body: r.status === "private" ? null : r.body, status: r.status as QuestionStatus, statusLabel: QUESTION_STATUS_CUSTOMER[r.status as QuestionStatus],
    answer: r.status === "published" ? r.answerBody : null, reasonLabel: r.status === "rejected" || r.status === "unpublished" ? rejectReasonLabel(r.rejectReason) : null,
    createdAt: r.createdAt, productName: r.product.name, productSlug: r.product.status === "active" && !r.product.deletedAt ? r.product.slug : null,
    caseNumber: r.supportCase ? String(r.supportCase.number) : null, canRemove: r.status !== "removed" && r.status !== "private" }));
}

/** O cliente apaga a PRÓPRIA pergunta (pendente ou publicada): o texto é apagado de verdade (§6). Alheia = não encontrada. */
export async function removeMyQuestion(customerId: string, numberRaw: string) {
  if (!/^\d{1,12}$/.test(numberRaw)) throw new NotFoundError("Pergunta");
  await db.$transaction(async (tx) => {
    const [q] = await tx.$queryRaw<{ id: string; status: string }[]>`SELECT id::text, status FROM product_questions
      WHERE number = ${BigInt(numberRaw)} AND customer_id = ${customerId}::uuid FOR UPDATE`;
    if (!q) throw new NotFoundError("Pergunta");
    if (q.status === "removed") return;
    if (q.status === "private") throw new ValidationError("Esta pergunta virou uma conversa particular. Veja em \"Atendimento\" na sua conta.", "numero");
    const now = new Date();
    await tx.productQuestion.update({ where: { id: q.id }, data: { status: "removed", body: REMOVED_TEXT, decidedAt: now, version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "customer", actorId: customerId, action: "product_question.removed_by_customer", entityType: "product_question", entityId: q.id, before: { status: q.status } }, tx);
  });
}

// =============================================================================================== EQUIPE
const PERM = "product_feedback.moderate" as const;
type Locked = { id: string; status: QuestionStatus; version: number; customer_id: string | null; product_id: string; body: string };
async function lock(tx: Tx, id: string, version: number, allowed: readonly QuestionStatus[]): Promise<Locked> {
  const [q] = await tx.$queryRaw<Locked[]>`SELECT id::text, status, version, customer_id::text, product_id::text, body FROM product_questions WHERE id = ${id}::uuid FOR UPDATE`;
  if (!q) throw new NotFoundError("Pergunta");
  if (q.version !== version || !allowed.includes(q.status))
    throw new ConflictError("Esta pergunta mudou desde que você abriu a página (outra pessoa respondeu, ou o cliente apagou). Recarregue e confira.", "version");
  return q;
}
const answerOrThrow = (raw: string) => {
  const a = cleanMessage(raw, cfg.answerMax);
  if (!a || a.length < cfg.answerMin) throw new ValidationError(`Escreva a resposta (${cfg.answerMin} a ${cfg.answerMax} caracteres).`, "answer");
  return a;
};
const idVersion = { id: z.string().uuid(), version: z.coerce.number().int().min(1) };

/** Responder e publicar: a pergunta vai para a loja com a resposta. O cliente recebe "sua pergunta foi respondida" (sem texto). */
export async function answerAndPublish(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const i = z.object({ ...idVersion, answer: z.string().max(cfg.answerMax * 2) }).strict().parse(raw);
  const answer = answerOrThrow(i.answer);
  let key: string | null = null;
  await db.$transaction(async (tx) => {
    const q = await lock(tx, i.id, i.version, ["pending"]);
    const now = new Date();
    await tx.productQuestion.update({ where: { id: q.id }, data: { status: "published", answerBody: answer, answeredById: user.id, answeredAt: now, publishedAt: now, decidedAt: now,
      version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: "product_question.published", entityType: "product_question", entityId: q.id, before: { status: q.status }, after: { status: "published" } }, tx);
    if (q.customer_id) { key = `product_question.answered:${q.id}`; await enqueue(tx, key, "product_question_answered", q.id, now); }
  });
  await deliverKey(key);
}

/** Corrigir a resposta de uma pergunta já publicada. */
export async function editAnswer(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const i = z.object({ ...idVersion, answer: z.string().max(cfg.answerMax * 2) }).strict().parse(raw);
  const answer = answerOrThrow(i.answer);
  await db.$transaction(async (tx) => {
    const q = await lock(tx, i.id, i.version, ["published"]);
    await tx.productQuestion.update({ where: { id: q.id }, data: { answerBody: answer, answeredById: user.id, version: { increment: 1 }, updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "product_question.answer_edited", entityType: "product_question", entityId: q.id }, tx);
  });
}

const reasonSchema = z.object({ ...idVersion, reason: z.enum(QUESTION_REJECT_CODES) }).strict();

/** Recusar (pendente) com motivo da lista; o cliente recebe o motivo, nunca o texto. */
export async function rejectQuestion(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const i = reasonSchema.parse(raw);
  let key: string | null = null;
  await db.$transaction(async (tx) => {
    const q = await lock(tx, i.id, i.version, ["pending"]);
    const now = new Date();
    await tx.productQuestion.update({ where: { id: q.id }, data: { status: "rejected", rejectReason: i.reason, decidedAt: now, version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: "product_question.rejected", entityType: "product_question", entityId: q.id, before: { status: q.status }, after: { status: "rejected", reason: i.reason } }, tx);
    if (q.customer_id) { key = `product_question.rejected:${q.id}`; await enqueue(tx, key, "product_question_rejected", q.id, now); }
  });
  await deliverKey(key);
}

/** Tirar da loja uma pergunta publicada (motivo da lista). Sem e-mail: o cliente vê na conta. */
export async function unpublishQuestion(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const i = reasonSchema.parse(raw);
  await db.$transaction(async (tx) => {
    const q = await lock(tx, i.id, i.version, ["published"]);
    const now = new Date();
    await tx.productQuestion.update({ where: { id: q.id }, data: { status: "unpublished", rejectReason: i.reason, decidedAt: now, version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: "product_question.unpublished", entityType: "product_question", entityId: q.id, before: { status: q.status }, after: { status: "unpublished", reason: i.reason } }, tx);
  });
}

/**
 * "Responder em particular": a pergunta NÃO vai para a loja e vira uma conversa do Atendimento, do próprio cliente, ligada ao produto,
 * com o texto dele como 1ª mensagem (mesmas regras da dúvida do PR 1: origem 'product', assunto do servidor). A equipe responde lá.
 */
export async function moveQuestionToPrivate(user: SessionUser, raw: unknown): Promise<{ caseNumber: string }> {
  requirePermission(user, PERM);
  requirePermission(user, "support.reply");
  const i = z.object(idVersion).strict().parse(raw);
  let createdKey: string | null = null;
  const caseNumber = await db.$transaction(async (tx) => {
    const q = await lock(tx, i.id, i.version, ["pending"]);
    if (!q.customer_id) throw new ValidationError("A conta de quem perguntou foi excluída: não há com quem conversar. Recuse a pergunta.", "id");
    await assertProductsAlive(tx, [q.product_id]);   // R-227: abre atendimento novo ligado ao produto
    const product = await tx.product.findUniqueOrThrow({ where: { id: q.product_id }, select: { name: true } });
    const now = new Date(); const caseId = randomUUID();
    const c = await tx.supportCase.create({ data: { id: caseId, customerId: q.customer_id, intent: PRODUCT_QUESTION.intent, category: PRODUCT_QUESTION.category,
      subject: productQuestionSubject(product.name), origin: "product", productId: q.product_id, createKey: q.id, waitingSince: now,
      lastMessageAt: now, lastCustomerMessageAt: now, customerLastReadAt: now, createdAt: now, updatedAt: now }, select: { number: true } });
    await tx.supportMessage.create({ data: { caseId, authorType: "customer", body: q.body, clientKey: q.id, createdAt: now } });
    // B-1 da revisão do #171: o texto passa a existir só na conversa (uma cópia, um prazo — o do Atendimento)
    await tx.productQuestion.update({ where: { id: q.id }, data: { status: "private", body: QUESTION_MOVED_TEXT, supportCaseId: caseId, decidedAt: now, version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: "product_question.moved_to_private", entityType: "product_question", entityId: q.id, before: { status: q.status }, after: { status: "private", caseId } }, tx);
    await audit({ actorType: "user", actorId: user.id, action: "support.case.created_from_question", entityType: "support_case", entityId: caseId, after: { origin: "product", fromQuestion: q.id } }, tx);
    createdKey = `support.case.created:${caseId}`;
    await tx.notificationDelivery.createMany({ data: [{ eventKey: createdKey, template: "support_case_created", entityType: "support_case", entityId: caseId, channel: "email", nextAttemptAt: now, createdAt: now, updatedAt: now }], skipDuplicates: true });
    return String(c.number);
  });
  await deliverKey(createdKey);
  return { caseNumber };
}

export const questionQueueFilter = z.object({
  ver: z.enum(["responder", "publicadas", "recusadas"]).catch("responder"),
  page: z.coerce.number().int().min(1).max(500).catch(1),
});
const TAB_WHERE: Record<"responder" | "publicadas" | "recusadas", Prisma.ProductQuestionWhereInput> = {
  responder: { status: "pending" }, publicadas: { status: "published" }, recusadas: { status: { in: ["rejected", "unpublished", "private", "removed"] } },
};

/** Fila do painel: mais antigas primeiro em "Para responder"; o resto, mais recentes primeiro. Sem e-mail do cliente. */
export async function listQuestionsForStaff(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const f = questionQueueFilter.parse(raw ?? {});
  const where = TAB_WHERE[f.ver];
  const [total, counts, rows] = await Promise.all([
    db.productQuestion.count({ where }),
    Promise.all((Object.keys(TAB_WHERE) as (keyof typeof TAB_WHERE)[]).map(async (k) => [k, await db.productQuestion.count({ where: TAB_WHERE[k] })] as const)),
    db.productQuestion.findMany({ where, orderBy: f.ver === "responder" ? [{ createdAt: "asc" }] : [{ updatedAt: "desc" }], skip: (f.page - 1) * cfg.queuePageSize, take: cfg.queuePageSize,
      select: { id: true, number: true, body: true, status: true, answerBody: true, rejectReason: true, version: true, createdAt: true, answeredAt: true, customerId: true,
        product: { select: { id: true, name: true, sku: true, slug: true, status: true, deletedAt: true, category: { select: { name: true } }, images: { select: { url: true }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 } } },
        answeredBy: { select: { name: true } }, supportCase: { select: { number: true } } } }),
  ]);
  return { filter: f, total, pages: Math.max(1, Math.ceil(total / cfg.queuePageSize)), counts: Object.fromEntries(counts) as Record<keyof typeof TAB_WHERE, number>,
    items: rows.map((r) => ({ id: r.id, number: String(r.number), body: r.body, status: r.status as QuestionStatus, answer: r.answerBody, reasonLabel: rejectReasonLabel(r.rejectReason),
      version: r.version, createdAt: r.createdAt, answeredAt: r.answeredAt, answeredBy: r.answeredBy?.name ?? null, hasCustomer: !!r.customerId,
      caseNumber: r.supportCase ? String(r.supportCase.number) : null,
      product: { id: r.product.id, name: r.product.name, sku: r.product.sku, slug: r.product.status === "active" && !r.product.deletedAt ? r.product.slug : null,
        thumb: { url: r.product.images[0]?.url ?? null, categoryName: r.product.category?.name ?? null } } })) };
}

/** Contador do menu: perguntas esperando resposta. */
export const pendingQuestionsCount = () => db.productQuestion.count({ where: { status: "pending" } });

/** Ligar/desligar as perguntas na loja (Administrador: `settings.write`). Registrado na auditoria. */
export async function setProductQuestionsEnabled(user: SessionUser, on: boolean) {
  requirePermission(user, "settings.write");
  await db.$transaction(async (tx) => {
    const before = await tx.setting.findUnique({ where: { key: PRODUCT_QUESTIONS_SETTING }, select: { value: true } });
    await tx.setting.upsert({ where: { key: PRODUCT_QUESTIONS_SETTING },
      create: { key: PRODUCT_QUESTIONS_SETTING, value: on, type: "boolean", group: "storefront", label: "Mostrar perguntas públicas na página do produto", updatedById: user.id },
      update: { value: on, updatedById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "setting.updated", entityType: "setting", entityId: PRODUCT_QUESTIONS_SETTING, before: { value: before?.value ?? false }, after: { value: on } }, tx);
  });
}

// =============================================================================================== LGPD
/**
 * Exclusão/anonimização da conta (chamada DENTRO da transação da anonimização): pendente → apagada (texto removido);
 * as demais perdem o vínculo com a pessoa; as publicadas continuam na loja (sem nome — nunca tiveram) — D-8.
 */
export async function anonymizeCustomerQuestions(tx: Tx, customerId: string, now: Date) {
  const pend = await tx.productQuestion.updateMany({ where: { customerId, status: "pending" }, data: { status: "removed", body: REMOVED_TEXT, decidedAt: now, updatedAt: now } });
  const rest = await tx.productQuestion.updateMany({ where: { customerId, status: { in: ["rejected", "unpublished", "private", "removed"] }, body: { not: REMOVED_TEXT } }, data: { body: REMOVED_TEXT, updatedAt: now } });
  const unlinked = await tx.productQuestion.updateMany({ where: { customerId }, data: { customerId: null } });
  return { perguntasApagadas: pend.count + rest.count, perguntasDesvinculadas: unlinked.count };
}

/** Cópia dos dados: as perguntas da própria pessoa (texto, situação, resposta publicada, produto). */
export async function questionsForExport(customerId: string) {
  const rows = await db.productQuestion.findMany({ where: { customerId }, orderBy: { createdAt: "asc" },
    select: { number: true, body: true, status: true, answerBody: true, createdAt: true, answeredAt: true, product: { select: { name: true } } } });
  return rows.map((r) => ({ numero: String(r.number), produto: r.product.name, pergunta: r.body, situacao: QUESTION_STATUS_CUSTOMER[r.status as QuestionStatus],
    resposta: r.status === "published" ? r.answerBody : null, criadaEm: r.createdAt, respondidaEm: r.answeredAt }));
}
