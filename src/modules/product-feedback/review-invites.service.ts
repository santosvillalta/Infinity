/**
 * CONVITE PARA AVALIAR POR E-MAIL (R-218 — docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md). Estende o convite D-7: agora também para quem comprou SEM
 * conta, com interruptor próprio, só para entregas posteriores ao "ligar", descadastro e link de uso único.
 *  - Job: `sendReviewInvites` — um e-mail por pedido (`event_key` único), teto por rodada, auditoria por convite. Regras de quem/quando em
 *    `review-invite-model.ts` (puras). O e-mail é montado NA HORA DO ENVIO relendo o pedido (`planInviteEmail`): cancelou, devolveu, descadastrou ou o
 *    interruptor foi desligado depois de enfileirar → não envia.
 *  - Avaliar pelo link: `createReviewByInvite` — o token (pedido + produto + validade, assinado) dá direito a UMA avaliação; o uso é gravado na mesma
 *    transação (`product_review_invite_uses`). Reaproveita `startNewReview`/`finishNewReview` (mesma moderação, mesmos limites, mesma gravação).
 *  - Descadastro: `optOutReviewInvites` — só o código (SHA-256) do e-mail, e só por POST; vale para todo envio futuro, com ou sem conta.
 * Nunca escreve em pedido, pagamento, estoque ou estorno: só LÊ o pedido.
 */
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { isAnonymizedEmail } from "@/lib/anonymized-email";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { audit } from "@/modules/audit/audit.service";
import { getSetting } from "@/modules/settings/settings.service";
import { PRODUCT_THUMB_SELECT, toThumb, type ProductThumb } from "@/modules/orders/order-thumbs";
import { publicWhere } from "@/modules/products/products.public-repo";
import { REVIEW_INVITES_SETTING, REVIEW_INVITES_SINCE_SETTING, productReviews as cfg } from "@config/product-feedback";
import { productReviewsEnabled } from "./flags";
import { deliverKey, enqueue, finishNewReview, linkReviewSchema, reviewDisplayName, startNewReview } from "./reviews.service";
import { inviteDecision, reviewByLinkProof, type InviteOrderFacts } from "./review-invite-model";
import { emailOptOutHash, emailOptOutHashes, signInviteToken, signOptOutToken, verifyInviteToken, verifyOptOutToken } from "./review-invite-token";

const DAY = 86_400_000;
/** Os fatos que as regras puras leem (uma só lista para o job, o e-mail e o link). */
const FACTS = { status: true, deliveredAt: true, shippedAt: true, shipments: { select: { deliveredAt: true, postedAt: true } },
  afterSales: { select: { type: true, status: true } }, returnCases: { select: { status: true } }, refunds: { select: { status: true } } } as const;
const factsOf = (o: InviteOrderFacts): InviteOrderFacts => ({ status: o.status, deliveredAt: o.deliveredAt, shippedAt: o.shippedAt, shipments: o.shipments, afterSales: o.afterSales, returnCases: o.returnCases, refunds: o.refunds });

// =============================================================================================== INTERRUPTOR
export type ReviewInvitesState = { reviewsOn: boolean; on: boolean; since: Date | null };
/** Desligado por padrão. `since` = quando o dono ligou (só pedidos entregues depois dele recebem). Ilegível = nulo = nada sai. */
export async function reviewInvitesState(): Promise<ReviewInvitesState> {
  const [reviewsOn, on, sinceRaw] = await Promise.all([productReviewsEnabled(), getSetting<unknown>(REVIEW_INVITES_SETTING, false), getSetting<unknown>(REVIEW_INVITES_SINCE_SETTING, null)]);
  const d = typeof sinceRaw === "string" ? new Date(sinceRaw) : null;
  return { reviewsOn, on: on === true, since: d && !Number.isNaN(d.getTime()) ? d : null };
}
export const reviewInvitesActive = (s: ReviewInvitesState) => s.reviewsOn && s.on && !!s.since;

