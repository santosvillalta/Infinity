/**
 * ORÇAMENTOS — Etapa 16.
 * Regras:
 *  - o cliente envia contato, itens (oferta ou descrição livre) e quantidades; NUNCA preço;
 *  - preços de itens de catálogo são sugeridos pelo servidor (pricing) e podem ser ajustados pelo
 *    administrador (preço negociado) — sempre em centavos inteiros e sempre recalculados aqui;
 *  - estados: new_ → in_progress → sent → accepted|rejected|expired → converted; recusado/expirado podem voltar a
 *    em análise (26A: decisão sem efeito externo; histórico preservado). Só `converted` é terminal;
 *  - conversão em pedido reutiliza `checkout.placeOrderFromQuote` (reserva, snapshots, idempotência da Etapa 12);
 *  - custos, margens e dados internos nunca saem na visão pública;
 *  - RBAC (`quotes.write`) e auditoria em toda mutação administrativa.
 */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { publicOfferPrice } from "@/modules/pricing/pricing.service";
import { getSetting } from "@/modules/settings/settings.service";
import { placeOrderFromQuote } from "@/modules/checkout/checkout.service";
import type { QuoteStatus } from "@/generated/prisma/enums";

/** Transições permitidas do orçamento (espelha o padrão da máquina de estados dos pedidos). */
// máquina de estados movida para config/quote-status.ts (fonte única, legível também pelo Infinity AI sem importar este service)
import { canQuoteTransition, quoteTransitions } from "@config/quote-status";
export { canQuoteTransition, quoteTransitions };

/** Limite do tipo integer (centavos) no banco: acima disso o valor não cabe e o orçamento precisa ser tratado à parte. */
export const MAX_MONEY_CENTS = 2_147_483_647;
function lineTotal(unitPriceCents: number, quantity: number) {
  const total = unitPriceCents * quantity;
  if (total > MAX_MONEY_CENTS) throw new ValidationError("Valor do item acima do limite do sistema — divida o orçamento ou ajuste a quantidade.", "quantity");
  return total;
}

const zip = z.string().trim().transform((v) => v.replace(/\D/g, "")).refine((v) => v === "" || v.length === 8, "CEP deve ter 8 dígitos").optional();

export const quoteRequestSchema = z.object({
  name: z.string().trim().min(3, "Informe o nome").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido"),
  phone: z.string().trim().min(10, "Telefone inválido").max(20),
  company: z.string().trim().max(120).optional().nullable(),
  document: z.string().trim().max(20).optional().nullable().transform((v) => (v ? v.replace(/\D/g, "") : null)),
  zip,
  message: z.string().trim().max(1000).optional().nullable(),
  items: z.array(z.object({
    offerId: z.string().uuid().optional().nullable(),
    description: z.string().trim().max(200).optional().nullable(),
    quantity: z.coerce.number().int().positive().max(1_000_000),
  })).min(1, "Inclua ao menos um item").max(50),
  /** Desduplica reenvios do formulário. */
  idempotencyKey: z.string().uuid().optional(),
});
export type QuoteRequest = z.infer<typeof quoteRequestSchema>;

