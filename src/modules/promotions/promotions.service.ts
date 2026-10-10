/**
 * PROMOÇÕES — entidade com escopo (todos / categoria / produtos) e período. NUNCA alteram channel_prices: o preço
 * promocional é resolvido na hora por `pricing.resolveUnitPrice` (sobre o regular, a melhor promoção vence).
 *
 * Etapa 26A.4 — central de promoções (o fluxo da tela):
 *  - RASCUNHO (`published_at` NULL, `is_active` false): não vale para o cliente — nada muda no preço.
 *  - PRÉVIA DE IMPACTO calculada AQUI (produtos/ofertas afetados, preço atual × promocional, margem estimada com custo,
 *    conflito com outras promoções, faixa por quantidade mais barata, sem preço/estoque/cadastro). Gera uma IMPRESSÃO
 *    DIGITAL: publicar exige a mesma impressão (o impacto não mudou desde que a pessoa viu) + confirmação explícita dos
 *    avisos que pedem ciência. Bloqueios (preço ≤ 0, prejuízo com custo conhecido, janela inválida) impedem publicar.
 *  - VERSÃO OTIMISTA: duas pessoas editando → a segunda recebe "alterado por outra pessoa".
 *  - Toda mudança gera `audit_logs` (antes → depois) na mesma transação. Permissão: `products.write` (ver: `products.read`;
 *    margem/custo só com `costs.read`).
 * Legado (`createPromotion`/`updatePromotion`): mantidos para scripts/testes antigos, com as mesmas validações.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { percentOf } from "@/lib/money";
import { audit } from "@/modules/audit/audit.service";
import { hasPermission, requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { costAt, bundleCostAt } from "@/modules/costs/costs.service";
import { getMinMarginPercent, getTaxRatePercent } from "@/modules/settings/settings.service";
import { resolveUnitPrice, PriceUnavailableError } from "@/modules/pricing/pricing.service";
import { pricingConfig } from "@config/pricing";
import { promotionLimits as L, PROMOTION_STATUS, type PromotionStatus } from "@config/promotions";
import { discountRatio, promoUnitPrice, statusOf, validateWindow } from "./promotion-model";

// =============================================================================================== LEGADO (compatível)
export const promotionInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(["percent", "fixed"]),
  value: z.coerce.number().int().positive(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().optional().nullable(),
  isActive: z.coerce.boolean().default(true),
  scope: z.enum(["all", "category", "products"]).default("products"),
  categoryId: z.string().uuid().optional().nullable(),
  productIds: z.array(z.string().uuid()).default([]),
});

function validatePromotion(i: z.infer<typeof promotionInputSchema>) {
  if (i.type === "percent" && (i.value < 1 || i.value > 90)) throw new ValidationError("Desconto percentual deve ficar entre 1% e 90%", "value");
  if (i.endsAt && i.endsAt <= i.startsAt) throw new ValidationError("Fim deve ser depois do início", "endsAt");
  if (i.scope === "category" && !i.categoryId) throw new ValidationError("Escolha a categoria", "categoryId");
  if (i.scope === "products" && i.productIds.length === 0) throw new ValidationError("Escolha ao menos um produto", "productIds");
}

/** Legado: cria já PUBLICADA (se ativa). A tela usa `savePromotion` (rascunho/prévia/publicação). */
export async function createPromotion(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
  const i = promotionInputSchema.parse(raw); validatePromotion(i);
  return db.$transaction(async (tx) => {
    const p = await tx.promotion.create({ data: { name: i.name, type: i.type, value: i.value, startsAt: i.startsAt, endsAt: i.endsAt ?? null, isActive: i.isActive, scope: i.scope, categoryId: i.scope === "category" ? i.categoryId : null,
      publishedAt: i.isActive ? new Date() : null,          // legado: autor só na auditoria (como antes)
      items: i.scope === "products" ? { create: i.productIds.map((productId) => ({ productId })) } : undefined } });
    await audit({ actorType: "user", actorId: user.id, action: "promotion.created", entityType: "promotion", entityId: p.id, after: i }, tx);
    return p;
  });
}

export async function updatePromotion(user: SessionUser, id: string, raw: unknown) {
  requirePermission(user, "products.write");
  const before = await db.promotion.findUnique({ where: { id }, include: { items: true } });
  if (!before) throw new NotFoundError("Promoção");
  const merged = promotionInputSchema.parse({ ...before, productIds: before.items.map((x) => x.productId), ...(raw as object) });
  validatePromotion(merged);
  return db.$transaction(async (tx) => {
    await tx.promotionItem.deleteMany({ where: { promotionId: id } });
    const p = await tx.promotion.update({ where: { id }, data: { name: merged.name, type: merged.type, value: merged.value, startsAt: merged.startsAt, endsAt: merged.endsAt ?? null, isActive: merged.isActive, scope: merged.scope, categoryId: merged.scope === "category" ? merged.categoryId : null,
      publishedAt: before.publishedAt ?? (merged.isActive ? new Date() : null), version: { increment: 1 },
      items: merged.scope === "products" ? { create: merged.productIds.map((productId) => ({ productId })) } : undefined } });
    await audit({ actorType: "user", actorId: user.id, action: "promotion.updated", entityType: "promotion", entityId: id, before: { name: before.name, type: before.type, value: before.value, isActive: before.isActive, startsAt: before.startsAt, endsAt: before.endsAt }, after: raw }, tx);
    return p;
  });
}