/** Ligar/desligar o convite (Administrador: `settings.write`). Ligar grava a hora de agora (só entregas DEPOIS dela recebem); religar depois de desligar renova a hora. */
export async function setReviewInvitesEnabled(user: SessionUser, on: boolean, now = new Date()) {
  requirePermission(user, "settings.write");
  await db.$transaction(async (tx) => {
    const before = await tx.setting.findUnique({ where: { key: REVIEW_INVITES_SETTING }, select: { value: true } });
    const wasOn = before?.value === true;
    await tx.setting.upsert({ where: { key: REVIEW_INVITES_SETTING },
      create: { key: REVIEW_INVITES_SETTING, value: on, type: "boolean", group: "storefront", label: "Pedir avaliação por e-mail a quem comprou", updatedById: user.id },
      update: { value: on, updatedById: user.id } });
    if (on && !wasOn) await tx.setting.upsert({ where: { key: REVIEW_INVITES_SINCE_SETTING },
      create: { key: REVIEW_INVITES_SINCE_SETTING, value: now.toISOString(), type: "string", group: "storefront", label: "Convite de avaliação: ligado em", updatedById: user.id },
      update: { value: now.toISOString(), updatedById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "setting.updated", entityType: "setting", entityId: REVIEW_INVITES_SETTING,
      before: { value: wasOn }, after: { value: on, ...(on && !wasOn ? { since: now.toISOString() } : {}) } }, tx);
  });
}

/** Números do painel: convites dos últimos 30 dias por situação e quantas pessoas pediram para sair. Nada de e-mail. */
export async function reviewInviteStats(now = new Date()) {
  const rows = await db.notificationDelivery.groupBy({ by: ["status"], where: { template: "review_invite", createdAt: { gte: new Date(now.getTime() - 30 * DAY) } }, _count: { _all: true } });
  const by = Object.fromEntries(rows.map((r) => [r.status, r._count._all])) as Record<string, number>;
  return { sent: by.sent ?? 0, waiting: (by.pending ?? 0) + (by.failed ?? 0), optOuts: await db.reviewInviteOptout.count() };
}

// =============================================================================================== PRODUTOS DO CONVITE
type ItemRow = { productId: string; product: { status: string; deletedAt: Date | null } };
/** Produtos do pedido que ainda cabem no convite: no ar, e ainda sem avaliação publicada da pessoa. Sem repetir; no máximo `inviteMaxProducts`. */
function pickProducts(items: readonly ItemRow[], reviewed: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const it of items) if (it.product.status === publicWhere.status && !it.product.deletedAt && !reviewed.has(it.productId) && !out.includes(it.productId)) out.push(it.productId);
  return out.slice(0, cfg.inviteMaxProducts);
}

// =============================================================================================== JOB
/**
 * Um convite por PEDIDO. Percorre a janela em páginas (os já convidados continuam nela e não podem tapar os mais novos). Sem as avaliações E o interruptor
 * ligados, ou sem a data de ligar: não faz nada. `invited` conta só convites NOVOS (concorrência: quem perde a corrida não conta).
 */