/** Solicitação vinda da loja. Preço nunca vem do cliente: itens de catálogo recebem o preço sugerido pelo servidor. */
export async function requestQuote(raw: unknown, source: "site" | "whatsapp" | "manual" = "site") {
  const input = quoteRequestSchema.parse(raw);
  if (input.idempotencyKey) {
    const seen = await db.auditLog.findFirst({ where: { entityType: "quote", action: "quote.requested", after: { path: ["idempotencyKey"], equals: input.idempotencyKey } } });
    if (seen?.entityId) {
      const q = await db.quote.findUnique({ where: { id: seen.entityId }, select: { id: true, number: true } });
      if (q) return { quoteId: q.id, quoteNumber: String(q.number), reused: true };
    }
  }

  const lines: Prisma.QuoteItemCreateManyQuoteInput[] = [];
  for (const item of input.items) {
    if (item.offerId) {
      const offer = await db.productOffer.findUnique({ where: { id: item.offerId }, include: { product: { select: { id: true, name: true, status: true, deletedAt: true } } } });
      if (!offer || offer.product.deletedAt || offer.product.status !== "active") throw new ValidationError("Um dos produtos não está mais disponível.", "items");
      const suggested = await publicOfferPrice(offer.id); // null quando está sob consulta — fica sem preço
      lines.push({ productId: offer.product.id, offerId: offer.id, description: `${offer.product.name} (${offer.label})`, quantity: item.quantity,
        unitPriceCents: suggested?.unitPriceCents ?? null, totalCents: suggested ? lineTotal(suggested.unitPriceCents, item.quantity) : null });
    } else {
      const description = (item.description ?? "").trim();
      if (description.length < 3) throw new ValidationError("Descreva o item desejado.", "items");
      lines.push({ productId: null, offerId: null, description, quantity: item.quantity, unitPriceCents: null, totalCents: null });
    }
  }

  const validDays = await getSetting<number>("quotes.default_validity_days", 7);
  const customer = await db.customer.findUnique({ where: { email: input.email }, select: { id: true } });
  const quote = await db.quote.create({ data: {
    customerId: customer?.id ?? null, name: input.name, email: input.email, phone: input.phone, company: input.company ?? null,
    document: input.document, zip: input.zip || null, message: input.message ?? null, source, status: "new_",
    validUntil: new Date(Date.now() + validDays * 86_400_000), items: { createMany: { data: lines } },
  } });
  await recalcQuote(quote.id);
  await audit({ actorType: "customer", action: "quote.requested", entityType: "quote", entityId: quote.id,
    after: { number: String(quote.number), items: lines.length, source, idempotencyKey: input.idempotencyKey ?? null } });
  return { quoteId: quote.id, quoteNumber: String(quote.number), reused: false };
}

/**
 * Recalcula os totais SEMPRE no servidor: soma dos itens com preço, menos desconto, mais frete informado.
 * Item sem preço mantém o orçamento como "incompleto" (total parcial mais o que falta precificar).
 */
export async function recalcQuote(quoteId: string, tx: Prisma.TransactionClient | typeof db = db) {
  const quote = await tx.quote.findUnique({ where: { id: quoteId }, include: { items: true } });
  if (!quote) throw new NotFoundError("Orçamento");
  let subtotal = 0; let pending = 0;
  for (const i of quote.items) {
    if (i.unitPriceCents == null) { pending += 1; continue; }
    const total = lineTotal(i.unitPriceCents, i.quantity);
    if (i.totalCents !== total) await tx.quoteItem.update({ where: { id: i.id }, data: { totalCents: total } });
    subtotal += total;
  }
  const discount = Math.min(quote.discountCents, subtotal);
  const total = subtotal - discount + (quote.shippingCents ?? 0);
  await tx.quote.update({ where: { id: quoteId }, data: { totalCents: pending > 0 ? null : total } });
  return { subtotalCents: subtotal, discountCents: discount, shippingCents: quote.shippingCents ?? 0, totalCents: pending > 0 ? null : total, pendingItems: pending };
}

// ------------------------------------------------------------------ administração
export async function listQuotes(user: SessionUser, raw: unknown) {
  requirePermission(user, "quotes.write");
  const f = z.object({ q: z.string().trim().max(120).optional(), status: z.enum(["new_", "in_progress", "sent", "accepted", "rejected", "expired", "converted"]).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) }).parse(raw ?? {});
  const where: Prisma.QuoteWhereInput = {
    ...(f.status ? { status: f.status } : {}),
    ...(f.q ? { OR: [
      ...(/^\d+$/.test(f.q) ? [{ number: BigInt(f.q) }] : []),
      { email: { contains: f.q.toLowerCase() } }, { name: { contains: f.q, mode: "insensitive" as const } }, { company: { contains: f.q, mode: "insensitive" as const } },
    ] } : {}),
  };
  const [rows, total] = await Promise.all([
    db.quote.findMany({ where, orderBy: { createdAt: "desc" }, skip: (f.page - 1) * f.pageSize, take: f.pageSize, include: { items: { select: { id: true, unitPriceCents: true } }, convertedOrder: { select: { id: true, number: true } } } }),
    db.quote.count({ where }),
  ]);
  return { items: rows.map((q) => ({ ...q, number: String(q.number), itemCount: q.items.length, pendingItems: q.items.filter((i) => i.unitPriceCents == null).length, convertedOrder: q.convertedOrder ? { id: q.convertedOrder.id, number: String(q.convertedOrder.number) } : null })), total, page: f.page, pageSize: f.pageSize };
}