// =============================================================================================== ENTRADA (tela)
const text = (max: number) => z.string().max(max * 4).transform((s) => s.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, " ").replace(/\s+/g, " ").trim());
export const SUGGESTION_TYPES = ["champion", "stale", "conversion", "cart", "pair", "bulk", "reactivation", "flash", "category", "seasonal"] as const;

export const promotionDraftSchema = z.object({
  name: text(L.nameMax).pipe(z.string().min(L.nameMin, "Dê um nome à promoção.").max(L.nameMax)),
  description: text(L.descriptionMax).pipe(z.string().max(L.descriptionMax)).optional().nullable(),
  type: z.enum(["percent", "fixed"]),
  /** percent: inteiro 1–90 · fixed: centavos (a tela converte "R$ 5,00" → 500) */
  value: z.coerce.number().int().positive("Informe o desconto.").max(100_000_000),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().optional().nullable(),
  scope: z.enum(["all", "category", "products"]),
  categoryId: z.string().uuid().optional().nullable(),
  productIds: z.array(z.string().uuid()).max(L.maxProducts).default([]),
  origin: z.enum(["manual", "suggestion"]).default("manual"),
  suggestionType: z.enum(SUGGESTION_TYPES).optional().nullable(),
}).strict();
export type PromotionDraft = z.infer<typeof promotionDraftSchema>;

function normalize(i: PromotionDraft): PromotionDraft {
  return { ...i, categoryId: i.scope === "category" ? i.categoryId ?? null : null, productIds: i.scope === "products" ? [...new Set(i.productIds)].sort() : [],
    description: i.description || null, endsAt: i.endsAt ?? null, suggestionType: i.origin === "suggestion" ? i.suggestionType ?? null : null };
}

// =============================================================================================== PRÉVIA DE IMPACTO
export type ImpactFlag = { code: string; level: "block" | "ack" | "warn" | "info"; message: string };
export type ImpactRow = {
  productId: string; productName: string; sku: string; productStatus: string; offerId: string; offerLabel: string; packQty: number;
  regularCents: number; currentCents: number; currentSource: string; promoCents: number; discountRatio: number;
  willApply: boolean; winnerNote: string | null; mlReferenceCents: number | null;
  unitCostCents: number | null; profitCents: number | null; marginRatio: number | null; available: number; flags: ImpactFlag[];
};
export type ImpactPreview = {
  at: Date; rows: ImpactRow[]; truncated: boolean; productsAffected: number; offersAffected: number; offersWithoutPrice: number;
  overlapping: { id: string; name: string; type: string; value: number; status: PromotionStatus }[];
  blockers: ImpactFlag[]; acks: ImpactFlag[]; warnings: ImpactFlag[]; fingerprint: string; showCost: boolean;
  summary: { avgDiscount: number | null; minMargin: number | null; worstMarginProduct: string | null; minMarginPercentSetting: number };
};

/** Produtos-alvo do escopo (exatamente como o resolvedor de preço decide: categoria EXATA do produto). */
async function targetProductIds(i: Pick<PromotionDraft, "scope" | "categoryId" | "productIds">) {
  const where: Prisma.ProductWhereInput = { deletedAt: null, ...(i.scope === "category" ? { categoryId: i.categoryId! } : i.scope === "products" ? { id: { in: i.productIds } } : {}) };
  return (await db.product.findMany({ where, select: { id: true } })).map((p) => p.id);
}

const overlapWhere = (startsAt: Date, endsAt: Date | null, excludeId?: string): Prisma.PromotionWhereInput => ({
  publishedAt: { not: null }, isActive: true, ...(excludeId ? { id: { not: excludeId } } : {}),
  AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: startsAt } }] }, ...(endsAt ? [{ startsAt: { lt: endsAt } }] : [])],
});

/**
 * Prévia do impacto no servidor. `excludeId` = a própria promoção (edição). `at` = quando comparar os preços:
 * no início da promoção (se futura) ou agora. Somente leitura — nada é gravado.
 */
