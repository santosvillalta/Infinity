/**
 * AVALIAÇÕES com estrelas (PR 3 — docs/03-funcionalidades/PRODUTO_DUVIDAS_PERGUNTAS_AVALIACOES.md §3.3, §5, §6, §7, §8).
 *  - Só quem comprou COM A CONTA (pedido da conta, nunca "sem conta" — R-87) e RECEBEU: data da 1ª entrega pela fonte única
 *    (`knownDeliveryAt`), sem data = não pode (lado seguro, como no #135); até `windowDays`; estornado depois de entregue pode (D-6).
 *  - Uma PUBLICADA por pessoa por produto (índice único parcial). Publica na hora (D-5); texto público passa pelo `text-guard`.
 *  - A equipe responde e pode ocultar SÓ o texto, com motivo da lista; a nota sempre conta e NUNCA é mudada pela equipe (não há
 *    função para isso; o trigger do banco é a 2ª barreira). Não existe "apagar avaliação" da equipe nem "criar avaliação".
 *  - Cliente edita (marca `edited_at`) e apaga (texto apagado de verdade) a PRÓPRIA; dono no `where`; alheia = não encontrada.
 *  - Convite por e-mail: um por pedido, `inviteAfterDays` depois da entrega (D-7). E-mails nunca levam o texto (R-120).
 *  - Auditoria sem o texto. Limites: memória (rajada) + banco (escritas por dia, contadas na auditoria).
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { REMOVED_TEXT } from "@/lib/anonymized-email";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { audit } from "@/modules/audit/audit.service";
import { findPublicProductRef, publicWhere } from "@/modules/products/products.public-repo";
import { deliver } from "@/modules/notifications/deliveries.service";
import { knownDeliveryAt } from "@/modules/after-sales/after-sales-model";
import { cleanMessage } from "@/modules/support/support-model";
import { PRODUCT_THUMB_SELECT, toThumb } from "@/modules/orders/order-thumbs";
import { PRODUCT_REVIEWS_SETTING, productReviews as cfg, REVIEW_ANON_NAME, REVIEW_HIDE_CODES, hideReasonLabel } from "@config/product-feedback";
import { guardPublicText } from "./text-guard";
import { productReviewsEnabled } from "./flags";
import { reviewSummary } from "./product-feedback.public-repo";

export { productReviewsEnabled } from "./flags";
type Tx = Prisma.TransactionClient;
const DAY = 86_400_000;
const limiter = createRateLimiter(cfg.rate.perHour);
export function resetReviewLimitersForTests(customerId: string) { limiter.reset(`avaliacoes:${customerId}`); }
/** M-2 da revisão do #180: motivo de ocultar só aparece quando há texto de fato (o cliente pode ter apagado o texto oculto). */
const hasText = (b: string | null) => !!b && b !== REMOVED_TEXT;
const isP2002 = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** "Marcos Teixeira" → "Marcos T."; um nome só → ele; sem nome → "Cliente da Infinity" (D-9). Só letras, nada de e-mail.
 *  r175 M-2: o nome vai à loja e ao Google — passa pela mesma checagem do texto público; caiu em alguma regra → "Cliente da Infinity". */