export async function quoteCounters(user: SessionUser) {
  requirePermission(user, "quotes.write");
  const g = await db.quote.groupBy({ by: ["status"], _count: { _all: true } });
  return Object.fromEntries(g.map((x) => [x.status, x._count._all])) as Partial<Record<QuoteStatus, number>>;
}

/**
 * Fila de orçamentos (Infinity AI R1) — SÓ LEITURA e SEM dado pessoal: número, situação, datas, itens sem preço e,
 * na manutenção, os GRUPOS de sintoma (códigos). Não chama `recalcQuote` (que grava) nem devolve nome/e-mail/telefone/
 * documento/mensagem/notas. "Aguardando a loja" = novo ou em análise; "aguardando o cliente" = enviado.
 */
export async function quoteQueue(user: SessionUser, kind: "products" | "maintenance", limit = 20, now = new Date()) {
  requirePermission(user, "quotes.write");
  const open = ["new_", "in_progress", "sent", "accepted"] as const;
  const [byStatus, rows, total] = await Promise.all([
    db.quote.groupBy({ by: ["status"], where: { kind }, _count: { _all: true } }),
    db.quote.findMany({ where: { kind, status: { in: [...open] } }, orderBy: { createdAt: "asc" }, take: Math.max(0, Math.min(limit, 50)),
      select: { number: true, status: true, createdAt: true, sentAt: true, validUntil: true, items: { select: { unitPriceCents: true } }, issues: { select: { groupCode: true } } } }),
    db.quote.count({ where: { kind, status: { in: [...open] } } }),
  ]);
  const groups = kind === "maintenance"
    ? await db.quoteIssue.groupBy({ by: ["groupCode"], where: { quote: { kind, status: { in: [...open] } } }, _count: { _all: true }, orderBy: { _count: { groupCode: "desc" } } })
    : [];
  const days = (d: Date) => Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  return {
    counts: Object.fromEntries(byStatus.map((g) => [g.status, g._count._all])) as Partial<Record<QuoteStatus, number>>,
    openTotal: total,
    items: rows.map((q) => ({ number: String(q.number), status: q.status, ageDays: days(q.createdAt), sentAt: q.sentAt, validUntil: q.validUntil,
      expired: !!q.validUntil && q.validUntil < now, pendingPriceItems: q.items.filter((i) => i.unitPriceCents == null).length,
      issueGroups: [...new Set(q.issues.map((i) => i.groupCode))] })),
    /** sintomas marcados por grupo (um orçamento pode ter vários sintomas do mesmo grupo) */
    issueGroups: groups.map((g) => ({ groupCode: g.groupCode, symptoms: g._count._all })),
  };
}

export async function getQuote(user: SessionUser, quoteId: string) {
  requirePermission(user, "quotes.write");
  const q = await db.quote.findUnique({ where: { id: quoteId }, include: { items: { include: { offer: { select: { label: true, packQty: true } }, product: { select: { sku: true, name: true, status: true } } } }, convertedOrder: { select: { id: true, number: true, status: true } },
    // 24A.4: manutenção — sintomas (códigos), dados do painel e anexos (sem a chave de armazenamento)
    issues: { select: { issueCode: true, groupCode: true } }, maintenance: true,
    attachments: { select: { id: true, kind: true, contentType: true, sizeBytes: true, createdAt: true }, orderBy: { createdAt: "asc" } } } });
  if (!q) throw new NotFoundError("Orçamento");
  const totals = await recalcQuote(quoteId);
  const history = await db.auditLog.findMany({ where: { entityType: "quote", entityId: quoteId }, orderBy: { createdAt: "desc" }, take: 30 });
  return { ...q, number: String(q.number), totals, history, convertedOrder: q.convertedOrder ? { ...q.convertedOrder, number: String(q.convertedOrder.number) } : null };
}