export async function previewPromotion(user: SessionUser, raw: unknown, opts: { excludeId?: string; now?: Date } = {}): Promise<ImpactPreview> {
  requirePermission(user, "products.write");
  const now = opts.now ?? new Date();
  const i = normalize(promotionDraftSchema.parse(raw));
  const showCost = hasPermission(user, "costs.read");
  const blockers: ImpactFlag[] = []; const acks: ImpactFlag[] = []; const warnings: ImpactFlag[] = [];
  for (const w of validateWindow(i, now, true)) blockers.push({ code: `window:${w.field}`, level: "block", message: w.message });
  if (i.scope === "category" && !i.categoryId) blockers.push({ code: "scope:category", level: "block", message: "Escolha a categoria." });
  if (i.scope === "products" && i.productIds.length === 0) blockers.push({ code: "scope:products", level: "block", message: "Escolha ao menos um produto." });
  if (i.scope === "all") acks.push({ code: "scope:all", level: "ack", message: "Vale para a LOJA INTEIRA: todo produto com preço no site recebe o desconto." });

  const at = i.startsAt > now ? i.startsAt : now;
  const productIds = blockers.some((b) => b.code.startsWith("scope:")) ? [] : await targetProductIds(i);
  const [offers, overlapping, taxRate, minMarginPct, site] = await Promise.all([
    db.productOffer.findMany({ where: { productId: { in: productIds }, isActive: true }, orderBy: [{ product: { name: "asc" } }, { packQty: "asc" }],
      select: { id: true, label: true, packQty: true, minQty: true, product: { select: { id: true, name: true, sku: true, status: true, kind: true, needsReview: true, stockOnHandCached: true, stockReservedCached: true } } } }),
    db.promotion.findMany({ where: overlapWhere(i.startsAt, i.endsAt ?? null, opts.excludeId), select: { id: true, name: true, type: true, value: true, scope: true, categoryId: true, startsAt: true, endsAt: true, isActive: true, publishedAt: true, items: { select: { productId: true } } } }),
    getTaxRatePercent(), getMinMarginPercent(), db.salesChannel.findUnique({ where: { code: "site" }, select: { id: true } }),
  ]);
  const fee = site ? await db.channelFeeRule.findFirst({ where: { channelId: site.id, validFrom: { lte: at } }, orderBy: { validFrom: "desc" } }) : null;
  const ml = await db.marketplaceListing.findMany({ where: { productId: { in: productIds }, externalPriceCents: { not: null } }, select: { productId: true, offerId: true, externalPriceCents: true } });
  const prodCategory = new Map((await db.product.findMany({ where: { id: { in: productIds } }, select: { id: true, categoryId: true } })).map((p) => [p.id, p.categoryId]));
  const touches = (o: (typeof overlapping)[number], pid: string) => o.scope === "all" || (o.scope === "category" && o.categoryId === prodCategory.get(pid)) || (o.scope === "products" && o.items.some((x) => x.productId === pid));

  const rows: ImpactRow[] = []; let withoutPrice = 0;
  for (const o of offers) {
    let r;
    try { r = await resolveUnitPrice({ offerId: o.id, channelCode: "site", quantity: o.minQty, at }); }
    catch (e) { if (e instanceof PriceUnavailableError) { withoutPrice++; continue; } throw e; }
    const promoCents = promoUnitPrice(r.regularPriceCents, i.type, i.value);
    const flags: ImpactFlag[] = [];
    // outras promoções no mesmo produto e janela: a de MENOR preço vence (nunca acumulam)
    const rivals = overlapping.filter((x) => touches(x, o.product.id)).map((x) => ({ x, price: promoUnitPrice(r.regularPriceCents, x.type, x.value) }));
    const better = rivals.filter((x) => x.price < promoCents).sort((a, b) => a.price - b.price)[0];
    const willApply = !better; const winnerNote: string | null = better ? `A promoção "${better.x.name}" dá desconto maior neste produto — esta não vale para ele enquanto a outra estiver ativa.` : null;
    // precedência estrita: promoção vence a faixa por quantidade mesmo quando a faixa é mais barata
    const cheaperTierCandidates = await db.priceTier.findFirst({ where: { channelPrice: { offerId: o.id, isActive: true, channel: { code: "site" } }, unitPriceCents: { lt: promoCents } }, orderBy: { minQty: "asc" }, select: { minQty: true, unitPriceCents: true } });
    if (pricingConfig.strategy === "strict_precedence" && cheaperTierCandidates) {
      flags.push({ code: `tier:${o.id}`, level: "ack", message: `${o.product.name} (${o.label}): quem compra a partir de ${cheaperTierCandidates.minQty} pagaria o preço promocional, MAIS CARO que a faixa por quantidade (${(cheaperTierCandidates.unitPriceCents / 100).toFixed(2).replace(".", ",")}). Pela regra atual, a promoção vence a faixa.` });
    }
    // 26A: a MESMA precedência faz a promoção vencer atacado e preço promocional manual mais baratos — antes sem aviso
    if (pricingConfig.strategy === "strict_precedence") {
      const cp = await db.channelPrice.findFirst({ where: { offerId: o.id, isActive: true, channel: { code: "site" } }, select: { wholesalePriceCents: true, wholesaleMinQty: true, promoPriceCents: true, promoStartsAt: true, promoEndsAt: true } });
      const brlS = (c: number) => (c / 100).toFixed(2).replace(".", ",");
      if (cp?.wholesalePriceCents != null && cp.wholesaleMinQty != null && cp.wholesalePriceCents < promoCents)
        flags.push({ code: `wholesale:${o.id}`, level: "ack", message: `${o.product.name} (${o.label}): quem compra a partir de ${cp.wholesaleMinQty} pagaria o preço promocional, MAIS CARO que o atacado (${brlS(cp.wholesalePriceCents)}). Pela regra atual, a promoção vence o atacado.` });
      const promoWindow = cp?.promoPriceCents != null && (!cp.promoEndsAt || cp.promoEndsAt > i.startsAt) && (!cp.promoStartsAt || !i.endsAt || cp.promoStartsAt < i.endsAt);
      if (cp?.promoPriceCents != null && promoWindow && cp.promoPriceCents < promoCents)
        flags.push({ code: `promo_price:${o.id}`, level: "ack", message: `${o.product.name} (${o.label}): o preço promocional manual (${brlS(cp.promoPriceCents)}) é MAIS BARATO que esta promoção e deixaria de valer durante ela. Pela regra atual, a promoção vence.` });
    }
    if (promoCents <= 0) flags.push({ code: `price_zero:${o.id}`, level: "block", message: `${o.product.name} (${o.label}): o desconto zera o preço.` });
    let unitCost: number | null = null; let profit: number | null = null; let margin: number | null = null;
    if (showCost) {
      const c = o.product.kind === "bundle" ? await bundleCostAt(o.product.id, at) : await costAt(o.product.id, at);
      unitCost = c; const packCost = c == null ? null : c * o.packQty;
      if (packCost != null) {
        const feeCents = fee ? percentOf(promoCents, Number(fee.feePercent)) + fee.feeFixedCents : 0;
        profit = promoCents - packCost - percentOf(promoCents, taxRate) - feeCents;
        margin = promoCents > 0 ? profit / promoCents : null;
        if (profit < 0) flags.push({ code: `loss:${o.id}`, level: "block", message: `${o.product.name} (${o.label}): o preço promocional fica ABAIXO do custo + encargos (prejuízo).` });
        else if (margin != null && margin * 100 < minMarginPct) flags.push({ code: `low_margin:${o.id}`, level: "ack", message: `${o.product.name} (${o.label}): margem estimada ${(margin * 100).toFixed(1).replace(".", ",")}% — abaixo do mínimo da loja (${minMarginPct}%).` });
      } else flags.push({ code: `no_cost:${o.id}`, level: "warn", message: `${o.product.name}: sem custo cadastrado — margem desconhecida.` });
    }
    const available = o.product.stockOnHandCached - o.product.stockReservedCached;
    if (available <= 0) flags.push({ code: `no_stock:${o.product.id}`, level: "warn", message: `${o.product.name}: sem estoque disponível — a promoção aparece, mas não há o que vender.` });
    if (o.product.status !== "active") flags.push({ code: `not_published:${o.product.id}`, level: "info", message: `${o.product.name}: produto não publicado — o desconto só vale quando ele estiver na loja.` });
    if (o.product.needsReview) flags.push({ code: `needs_review:${o.product.id}`, level: "warn", message: `${o.product.name}: cadastro marcado para revisão.` });
    if (!willApply) flags.push({ code: `overlap:${o.id}`, level: "warn", message: winnerNote! });
    const mlRef = ml.filter((x) => x.productId === o.product.id && (x.offerId === o.id || x.offerId == null)).map((x) => x.externalPriceCents!).sort((a, b) => a - b)[0] ?? null;
    rows.push({ productId: o.product.id, productName: o.product.name, sku: o.product.sku, productStatus: o.product.status, offerId: o.id, offerLabel: o.label, packQty: o.packQty,
      regularCents: r.regularPriceCents, currentCents: r.unitPriceCents, currentSource: r.source, promoCents, discountRatio: discountRatio(r.regularPriceCents, promoCents),
      willApply, winnerNote, mlReferenceCents: mlRef, unitCostCents: unitCost, profitCents: profit, marginRatio: margin, available, flags });
  }
  for (const r of rows) for (const f of r.flags) (f.level === "block" ? blockers : f.level === "ack" ? acks : warnings).push(f);
  if (!blockers.some((b) => b.code.startsWith("scope:")) && rows.length === 0) blockers.push({ code: "empty", level: "block", message: withoutPrice ? "Nenhum produto do escopo tem preço no site: não há o que promover." : "Nenhum produto no escopo escolhido." });
  if (withoutPrice) warnings.push({ code: "without_price", level: "warn", message: `${withoutPrice} opção(ões) de venda sem preço no site ficam de fora (defina o preço em Preços).` });
  const overl = overlapping.filter((x) => productIds.some((pid) => touches(x, pid))).map((x) => ({ id: x.id, name: x.name, type: x.type, value: x.value, status: statusOf(x, now) }));
  if (overl.length) warnings.push({ code: "overlap", level: "warn", message: `Sobrepõe ${overl.length} promoção(ões) no mesmo período: em cada produto vale só o MAIOR desconto (não acumulam).` });
  const margins = rows.map((r) => r.marginRatio).filter((x): x is number => x != null);
  const worst = rows.filter((r) => r.marginRatio != null).sort((a, b) => a.marginRatio! - b.marginRatio!)[0];
  // forma CANÔNICA (ordem fixa): o mesmo rascunho com campos vazios omitidos ou explícitos dá a MESMA impressão
  // (bug achado no teste: a ordem das chaves do objeto mudava a impressão e a publicação falharia sem mudança real)
  const canon = [i.name, i.description ?? null, i.type, i.value, i.startsAt.toISOString(), i.endsAt?.toISOString() ?? null, i.scope, i.categoryId ?? null, i.productIds, i.origin, i.suggestionType ?? null];
  const fingerprint = createHash("sha256").update(JSON.stringify({ i: canon,
    rows: rows.map((r) => [r.offerId, r.regularCents, r.promoCents, r.willApply, r.marginRatio == null ? null : Math.round(r.marginRatio * 1000)]),
    b: blockers.map((x) => x.code), a: acks.map((x) => x.code) })).digest("hex").slice(0, 32);
  const truncated = rows.length > L.previewMaxRows;
  return { at, rows: truncated ? rows.slice(0, L.previewMaxRows) : rows, truncated, productsAffected: new Set(rows.map((r) => r.productId)).size, offersAffected: rows.length, offersWithoutPrice: withoutPrice,
    overlapping: overl, blockers, acks, warnings, fingerprint, showCost,
    summary: { avgDiscount: rows.length ? rows.reduce((s, r) => s + r.discountRatio, 0) / rows.length : null, minMargin: margins.length ? Math.min(...margins) : null,
      worstMarginProduct: worst ? `${worst.productName} (${worst.offerLabel})` : null, minMarginPercentSetting: minMarginPct } };
}