export async function sendReviewInvites(now = new Date(), batch: number = cfg.inviteBatch) {
  const st = await reviewInvitesState();
  if (!reviewInvitesActive(st)) return { invited: 0 };
  const lower = new Date(Math.max(st.since!.getTime(), now.getTime() - (cfg.inviteWindowDays + cfg.inviteFallbackAfterShipDays + 1) * DAY));
  const range = { gte: lower, lte: new Date(now.getTime() - cfg.inviteAfterDays * DAY) };
  const page = batch * 4;
  let invited = 0;
  for (let skip = 0; invited < batch; skip += page) {
    const orders = await db.order.findMany({
      where: { status: { in: ["shipped", "delivered"] }, customer: { is: { deletedAt: null } },
        OR: [{ deliveredAt: range }, { shippedAt: range }, { shipments: { some: { deliveredAt: range } } }, { shipments: { some: { postedAt: range } } }] },
      orderBy: [{ placedAt: "asc" }, { id: "asc" }], skip, take: page,
      select: { id: true, customerId: true, ...FACTS, customer: { select: { email: true } }, items: { select: { productId: true, product: { select: { status: true, deletedAt: true } } } } } });
    if (orders.length === 0) break;
    const keys = orders.map((o) => `review.invite:${o.id}`);
    const sent = new Set((await db.notificationDelivery.findMany({ where: { eventKey: { in: keys } }, select: { eventKey: true } })).map((d) => d.eventKey));
    const hashes = new Map(orders.map((o) => [o.id, emailOptOutHashes(o.customer.email)]));
    const optedOut = new Set((await db.reviewInviteOptout.findMany({ where: { emailHash: { in: [...new Set([...hashes.values()].flat())] } }, select: { emailHash: true } })).map((x) => x.emailHash));
    const reviewedRows = await db.productReview.findMany({ where: { customerId: { in: [...new Set(orders.map((o) => o.customerId))] }, status: "published", productId: { in: [...new Set(orders.flatMap((o) => o.items.map((i) => i.productId)))] } },
      select: { customerId: true, productId: true } });
    for (const o of orders) {
      if (invited >= batch) break;
      const key = `review.invite:${o.id}`;
      if (sent.has(key) || !o.customer.email || isAnonymizedEmail(o.customer.email) || hashes.get(o.id)!.some((h) => optedOut.has(h))) continue;
      const d = inviteDecision(factsOf(o), now, st.since);
      if (!d.ok) continue;
      const reviewed = new Set(reviewedRows.filter((r) => r.customerId === o.customerId).map((r) => r.productId));
      const products = pickProducts(o.items, reviewed);
      if (products.length === 0) continue;
      const created = await db.$transaction(async (tx) => {
        const c = await enqueue(tx, key, "review_invite", "order", o.id, now);
        if (c > 0) await audit({ actorType: "system", action: "review_invite.queued", entityType: "order", entityId: o.id, after: { basis: d.timing.kind, products: products.length } }, tx);
        return c;
      });
      if (created > 0) { await deliverKey(key); invited++; }
    }
    if (orders.length < page) break;
  }
  return { invited };
}

// =============================================================================================== E-MAIL (montado na hora do envio)
export type InvitePlan = { to: string; orderNumber: string; kind: "delivered" | "pickup" | "shipped"; products: { name: string; slug: string; photo: string | null; token: string }[]; optOutToken: string };
/** Tudo conferido DE NOVO na hora do envio. `entity_missing` = não manda (pedido mudou, descadastrou, interruptor desligado, nada a avaliar). */
export async function planInviteEmail(orderId: string, now = new Date(), signedAt: Date = now): Promise<InvitePlan | { error: "no_recipient" | "entity_missing" }> {
  const st = await reviewInvitesState();
  if (!reviewInvitesActive(st)) return { error: "entity_missing" };
  const o = await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, customerId: true, ...FACTS, pickupHandoff: { select: { status: true } },
    customer: { select: { email: true, deletedAt: true } },
    items: { select: { productId: true, nameSnapshot: true, product: { select: { name: true, slug: true, status: true, deletedAt: true, ...PRODUCT_THUMB_SELECT } } } } } });
  if (!o) return { error: "entity_missing" };
  if (!o.customer.email || o.customer.deletedAt || isAnonymizedEmail(o.customer.email)) return { error: "no_recipient" };
  if (!inviteDecision(factsOf(o), now, st.since).ok) return { error: "entity_missing" };
  if (await db.reviewInviteOptout.findFirst({ where: { emailHash: { in: emailOptOutHashes(o.customer.email) } }, select: { emailHash: true } })) return { error: "entity_missing" };
  const reviewed = new Set((await db.productReview.findMany({ where: { customerId: o.customerId, status: "published", productId: { in: o.items.map((i) => i.productId) } }, select: { productId: true } })).map((r) => r.productId));
  const ids = pickProducts(o.items, reviewed);
  if (ids.length === 0) return { error: "entity_missing" };
  const byId = new Map(o.items.map((i) => [i.productId, i.product]));
  const products = ids.map((id) => { const p = byId.get(id)!; return { name: p.name, slug: p.slug, photo: toThumb(p).url, token: signInviteToken(o.id, id, signedAt.getTime()) }; });
  const kind = o.pickupHandoff?.status === "collected" ? "pickup" : factsOf(o).deliveredAt || o.shipments.some((s) => s.deliveredAt) ? "delivered" : "shipped";
  return { to: o.customer.email, orderNumber: String(o.number), kind, products, optOutToken: signOptOutToken(o.id) };
}

