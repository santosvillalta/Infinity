/**
 * ORÇAMENTOS — Etapa 16.
 * Regras:
 *  - o cliente envia contato, itens (oferta ou descrição livre) e quantidades; NUNCA preço;
 *  - preços de itens de catálogo são sugeridos pelo servidor (pricing) e podem ser ajustados pelo
 *    administrador (preço negociado) — sempre em centavos inteiros e sempre recalculados aqui;
 *  - estados: new_ → in_progress → sent → accepted|rejected|expired → converted; recusado/expirado podem voltar a
 *    em análise (26A: decisão sem efeito externo; histórico preservado). Aceito também volta a em análise, só para mudar
 *    valores (R-102: valores travados no aceito; reabrir apaga a foto da aprovação e o cliente aprova de novo). Só o
 *    cliente aprova (pelo site). Só `converted` é terminal;
 *  - conversão em pedido reutiliza `checkout.placeOrderFromQuote` (reserva, snapshots, idempotência da Etapa 12);
 *  - custos, margens e dados internos nunca saem na visão pública;
 *  - RBAC (`quotes.write`) e auditoria em toda mutação administrativa.
 */
import { createHash } from "node:crypto";
import { hasControlChars } from "@/lib/text";
import { notifyOwnerQuoteRequest } from "@/modules/notifications/owner-notices";
import { computeQuoteTotals, quoteValuesFingerprint } from "./quote-values";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, DomainError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { publicOfferPrice } from "@/modules/pricing/pricing.service";
import { getSetting } from "@/modules/settings/settings.service";
import { CIVIL_DAY, endOfStoreDay, endOfStoreDayAfter } from "@/lib/dates";
import { placeOrderFromQuote } from "@/modules/checkout/checkout.service";
import type { QuoteStatus } from "@/generated/prisma/enums";
import { createRateLimiter } from "@/lib/rate-limit";
import { customerAccount } from "@config/customer-account";
import { quoteRequestLimits as QL, quoteRequestRate } from "@config/quotes";
import { grantMatches, type QuoteAccess } from "./quote-access";
import { quotePublicAccessOpen } from "@/modules/customers/customer-auth.service";
import { sendQuoteNoticeEmail } from "@/modules/notifications/notifications.service";
import { notAnonymized } from "@/lib/anonymized-email";
import { lineLimitProblem } from "@/modules/pricing/line-limits";
import { assertProductsAlive, deletedProductIds } from "@/modules/products/live-product";

/** Transições permitidas do orçamento (espelha o padrão da máquina de estados dos pedidos). */
export const quoteTransitions: Record<QuoteStatus, readonly QuoteStatus[]> = {
  new_: ["in_progress", "rejected", "expired"],
  in_progress: ["sent", "rejected", "expired"],
  sent: ["accepted", "rejected", "expired"],
  // R-102: reabrir um aceito volta para análise — para mudar valores, reenviar e o cliente aprovar outra vez
  accepted: ["converted", "rejected", "expired", "in_progress"],
  // 26A: recusar é uma DECISÃO sem efeito externo (nem dinheiro, nem estoque, nem e-mail) → pode ser reconsiderada:
  // volta para análise, e a recusa antiga continua no histórico (auditoria). `converted` segue terminal (virou pedido).
  rejected: ["in_progress"],
  expired: ["in_progress"],
  converted: [],
};
export const canQuoteTransition = (from: QuoteStatus, to: QuoteStatus) => quoteTransitions[from].includes(to);

/** Limite do tipo integer (centavos) no banco: acima disso o valor não cabe e o orçamento precisa ser tratado à parte. */
export const MAX_MONEY_CENTS = 2_147_483_647;
function lineTotal(unitPriceCents: number, quantity: number) {
  const total = unitPriceCents * quantity;
  if (total > MAX_MONEY_CENTS) throw new ValidationError("Valor do item acima do limite do sistema — divida o orçamento ou ajuste a quantidade.", "quantity");
  return total;
}

const zip = z.string().trim().transform((v) => v.replace(/\D/g, "")).refine((v) => v === "" || v.length === 8, "CEP deve ter 8 dígitos").optional();

export const quoteRequestSchema = z.object({
  name: z.string().trim().min(3, "Informe o nome").max(QL.maxNameChars).refine((v) => !hasControlChars(v), "O nome tem um caractere que não pode ser usado."),   // B-6 (revisão do #101)
  email: z.string().trim().toLowerCase().email("E-mail inválido").refine(notAnonymized, "E-mail inválido"),
  phone: z.string().trim().min(10, "Telefone inválido").max(20),
  company: z.string().trim().max(QL.maxCompanyChars).optional().nullable(),
  document: z.string().trim().max(20).optional().nullable().transform((v) => (v ? v.replace(/\D/g, "") : null)),
  zip,
  message: z.string().trim().max(QL.maxMessageChars).optional().nullable(),
  items: z.array(z.object({
    offerId: z.string().uuid().optional().nullable(),
    description: z.string().trim().max(QL.maxDescriptionChars).optional().nullable(),
    quantity: z.coerce.number().int().positive().max(QL.maxQuantity),
  })).min(1, "Inclua ao menos um item").max(QL.maxItems),
  /** Desduplica reenvios do formulário. */
  idempotencyKey: z.string().uuid().optional(),
});
export type QuoteRequest = z.infer<typeof quoteRequestSchema>;

/** Produto de partida do pedido (`/orcamento?produto=<oferta>`): só oferta ativa de produto ativo; id inválido → null. */
export async function quoteRequestProduct(offerId: unknown) {
  const id = z.string().uuid().safeParse(offerId);
  if (!id.success) return null;
  const offer = await db.productOffer.findFirst({ where: { id: id.data, isActive: true, product: { status: "active", deletedAt: null } },
    include: { product: { select: { name: true, slug: true, images: { select: { url: true }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 } } } } });
  return offer ? { offerId: offer.id, label: `${offer.product.name} (${offer.label})`, imageUrl: offer.product.images[0]?.url ?? null, href: `/p/${offer.product.slug}` } : null;
}

/** Pedido já registrado com esta chave (reenvio do mesmo formulário) → o mesmo orçamento. */
async function findRequestedQuote(idempotencyKey: string) {
  const seen = await db.auditLog.findFirst({ where: { entityType: "quote", action: "quote.requested", after: { path: ["idempotencyKey"], equals: idempotencyKey } } });
  if (!seen?.entityId) return null;
  const q = await db.quote.findUnique({ where: { id: seen.entityId }, select: { id: true, number: true } });
  return q ? { quoteId: q.id, quoteNumber: String(q.number), reused: true } : null;
}