// =============================================================================================== SALVAR / PUBLICAR
const saveSchema = z.object({
  id: z.string().uuid().optional(),
  version: z.coerce.number().int().min(1).optional(),
  mode: z.enum(["draft", "publish"]),
  fingerprint: z.string().regex(/^[0-9a-f]{32}$/).optional(),
  ack: z.array(z.string().max(200)).max(1000).default([]),
  draft: z.unknown(),
}).strict();

const snapshot = (p: { name: string; type: string; value: number; startsAt: Date; endsAt: Date | null; scope: string; categoryId: string | null; isActive: boolean; publishedAt: Date | null; items?: { productId: string }[] }) =>
  ({ name: p.name, type: p.type, value: p.value, startsAt: p.startsAt, endsAt: p.endsAt, scope: p.scope, categoryId: p.categoryId, isActive: p.isActive, published: !!p.publishedAt, products: p.items?.map((x) => x.productId).sort() });

const STALE = "Esta promoção foi alterada por outra pessoa. Atualize antes de continuar.";

/**
 * Salva rascunho ou PUBLICA. Publicar (inclusive editar uma já publicada — o preço do cliente muda) exige a prévia
 * RECALCULADA agora: sem bloqueios, mesma impressão digital que a pessoa viu, e ciência de cada aviso "ack".
 */