// =============================================================================================== AVALIAR PELO LINK
type LinkContext = { orderId: string; customerId: string; orderNumber: string; customerName: string; withoutAccount: boolean; deliveredAt: Date; product: { id: string; name: string; slug: string; thumb: ProductThumb } };
/** Pedido + produto do token, conferidos: o produto está no pedido e no ar, o pedido é elegível (mesmas regras do convite), o cadastro não foi excluído. */
async function loadLink(orderId: string, productId: string, now: Date): Promise<LinkContext | null> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, customerId: true, placedWithoutAccount: true, ...FACTS, customer: { select: { name: true, email: true, deletedAt: true } },
    items: { where: { productId }, take: 1, select: { product: { select: { id: true, name: true, slug: true, status: true, deletedAt: true, ...PRODUCT_THUMB_SELECT } } } } } });
  const p = o?.items[0]?.product;
  if (!o || !p || p.status !== publicWhere.status || p.deletedAt || o.customer.deletedAt || isAnonymizedEmail(o.customer.email)) return null;
  const proof = reviewByLinkProof(factsOf(o), now);
  if (!proof.ok) return null;
  return { orderId: o.id, customerId: o.customerId, orderNumber: String(o.number), customerName: o.customer.name, withoutAccount: o.placedWithoutAccount, deliveredAt: proof.deliveredAt, product: { id: p.id, name: p.name, slug: p.slug, thumb: toThumb(p) } };
}

export type InviteView =
  | { state: "invalid" | "expired" | "unavailable" | "used" }
  | { state: "ok"; productName: string; productSlug: string; thumb: ProductThumb; orderNumber: string; deliveredAt: Date; nameExample: string; /** pedido feito SEM conta: o nome do cadastro pode ser de outra pessoa (R-87/R-104) → "Cliente da Infinity" já marcado */ defaultAnonymous: boolean };

/** O que a página `/avaliar/<token>` mostra. `invalid` (mal formado ou adulterado) cai no login; o resto explica na própria página. */
export async function inviteReviewView(token: string, now = new Date()): Promise<InviteView> {
  const t = verifyInviteToken(token, now.getTime());
  if (!t.ok) return { state: t.reason === "expired" ? "expired" : "invalid" };
  if (!(await productReviewsEnabled())) return { state: "unavailable" };
  const ctx = await loadLink(t.orderId, t.productId, now);
  if (!ctx) return { state: "unavailable" };
  const used = await db.productReviewInviteUse.findUnique({ where: { orderId_productId: { orderId: t.orderId, productId: t.productId } }, select: { orderId: true } });
  if (used || await db.productReview.findFirst({ where: { customerId: ctx.customerId, productId: t.productId, status: "published" }, select: { id: true } })) return { state: "used" };
  return { state: "ok", productName: ctx.product.name, productSlug: ctx.product.slug, thumb: ctx.product.thumb, orderNumber: ctx.orderNumber, deliveredAt: ctx.deliveredAt, nameExample: reviewDisplayName(ctx.customerName, false), defaultAnonymous: ctx.withoutAccount };
}