/** Solicitação vinda da loja. Preço nunca vem do cliente: itens de catálogo recebem o preço sugerido pelo servidor. */
export async function requestQuote(raw: unknown, source: "site" | "whatsapp" | "manual" = "site") {
  const input = quoteRequestSchema.parse(raw);
  if (input.idempotencyKey) {
    const again = await findRequestedQuote(input.idempotencyKey);
    if (again) return again;
  }
  return createRequestedQuote(input, await quoteRequestLines(input), source);
}

/** Linhas do pedido com o preço SUGERIDO pelo servidor. Produto indisponível ou item sem descrição falham AQUI, antes de gravar. */
async function quoteRequestLines(input: QuoteRequest) {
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
      if (description.length < QL.minDescriptionChars) throw new ValidationError("Descreva o item desejado.", "items");
      lines.push({ productId: null, offerId: null, description, quantity: item.quantity, unitPriceCents: null, totalCents: null });
    }
  }
  return lines;
}

async function createRequestedQuote(input: QuoteRequest, lines: Prisma.QuoteItemCreateManyQuoteInput[], source: "site" | "whatsapp" | "manual") {
  const validDays = await getSetting<number>("quotes.default_validity_days", 7);
  const customer = await db.customer.findUnique({ where: { email: input.email }, select: { id: true } });
  const quote = await db.$transaction(async (tx) => {
    // R-227: os itens foram conferidos antes da transação; a trava confere de novo na hora de gravar
    if ((await deletedProductIds(tx, lines.map((l) => l.productId))).size) throw new ValidationError("Um dos produtos não está mais disponível.", "items");
    return tx.quote.create({ data: {
      customerId: customer?.id ?? null, name: input.name, email: input.email, phone: input.phone, company: input.company ?? null,
      document: input.document, zip: input.zip || null, message: input.message ?? null, source, status: "new_",
      validUntil: endOfStoreDayAfter(validDays), items: { createMany: { data: lines } },
    } });
  });
  await recalcQuote(quote.id);
  await audit({ actorType: "customer", action: "quote.requested", entityType: "quote", entityId: quote.id,
    after: { number: String(quote.number), items: lines.length, source, idempotencyKey: input.idempotencyKey ?? null } });
  return { quoteId: quote.id, quoteNumber: String(quote.number), reused: false };
}

// Revisão do trilho (A2): pedido PÚBLICO tem limite por IP confiável e por e-mail (`quoteRequestRate`).
const requestIp = createRateLimiter(quoteRequestRate.perIp);
const requestEmail = createRateLimiter(quoteRequestRate.perEmail);
const requestKey = { ip: (ip: string) => `orcamento-pedir-ip:${ip}`, email: (e: string) => `orcamento-pedir-email:${e}` };
const requestEmailKey = (email: unknown) => String(email ?? "").trim().toLowerCase().slice(0, 254);
/** `by`: qual limite recusou (IP confiável ou e-mail) — só quando `allowed` é false. */
export type PublicQuoteLimit = { allowed: boolean; retryAfterSeconds: number; by?: "ip" | "email" };
/** Consulta SEM contar: a cota de CRIAÇÃO já está esgotada? Recusa antes de validar itens/fotos. */
export function peekPublicQuoteRequest(email: unknown, ip: string | null): PublicQuoteLimit {
  const byIp = ip ? requestIp.peek(requestKey.ip(ip)) : null;
  if (byIp && !byIp.allowed) return { allowed: false, retryAfterSeconds: byIp.retryAfterSeconds, by: "ip" };
  const byEmail = requestEmail.peek(requestKey.email(requestEmailKey(email)));
  return byEmail.allowed ? { allowed: true, retryAfterSeconds: 0 } : { allowed: false, retryAfterSeconds: byEmail.retryAfterSeconds, by: "email" };
}
/** Conta UMA criação (autoritativo, inclusive sob concorrência). IP primeiro: barrado pelo IP não gasta a cota do e-mail. */
export function hitPublicQuoteRequest(email: unknown, ip: string | null): PublicQuoteLimit {
  const byIp = ip ? requestIp.hit(requestKey.ip(ip)) : null;
  if (byIp && !byIp.allowed) return { allowed: false, retryAfterSeconds: byIp.retryAfterSeconds, by: "ip" };
  const byEmail = requestEmail.hit(requestKey.email(requestEmailKey(email)));
  return byEmail.allowed ? { allowed: true, retryAfterSeconds: byEmail.retryAfterSeconds } : { allowed: false, retryAfterSeconds: byEmail.retryAfterSeconds, by: "email" };
}
export const allowPublicQuoteRequest = (email: unknown, ip: string | null) => hitPublicQuoteRequest(email, ip).allowed;
// Revisão de f2d9caa: TENTATIVAS têm balde próprio (contadas logo depois do schema) — sem ele, envio inválido nunca contava e
// o custo de validar (consultas por item, leitura de fotos) ficava sem teto.
const attemptIp = createRateLimiter(quoteRequestRate.attemptsPerIp);
const attemptEmail = createRateLimiter(quoteRequestRate.attemptsPerEmail);
const attemptKey = { ip: (ip: string) => `orcamento-tentar-ip:${ip}`, email: (e: string) => `orcamento-tentar-email:${e}` };
/** Conta UMA tentativa com formulário válido, antes de qualquer acesso ao banco. IP primeiro (só de origem confiável). */
export function hitPublicQuoteAttempt(email: unknown, ip: string | null): PublicQuoteLimit {
  const byIp = ip ? attemptIp.hit(attemptKey.ip(ip)) : null;
  if (byIp && !byIp.allowed) return { allowed: false, retryAfterSeconds: byIp.retryAfterSeconds, by: "ip" };
  const byEmail = attemptEmail.hit(attemptKey.email(requestEmailKey(email)));
  return byEmail.allowed ? { allowed: true, retryAfterSeconds: byEmail.retryAfterSeconds } : { allowed: false, retryAfterSeconds: byEmail.retryAfterSeconds, by: "email" };
}
// Revisão de 48c378f: a recusa por limite era SILENCIOSA — quem soubesse o e-mail de um cliente trancava o pedido dele sem
// rastro no painel. Agora a PRIMEIRA recusa de cada janela, por limite que recusou (IP ou e-mail), vira um registro de
// auditoria; as seguintes não (o atacante não enche a auditoria). Sem e-mail em claro: só um hash curto, para correlacionar.
const refusalAudit = createRateLimiter({ max: 1, windowMs: quoteRequestRate.attemptsPerEmail.windowMs });
const emailFingerprint = (email: unknown) => createHash("sha256").update(requestEmailKey(email)).digest("hex").slice(0, 16);
/** Recusa por limite no pedido PÚBLICO: registra (1× por janela e limite) e devolve o erro com o tempo real de espera. */
export async function publicQuoteRefused(limit: "tentativas" | "criacao", r: PublicQuoteLimit, email: unknown, ip: string | null) {
  const who = r.by === "ip" && ip ? `ip:${ip}` : `email:${emailFingerprint(email)}`;
  if (refusalAudit.hit(`${limit}:${who}`).allowed)                 // falha ao registrar não muda a recusa (que já vale)
    await audit({ actorType: "system", action: "quote.request.rate_limited", entityType: "quote", entityId: null,
      after: { limit, by: r.by ?? "email", emailSha256: emailFingerprint(email) }, ip }).catch(() => undefined);
  return new QuoteRateLimitedError(r.retryAfterSeconds);
}
export function resetPublicQuoteRequestLimitsForTests(ip: string | null, email?: string) {
  if (ip) { requestIp.reset(requestKey.ip(ip)); attemptIp.reset(attemptKey.ip(ip)); }
  if (email) { requestEmail.reset(requestKey.email(requestEmailKey(email))); attemptEmail.reset(attemptKey.email(requestEmailKey(email))); }
  for (const limit of ["tentativas", "criacao"]) {
    if (ip) refusalAudit.reset(`${limit}:ip:${ip}`);
    if (email) refusalAudit.reset(`${limit}:email:${emailFingerprint(email)}`);
  }
}