export const quoteItemInputSchema = z.object({
  offerId: z.string().uuid().optional().nullable(),
  description: z.string().trim().max(200).optional().nullable(),
  quantity: z.coerce.number().int().positive().max(1_000_000),
  /** Preço negociado pelo administrador (centavos). Vazio = usar o preço sugerido do catálogo. */
  unitPriceCents: z.coerce.number().int().min(0).optional().nullable(),
});

function assertEditable(status: QuoteStatus) {
  if (status === "converted") throw new ConflictError("Orçamento já convertido em pedido não pode ser alterado.", "status");
  if (status === "rejected") throw new ConflictError("Orçamento recusado não pode ser alterado.", "status");
}

export async function addQuoteItem(user: SessionUser, quoteId: string, raw: unknown) {
  requirePermission(user, "quotes.write");
  const input = quoteItemInputSchema.parse(raw);
  const quote = await db.quote.findUnique({ where: { id: quoteId }, select: { status: true } });
  if (!quote) throw new NotFoundError("Orçamento");
  assertEditable(quote.status);
  let productId: string | null = null; let description = (input.description ?? "").trim(); let unitPriceCents = input.unitPriceCents ?? null;
  if (input.offerId) {
    const offer = await db.productOffer.findUnique({ where: { id: input.offerId }, include: { product: { select: { id: true, name: true } } } });
    if (!offer) throw new ValidationError("Oferta inexistente.", "offerId");
    productId = offer.product.id;
    description = description || `${offer.product.name} (${offer.label})`;
    if (unitPriceCents == null) unitPriceCents = (await publicOfferPrice(offer.id))?.unitPriceCents ?? null;
  } else if (description.length < 3) throw new ValidationError("Descreva o item.", "description");
  const item = await db.quoteItem.create({ data: { quoteId, productId, offerId: input.offerId ?? null, description, quantity: input.quantity, unitPriceCents, totalCents: unitPriceCents != null ? lineTotal(unitPriceCents, input.quantity) : null } });
  await recalcQuote(quoteId);
  await audit({ actorType: "user", actorId: user.id, action: "quote.item.added", entityType: "quote", entityId: quoteId, after: { description, quantity: input.quantity, unitPriceCents } });
  return item;
}

export async function updateQuoteItem(user: SessionUser, itemId: string, raw: unknown) {
  requirePermission(user, "quotes.write");
  const input = quoteItemInputSchema.partial().parse(raw);
  const before = await db.quoteItem.findUnique({ where: { id: itemId }, include: { quote: { select: { id: true, status: true } } } });
  if (!before) throw new NotFoundError("Item do orçamento");
  assertEditable(before.quote.status);
  const quantity = input.quantity ?? before.quantity;
  const unitPriceCents = input.unitPriceCents === undefined ? before.unitPriceCents : input.unitPriceCents;
  const item = await db.quoteItem.update({ where: { id: itemId }, data: { quantity, unitPriceCents, description: input.description?.trim() || before.description, totalCents: unitPriceCents != null ? lineTotal(unitPriceCents, quantity) : null } });
  await recalcQuote(before.quote.id);
  await audit({ actorType: "user", actorId: user.id, action: "quote.item.updated", entityType: "quote", entityId: before.quote.id, before: { quantity: before.quantity, unitPriceCents: before.unitPriceCents }, after: { quantity, unitPriceCents } });
  return item;
}

export async function removeQuoteItem(user: SessionUser, itemId: string) {
  requirePermission(user, "quotes.write");
  const before = await db.quoteItem.findUnique({ where: { id: itemId }, include: { quote: { select: { id: true, status: true } } } });
  if (!before) throw new NotFoundError("Item do orçamento");
  assertEditable(before.quote.status);
  await db.quoteItem.delete({ where: { id: itemId } });
  await recalcQuote(before.quote.id);
  await audit({ actorType: "user", actorId: user.id, action: "quote.item.removed", entityType: "quote", entityId: before.quote.id, before: { description: before.description, quantity: before.quantity } });
}