/**
 * Cria a avaliação pelo link (uso único). Mesma moderação, limites e gravação da avaliação pela conta; o produto e o pedido vêm do token (nunca do navegador).
 * Repetir a mesma `createKey` devolve a mesma avaliação (clique duplo / resposta perdida). Link gasto, vencido, adulterado ou de pedido que deixou de valer → recusado.
 */
export async function createReviewByInvite(token: string, raw: unknown, now = new Date()): Promise<{ number: string; created: boolean }> {
  const t = verifyInviteToken(token, now.getTime());
  if (!t.ok) throw new ValidationError(t.reason === "expired" ? "Este link de avaliação venceu." : "Este link de avaliação não é válido.", "rating");
  const i = linkReviewSchema.parse(raw);
  const ctx = await loadLink(t.orderId, t.productId, now);
  if (!ctx) throw new ValidationError("Este link de avaliação não está mais disponível.", "rating");
  const start = await startNewReview(ctx.customerId, i);
  if ("existing" in start) return { number: start.existing.number, created: false };
  if (await db.productReviewInviteUse.findUnique({ where: { orderId_productId: { orderId: t.orderId, productId: t.productId } }, select: { orderId: true } }))
    throw new ValidationError("Este link de avaliação já foi usado. Obrigado!", "rating");
  return finishNewReview(ctx.customerId, ctx.product.id, { orderId: ctx.orderId, deliveredAt: ctx.deliveredAt }, i, start.body, now, {
    alreadyMessage: "Você já avaliou este produto. Obrigado!",
    claim: async (tx, reviewId) => { await tx.productReviewInviteUse.create({ data: { orderId: t.orderId, productId: t.productId, reviewId, usedAt: now } }); } });
}

// =============================================================================================== DESCADASTRO
/**
 * O que a página do descadastro mostra, SÓ LENDO (r230 M-1: o GET nunca grava — scanner de e-mail e prévia de link abrem o link sozinhos):
 * `invalid` (link mal formado/adulterado ou pedido sem e-mail), `active` (ainda recebe → mostra o botão) ou `done` (já descadastrado).
 */
export async function optOutStatus(token: string): Promise<"invalid" | "active" | "done"> {
  const orderId = verifyOptOutToken(token);
  if (!orderId) return "invalid";
  const o = await db.order.findUnique({ where: { id: orderId }, select: { customer: { select: { email: true } } } });
  const email = o?.customer.email;
  if (!email || isAnonymizedEmail(email)) return "invalid";
  return (await db.reviewInviteOptout.findFirst({ where: { emailHash: { in: emailOptOutHashes(email) } }, select: { emailHash: true } })) ? "done" : "active";
}

/**
 * "Não quero receber pedidos de avaliação" (só por POST: o botão da página ou o 1 clique do `List-Unsubscribe-Post`, RFC 8058 — nunca por GET). Grava SÓ o código (SHA-256) do e-mail do pedido; vale para todo envio futuro (com ou sem conta). Idempotente.
 * `false` = link inválido/adulterado ou pedido sem e-mail utilizável (nada gravado). Não derruba links de avaliar já enviados.
 */
export async function optOutReviewInvites(token: string, now = new Date()): Promise<boolean> {
  const orderId = verifyOptOutToken(token);
  if (!orderId) return false;
  const o = await db.order.findUnique({ where: { id: orderId }, select: { customer: { select: { email: true } } } });
  const email = o?.customer.email;
  if (!email || isAnonymizedEmail(email)) return false;
  const r = await db.reviewInviteOptout.createMany({ data: [{ emailHash: emailOptOutHash(email), createdAt: now }], skipDuplicates: true });
  if (r.count > 0) await audit({ actorType: "system", action: "review_invite.optout", entityType: "order", entityId: orderId });
  return true;
}