/**
 * Pedido de orçamento pelo formulário PÚBLICO da loja, nesta ordem: formulário (schema) → CONTA a tentativa (teto do custo,
 * antes de qualquer acesso ao banco) → reenvio do MESMO pedido (mesma `idempotencyKey`: rede caiu, clique duplo — devolve o
 * número mesmo com a cota de criação esgotada) → cota de criação já esgotada? (recusa antes de validar) → itens (produto
 * indisponível, item sem descrição) → CONTA a criação → grava. Nada inválido gasta a cota de CRIAÇÃO; todo envio com
 * formulário válido gasta uma TENTATIVA (cota folgada, `quoteRequestRate`).
 */
export async function requestPublicQuote(raw: unknown, ctx: { ip: string | null }) {
  const input = quoteRequestSchema.parse(raw);
  const attempt = hitPublicQuoteAttempt(input.email, ctx.ip);
  if (!attempt.allowed) throw await publicQuoteRefused("tentativas", attempt, input.email, ctx.ip);
  const again = input.idempotencyKey ? await findRequestedQuote(input.idempotencyKey) : null;
  if (again) return again;
  const wait = peekPublicQuoteRequest(input.email, ctx.ip);
  if (!wait.allowed) throw await publicQuoteRefused("criacao", wait, input.email, ctx.ip);
  const lines = await quoteRequestLines(input);
  const hit = hitPublicQuoteRequest(input.email, ctx.ip);
  if (!hit.allowed) throw await publicQuoteRefused("criacao", hit, input.email, ctx.ip);
  const created = await createRequestedQuote(input, lines, "site");
  // aviso ao dono de NOVO pedido (opção ligada por padrão; uma vez por orçamento; falha não afeta o pedido do cliente)
  await notifyOwnerQuoteRequest(created.quoteId).catch(() => undefined);
  return created;
}

/**
 * Recalcula e GRAVA os totais SEMPRE no servidor: soma dos itens com preço, menos desconto, mais frete informado. Item sem
 * preço mantém o orçamento como "incompleto" (total parcial mais o que falta precificar). Chamado pelas edições, sob a trava
 * do orçamento; a leitura do painel (`getQuote`) usa a mesma conta sem gravar (B7).
 */