export async function savePromotion(user: SessionUser, raw: unknown, now = new Date()) {
  requirePermission(user, "products.write");
  const prep = await prepareSave(user, raw, now);
  return db.$transaction((tx) => savePromotionTx(tx, user, prep, now));
}

type SaveInput = z.infer<typeof saveSchema>;
type BeforePromotion = NonNullable<Awaited<ReturnType<typeof loadWithItems>>>;
const loadWithItems = (id: string) => db.promotion.findUnique({ where: { id }, include: { items: { select: { productId: true } } } });
/** Validação de salvar/publicar (fora da transação): versão, estado e — ao publicar — prévia recalculada, impressão e ciências. */
export type PreparedSave = { s: SaveInput; draft: PromotionDraft; before: BeforePromotion | null; wasPublished: boolean; publishing: boolean };
async function prepareSave(user: SessionUser, raw: unknown, now: Date): Promise<PreparedSave> {
  const s = saveSchema.parse(raw);
  const draft = normalize(promotionDraftSchema.parse(s.draft));
  const before = s.id ? await loadWithItems(s.id) : null;
  if (s.id && !before) throw new NotFoundError("Promoção");
  if (before && s.version !== before.version) throw new ConflictError(STALE, "version");
  const wasPublished = !!before?.publishedAt;
  const publishing = s.mode === "publish" || wasPublished;
  if (before && statusOf(before, now) === "ended") throw new ConflictError("Promoção encerrada não é editada. Use “Duplicar” para repetir.", "id");
  if (!publishing) {
    for (const w of validateWindow(draft, now, false)) throw new ValidationError(w.message, w.field);
  } else {
    const pv = await previewPromotion(user, draft, { excludeId: s.id, now });
    if (pv.blockers.length) throw new ValidationError(`Não é possível publicar: ${pv.blockers[0].message}`, "preview");
    if (!s.fingerprint || s.fingerprint !== pv.fingerprint) throw new ConflictError("O impacto mudou desde a prévia (preço, custo, estoque ou outra promoção). Revise a prévia de novo antes de publicar.", "fingerprint");
    const missing = pv.acks.filter((a) => !s.ack.includes(a.code));
    if (missing.length) throw new ValidationError(`Confirme que está ciente: ${missing[0].message}`, "ack");
  }
  return { s, draft, before, wasPublished, publishing };
}

/**
 * Trava as linhas dos PRODUTOS que a promoção afeta, em ordem de id (mesma ordem do resto do sistema ⇒ sem deadlock).
 * Todo escritor de preço/custo/promoção serializa nesta trava (docs/02-arquitetura/AI_AGENT_ARCHITECTURE.md §7.1): a reconferência da
 * execução confirmada do Infinity AI, feita com os produtos travados, não é ultrapassada por uma publicação concorrente.
 */
type TargetSet = Pick<PromotionDraft, "scope" | "categoryId" | "productIds">;
export async function lockPromotionTargets(tx: Prisma.TransactionClient, i: TargetSet) { await lockPromotionTargetSets(tx, [i]); }
/**
 * Trava (ordem de id, a mesma do checkout e dos outros escritores — §7.1) a UNIÃO dos produtos de vários conjuntos de
 * alvos numa única consulta. Editar uma promoção publicada passa os alvos ANTIGOS e os NOVOS: um produto que sai da
 * promoção também muda de preço efetivo e precisa esperar quem segura a trava dele (ex.: reconferência do Infinity AI).
 */