export function reviewDisplayName(fullName: string | null | undefined, anonymous: boolean): string {
  if (anonymous) return REVIEW_ANON_NAME;
  const parts = String(fullName ?? "").normalize("NFC").replace(/[^\p{L}\s'-]/gu, " ").split(/\s+/).filter(Boolean);
  if (!parts.length) return REVIEW_ANON_NAME;
  const first = parts[0]!.slice(0, 30);
  const last = parts.length > 1 ? parts[parts.length - 1]![0]!.toUpperCase() : null;
  const name = last ? `${first} ${last}.` : first;
  return guardPublicText(name).flags.length ? REVIEW_ANON_NAME : name;
}

async function enqueue(tx: Tx, eventKey: string, template: string, entityType: string, entityId: string, now: Date) {
  await tx.notificationDelivery.createMany({ data: [{ eventKey, template, entityType, entityId, channel: "email", nextAttemptAt: now, createdAt: now, updatedAt: now }], skipDuplicates: true });
}
async function deliverKey(eventKey: string | null) {
  if (!eventKey) return;
  const d = await db.notificationDelivery.findUnique({ where: { eventKey }, select: { id: true } }).catch(() => null);
  if (d) await deliver(d.id).catch(() => undefined);
}

/**
 * Prova da compra: o pedido MAIS RECENTE da própria conta com este produto, entregue dentro do prazo. Pedido feito sem conta não vale
 * (mesmo com o e-mail igual — R-87); cancelado não vale; sem data de entrega conhecida não vale.
 */
/** B-2 da revisão do #175: a prova olha os MESMOS pedidos da lista "Para avaliar" (o que aparece lá pode ser avaliado). */
const PROOF_ORDERS = 50;
async function proofOfPurchase(customerId: string, productId: string, now: Date) {
  const orders = await db.order.findMany({ where: { customerId, placedWithoutAccount: false, status: { not: "cancelled" }, items: { some: { productId } } },
    orderBy: { placedAt: "desc" }, take: PROOF_ORDERS, select: { id: true, deliveredAt: true, shipments: { select: { deliveredAt: true } } } });
  for (const o of orders) {
    const at = knownDeliveryAt(o.deliveredAt, o.shipments);
    if (at && now.getTime() - at.getTime() <= cfg.windowDays * DAY && at.getTime() <= now.getTime()) return { orderId: o.id, deliveredAt: at };
  }
  return null;
}

/** Escritas (criar + editar) nas últimas 24 h, contadas no BANCO (auditoria) — vale entre processos e reinícios. */
async function writesToday(customerId: string, now: Date) {
  return db.auditLog.count({ where: { actorType: "customer", actorId: customerId, action: { in: ["product_review.created", "product_review.edited"] }, createdAt: { gte: new Date(now.getTime() - DAY) } } });
}
function checkBurst(customerId: string) {
  if (!limiter.hit(`avaliacoes:${customerId}`).allowed) throw new ValidationError("Muitas tentativas seguidas. Aguarde um pouco e tente de novo.", "body");
}
async function checkDaily(customerId: string, now: Date) {
  if ((await writesToday(customerId, now)) >= cfg.rate.writesPerDayDb) throw new ValidationError("Você chegou ao limite de avaliações e edições de hoje. Tente amanhã.", "body");
}
function bodyOrNull(raw: string | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  const b = cleanMessage(t, cfg.bodyMax);
  if (!b) throw new ValidationError(`O texto pode ter até ${cfg.bodyMax} caracteres.`, "body");
  const g = guardPublicText(b);
  if (g.message) throw new ValidationError(g.message, "body");
  return b;
}

// =============================================================================================== CLIENTE
const createSchema = z.object({
  productSlug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/),
  rating: z.coerce.number().int().min(1).max(5),
  body: z.string().max(cfg.bodyMax * 2).optional(),
  anonymous: z.literal("1").optional(),
  createKey: z.string().uuid(),
}).strict();

export async function createReview(customerId: string, raw: unknown): Promise<{ number: string; created: boolean }> {
  const i = createSchema.parse(raw);
  const existing = await db.productReview.findUnique({ where: { customerId_createKey: { customerId, createKey: i.createKey } }, select: { number: true } });
  if (existing) return { number: String(existing.number), created: false };
  checkBurst(customerId);                                       // B-1 da revisão do #175: a rajada conta ANTES das consultas da prova de compra
  if (!(await productReviewsEnabled())) throw new ValidationError("As avaliações ainda não estão abertas na loja.", "rating");
  const body = bodyOrNull(i.body);
  const product = await findPublicProductRef(i.productSlug);
  if (!product) throw new NotFoundError("Produto");
  const now = new Date();
  const proof = await proofOfPurchase(customerId, product.id, now);
  if (!proof) throw new ValidationError("Só quem comprou este produto pela sua conta e já recebeu pode avaliar (até 1 ano depois da entrega).", "rating");
  if (await db.productReview.findFirst({ where: { customerId, productId: product.id, status: "published" }, select: { id: true } }))
    throw new ValidationError("Você já avaliou este produto. Para mudar, edite a sua avaliação em \"Avaliações\" na sua conta.", "rating");
  await checkDaily(customerId, now);
  const me = await db.customer.findUniqueOrThrow({ where: { id: customerId }, select: { name: true } });
  const id = randomUUID();
  try {
    const number = await db.$transaction(async (tx) => {
      const r = await tx.productReview.create({ data: { id, productId: product.id, customerId, orderId: proof.orderId, deliveredAt: proof.deliveredAt, rating: i.rating, body,
        displayName: reviewDisplayName(me.name, !!i.anonymous), createKey: i.createKey, createdAt: now, updatedAt: now }, select: { number: true } });
      await audit({ actorType: "customer", actorId: customerId, action: "product_review.created", entityType: "product_review", entityId: id, after: { rating: i.rating, hasText: !!body } }, tx);
      return String(r.number);
    });
    return { number, created: true };
  } catch (e) {
    if (isP2002(e)) {
      const again = await db.productReview.findUnique({ where: { customerId_createKey: { customerId, createKey: i.createKey } }, select: { number: true } });
      if (again) return { number: String(again.number), created: false };
      throw new ValidationError("Você já avaliou este produto. Para mudar, edite a sua avaliação em \"Avaliações\" na sua conta.", "rating");
    }
    throw e;
  }
}

const editSchema = z.object({ number: z.string().regex(/^\d{1,12}$/), rating: z.coerce.number().int().min(1).max(5), body: z.string().max(cfg.bodyMax * 2).optional(),
  anonymous: z.literal("1").optional(), version: z.coerce.number().int().min(1) }).strict();

/** Editar a PRÓPRIA (nota, texto, nome). Marca `edited_at` (a loja mostra "editada" quando foi depois da resposta). O texto novo passa de novo pela
 *  checagem. r175 M-1: texto OCULTO continua oculto — só a equipe mostra de novo ("Mostrar o texto de novo"); se o texto mudou, a auditoria
 *  registra e o painel avisa (`hiddenTextEditedCount`). A nota editada vale na hora (é o que o CDC protege). */
export async function editMyReview(customerId: string, raw: unknown) {
  const i = editSchema.parse(raw);
  const [r] = await db.$queryRaw<{ id: string }[]>`SELECT id::text FROM product_reviews WHERE number = ${BigInt(i.number)} AND customer_id = ${customerId}::uuid AND status = 'published'`;
  if (!r) throw new NotFoundError("Avaliação");                                                   // dono primeiro: alheia = não encontrada
  const body = bodyOrNull(i.body);
  const now = new Date();
  checkBurst(customerId); await checkDaily(customerId, now);
  const me = await db.customer.findUniqueOrThrow({ where: { id: customerId }, select: { name: true } });
  await db.$transaction(async (tx) => {
    const [cur] = await tx.$queryRaw<{ version: number; status: string; body: string | null; text_hidden_reason: string | null }[]>`SELECT version, status, body, text_hidden_reason FROM product_reviews WHERE id = ${r.id}::uuid AND customer_id = ${customerId}::uuid FOR UPDATE`;
    if (!cur || cur.status !== "published") throw new NotFoundError("Avaliação");
    if (cur.version !== i.version) throw new ConflictError("A avaliação mudou desde que você abriu a página. Recarregue e tente de novo.", "version");
    // B-1 da revisão do #176 + M-2 da do #180: apagar o texto oculto NÃO desfaz o ocultar (só a equipe desfaz) — senão "apagar e escrever de
    // novo" poria o texto no ar sem ninguém ver. O motivo sem texto não aparece em lugar nenhum (a leitura só mostra motivo quando há texto).
    const textRemovedWhileHidden = !!cur.text_hidden_reason && body === null;
    const textChangedWhileHidden = !!cur.text_hidden_reason && body !== null && body !== cur.body;
    await tx.productReview.update({ where: { id: r.id }, data: { rating: i.rating, body, displayName: reviewDisplayName(me.name, !!i.anonymous), editedAt: now,
      version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "customer", actorId: customerId, action: "product_review.edited", entityType: "product_review", entityId: r.id,
      after: { rating: i.rating, hasText: !!body, ...(textChangedWhileHidden ? { textChangedWhileHidden: true, hiddenReason: cur.text_hidden_reason } : {}),
        ...(textRemovedWhileHidden ? { textRemovedWhileHidden: true, hiddenReason: cur.text_hidden_reason } : {}) } }, tx);
  });
}

/** Apagar a PRÓPRIA: some da loja e da média; o texto é apagado de verdade; pode avaliar de novo (índice único só nas publicadas). */
export async function removeMyReview(customerId: string, numberRaw: string) {
  if (!/^\d{1,12}$/.test(numberRaw)) throw new NotFoundError("Avaliação");
  await db.$transaction(async (tx) => {
    const [r] = await tx.$queryRaw<{ id: string; status: string }[]>`SELECT id::text, status FROM product_reviews WHERE number = ${BigInt(numberRaw)} AND customer_id = ${customerId}::uuid FOR UPDATE`;
    if (!r) throw new NotFoundError("Avaliação");
    if (r.status === "removed") return;
    const now = new Date();
    await tx.productReview.update({ where: { id: r.id }, data: { status: "removed", body: REMOVED_TEXT, version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "customer", actorId: customerId, action: "product_review.removed_by_customer", entityType: "product_review", entityId: r.id }, tx);
  });
}

/** Produtos que a pessoa recebeu (pela conta, no prazo) e ainda não avaliou — para "Avaliações" na conta. */
export async function reviewableProducts(customerId: string, now = new Date()) {
  if (!(await productReviewsEnabled())) return [];
  const orders = await db.order.findMany({ where: { customerId, placedWithoutAccount: false, status: { not: "cancelled" } }, orderBy: { placedAt: "desc" }, take: PROOF_ORDERS,
    select: { number: true, deliveredAt: true, shipments: { select: { deliveredAt: true } },
      items: { select: { product: { select: { id: true, name: true, slug: true, status: true, deletedAt: true, ...PRODUCT_THUMB_SELECT } } } } } });
  const reviewed = new Set((await db.productReview.findMany({ where: { customerId, status: "published" }, select: { productId: true } })).map((r) => r.productId));
  const out = new Map<string, { productSlug: string; productName: string; orderNumber: string; deliveredAt: Date; thumb: ReturnType<typeof toThumb> }>();
  for (const o of orders) {
    const at = knownDeliveryAt(o.deliveredAt, o.shipments);
    if (!at || now.getTime() - at.getTime() > cfg.windowDays * DAY) continue;
    for (const it of o.items) {
      const p = it.product;
      if (reviewed.has(p.id) || out.has(p.id) || p.status !== publicWhere.status || p.deletedAt) continue;
      out.set(p.id, { productSlug: p.slug, productName: p.name, orderNumber: String(o.number), deliveredAt: at, thumb: toThumb(p) });
    }
  }
  return [...out.values()];
}

/** "Minhas avaliações" (conta): só as da PRÓPRIA pessoa. */
export async function listMyReviews(customerId: string) {
  const rows = await db.productReview.findMany({ where: { customerId, status: "published" }, orderBy: { createdAt: "desc" }, take: 100,
    select: { number: true, rating: true, body: true, displayName: true, textHiddenReason: true, replyBody: true, version: true, createdAt: true,
      product: { select: { name: true, slug: true, status: true, deletedAt: true, ...PRODUCT_THUMB_SELECT } } } });
  return rows.map((r) => ({ number: String(r.number), rating: r.rating, body: r.body, anonymous: r.displayName === REVIEW_ANON_NAME, version: r.version, createdAt: r.createdAt,
    hiddenReason: hasText(r.body) ? hideReasonLabel(r.textHiddenReason) : null, reply: r.replyBody, productName: r.product.name, thumb: toThumb(r.product),
    productSlug: r.product.status === publicWhere.status && !r.product.deletedAt ? r.product.slug : null }));
}

// =============================================================================================== EQUIPE
const PERM = "product_feedback.moderate" as const;
async function lock(tx: Tx, id: string, version: number) {
  const [r] = await tx.$queryRaw<{ id: string; status: string; version: number; customer_id: string | null; text_hidden_reason: string | null; body: string | null }[]>`
    SELECT id::text, status, version, customer_id::text, text_hidden_reason, body FROM product_reviews WHERE id = ${id}::uuid FOR UPDATE`;
  if (!r) throw new NotFoundError("Avaliação");
  if (r.version !== version || r.status !== "published") throw new ConflictError("Esta avaliação mudou desde que você abriu a página (o cliente editou, apagou ou outra pessoa respondeu). Recarregue e confira.", "version");
  return r;
}
const idVersion = { id: z.string().uuid(), version: z.coerce.number().int().min(1) };

/** Resposta PÚBLICA da loja (uma por avaliação; editar = responder de novo). Nada muda na nota. */
export async function replyToReview(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const i = z.object({ ...idVersion, reply: z.string().max(cfg.replyMax * 2) }).strict().parse(raw);
  const reply = cleanMessage(i.reply, cfg.replyMax);
  if (!reply || reply.length < cfg.replyMin) throw new ValidationError(`Escreva a resposta (${cfg.replyMin} a ${cfg.replyMax} caracteres).`, "reply");
  await db.$transaction(async (tx) => {
    const r = await lock(tx, i.id, i.version);
    const now = new Date();
    await tx.productReview.update({ where: { id: r.id }, data: { replyBody: reply, replyById: user.id, replyAt: now, version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: "product_review.replied", entityType: "product_review", entityId: r.id }, tx);
  });
}

/** Ocultar SÓ o texto, com motivo da lista (§5). A nota continua na média. O cliente recebe o motivo (nunca o texto). */
export async function hideReviewText(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const i = z.object({ ...idVersion, reason: z.enum(REVIEW_HIDE_CODES) }).strict().parse(raw);
  let key: string | null = null;
  await db.$transaction(async (tx) => {
    const r = await lock(tx, i.id, i.version);
    if (!r.body || r.body === REMOVED_TEXT) throw new ValidationError("Esta avaliação não tem texto para ocultar (só a nota, que sempre conta).", "reason");
    const now = new Date();
    // B-3 da revisão do #176 (conferido): a hora do ocultar e a da auditoria vêm do MESMO relógio — o do app. O `created_at` da auditoria é
    // preenchido pelo Prisma (`@default(now())`) no processo do app, não pelo banco (teste "B-3 r176")
    await tx.productReview.update({ where: { id: r.id }, data: { textHiddenReason: i.reason, textHiddenAt: now, textHiddenById: user.id, version: { increment: 1 }, updatedAt: now } });
    await audit({ actorType: "user", actorId: user.id, action: "product_review.text_hidden", entityType: "product_review", entityId: r.id, before: { hidden: r.text_hidden_reason }, after: { hidden: i.reason } }, tx);
    if (r.customer_id) { key = `review.text_hidden:${r.id}:${now.getTime()}`; await enqueue(tx, key, "review_text_hidden", "product_review", r.id, now); }
  });
  await deliverKey(key);
}

/** Mostrar o texto de novo (desfaz o ocultar). */
export async function showReviewText(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const i = z.object(idVersion).strict().parse(raw);
  await db.$transaction(async (tx) => {
    const r = await lock(tx, i.id, i.version);
    await tx.productReview.update({ where: { id: r.id }, data: { textHiddenReason: null, textHiddenAt: null, textHiddenById: null, version: { increment: 1 }, updatedAt: new Date() } });
    await audit({ actorType: "user", actorId: user.id, action: "product_review.text_shown", entityType: "product_review", entityId: r.id, before: { hidden: r.text_hidden_reason }, after: { hidden: null } }, tx);
  });
}

export const reviewQueueFilter = z.object({
  ver: z.enum(["todas", "sem-resposta", "notas-baixas", "texto-oculto"]).catch("todas"),
  page: z.coerce.number().int().min(1).max(500).catch(1),
});
const TAB: Record<"todas" | "sem-resposta" | "notas-baixas" | "texto-oculto", Prisma.ProductReviewWhereInput> = {
  todas: { status: "published" }, "sem-resposta": { status: "published", replyBody: null }, "notas-baixas": { status: "published", rating: { lte: 2 } },
  "texto-oculto": { status: "published", textHiddenReason: { not: null }, AND: [{ body: { not: null } }, { body: { not: REMOVED_TEXT } }] },
};

export async function listReviewsForStaff(user: SessionUser, raw: unknown) {
  requirePermission(user, PERM);
  const f = reviewQueueFilter.parse(raw ?? {});
  const [total, counts, rows] = await Promise.all([
    db.productReview.count({ where: TAB[f.ver] }),
    Promise.all((Object.keys(TAB) as (keyof typeof TAB)[]).map(async (k) => [k, await db.productReview.count({ where: TAB[k] })] as const)),
    db.productReview.findMany({ where: TAB[f.ver], orderBy: [{ createdAt: "desc" }], skip: (f.page - 1) * cfg.queuePageSize, take: cfg.queuePageSize,
      select: { id: true, number: true, rating: true, body: true, displayName: true, textHiddenReason: true, textHiddenAt: true, replyBody: true, replyAt: true, editedAt: true, version: true,
        createdAt: true, customerId: true, order: { select: { number: true } }, textHiddenBy: { select: { name: true } },
        product: { select: { name: true, sku: true, slug: true, status: true, deletedAt: true, ...PRODUCT_THUMB_SELECT } } } }),
  ]);
  const edited = await textEditedAfterHidden(rows);
  return { filter: f, total, pages: Math.max(1, Math.ceil(total / cfg.queuePageSize)), counts: Object.fromEntries(counts) as Record<keyof typeof TAB, number>,
    items: rows.map((r) => ({ id: r.id, number: String(r.number), rating: r.rating, body: r.body, displayName: r.displayName, hiddenReason: hasText(r.body) ? hideReasonLabel(r.textHiddenReason) : null,
      hiddenAt: r.textHiddenAt, hiddenBy: r.textHiddenBy?.name ?? null, reply: r.replyBody, replyAt: r.replyAt, edited: !!r.editedAt, version: r.version, createdAt: r.createdAt,
      editedAfterHidden: edited.has(r.id),
      orderNumber: r.order ? String(r.order.number) : null, hasCustomer: !!r.customerId,
      product: { name: r.product.name, sku: r.product.sku, slug: r.product.status === publicWhere.status && !r.product.deletedAt ? r.product.slug : null, thumb: toThumb(r.product) } })) };
}

/** Contador do menu: avaliações com nota 1 ou 2 ainda sem resposta (o que pede atenção). */
export const lowRatingsWithoutReply = () => db.productReview.count({ where: { status: "published", rating: { lte: 2 }, replyBody: null } });

/** r175 M-1 — contador do menu: texto oculto cujo TEXTO o cliente mudou depois de ocultado (a equipe confere: mostra de novo ou mantém
 *  oculto, o que renova `text_hidden_at`). A fonte é a auditoria da edição (`textChangedWhileHidden`): mudar só a nota não acende. */
export async function hiddenTextEditedCount() {
  const [r] = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM product_reviews pr WHERE pr.status = 'published' AND pr.text_hidden_reason IS NOT NULL
    AND EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_type = 'product_review' AND a.entity_id = pr.id::text AND a.action = 'product_review.edited'
      AND a.after->>'textChangedWhileHidden' = 'true' AND a.created_at > pr.text_hidden_at)`;
  return Number(r?.n ?? 0);
}
/** ids (entre os dados) com o texto mudado depois de ocultado — mesma regra do contador */
async function textEditedAfterHidden(rows: { id: string; textHiddenReason: string | null; textHiddenAt: Date | null }[]) {
  const hidden = rows.filter((r) => r.textHiddenReason && r.textHiddenAt);
  if (!hidden.length) return new Set<string>();
  const logs = await db.auditLog.findMany({ where: { entityType: "product_review", entityId: { in: hidden.map((r) => r.id) }, action: "product_review.edited",
    after: { path: ["textChangedWhileHidden"], equals: true } }, select: { entityId: true, createdAt: true } });
  const at = new Map(hidden.map((r) => [r.id, r.textHiddenAt!.getTime()]));
  return new Set(logs.filter((l) => l.entityId && l.createdAt.getTime() > (at.get(l.entityId) ?? Infinity)).map((l) => l.entityId!));
}

/** Ligar/desligar as avaliações na loja (Administrador: `settings.write`). Registrado na auditoria. */
export async function setProductReviewsEnabled(user: SessionUser, on: boolean) {
  requirePermission(user, "settings.write");
  await db.$transaction(async (tx) => {
    const before = await tx.setting.findUnique({ where: { key: PRODUCT_REVIEWS_SETTING }, select: { value: true } });
    await tx.setting.upsert({ where: { key: PRODUCT_REVIEWS_SETTING },
      create: { key: PRODUCT_REVIEWS_SETTING, value: on, type: "boolean", group: "storefront", label: "Mostrar avaliações na página do produto", updatedById: user.id },
      update: { value: on, updatedById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "setting.updated", entityType: "setting", entityId: PRODUCT_REVIEWS_SETTING, before: { value: before?.value ?? false }, after: { value: on } }, tx);
  });
}

// =============================================================================================== GOOGLE (JSON-LD — §7)
/** Média e até N avaliações com texto VISÍVEL, para os dados do Google. Sem avaliação (ou interruptor desligado) = null: nada é emitido. */
export async function reviewsForJsonLd(slug: string) {
  const s = await reviewSummary(slug);
  if (!s.enabled || s.count === 0 || s.average === null) return null;
  // sem nome ("Cliente da Infinity") fica fora da lista `review` — o Google pede nome de pessoa — e continua na média (r175)
  const rows = await db.productReview.findMany({ where: { status: "published", textHiddenReason: null, body: { not: null }, displayName: { not: REVIEW_ANON_NAME }, product: { slug, ...publicWhere } },
    orderBy: { createdAt: "desc" }, take: cfg.jsonLdReviews, select: { rating: true, body: true, displayName: true, createdAt: true } });
  // B-4 da revisão do #176: `reviewCount` = avaliações com texto VISÍVEL (com ou sem nome); `ratingCount` = todas as notas
  const textCount = await db.productReview.count({ where: { status: "published", textHiddenReason: null, AND: [{ body: { not: null } }, { body: { not: REMOVED_TEXT } }], product: { slug, ...publicWhere } } });
  return { average: s.average, count: s.count, textCount, reviews: rows.filter((r) => r.body && r.body !== REMOVED_TEXT).map((r) => ({ rating: r.rating, body: r.body!, author: r.displayName, date: r.createdAt })) };
}

// =============================================================================================== CONVITE (D-7)
/**
 * Job: um convite por PEDIDO, `inviteAfterDays` depois da 1ª entrega conhecida (no máximo 30 dias depois, para não convidar compras
 * antigas de uma vez). Só pedido da conta, não cancelado, de conta não excluída, com algum produto ainda sem avaliação da pessoa.
 * `event_key` único = nunca duplica.
 */
export async function sendReviewInvites(now = new Date(), batch: number = cfg.inviteBatch) {
  if (!(await productReviewsEnabled())) return { invited: 0 };
  const latest = new Date(now.getTime() - cfg.inviteAfterDays * DAY); const earliest = new Date(now.getTime() - 30 * DAY);
  const page = batch * 4;
  let invited = 0;
  // percorre a janela em páginas: os pedidos já convidados continuam na janela e não podem tapar os mais novos
  for (let skip = 0; invited < batch; skip += page) {
    const orders = await db.order.findMany({ where: { placedWithoutAccount: false, status: { not: "cancelled" }, customer: { is: { deletedAt: null } },
        OR: [{ deliveredAt: { gte: earliest, lte: latest } }, { shipments: { some: { deliveredAt: { gte: earliest, lte: latest } } } }] },
      orderBy: [{ placedAt: "asc" }, { id: "asc" }], skip, take: page,
      select: { id: true, customerId: true, deliveredAt: true, shipments: { select: { deliveredAt: true } }, items: { select: { productId: true } } } });
    const keys = orders.map((o) => `review.invite:${o.id}`);
    const sent = new Set((await db.notificationDelivery.findMany({ where: { eventKey: { in: keys } }, select: { eventKey: true } })).map((d) => d.eventKey));
    for (const o of orders) {
      if (invited >= batch) break;
      const key = `review.invite:${o.id}`;
      if (sent.has(key) || !o.customerId) continue;
      const at = knownDeliveryAt(o.deliveredAt, o.shipments);
      if (!at || at > latest || at < earliest) continue;
      const reviewed = await db.productReview.count({ where: { customerId: o.customerId, status: "published", productId: { in: o.items.map((i) => i.productId) } } });
      if (reviewed >= new Set(o.items.map((i) => i.productId)).size) continue;
      await db.$transaction((tx) => enqueue(tx, key, "review_invite", "order", o.id, now));
      await deliverKey(key); invited++;
    }
    if (orders.length < page) break;
  }
  return { invited };
}

// =============================================================================================== LGPD
/** Tira o nome (completo, o primeiro e os sobrenomes, palavra inteira, sem diferenciar maiúsculas) de um texto — B-5 da revisão do #175. Linear (V-52). */
export function scrubName(text: string, fullName: string | null | undefined): string {
  const full = String(fullName ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  let out = text.normalize("NFC");
  // completo, primeiro nome e sobrenomes com 4+ letras (B-2 da revisão do #180: "Dona Souza"; "da", "dos" ficam de fora)
  const parts = full.split(" ");
  for (const n of [full, parts[0] ?? "", ...parts.slice(1).filter((p) => p.length >= 4)]) {
    if (n.length < 3) continue;
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, "giu"), "cliente");
  }
  return out;
}

/**
 * Exclusão da conta (DENTRO da transação da anonimização): a avaliação publicada fica SEM vínculo, como "Cliente da Infinity" (D-8).
 * B-5 da revisão do #175: a resposta PÚBLICA da loja que cita o nome da pessoa perde o nome (vira "cliente"). `customerName` é lido ANTES
 * de o cadastro ser apagado.
 */
export async function anonymizeCustomerReviews(tx: Tx, customerId: string, now: Date, customerName?: string | null) {
  let respostas = 0;
  if (customerName) for (const rv of await tx.productReview.findMany({ where: { customerId, replyBody: { not: null } }, select: { id: true, replyBody: true } })) {
    const clean = scrubName(rv.replyBody!, customerName);
    if (clean !== rv.replyBody) { await tx.productReview.update({ where: { id: rv.id }, data: { replyBody: clean } }); respostas++; }
  }
  const r = await tx.productReview.updateMany({ where: { customerId }, data: { customerId: null, orderId: null, displayName: REVIEW_ANON_NAME, updatedAt: now } });
  return { avaliacoesDesvinculadas: r.count, respostasSemNome: respostas };
}

/** Cópia dos dados: as avaliações da própria pessoa. */
export async function reviewsForExport(customerId: string) {
  const rows = await db.productReview.findMany({ where: { customerId }, orderBy: { createdAt: "asc" },
    select: { number: true, rating: true, body: true, displayName: true, status: true, textHiddenReason: true, replyBody: true, createdAt: true, editedAt: true, product: { select: { name: true } } } });
  return rows.map((r) => ({ numero: String(r.number), produto: r.product.name, nota: r.rating, texto: r.body, nomeMostrado: r.displayName, situacao: r.status === "published" ? "Publicada" : "Apagada",
    textoOculto: hideReasonLabel(r.textHiddenReason), respostaDaInfinity: r.replyBody, criadaEm: r.createdAt, editadaEm: r.editedAt }));
}