export async function recalcQuote(quoteId: string, tx: Prisma.TransactionClient | typeof db = db) {
  const quote = await tx.quote.findUnique({ where: { id: quoteId }, include: { items: true } });
  if (!quote) throw new NotFoundError("Orçamento");
  for (const i of quote.items) {
    if (i.unitPriceCents == null) continue;
    const total = lineTotal(i.unitPriceCents, i.quantity);   // teto de valor aplicado na gravação
    if (i.totalCents !== total) await tx.quoteItem.update({ where: { id: i.id }, data: { totalCents: total } });
  }
  // mesma conta da página do cliente e da impressão digital (`quote-values.ts`)
  const { lineTotals, ...t } = computeQuoteTotals(quote); void lineTotals;
  await tx.quote.update({ where: { id: quoteId }, data: { totalCents: t.totalCents } });
  return t;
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
 * B-10: situação do aviso por e-mail do envio ATUAL (`sentAt`) — para o painel mostrar e oferecer o WhatsApp se falhou — e se
 * este envio é um REENVIO ("atualizado"). Revisão do PR #55 (MÉDIA-1): uma fonte só para "atualizado" — o tipo gravado no aviso
 * deste envio (o que foi para o e-mail); sem linha do aviso, a contagem dos envios no histórico inteiro, sem limite.
 */
export type QuoteNoticeState = ({ state: "none" } | { state: "sent" | "failed" | "skipped"; at: Date }) & { updated: boolean };
const NOTICE_STATE = { "email.sent.quote_notice": "sent", "email.failed": "failed", "email.skipped.quote_notice": "skipped" } as const;
async function quoteNoticeState(quoteId: string, sentAt: Date | null): Promise<QuoteNoticeState> {
  if (!sentAt) return { state: "none", updated: false };
  const iso = sentAt.toISOString();
  const last = await db.auditLog.findFirst({ where: { entityType: "quote", entityId: quoteId, action: { in: Object.keys(NOTICE_STATE) }, after: { path: ["sentAt"], equals: iso } },
    orderBy: { createdAt: "desc" }, select: { action: true, createdAt: true, after: true } });
  const kind = (last?.after as { kind?: unknown } | null)?.kind;   // "ready" | "updated" (falha: "quote_notice.<tipo>")
  const updated = typeof kind === "string" ? kind.endsWith("updated")
    : (await db.auditLog.count({ where: { entityType: "quote", entityId: quoteId, action: "quote.status.sent" } })) > 1;
  if (!last) return { state: "none", updated };
  return { state: NOTICE_STATE[last.action as keyof typeof NOTICE_STATE], at: last.createdAt, updated };
}

export async function getQuote(user: SessionUser, quoteId: string) {
  requirePermission(user, "quotes.write");
  const q = await db.quote.findUnique({ where: { id: quoteId }, include: { items: { include: { offer: { select: { label: true, packQty: true } }, product: { select: { sku: true, name: true, status: true } } } }, convertedOrder: { select: { id: true, number: true, status: true } },
    // 24A.4: manutenção — sintomas (códigos), dados do painel e anexos (sem a chave de armazenamento)
    issues: { select: { issueCode: true, groupCode: true } }, maintenance: true,
    attachments: { select: { id: true, kind: true, contentType: true, sizeBytes: true, createdAt: true }, orderBy: { createdAt: "asc" } } } });
  if (!q) throw new NotFoundError("Orçamento");
  // B7 (revisão do PR #37): só LÊ — gravar aqui, fora da trava, podia regravar um total velho por cima de uma edição
  // concorrente (o cliente vê o total gravado); as edições recalculam e gravam sob a trava do orçamento. Conta única (R-102).
  const { lineTotals, ...totals } = computeQuoteTotals(q); void lineTotals;
  const history = await db.auditLog.findMany({ where: { entityType: "quote", entityId: quoteId }, orderBy: { createdAt: "desc" }, take: 30 });
  return { ...q, number: String(q.number), totals, history, notice: await quoteNoticeState(quoteId, q.sentAt), convertedOrder: q.convertedOrder ? { ...q.convertedOrder, number: String(q.convertedOrder.number) } : null };
}

/** RG-3/RG-5 (revisão do #184, A-1): a MESMA trava do carrinho — preço > 0 e tetos de valor e de unidades da linha. */
function assertQuoteLineLimits(unitPriceCents: number | null, quantity: number, packQty: number) {
  if (unitPriceCents == null) return;                                   // vazio = "a precificar" (não é R$ 0,00)
  const problem = lineLimitProblem({ unitPriceCents, quantity, packQty });
  if (problem) throw new ValidationError(problem, unitPriceCents <= 0 ? "unitPriceCents" : "quantity");
}

export const quoteItemInputSchema = z.object({
  offerId: z.string().uuid().optional().nullable(),
  description: z.string().trim().max(200).optional().nullable(),
  quantity: z.coerce.number().int().positive().max(1_000_000),
  /** Preço negociado pelo administrador (centavos). Vazio = usar o preço sugerido do catálogo. */
  unitPriceCents: z.coerce.number().int().min(0).optional().nullable(),
});

/** R-102: depois do "Aprovar" do cliente, nenhum valor muda sem nova aprovação (o pedido sai com o que ele aprovou). */
export const LOCKED_AFTER_ACCEPT = "O cliente já aprovou este orçamento. Para mudar valores, reabra para análise e envie de novo: o cliente precisa aprovar outra vez.";
function assertValuesEditable(status: QuoteStatus) {
  if (status === "accepted") throw new ConflictError(LOCKED_AFTER_ACCEPT, "status");
}

function assertEditable(status: QuoteStatus) {
  if (status === "converted") throw new ConflictError("Orçamento já convertido em pedido não pode ser alterado.", "status");
  if (status === "rejected") throw new ConflictError("Orçamento recusado não pode ser alterado.", "status");
}

/** Edição a partir de uma tela do painel. `expectedFrom` = estado que o atendente VIU (campo `from` do formulário). */
export type QuoteEditOpts = { expectedFrom?: QuoteStatus;
  /** 3ª revisão do #69 (R3-3): o orçamento da tela — item de OUTRO orçamento é "não encontrado" */
  quoteId?: string;
  /**
   * 3ª revisão do #69 (R3-3/R3-8): chamado DENTRO da trava, com o estado do orçamento que de fato será editado (o do item); a action
   * passa a reautenticação por aqui (`quote.edit_sent` no enviado). 4ª revisão (B4-1): sem ele, orçamento ENVIADO não muda (falha
   * fechada) — chamador que esquecer a reautenticação não edita.
   */
  beforeEdit?: (status: QuoteStatus) => Promise<void> };
const STALE_EDIT = "O orçamento mudou desde que você abriu a página (o cliente ou outra pessoa agiu antes). Recarregue e confira.";
const SENT_NEEDS_STEP_UP = "Orçamento enviado: mudar itens ou condições pede a confirmação com o código do aplicativo, pelo painel.";
/**
 * 4ª revisão do #69 (B4-1): a reautenticação roda dentro da transação da edição (em outra conexão) — prazo explícito, o mesmo das
 * transações do 2FA, para não estourar os 5 s padrão. Reautenticar fora e reconferir sob a trava fica no R-134.
 */
const EDIT_TX = { timeout: 20_000, maxWait: 10_000 } as const;

/**
 * Trava a linha do orçamento na transação da edição e confere estado e editabilidade. Mesma trava de `respondToQuote`:
 * aprovação/recusa do cliente, troca de estado e edição esperam uma pela outra. Assim uma tela antiga ("enviado") não
 * altera itens, preços ou condições de um orçamento que o cliente já aprovou — vira conflito; recarregada, a equipe
 * vê o estado atual e decide. R-102: no aceito, valores travados (`assertValuesEditable`) — para mudar, reabrir e reenviar.
 */
async function lockQuoteForEdit(tx: Prisma.TransactionClient, quoteId: string, opts: QuoteEditOpts) {
  const id = z.string().uuid().safeParse(quoteId);
  if (!id.success) throw new NotFoundError("Orçamento");
  const rows = await tx.$queryRaw<{ status: QuoteStatus }[]>`SELECT status FROM quotes WHERE id = ${id.data}::uuid FOR UPDATE`;
  const status = rows[0]?.status;
  if (!status) throw new NotFoundError("Orçamento");
  if (opts.expectedFrom && opts.expectedFrom !== status) throw new ConflictError(STALE_EDIT, "status");
  assertEditable(status);
  if (opts.beforeEdit) await opts.beforeEdit(status);
  else if (status === "sent") throw new ConflictError(SENT_NEEDS_STEP_UP, "stepUpCode");
  return status;
}
/** R3-3: o item precisa ser do orçamento da tela (quando a tela informa qual é — vazio também é "outro"; 4ª revisão, B4-7). */
const assertItemOf = (opts: QuoteEditOpts, itemQuoteId: string) => { if (opts.quoteId !== undefined && opts.quoteId !== itemQuoteId) throw new NotFoundError("Item do orçamento"); };

export async function addQuoteItem(user: SessionUser, quoteId: string, raw: unknown, opts: QuoteEditOpts = {}) {
  requirePermission(user, "quotes.write");
  const input = quoteItemInputSchema.parse(raw);
  let productId: string | null = null; let description = (input.description ?? "").trim(); let unitPriceCents = input.unitPriceCents ?? null; let packQty = 1;
  if (input.offerId) {
    const offer = await db.productOffer.findUnique({ where: { id: input.offerId }, include: { product: { select: { id: true, name: true } } } });
    if (!offer) throw new ValidationError("Oferta inexistente.", "offerId");
    productId = offer.product.id; packQty = offer.packQty;
    description = description || `${offer.product.name} (${offer.label})`;
    if (unitPriceCents == null) unitPriceCents = (await publicOfferPrice(offer.id))?.unitPriceCents ?? null;
  } else if (description.length < 3) throw new ValidationError("Descreva o item.", "description");
  assertQuoteLineLimits(unitPriceCents, input.quantity, packQty);
  return db.$transaction(async (tx) => {
    assertValuesEditable(await lockQuoteForEdit(tx, quoteId, opts));
    await assertProductsAlive(tx, [productId]);
    const item = await tx.quoteItem.create({ data: { quoteId, productId, offerId: input.offerId ?? null, description, quantity: input.quantity, unitPriceCents, totalCents: unitPriceCents != null ? lineTotal(unitPriceCents, input.quantity) : null } });
    await recalcQuote(quoteId, tx);
    await audit({ actorType: "user", actorId: user.id, action: "quote.item.added", entityType: "quote", entityId: quoteId, after: { description, quantity: input.quantity, unitPriceCents } }, tx);
    return item;
  }, EDIT_TX);
}

export async function updateQuoteItem(user: SessionUser, itemId: string, raw: unknown, opts: QuoteEditOpts = {}) {
  requirePermission(user, "quotes.write");
  const input = quoteItemInputSchema.partial().parse(raw);
  const ref = await db.quoteItem.findUnique({ where: { id: itemId }, select: { quoteId: true } });
  if (!ref) throw new NotFoundError("Item do orçamento");
  assertItemOf(opts, ref.quoteId);
  return db.$transaction(async (tx) => {
    assertValuesEditable(await lockQuoteForEdit(tx, ref.quoteId, opts));
    const before = await tx.quoteItem.findUnique({ where: { id: itemId } });
    if (!before) throw new NotFoundError("Item do orçamento");   // removido por outra tela enquanto esta esperava
    await assertProductsAlive(tx, [before.productId]);
    const quantity = input.quantity ?? before.quantity;
    const unitPriceCents = input.unitPriceCents === undefined ? before.unitPriceCents : input.unitPriceCents;
    const packQty = before.offerId ? (await tx.productOffer.findUnique({ where: { id: before.offerId }, select: { packQty: true } }))?.packQty ?? 1 : 1;
    assertQuoteLineLimits(unitPriceCents, quantity, packQty);
    const item = await tx.quoteItem.update({ where: { id: itemId }, data: { quantity, unitPriceCents, description: input.description?.trim() || before.description, totalCents: unitPriceCents != null ? lineTotal(unitPriceCents, quantity) : null } });
    await recalcQuote(ref.quoteId, tx);
    await audit({ actorType: "user", actorId: user.id, action: "quote.item.updated", entityType: "quote", entityId: ref.quoteId, before: { quantity: before.quantity, unitPriceCents: before.unitPriceCents }, after: { quantity, unitPriceCents } }, tx);
    return item;
  }, EDIT_TX);
}

export async function removeQuoteItem(user: SessionUser, itemId: string, opts: QuoteEditOpts = {}) {
  requirePermission(user, "quotes.write");
  const ref = await db.quoteItem.findUnique({ where: { id: itemId }, select: { quoteId: true } });
  if (!ref) throw new NotFoundError("Item do orçamento");
  assertItemOf(opts, ref.quoteId);
  await db.$transaction(async (tx) => {
    assertValuesEditable(await lockQuoteForEdit(tx, ref.quoteId, opts));
    const before = await tx.quoteItem.findUnique({ where: { id: itemId } });
    if (!before) throw new NotFoundError("Item do orçamento");
    await tx.quoteItem.delete({ where: { id: itemId } });
    await recalcQuote(ref.quoteId, tx);
    await audit({ actorType: "user", actorId: user.id, action: "quote.item.removed", entityType: "quote", entityId: ref.quoteId, before: { description: before.description, quantity: before.quantity } }, tx);
  }, EDIT_TX);
}

export const quoteTermsSchema = z.object({
  discountCents: z.coerce.number().int().min(0).optional(),
  /** Frete informado manualmente: a Etapa 13 cota carrinho/checkout, não orçamento B2B. */
  shippingCents: z.coerce.number().int().min(0).optional().nullable(),
  // dia digitado (AAAA-MM-DD) = FIM desse dia em Brasília — nunca meia-noite UTC, que venceria ~27 h antes do que o cliente lê
  validUntil: z.preprocess((v) => (typeof v === "string" && CIVIL_DAY.test(v) ? endOfStoreDay(v) : v), z.coerce.date().optional().nullable()),
  adminNotes: z.string().trim().max(2000).optional().nullable(),
});

/** R-73(e): mensagem única do frete obrigatório (envio e edição depois do envio). */
const SHIPPING_REQUIRED = "Defina o frete antes de enviar: o valor, ou 0 se for retirada ou por conta do cliente.";
/** Estados em que o cliente já recebeu o orçamento: o frete não volta a "a combinar" (R-73(e)). */
const SHIPPING_LOCKED: readonly QuoteStatus[] = ["sent", "accepted"];

export async function updateQuoteTerms(user: SessionUser, quoteId: string, raw: unknown, opts: QuoteEditOpts = {}) {
  requirePermission(user, "quotes.write");
  const input = quoteTermsSchema.parse(raw);
  if (input.validUntil && input.validUntil <= new Date()) throw new ValidationError("A validade deve ser no futuro.", "validUntil");
  return db.$transaction(async (tx) => {
    const status = await lockQuoteForEdit(tx, quoteId, opts);
    if (input.shippingCents === null && SHIPPING_LOCKED.includes(status))
      throw new ValidationError("Com o orçamento enviado, o frete não pode ficar em branco: informe o valor, ou 0 se for retirada ou por conta do cliente.", "shipping");
    const before = await tx.quote.findUniqueOrThrow({ where: { id: quoteId } });
    // R-102: com o orçamento aceito, desconto e frete não mudam (o formulário reenvia os mesmos valores — só a MUDANÇA é recusada)
    if ((input.discountCents != null && input.discountCents !== before.discountCents) || (input.shippingCents !== undefined && input.shippingCents !== before.shippingCents))
      assertValuesEditable(status);
    const totals = await recalcQuote(quoteId, tx);
    if (input.discountCents != null && input.discountCents > totals.subtotalCents) throw new ValidationError("Desconto maior que o valor dos itens.", "discountCents");
    await tx.quote.update({ where: { id: quoteId }, data: {
      ...(input.discountCents != null ? { discountCents: input.discountCents } : {}),
      ...(input.shippingCents !== undefined ? { shippingCents: input.shippingCents } : {}),
      ...(input.validUntil !== undefined ? { validUntil: input.validUntil } : {}),
      ...(input.adminNotes !== undefined ? { adminNotes: input.adminNotes } : {}),
    } });
    const after = await recalcQuote(quoteId, tx);
    await audit({ actorType: "user", actorId: user.id, action: "quote.terms.updated", entityType: "quote", entityId: quoteId,
      before: { discountCents: before.discountCents, shippingCents: before.shippingCents, validUntil: before.validUntil }, after: { discountCents: input.discountCents ?? before.discountCents, shippingCents: input.shippingCents !== undefined ? input.shippingCents : before.shippingCents, totalCents: after.totalCents } }, tx);
    return after;
  }, EDIT_TX);
}

/**
 * Muda o estado do orçamento respeitando as transições. `converted` só pela conversão.
 * Concorrência (SEC-01/F4): a decisão vale para o estado que o atendente VIU (`expectedFrom`, vindo do formulário) e é
 * gravada só se o orçamento ainda estiver nele (UPDATE condicional) — resposta do cliente, conversão ou job que chegaram
 * antes viram conflito ("recarregue"), nunca são sobrescritos. Reconsiderar (recusado/expirado → em análise) continua.
 */
export async function changeQuoteStatus(user: SessionUser, quoteId: string, next: QuoteStatus, note?: string, opts: { expectedFrom?: QuoteStatus } = {}) {
  requirePermission(user, "quotes.write");
  if (next === "converted") throw new ValidationError("Use a conversão em pedido para chegar a este estado.", "status");
  const quote = await db.quote.findUnique({ where: { id: quoteId }, include: { items: true } });
  if (!quote) throw new NotFoundError("Orçamento");
  if (quote.status === next) return { changed: false, status: next };
  if (opts.expectedFrom && opts.expectedFrom !== quote.status) throw new ConflictError("O orçamento mudou desde que você abriu a página (o cliente ou outra pessoa agiu antes). Recarregue e confira.", "status");
  if (!canQuoteTransition(quote.status, next)) throw new ConflictError(`Não é possível ir de "${quote.status}" para "${next}".`, "status");
  // revisão do PR #43 (B1): a aprovação é do CLIENTE, pelo site (`respondToQuote`, que tira a foto dos valores). Pelo painel,
  // "aceito" sem foto viraria um orçamento que não converte, com mensagem enganosa
  if (next === "accepted") throw new ConflictError("Só o cliente aprova o orçamento, pelo site (botão Aprovar orçamento).", "status");
  if (next === "sent") {
    // pré-checagem SÓ DE LEITURA (resposta rápida); as checagens que valem — e o recálculo do total — são as de dentro da
    // transação, sob a trava (conferência do delta do PR #37, B1: nada é gravado fora da trava)
    if (quote.items.length === 0) throw new ValidationError("Orçamento sem itens.", "items");
    if (quote.items.some((i) => i.unitPriceCents == null)) throw new ValidationError("Há itens sem preço definido.", "items");
    if (!quote.validUntil || quote.validUntil <= new Date()) throw new ValidationError("Defina uma validade futura antes de enviar.", "validUntil");
    // R-73(e) (decisão do dono, 10/10): o cliente aprova sabendo o frete — nada de "a combinar" depois do "sim"
    if (quote.shippingCents == null) throw new ValidationError(SHIPPING_REQUIRED, "shipping");
  }
  // B-10: o aviso ao cliente é identificado por ESTE envio (`sentAt`); reenvio = já tinha sido enviado antes
  const sentAt = new Date();
  await db.$transaction(async (tx) => {
    if (next === "sent") {
      // Revisão do PR #37 (A1): as checagens do envio valem SOB a trava do orçamento (a mesma do `updateQuoteTerms`) — outra
      // aba que apague o frete, a validade ou um preço no meio do caminho espera ou é vista aqui; o total é recalculado aqui
      const [row] = await tx.$queryRaw<{ status: string; shipping_cents: number | null; valid_until: Date | null }[]>`
        SELECT status::text AS status, shipping_cents, valid_until FROM quotes WHERE id = ${quoteId}::uuid FOR UPDATE`;
      if (!row || row.status !== quote.status) throw new ConflictError("O orçamento mudou enquanto a decisão era gravada (o cliente ou outra pessoa agiu antes). Recarregue e confira.", "status");
      if ((await tx.quoteItem.count({ where: { quoteId } })) === 0) throw new ValidationError("Orçamento sem itens.", "items");
      if ((await recalcQuote(quoteId, tx)).pendingItems > 0) throw new ValidationError("Há itens sem preço definido.", "items");
      if (!row.valid_until || row.valid_until <= new Date()) throw new ValidationError("Defina uma validade futura antes de enviar.", "validUntil");
      if (row.shipping_cents == null) throw new ValidationError(SHIPPING_REQUIRED, "shipping");
    }
    // R-102: reabrir (→ em análise) apaga a foto dos valores aprovados; a próxima aprovação tira outra
    const done = await tx.quote.updateMany({ where: { id: quoteId, status: quote.status }, data: { status: next, ...(next === "sent" ? { sentAt } : {}), ...(next === "in_progress" ? { acceptedSnapshot: Prisma.DbNull } : {}) } });
    if (done.count !== 1) throw new ConflictError("O orçamento mudou enquanto a decisão era gravada (o cliente ou outra pessoa agiu antes). Recarregue e confira.", "status");
    await audit({ actorType: "user", actorId: user.id, action: `quote.status.${next}`, entityType: "quote", entityId: quoteId, before: { status: quote.status }, after: { status: next, note: note ?? null } }, tx);
  });
  // B-10: aviso ao cliente DEPOIS de gravado o envio; falha do e-mail não desfaz nada (fica registrada e aparece no painel)
  if (next === "sent") {
    const notice = await sendQuoteNoticeEmail(quoteId, { sentAt, updated: quote.sentAt != null }).catch(() => ({ sent: false as const, reason: "falha no envio" }));
    return { changed: true, status: next, notice };
  }
  return { changed: true, status: next };
}

/** Job/administrativo: marca como expirados os orçamentos enviados cuja validade passou. Idempotente. */
export async function expireQuotes(now: Date = new Date()) {
  const vencidos = await db.quote.findMany({ where: { status: { in: ["new_", "in_progress", "sent"] }, validUntil: { lt: now } }, select: { id: true, status: true } });
  let n = 0;
  for (const q of vencidos) {
    // F4: condicional — só expira se continua no estado lido e vencido; resposta do cliente, validade estendida ou outra
    // execução do job que chegaram antes não são sobrescritas nem auditadas duas vezes
    n += await db.$transaction(async (tx) => {
      const done = await tx.quote.updateMany({ where: { id: q.id, status: q.status, validUntil: { lt: now } }, data: { status: "expired" } });
      if (done.count !== 1) return 0;
      await audit({ actorType: "system", action: "quote.status.expired", entityType: "quote", entityId: q.id, before: { status: q.status }, after: { status: "expired" } }, tx);
      return 1;
    });
  }
  return n;
}

// ------------------------------------------------------------------ visão do cliente
const PUBLIC_QUOTE_SELECT = {
  id: true, number: true, status: true, createdAt: true, sentAt: true, validUntil: true, message: true,
  discountCents: true, shippingCents: true, totalCents: true, name: true, company: true, kind: true,
  items: { select: { id: true, description: true, quantity: true, unitPriceCents: true, totalCents: true, productId: true, offerId: true } },
  convertedOrder: { select: { id: true, number: true } },
} as const;
type PublicQuoteRow = Prisma.QuoteGetPayload<{ select: typeof PUBLIC_QUOTE_SELECT }>;

/**
 * R-72 (decisão do dono, 10/10/2026): o pedido de orçamento é público e o e-mail é digitado por quem pede — sem isto, um
 * pedido feito com o e-mail de OUTRA pessoa plantava texto (observações, item descrito à mão, nome/empresa) na consulta
 * dela. O que o VISITANTE escreveu só aparece depois que a equipe ENVIOU o orçamento (`sentAt`): antes — recebido, em
 * análise, recusado ou vencido sem envio — ficam número, datas, situação, quantidades, valores e os itens do catálogo (nome
 * vindo da loja). "Enviado", e não "aberto pela equipe": pedido falso recusado direto nunca mostra o texto. O item do
 * pedido de MANUTENÇÃO é fixo do servidor (`config/maintenance.ts`), não do visitante: continua visível (o relato do
 * visitante está nas observações, que seguem a regra).
 */
function publicQuoteView(q: PublicQuoteRow) {
  const { kind, ...rest } = q;
  const textsVisible = q.sentAt != null;
  const showItem = (productId: string | null) => textsVisible || productId != null || kind === "maintenance";
  const totals = computeQuoteTotals(q);
  return {
    ...rest, number: String(q.number), textsVisible,
    message: textsVisible ? q.message : null, name: textsVisible ? q.name : null, company: textsVisible ? q.company : null,
    // R-102 (revisão do PR #43, M2): impressão digital dos valores que esta página mostra — vai junto do "Aprovar"
    // conferência do delta (D2): total e linhas CALCULADOS dos itens (mesma conta da aprovação) — um total velho gravado fora
    // da trava nunca chega à página nem à impressão
    totalCents: totals.totalCents,
    valuesSeen: quoteValuesFingerprint(q),
    items: q.items.map(({ productId, id, offerId, ...i }, n) => { void id; void offerId; return { ...i, totalCents: totals.lineTotals[n], fromCatalog: productId != null, description: showItem(productId) ? i.description : null }; }),
    convertedOrder: q.convertedOrder ? { id: q.convertedOrder.id, number: String(q.convertedOrder.number) } : null,
  };
}

/**
 * SEC-01: a autorização vem SEMPRE do servidor — permissão assinada deste navegador (código validado, presa ao
 * destinatário atual) ou conta com e-mail comprovado igual ao ATUAL do orçamento. Número + e-mail sozinhos não abrem nada.
 */
function quoteAccessVia(quote: { id: string; email: string }, access: QuoteAccess): "email" | "code" | "account" | null {
  const current = quote.email.trim().toLowerCase();
  if (access.viewerEmail && access.viewerEmail.trim().toLowerCase() === current) return "email";   // SEC-01B
  if (grantMatches(access.grantCookie, quote)) return "code";
  if (access.customerEmail && access.customerEmail.trim().toLowerCase() === current) return "account";
  return null;
}

/**
 * SEC-01B — orçamentos de quem comprovou o e-mail (sessão de consulta por código e/ou conta com e-mail comprovado),
 * do mais recente ao mais antigo. Só o e-mail ATUAL do orçamento conta. Sem prova ou consulta fechada → lista vazia.
 * Mesma visão pública do resto (nunca e-mail, notas internas ou custo).
 */
export async function listCustomerQuotes(access: QuoteAccess) {
  if (!quotePublicAccessOpen()) return [];
  const emails = [...new Set([access.viewerEmail, access.customerEmail].filter((e): e is string => !!e).map((e) => e.trim().toLowerCase()))];
  if (emails.length === 0) return [];
  const rows = await db.quote.findMany({ where: { email: { in: emails } }, orderBy: { createdAt: "desc" }, take: customerAccount.quoteViewer.listLimit, select: PUBLIC_QUOTE_SELECT });
  return rows.map(publicQuoteView);
}
export type CustomerQuote = Awaited<ReturnType<typeof listCustomerQuotes>>[number];

/**
 * LGPD, PR-L1 (R-08 §13.2): os orçamentos do e-mail para o arquivo do TITULAR — a MESMA visão pública (`publicQuoteView`, com a
 * regra do R-72: o texto de quem pediu só depois de enviado), todos e sem depender de `QUOTE_PUBLIC_ACCESS` (a chave desliga a
 * tela, não o direito do titular). Só para o comando do servidor (`ops:privacy-export`), depois da conferência de identidade.
 */
export async function quotesForDataSubject(email: string) {
  const rows = await db.quote.findMany({ where: { email: email.trim().toLowerCase() }, orderBy: { createdAt: "desc" }, select: PUBLIC_QUOTE_SELECT });
  return rows.map(publicQuoteView);
}

/**
 * Visão pública pelo número — só para quem tem acesso. Sem acesso, inexistente, número inválido ou consulta fechada
 * (interruptor de rollback) → `null` (a página não distingue os casos). Nunca devolve e-mail, notas internas ou custo.
 */
export async function findCustomerQuote(params: { quoteNumber: unknown }, access: QuoteAccess) {
  if (!quotePublicAccessOpen()) return null;
  const num = z.string().trim().regex(/^\d{1,12}$/).safeParse(params.quoteNumber);
  if (!num.success) return null;
  const q = await db.quote.findUnique({ where: { number: BigInt(num.data) }, select: { ...PUBLIC_QUOTE_SELECT, email: true } });
  if (!q || !quoteAccessVia(q, access)) return null;
  const { email, ...rest } = q; void email;
  return publicQuoteView(rest);
}

const respondIp = createRateLimiter(customerAccount.rate.quoteRespondPerIp);
const respondQuote = createRateLimiter(customerAccount.rate.quoteRespondPerQuote);
export function resetQuoteRespondLimitsForTests(ip: string | null, quoteId?: string) {
  if (ip) respondIp.reset(`orcamento-responder-ip:${ip}`); if (quoteId) respondQuote.reset(`orcamento-responder:${quoteId}`);
}
export class QuoteRateLimitedError extends DomainError {
  /** `retryAfterSeconds` (pedido público): a mensagem diz o tempo real de espera em vez de "alguns minutos". */
  constructor(retryAfterSeconds?: number) {
    super(retryAfterSeconds
      ? `Muitos pedidos seguidos. Tente de novo em ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} min ou fale conosco pelo WhatsApp.`
      : "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.", "rate_limited");
  }
}
export class QuoteAccessClosedError extends DomainError { constructor() { super("A consulta de orçamentos está temporariamente indisponível. Fale conosco pelo WhatsApp ou e-mail.", "closed"); } }

/** Impressão digital dos valores ATUAIS do orçamento (mesma regra da página do cliente). `null` = id inválido ou inexistente. */
export async function quoteValuesFingerprintOf(quoteId: string, tx: Prisma.TransactionClient = db): Promise<string | null> {
  if (!z.string().uuid().safeParse(quoteId).success) return null;
  const q = await tx.quote.findUnique({ where: { id: quoteId }, select: { discountCents: true, shippingCents: true,
    items: { select: { id: true, description: true, productId: true, offerId: true, quantity: true, unitPriceCents: true } } } });
  return q ? quoteValuesFingerprint(q) : null;
}
const PAGE_OUTDATED = "Esta página está desatualizada. Veja a situação atual do orçamento e aprove de novo.";

/**
 * Cliente aceita ou recusa o orçamento. Só com acesso (ver acima), a partir de `sent` e dentro da validade.
 * Tudo numa transação com a linha do orçamento TRAVADA: autorização (destinatário atual), estado, validade, troca e
 * auditoria — uma troca de e-mail, o painel ou o job concorrentes esperam. Idempotente: repetir a mesma resposta
 * (clique duplo, duas abas, refresh) devolve o mesmo resultado sem nova auditoria; a resposta oposta depois é recusada.
 * Limites: por IP (só de origem confiável; sem ele, não há chave por IP) para qualquer chamada; por orçamento SÓ depois da
 * autorização (F1) — tentativas sem prova nunca consomem a cota do dono.
 *
 * `seenValues` (R-102; revisão do PR #43, M2 e B2): a impressão digital dos valores que a página do cliente MOSTROU no
 * clique (itens, quantidades, preços, desconto, frete e total). OBRIGATÓRIA para aprovar — sem ela, recusa; diferente dos
 * valores atuais (recalculados sob a trava), recusa. O cliente aprova exatamente o que viu; item sem preço não é aprovado.
 */
export async function respondToQuote(params: { quoteId: unknown; accept: boolean; seenValues?: string | null }, access: QuoteAccess, ctx: { ip: string | null }) {
  if (!quotePublicAccessOpen()) throw new QuoteAccessClosedError();
  if (ctx.ip && !respondIp.hit(`orcamento-responder-ip:${ctx.ip}`).allowed) throw new QuoteRateLimitedError();
  const id = z.string().uuid().safeParse(params.quoteId);
  if (!id.success) throw new NotFoundError("Orçamento");
  const next: QuoteStatus = params.accept ? "accepted" : "rejected";
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; email: string; status: QuoteStatus; valid_until: Date | null }[]>`
      SELECT id, email, status, valid_until FROM quotes WHERE id = ${id.data}::uuid FOR UPDATE`;
    const quote = rows[0];
    const via = quote ? quoteAccessVia(quote, access) : null;
    if (!quote || !via) throw new NotFoundError("Orçamento");   // sem acesso = inexistente (não confirma que existe)
    if (!respondQuote.hit(`orcamento-responder:${quote.id}`).allowed) throw new QuoteRateLimitedError();
    if (quote.status === next) return { status: next, changed: false as const };   // clique duplo / outra aba / refresh
    if (quote.status !== "sent") throw new ConflictError("Este orçamento não está aguardando sua resposta.", "status");
    if (quote.valid_until && quote.valid_until <= new Date()) throw new ConflictError("Este orçamento expirou. Fale conosco para um novo.", "validUntil");
    // R-102: na aprovação, a FOTO dos valores (recalculados sob a trava) — é ela que a conversão confere
    let acceptedSnapshot: Prisma.InputJsonValue | undefined;
    if (next === "accepted") {
      if (!params.seenValues) throw new ConflictError(PAGE_OUTDATED, "total");
      const totals = await recalcQuote(quote.id, tx);
      // conferência do delta do PR #43 (D1): item sem preço ("A definir") não é aprovado — o cliente aprova valores fechados
      if (totals.pendingItems > 0) throw new ConflictError("Este orçamento ainda tem item sem preço. Aguarde a equipe enviar os valores completos.", "items");
      const fingerprint = await quoteValuesFingerprintOf(quote.id, tx);
      if (fingerprint !== params.seenValues)
        throw new ConflictError("Os valores deste orçamento mudaram desde que você abriu a página. Confira e aprove de novo.", "total");
      const items = await tx.quoteItem.findMany({ where: { quoteId: quote.id }, orderBy: { id: "asc" }, select: { id: true, description: true, offerId: true, quantity: true, unitPriceCents: true } });
      acceptedSnapshot = { totalCents: totals.totalCents, subtotalCents: totals.subtotalCents, discountCents: totals.discountCents, shippingCents: totals.shippingCents, fingerprint,
        items: items.map((i) => ({ id: i.id, description: i.description, offerId: i.offerId, quantity: i.quantity, unitPriceCents: i.unitPriceCents })), acceptedAt: new Date().toISOString() };
    }
    const changed = await tx.quote.updateMany({ where: { id: quote.id, status: "sent" }, data: { status: next, ...(acceptedSnapshot ? { acceptedSnapshot } : {}) } });
    if (changed.count !== 1) throw new ConflictError("Este orçamento não está aguardando sua resposta.", "status");
    // revisão do PR #43 (B3): a auditoria guarda os valores aprovados — reabrir apaga a foto, o histórico continua provando
    await audit({ actorType: "customer", action: `quote.status.${next}`, entityType: "quote", entityId: quote.id, before: { status: "sent" },
      after: { status: next, by: "customer", via, ...(acceptedSnapshot ? { approved: acceptedSnapshot } : {}) } }, tx);
    return { status: next, changed: true as const };
  });
}

/**
 * Conversão administrativa em pedido. Reutiliza `checkout.placeOrderFromQuote` (mesma criação de pedido,
 * reserva e snapshots das Etapas 12–15). Idempotente pelo vínculo único `orders.quoteId`.
 */
export async function convertQuoteToOrder(user: SessionUser, quoteId: string, address: unknown) {
  requirePermission(user, "quotes.write");
  return placeOrderFromQuote(quoteId, address, { userId: user.id });
}