async function lockPromotionTargetSets(tx: Prisma.TransactionClient, sets: TargetSet[]) {
  if (sets.some((x) => x.scope === "all")) { await tx.$queryRaw`SELECT id FROM products WHERE deleted_at IS NULL ORDER BY id FOR UPDATE`; return; }
  const ids = [...new Set(sets.flatMap((x) => (x.scope === "products" ? x.productIds : [])))];
  const cats = [...new Set(sets.flatMap((x) => (x.scope === "category" && x.categoryId ? [x.categoryId] : [])))];
  if (!ids.length && !cats.length) return;
  await tx.$queryRaw`SELECT id FROM products WHERE id = ANY(${ids}::uuid[]) OR (category_id = ANY(${cats}::uuid[]) AND deleted_at IS NULL) ORDER BY id FOR UPDATE`;
}

/**
 * Corpo transacional de salvar/publicar (painel e execução confirmada do Infinity AI — AI-06). Ao publicar, trava os
 * produtos-alvo antes de gravar. `sourceProposalId` (único) é a marca idempotente da execução.
 */
export async function savePromotionTx(tx: Prisma.TransactionClient, user: SessionUser, prep: PreparedSave, now: Date, opts: { sourceProposalId?: string } = {}) {
  requirePermission(user, "products.write");
  const { s, draft, before, wasPublished, publishing } = prep;
  // promoção já publicada: os alvos que SAEM também mudam de preço efetivo — trava antigos + novos
  if (publishing) await lockPromotionTargetSets(tx, before && wasPublished
    ? [draft, { scope: before.scope, categoryId: before.categoryId ?? undefined, productIds: before.items.map((x) => x.productId) }] : [draft]);
  const data = { name: draft.name, description: draft.description ?? null, type: draft.type, value: draft.value, startsAt: draft.startsAt, endsAt: draft.endsAt ?? null, scope: draft.scope, categoryId: draft.categoryId ?? null };
  let id = s.id;
  if (!before) {
    const p = await tx.promotion.create({ data: { ...data, origin: draft.origin, suggestionType: draft.suggestionType ?? null, createdById: user.id,
      isActive: publishing, publishedAt: publishing ? now : null, ...(opts.sourceProposalId ? { sourceProposalId: opts.sourceProposalId } : {}),
      items: draft.scope === "products" ? { create: draft.productIds.map((productId) => ({ productId })) } : undefined } });
    id = p.id;
  } else {
    const moved = await tx.promotion.updateMany({ where: { id: before.id, version: before.version }, data: { ...data, version: { increment: 1 },
      ...(publishing && !wasPublished ? { isActive: true, publishedAt: now } : {}) } });
    if (!moved.count) throw new ConflictError(STALE, "version");
    await tx.promotionItem.deleteMany({ where: { promotionId: before.id } });
    if (draft.scope === "products") await tx.promotionItem.createMany({ data: draft.productIds.map((productId) => ({ promotionId: before.id, productId })) });
  }
  const after = await tx.promotion.findUniqueOrThrow({ where: { id }, include: { items: { select: { productId: true } } } });
  const action = !before ? (publishing ? "promotion.published" : "promotion.draft_created") : !wasPublished && publishing ? "promotion.published" : wasPublished ? "promotion.updated_live" : "promotion.draft_updated";
  await audit({ actorType: "user", actorId: user.id, action, entityType: "promotion", entityId: id!, before: before ? snapshot(before) : null,
    after: { ...snapshot(after), ...(publishing ? { fingerprint: s.fingerprint, acknowledged: s.ack.length } : {}), origin: after.origin, suggestionType: after.suggestionType,
      ...(opts.sourceProposalId ? { via: "infinity_ai", proposalId: opts.sourceProposalId } : {}) } }, tx);
  return { id: id!, status: statusOf(after, now), version: after.version };
}

/**
 * AI-06: publicação de uma promoção NOVA a partir de uma prévia JÁ recalculada pelo executor dentro da transação (com os
 * produtos travados) — as mesmas regras de `savePromotion` (sem bloqueio; cada ciência "ack" confirmada pela pessoa).
 */
export function preparedPublication(draftRaw: unknown, pv: ImpactPreview, ack: string[]): PreparedSave {
  const draft = normalize(promotionDraftSchema.parse(draftRaw));
  if (pv.blockers.length) throw new ValidationError(`Não é possível publicar: ${pv.blockers[0].message}`, "preview");
  const missing = pv.acks.filter((a) => !ack.includes(a.code));
  if (missing.length) throw new ValidationError(`Confirme que está ciente: ${missing[0].message}`, "ack");
  return { s: { mode: "publish", fingerprint: pv.fingerprint, ack, draft: draftRaw }, draft, before: null, wasPublished: false, publishing: true };
}

const lifecycleSchema = z.object({ id: z.string().uuid(), version: z.coerce.number().int().min(1) }).strict();