export const quoteTermsSchema = z.object({
  discountCents: z.coerce.number().int().min(0).optional(),
  /** Frete informado manualmente: a Etapa 13 cota carrinho/checkout, não orçamento B2B. */
  shippingCents: z.coerce.number().int().min(0).optional().nullable(),
  validUntil: z.coerce.date().optional().nullable(),
  adminNotes: z.string().trim().max(2000).optional().nullable(),
});

export async function updateQuoteTerms(user: SessionUser, quoteId: string, raw: unknown) {
  requirePermission(user, "quotes.write");
  const input = quoteTermsSchema.parse(raw);
  const before = await db.quote.findUnique({ where: { id: quoteId } });
  if (!before) throw new NotFoundError("Orçamento");
  assertEditable(before.status);
  if (input.validUntil && input.validUntil <= new Date()) throw new ValidationError("A validade deve ser no futuro.", "validUntil");
  const totals = await recalcQuote(quoteId);
  if (input.discountCents != null && input.discountCents > totals.subtotalCents) throw new ValidationError("Desconto maior que o valor dos itens.", "discountCents");
  await db.quote.update({ where: { id: quoteId }, data: {
    ...(input.discountCents != null ? { discountCents: input.discountCents } : {}),
    ...(input.shippingCents !== undefined ? { shippingCents: input.shippingCents } : {}),
    ...(input.validUntil !== undefined ? { validUntil: input.validUntil } : {}),
    ...(input.adminNotes !== undefined ? { adminNotes: input.adminNotes } : {}),
  } });
  const after = await recalcQuote(quoteId);
  await audit({ actorType: "user", actorId: user.id, action: "quote.terms.updated", entityType: "quote", entityId: quoteId,
    before: { discountCents: before.discountCents, shippingCents: before.shippingCents, validUntil: before.validUntil }, after: { discountCents: input.discountCents ?? before.discountCents, shippingCents: input.shippingCents ?? before.shippingCents, totalCents: after.totalCents } });
  return after;
}

/** Muda o estado do orçamento respeitando as transições. `converted` só pela conversão. */
export async function changeQuoteStatus(user: SessionUser, quoteId: string, next: QuoteStatus, note?: string) {
  requirePermission(user, "quotes.write");
  if (next === "converted") throw new ValidationError("Use a conversão em pedido para chegar a este estado.", "status");
  const quote = await db.quote.findUnique({ where: { id: quoteId }, include: { items: true } });
  if (!quote) throw new NotFoundError("Orçamento");
  if (quote.status === next) return { changed: false, status: next };
  if (!canQuoteTransition(quote.status, next)) throw new ConflictError(`Não é possível ir de "${quote.status}" para "${next}".`, "status");
  if (next === "sent") {
    const totals = await recalcQuote(quoteId);
    if (quote.items.length === 0) throw new ValidationError("Orçamento sem itens.", "items");
    if (totals.pendingItems > 0) throw new ValidationError("Há itens sem preço definido.", "items");
    if (!quote.validUntil || quote.validUntil <= new Date()) throw new ValidationError("Defina uma validade futura antes de enviar.", "validUntil");
  }
  const r = await db.$transaction((tx) => changeQuoteStatusTx(tx, user, quoteId, next, note));
  return { changed: r.changed, status: next };
}

/**
 * Corpo transacional da mudança de etapa (painel e execução confirmada do Infinity AI — AI-07): orçamento TRAVADO e
 * transição revalidada dentro da transação (outra aba que mudou a etapa no meio é pega aqui).
 */
export async function changeQuoteStatusTx(tx: Prisma.TransactionClient, user: SessionUser, quoteId: string, next: QuoteStatus, note?: string, extra: { proposalId?: string } = {}) {
  requirePermission(user, "quotes.write");
  if (next === "converted") throw new ValidationError("Use a conversão em pedido para chegar a este estado.", "status");
  const [cur] = await tx.$queryRaw<{ status: QuoteStatus }[]>`SELECT status::text AS status FROM quotes WHERE id = ${quoteId}::uuid FOR UPDATE`;
  if (!cur) throw new NotFoundError("Orçamento");
  if (cur.status === next) return { changed: false as const };
  if (!canQuoteTransition(cur.status, next)) throw new ConflictError(`Não é possível ir de "${cur.status}" para "${next}".`, "status");
  await tx.quote.update({ where: { id: quoteId }, data: { status: next, ...(next === "sent" ? { sentAt: new Date() } : {}) } });
  await audit({ actorType: "user", actorId: user.id, action: `quote.status.${next}`, entityType: "quote", entityId: quoteId, before: { status: cur.status },
    after: { status: next, note: note ?? null, ...(extra.proposalId ? { via: "infinity_ai", proposalId: extra.proposalId } : {}) } }, tx);
  return { changed: true as const };
}