async function lifecycle(user: SessionUser, raw: unknown, name: string, fn: (p: NonNullable<Awaited<ReturnType<typeof loadForLifecycle>>>, now: Date) => Prisma.PromotionUpdateInput, allowed: PromotionStatus[], now = new Date()) {
  requirePermission(user, "products.write");
  const i = lifecycleSchema.parse(raw);
  return db.$transaction(async (tx) => {
    // MESMA ordem de travas da publicação (produtos → promoção), senão pausar × editar a mesma promoção poderiam se travar;
    // se o escopo mudar no meio, a versão muda e a conferência abaixo recusa (STALE)
    const pre = await tx.promotion.findUnique({ where: { id: i.id }, select: { scope: true, categoryId: true, items: { select: { productId: true } } } });
    if (pre) await lockPromotionTargets(tx, { scope: pre.scope as PromotionDraft["scope"], categoryId: pre.categoryId, productIds: pre.items.map((x) => x.productId) });
    await tx.$queryRaw`SELECT id FROM promotions WHERE id = ${i.id}::uuid FOR UPDATE`;
    const p = await loadForLifecycle(tx, i.id);
    if (!p) throw new NotFoundError("Promoção");
    if (p.version !== i.version) throw new ConflictError(STALE, "version");
    const st = statusOf(p, now);
    if (!allowed.includes(st)) throw new ConflictError(`Não é possível ${name} uma promoção “${PROMOTION_STATUS[st].label.toLowerCase()}”.`, "status");
    const upd = await tx.promotion.update({ where: { id: p.id }, data: { ...fn(p, now), version: { increment: 1 } } });
    await audit({ actorType: "user", actorId: user.id, action: `promotion.${name === "pausar" ? "paused" : name === "encerrar" ? "ended" : name === "cancelar o agendamento de" ? "unscheduled" : "discarded"}`, entityType: "promotion", entityId: p.id,
      before: { status: st, isActive: p.isActive, endsAt: p.endsAt }, after: { status: statusOf(upd, now), isActive: upd.isActive, endsAt: upd.endsAt } }, tx);
    return { status: statusOf(upd, now), version: upd.version };
  });
}
const loadForLifecycle = (tx: Prisma.TransactionClient, id: string) => tx.promotion.findUnique({ where: { id } });

/** PAUSAR — reversível (volte a publicar com nova prévia). Pedidos já feitos mantêm o preço pago. */
export const pausePromotion = (user: SessionUser, raw: unknown, now?: Date) => lifecycle(user, raw, "pausar", () => ({ isActive: false }), ["active", "scheduled"], now);
/** ENCERRAR AGORA — IRREVERSÍVEL (para repetir, duplique). Só o que já começou; agendada → "cancelar agendamento". */
export const endPromotion = (user: SessionUser, raw: unknown, now?: Date) => lifecycle(user, raw, "encerrar", (_p, n) => ({ endsAt: n, isActive: false }), ["active", "paused"], now);
/** CANCELAR AGENDAMENTO — volta a rascunho (nunca valeu para o cliente). */
export const unschedulePromotion = (user: SessionUser, raw: unknown, now?: Date) => lifecycle(user, raw, "cancelar o agendamento de", () => ({ isActive: false, publishedAt: null }), ["scheduled"], now);

/** REATIVAR uma pausada — é uma PUBLICAÇÃO (o preço volta a mudar): exige a prévia recalculada e a mesma impressão digital. */
export async function resumePromotion(user: SessionUser, raw: unknown, now = new Date()) {
  requirePermission(user, "products.write");
  const i = z.object({ id: z.string().uuid(), version: z.coerce.number().int().min(1), fingerprint: z.string().regex(/^[0-9a-f]{32}$/), ack: z.array(z.string().max(200)).max(1000).default([]) }).strict().parse(raw);
  const p = await db.promotion.findUnique({ where: { id: i.id }, include: { items: { select: { productId: true } } } });
  if (!p) throw new NotFoundError("Promoção");
  if (p.version !== i.version) throw new ConflictError(STALE, "version");
  if (statusOf(p, now) !== "paused") throw new ConflictError("Só uma promoção pausada pode ser reativada.", "status");
  const pv = await previewPromotion(user, draftOf(p), { excludeId: p.id, now });
  if (pv.blockers.length) throw new ValidationError(`Não é possível reativar: ${pv.blockers[0].message}`, "preview");
  if (i.fingerprint !== pv.fingerprint) throw new ConflictError("O impacto mudou desde a prévia. Revise de novo antes de reativar.", "fingerprint");
  const missing = pv.acks.filter((a) => !i.ack.includes(a.code));
  if (missing.length) throw new ValidationError(`Confirme que está ciente: ${missing[0].message}`, "ack");
  return db.$transaction(async (tx) => {
    await lockPromotionTargets(tx, { scope: p.scope as PromotionDraft["scope"], categoryId: p.categoryId, productIds: p.items.map((x) => x.productId) });
    const moved = await tx.promotion.updateMany({ where: { id: p.id, version: p.version }, data: { isActive: true, version: { increment: 1 } } });
    if (!moved.count) throw new ConflictError(STALE, "version");
    await audit({ actorType: "user", actorId: user.id, action: "promotion.resumed", entityType: "promotion", entityId: p.id, before: { status: "paused" }, after: { status: statusOf({ ...p, isActive: true }, now), fingerprint: i.fingerprint } }, tx);
    return { status: statusOf({ ...p, isActive: true }, now) };
  });
}