/** Job/administrativo: marca como expirados os orçamentos enviados cuja validade passou. Idempotente. */
export async function expireQuotes(now: Date = new Date()) {
  const vencidos = await db.quote.findMany({ where: { status: { in: ["new_", "in_progress", "sent"] }, validUntil: { lt: now } }, select: { id: true, status: true } });
  for (const q of vencidos) {
    await db.$transaction(async (tx) => {
      await tx.quote.update({ where: { id: q.id }, data: { status: "expired" } });
      await audit({ actorType: "system", action: "quote.status.expired", entityType: "quote", entityId: q.id, before: { status: q.status }, after: { status: "expired" } }, tx);
    });
  }
  return vencidos.length;
}

// ------------------------------------------------------------------ visão do cliente
const PUBLIC_QUOTE_SELECT = {
  id: true, number: true, status: true, createdAt: true, sentAt: true, validUntil: true, message: true,
  discountCents: true, shippingCents: true, totalCents: true, name: true, company: true,
  items: { select: { description: true, quantity: true, unitPriceCents: true, totalCents: true } },
  convertedOrder: { select: { id: true, number: true } },
} as const;

/** Consulta pública por número + e-mail. Nunca devolve notas internas, custo ou dados de outro cliente. */
export async function findCustomerQuote(params: { quoteNumber: string; email: string }) {
  const p = z.object({ quoteNumber: z.string().trim().regex(/^\d+$/, "Número inválido"), email: z.string().trim().toLowerCase().email("E-mail inválido") }).parse(params);
  const q = await db.quote.findUnique({ where: { number: BigInt(p.quoteNumber) }, select: { ...PUBLIC_QUOTE_SELECT, email: true } });
  if (!q || q.email.toLowerCase() !== p.email) return null;
  const { email, ...rest } = q; void email;
  return { ...rest, number: String(q.number), convertedOrder: q.convertedOrder ? { id: q.convertedOrder.id, number: String(q.convertedOrder.number) } : null };
}

/** Cliente aceita ou recusa o orçamento recebido. Só a partir de `sent` e dentro da validade. */
export async function respondToQuote(params: { quoteNumber: string; email: string; accept: boolean }) {
  const found = await findCustomerQuote({ quoteNumber: params.quoteNumber, email: params.email });
  if (!found) throw new NotFoundError("Orçamento");
  const quote = await db.quote.findUniqueOrThrow({ where: { id: found.id }, select: { id: true, status: true, validUntil: true } });
  if (quote.status !== "sent") throw new ConflictError("Este orçamento não está aguardando sua resposta.", "status");
  if (quote.validUntil && quote.validUntil <= new Date()) throw new ConflictError("Este orçamento expirou. Fale conosco para um novo.", "validUntil");
  const next: QuoteStatus = params.accept ? "accepted" : "rejected";
  await db.$transaction(async (tx) => {
    await tx.quote.update({ where: { id: quote.id }, data: { status: next } });
    await audit({ actorType: "customer", action: `quote.status.${next}`, entityType: "quote", entityId: quote.id, before: { status: quote.status }, after: { status: next, by: "customer" } }, tx);
  });
  return { status: next };
}

/**
 * Conversão administrativa em pedido. Reutiliza `checkout.placeOrderFromQuote` (mesma criação de pedido,
 * reserva e snapshots das Etapas 12–15). Idempotente pelo vínculo único `orders.quoteId`.
 */
export async function convertQuoteToOrder(user: SessionUser, quoteId: string, address: unknown) {
  requirePermission(user, "quotes.write");
  return placeOrderFromQuote(quoteId, address, { userId: user.id });
}