/** DESCARTAR RASCUNHO — só rascunho (nunca valeu para o cliente, nunca teve venda). */
export async function discardDraft(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
  const i = lifecycleSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const p = await tx.promotion.findUnique({ where: { id: i.id } });
    if (!p) throw new NotFoundError("Promoção");
    if (p.version !== i.version) throw new ConflictError(STALE, "version");
    if (p.publishedAt) throw new ConflictError("Só rascunho pode ser descartado. Promoção publicada fica no histórico (pause ou encerre).", "status");
    if (await tx.orderItem.count({ where: { promotionId: p.id } })) throw new ConflictError("Há vendas ligadas a esta promoção — ela não pode ser apagada.", "status");
    await tx.promotion.delete({ where: { id: p.id } });
    await audit({ actorType: "user", actorId: user.id, action: "promotion.draft_discarded", entityType: "promotion", entityId: p.id, before: snapshot(p), after: null }, tx);
    return { discarded: true };
  });
}

export function draftOf(p: { name: string; description: string | null; type: "percent" | "fixed"; value: number; startsAt: Date; endsAt: Date | null; scope: "all" | "category" | "products"; categoryId: string | null; items: { productId: string }[]; origin?: string; suggestionType?: string | null }): PromotionDraft {
  return { name: p.name, description: p.description, type: p.type, value: p.value, startsAt: p.startsAt, endsAt: p.endsAt, scope: p.scope, categoryId: p.categoryId, productIds: p.items.map((x) => x.productId),
    origin: p.origin === "suggestion" ? "suggestion" : "manual", suggestionType: (p.suggestionType as PromotionDraft["suggestionType"]) ?? null };
}

// =============================================================================================== LEITURA
const PAID = Prisma.sql`o.status IN ('paid','preparing','shipped','delivered')`;

/** Vendas COM a promoção (snapshot no item: só pedidos a partir da 26A.4) — por promoção. */
export async function influencedByPromotion(ids: string[], range?: { from: Date; to: Date }) {
  if (!ids.length) return new Map<string, { orders: number; units: number; revenueCents: number; discountCents: number }>();
  const rows = await db.$queryRaw<{ promotion_id: string; orders: bigint; units: bigint; revenue: bigint; discount: bigint }[]>`
    SELECT oi.promotion_id::text, COUNT(DISTINCT oi.order_id) AS orders, SUM(oi.quantity) AS units, SUM(oi.total_cents) AS revenue,
           SUM(GREATEST(0, COALESCE(oi.regular_unit_price_cents, oi.unit_price_cents) - oi.unit_price_cents) * oi.quantity) AS discount
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE oi.promotion_id = ANY(${ids}::uuid[]) AND ${PAID}
      ${range ? Prisma.sql`AND o.placed_at >= ${range.from} AND o.placed_at <= ${range.to}` : Prisma.empty}
    GROUP BY oi.promotion_id`;
  return new Map(rows.map((r) => [r.promotion_id, { orders: Number(r.orders), units: Number(r.units), revenueCents: Number(r.revenue), discountCents: Number(r.discount) }]));
}

export type PromotionListItem = Awaited<ReturnType<typeof listPromotionsCentral>>[number];

export async function listPromotionsCentral(user: SessionUser, now = new Date()) {
  requirePermission(user, "products.read");
  const promos = await db.promotion.findMany({ orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }], take: 500,
    include: { category: { select: { name: true } }, items: { select: { product: { select: { id: true, name: true, sku: true } } } }, createdBy: { select: { name: true } } } });
  const perf = await influencedByPromotion(promos.map((p) => p.id));
  return promos.map((p) => ({ id: p.id, name: p.name, description: p.description, type: p.type, value: p.value, startsAt: p.startsAt, endsAt: p.endsAt, version: p.version,
    status: statusOf(p, now), origin: p.origin, suggestionType: p.suggestionType, scope: p.scope, categoryName: p.category?.name ?? null,
    products: p.items.map((x) => x.product), createdBy: p.createdBy?.name ?? null, influenced: perf.get(p.id) ?? { orders: 0, units: 0, revenueCents: 0, discountCents: 0 } }));
}

/** Legado (hardening.test usa): lista simples. */
export async function listPromotions(user: SessionUser) {
  requirePermission(user, "products.read");
  return db.promotion.findMany({ orderBy: { startsAt: "desc" }, include: { category: { select: { name: true } }, items: { include: { product: { select: { sku: true, name: true } } } } } });
}

export async function getPromotion(user: SessionUser, id: string) {
  requirePermission(user, "products.read");
  if (!z.string().uuid().safeParse(id).success) throw new NotFoundError("Promoção");
  const p = await db.promotion.findUnique({ where: { id }, include: { category: { select: { id: true, name: true } }, items: { select: { productId: true, product: { select: { id: true, name: true, sku: true } } } }, createdBy: { select: { name: true } } } });
  if (!p) throw new NotFoundError("Promoção");
  const history = await db.auditLog.findMany({ where: { entityType: "promotion", entityId: id }, orderBy: { createdAt: "asc" }, take: 200, select: { action: true, actorId: true, createdAt: true, before: true, after: true } });
  const names = new Map((await db.user.findMany({ where: { id: { in: history.map((h) => h.actorId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return { ...p, history: history.map((h) => ({ ...h, actorName: h.actorId ? names.get(h.actorId) ?? "—" : "Sistema" })) };
}
