/**
 * PREÇOS — dado financeiro crítico. Regras: docs/02-arquitetura/03-MODELO-DADOS.md §4, 00-RECONCILIACAO R2/R11/R12.
 *  - Preço unitário é resolvido AQUI, no servidor, para (oferta, canal, quantidade, data). O cliente nunca envia preço.
 *  - Precedência estrita configurável (config/pricing.ts): promotion > tier > wholesale > promo_price > regular.
 *  - Promoção/promo nunca alteram regular_price_cents. Toda escrita gera price_history (trigger) com autor/motivo via set_config.
 *  - Centavos inteiros. Um preço por (canal, oferta) — índices parciais R2.
 *  - Preço de um canal NUNCA é copiado para outro.
 */
import { z } from "zod";
import { db, Prisma, type Db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { pricingConfig } from "@config/pricing";
import { percentOf } from "@/lib/money";
import { costAt, bundleCostAt } from "@/modules/costs/costs.service";
import { getMinMarginPercent, getTaxRatePercent } from "@/modules/settings/settings.service";
import type { ChannelCode } from "@/generated/prisma/enums";

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

export type PriceSource = "promotion" | "tier" | "wholesale" | "promo_price" | "regular";
export type ResolvedPrice = {
  offerId: string; productId: string; channelId: string; quantity: number; at: Date;
  unitPriceCents: number; source: PriceSource; regularPriceCents: number;
  /** Todas as regras avaliadas (aplicáveis ou não) — transparência para o painel. */
  candidates: { source: PriceSource; unitPriceCents: number; applicable: boolean; detail: string }[];
  lineTotalCents: number;
  /** 26A.4: promoção vencedora quando `source = promotion` (snapshot no item do pedido). Não muda a regra de cálculo. */
  promotionId: string | null;
};

export class PriceUnavailableError extends ValidationError {
  constructor(reason: string) { super(`Preço indisponível: ${reason}`, "price"); this.name = "PriceUnavailableError"; }
}

// ------------------------------------------------------------------ resolução (leitura)
export const resolveInputSchema = z.object({
  offerId: z.string().uuid(),
  channelCode: z.enum(["site", "mercado_livre"]).default("site"),
  quantity: z.number().int().positive(),
  at: z.date().optional(),
});

export async function resolveUnitPrice(raw: z.input<typeof resolveInputSchema>, tx: Tx | Db = db): Promise<ResolvedPrice> {
  const { offerId, channelCode, quantity, at = new Date() } = resolveInputSchema.parse(raw);
  const offer = await tx.productOffer.findUnique({ where: { id: offerId }, include: { product: { select: { id: true, status: true, deletedAt: true, categoryId: true } } } });
  if (!offer || offer.product.deletedAt) throw new PriceUnavailableError("oferta inexistente");
  if (!offer.isActive) throw new PriceUnavailableError("oferta inativa");
  if (quantity < offer.minQty) throw new PriceUnavailableError(`quantidade mínima ${offer.minQty}`);
  if ((quantity - offer.minQty) % offer.qtyStep !== 0) throw new PriceUnavailableError(`quantidade deve avançar de ${offer.qtyStep} em ${offer.qtyStep} a partir de ${offer.minQty}`);
  const channel = await tx.salesChannel.findUnique({ where: { code: channelCode as ChannelCode } });
  if (!channel) throw new PriceUnavailableError("canal inexistente");
  const cp = await tx.channelPrice.findFirst({ where: { channelId: channel.id, offerId, isActive: true }, include: { tiers: { orderBy: { minQty: "desc" } } } });
  if (!cp) throw new PriceUnavailableError("sem preço ativo neste canal");

  const regular = cp.regularPriceCents;
  const candidates: ResolvedPrice["candidates"] = [];

  // promotion — entidade com escopo e período; aplicada SOBRE O REGULAR, nunca acumulada
  const promos = await tx.promotion.findMany({
    where: { isActive: true, startsAt: { lte: at }, OR: [{ endsAt: null }, { endsAt: { gt: at } }],
      AND: [{ OR: [{ scope: "all" }, { scope: "category", categoryId: offer.product.categoryId ?? undefined }, { scope: "products", items: { some: { productId: offer.product.id } } }] }] },
    orderBy: { startsAt: "desc" },
  });
  const promoPrices = promos.map((p) => ({ p, price: p.type === "percent" ? regular - percentOf(regular, p.value) : Math.max(0, regular - p.value) }));
  const bestPromo = promoPrices.sort((a, b) => a.price - b.price)[0];
  candidates.push({ source: "promotion", unitPriceCents: bestPromo?.price ?? regular, applicable: !!bestPromo, detail: bestPromo ? `promoção "${bestPromo.p.name}"` : "nenhuma promoção vigente" });

  // tier — maior min_qty ≤ quantidade
  const tier = cp.tiers.find((t) => quantity >= t.minQty);
  candidates.push({ source: "tier", unitPriceCents: tier?.unitPriceCents ?? regular, applicable: !!tier, detail: tier ? `faixa a partir de ${tier.minQty}` : "nenhuma faixa atingida" });

  // wholesale
  const wholesale = cp.wholesalePriceCents != null && cp.wholesaleMinQty != null && quantity >= cp.wholesaleMinQty;
  candidates.push({ source: "wholesale", unitPriceCents: wholesale ? cp.wholesalePriceCents! : regular, applicable: wholesale, detail: cp.wholesaleMinQty ? `atacado a partir de ${cp.wholesaleMinQty}` : "sem preço de atacado" });

  // promo_price — preço promocional manual com janela
  const promoOk = cp.promoPriceCents != null && (!cp.promoStartsAt || cp.promoStartsAt <= at) && (!cp.promoEndsAt || cp.promoEndsAt > at);
  candidates.push({ source: "promo_price", unitPriceCents: promoOk ? cp.promoPriceCents! : regular, applicable: promoOk, detail: cp.promoPriceCents != null ? (promoOk ? "preço promocional vigente" : "preço promocional fora do período") : "sem preço promocional" });

  candidates.push({ source: "regular", unitPriceCents: regular, applicable: true, detail: "preço regular" });

  const applicable = candidates.filter((c) => c.applicable);
  const chosen = pricingConfig.strategy === "lowest_price"
    ? applicable.reduce((a, b) => (b.unitPriceCents < a.unitPriceCents ? b : a))
    : pricingConfig.unitPrecedence.map((s) => applicable.find((c) => c.source === s)).find(Boolean)!;

  return { offerId, productId: offer.product.id, channelId: channel.id, quantity, at, unitPriceCents: chosen.unitPriceCents, source: chosen.source, regularPriceCents: regular, candidates, lineTotalCents: chosen.unitPriceCents * quantity,
    promotionId: chosen.source === "promotion" && bestPromo ? bestPromo.p.id : null };
}

/** Preço "a partir de" para a vitrine (menor quantidade válida). Retorna null se a oferta não tem preço no canal. */
export async function publicOfferPrice(offerId: string, channelCode: "site" = "site", at = new Date()) {
  try {
    const offer = await db.productOffer.findUnique({ where: { id: offerId }, select: { minQty: true } });
    if (!offer) return null;
    const r = await resolveUnitPrice({ offerId, channelCode, quantity: offer.minQty, at });
    return { unitPriceCents: r.unitPriceCents, regularPriceCents: r.regularPriceCents, source: r.source, onSale: r.unitPriceCents < r.regularPriceCents };
  } catch (e) { if (e instanceof PriceUnavailableError) return null; throw e; }
}

// ------------------------------------------------------------------ escrita (painel)
export const channelPriceInputSchema = z.object({
  channelCode: z.enum(["site", "mercado_livre"]),
  offerId: z.string().uuid(),
  regularPriceCents: z.coerce.number().int().min(0),
  promoPriceCents: z.coerce.number().int().min(0).optional().nullable(),
  promoStartsAt: z.coerce.date().optional().nullable(),
  promoEndsAt: z.coerce.date().optional().nullable(),
  wholesalePriceCents: z.coerce.number().int().min(0).optional().nullable(),
  wholesaleMinQty: z.coerce.number().int().min(2).optional().nullable(),
  isActive: z.coerce.boolean().default(true),
  reason: z.enum(["manual", "bulk", "import", "promotion", "sync"]).default("manual"),
});

export function validatePriceRules(i: Pick<z.infer<typeof channelPriceInputSchema>, "regularPriceCents" | "promoPriceCents" | "promoStartsAt" | "promoEndsAt" | "wholesalePriceCents" | "wholesaleMinQty">, offer: { minQty: number; qtyStep: number }) {
  if (i.promoPriceCents != null && i.promoPriceCents >= i.regularPriceCents) throw new ValidationError("Preço promocional deve ser menor que o regular", "promoPriceCents");
  if (i.promoStartsAt && i.promoEndsAt && i.promoEndsAt <= i.promoStartsAt) throw new ValidationError("Fim da promoção deve ser depois do início", "promoEndsAt");
  if ((i.promoStartsAt || i.promoEndsAt) && i.promoPriceCents == null) throw new ValidationError("Período informado sem preço promocional", "promoPriceCents");
  if ((i.wholesalePriceCents == null) !== (i.wholesaleMinQty == null)) throw new ValidationError("Atacado exige preço e quantidade mínima", "wholesaleMinQty");
  if (i.wholesalePriceCents != null && i.wholesalePriceCents >= i.regularPriceCents) throw new ValidationError("Preço de atacado deve ser menor que o regular", "wholesalePriceCents");
  if (i.wholesaleMinQty != null && (i.wholesaleMinQty < offer.minQty || (i.wholesaleMinQty - offer.minQty) % offer.qtyStep !== 0)) throw new ValidationError(`Quantidade de atacado deve ser alcançável (mín. ${offer.minQty}, passo ${offer.qtyStep})`, "wholesaleMinQty");
}

/** Cria ou atualiza o preço de UMA oferta em UM canal. Nunca lê o preço de outro canal. */
export async function setChannelPrice(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
  const input = channelPriceInputSchema.parse(raw);
  const offer = await db.productOffer.findUnique({ where: { id: input.offerId } });
  if (!offer) throw new NotFoundError("Oferta");
  validatePriceRules(input, offer);
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: input.channelCode } });
  const data = { regularPriceCents: input.regularPriceCents, promoPriceCents: input.promoPriceCents ?? null, promoStartsAt: input.promoStartsAt ?? null, promoEndsAt: input.promoEndsAt ?? null,
    wholesalePriceCents: input.wholesalePriceCents ?? null, wholesaleMinQty: input.wholesaleMinQty ?? null, isActive: input.isActive, needsReview: false };
  return db.$transaction((tx) => writeChannelPriceTx(tx, user, { channel: { id: channel.id, code: input.channelCode }, offer, data, reason: input.reason }));
}

export type ChannelPriceData = { regularPriceCents: number; promoPriceCents: number | null; promoStartsAt: Date | null; promoEndsAt: Date | null;
  wholesalePriceCents: number | null; wholesaleMinQty: number | null; isActive: boolean; needsReview: boolean };

/**
 * Miolo de `setChannelPrice` dentro da transação de quem chama (o painel e a planilha de produtos — uma regra só): autor e motivo
 * para o trigger de `price_history`, cria ou atualiza o preço de UMA oferta em UM canal, com auditoria. Quem chama já validou
 * (`validatePriceRules`) e conferiu a permissão.
 */
export async function writeChannelPriceTx(tx: Tx, user: SessionUser, args: { channel: { id: string; code: string }; offer: { id: string; productId: string };
  data: ChannelPriceData; reason: z.infer<typeof channelPriceInputSchema>["reason"]; importId?: string }) {
  const { channel, offer, data } = args;
  // autor/motivo para o trigger de price_history (local à transação)
  await tx.$executeRaw`SELECT set_config('app.actor_id', ${user.id}, true), set_config('app.price_reason', ${args.reason}, true)`;
  const before = await tx.channelPrice.findFirst({ where: { channelId: channel.id, offerId: offer.id } });
  const cp = before
    ? await tx.channelPrice.update({ where: { id: before.id }, data })
    : await tx.channelPrice.create({ data: { ...data, channelId: channel.id, productId: offer.productId, offerId: offer.id } });
  await audit({ actorType: "user", actorId: user.id, action: before ? "price.updated" : "price.created", entityType: "channel_price", entityId: cp.id,
    before: before ? { regularPriceCents: before.regularPriceCents, promoPriceCents: before.promoPriceCents, wholesalePriceCents: before.wholesalePriceCents, isActive: before.isActive } : null,
    after: { ...data, channel: channel.code, offerId: offer.id, ...(args.importId ? { importId: args.importId } : {}) } }, tx);
  return cp;
}

export const tierInputSchema = z.object({ minQty: z.coerce.number().int().min(2), unitPriceCents: z.coerce.number().int().min(0) });

/** Substitui as faixas de quantidade de um preço. Validação: crescentes em qtd, decrescentes em preço, abaixo do regular, alcançáveis pelo passo. */
export async function setPriceTiers(user: SessionUser, channelPriceId: string, rawTiers: unknown[]) {
  requirePermission(user, "products.write");
  const tiers = rawTiers.map((t) => tierInputSchema.parse(t)).sort((a, b) => a.minQty - b.minQty);
  const cp = await db.channelPrice.findUnique({ where: { id: channelPriceId }, include: { offer: true, tiers: true } });
  if (!cp || !cp.offer) throw new NotFoundError("Preço");
  let lastQty = cp.offer.minQty; let lastPrice = cp.regularPriceCents;
  for (const t of tiers) {
    if (t.minQty <= lastQty && t !== tiers[0]) throw new ValidationError("Faixas devem ter quantidades crescentes e distintas", "minQty");
    if (t.minQty <= cp.offer.minQty) throw new ValidationError(`Faixa deve começar acima da quantidade mínima da oferta (${cp.offer.minQty})`, "minQty");
    if ((t.minQty - cp.offer.minQty) % cp.offer.qtyStep !== 0) throw new ValidationError(`Faixa ${t.minQty} não é alcançável com passo ${cp.offer.qtyStep}`, "minQty");
    if (t.unitPriceCents >= lastPrice) throw new ValidationError("Cada faixa deve ser mais barata que a anterior e que o regular", "unitPriceCents");
    lastQty = t.minQty; lastPrice = t.unitPriceCents;
  }
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.actor_id', ${user.id}, true), set_config('app.price_reason', 'manual', true)`;
    await tx.priceTier.deleteMany({ where: { channelPriceId } });
    if (tiers.length) await tx.priceTier.createMany({ data: tiers.map((t) => ({ channelPriceId, ...t })) });
    for (const t of tiers) await tx.priceHistory.create({ data: { productId: cp.productId, offerId: cp.offerId, channelId: cp.channelId, field: "tier", oldCents: cp.tiers.find((x) => x.minQty === t.minQty)?.unitPriceCents ?? null, newCents: t.unitPriceCents, changedById: user.id, reason: "manual" } });
    await audit({ actorType: "user", actorId: user.id, action: "price.tiers.set", entityType: "channel_price", entityId: channelPriceId, before: cp.tiers.map((t) => ({ minQty: t.minQty, unitPriceCents: t.unitPriceCents })), after: tiers }, tx);
  });
}

export async function listChannelPrices(user: SessionUser, channelCode: "site" | "mercado_livre" = "site") {
  requirePermission(user, "products.read");
  const channel = await db.salesChannel.findUniqueOrThrow({ where: { code: channelCode } });
  return db.channelPrice.findMany({ where: { channelId: channel.id }, include: { tiers: { orderBy: { minQty: "asc" } }, offer: true, product: { select: { sku: true, name: true, kind: true } } } });
}

// ------------------------------------------------------------------ margem estimada (administrativo)
export type MarginEstimate = {
  unitPriceCents: number; packQty: number; unitCostCents: number | null; costPerPackCents: number | null;
  taxCents: number; feeCents: number; profitCents: number | null; marginRatio: number | null; belowMinimum: boolean; alerts: string[];
};

/**
 * Margem estimada de UMA unidade da oferta no canal, na data: receita − custo(pack) − taxa estimada do canal − imposto configurado.
 * Custo ausente → profit/margin NULL + alerta. Frete não entra (é por pedido).
 */
export async function estimateMargin(user: SessionUser, opts: { offerId: string; channelCode?: "site" | "mercado_livre"; quantity?: number; at?: Date }): Promise<MarginEstimate> {
  requirePermission(user, "costs.read");
  const at = opts.at ?? new Date(); const quantity = opts.quantity ?? 1;
  const r = await resolveUnitPrice({ offerId: opts.offerId, channelCode: opts.channelCode ?? "site", quantity, at });
  const offer = await db.productOffer.findUniqueOrThrow({ where: { id: opts.offerId }, include: { product: { select: { kind: true } } } });
  const unitCost = offer.product.kind === "bundle" ? await bundleCostAt(offer.productId, at) : await costAt(offer.productId, at);
  const costPerPack = unitCost === null ? null : unitCost * offer.packQty;
  const taxRate = await getTaxRatePercent();
  const taxCents = percentOf(r.unitPriceCents, taxRate);
  const fee = await db.channelFeeRule.findFirst({ where: { channelId: r.channelId, validFrom: { lte: at } }, orderBy: { validFrom: "desc" } });
  const feeCents = fee ? percentOf(r.unitPriceCents, Number(fee.feePercent)) + fee.feeFixedCents : 0;
  const alerts: string[] = [];
  if (costPerPack === null) alerts.push("Produto sem custo cadastrado — margem desconhecida");
  const profitCents = costPerPack === null ? null : r.unitPriceCents - costPerPack - taxCents - feeCents;
  const marginRatio = profitCents === null || r.unitPriceCents <= 0 ? null : profitCents / r.unitPriceCents;
  const minMargin = await getMinMarginPercent();
  const belowMinimum = marginRatio !== null && marginRatio * 100 < minMargin;
  if (belowMinimum) alerts.push(`Margem ${(marginRatio! * 100).toFixed(1)}% abaixo do mínimo configurado (${minMargin}%)`);
  if (profitCents !== null && profitCents < 0) alerts.push("Prejuízo: preço abaixo do custo + encargos");
  return { unitPriceCents: r.unitPriceCents, packQty: offer.packQty, unitCostCents: unitCost, costPerPackCents: costPerPack, taxCents, feeCents, profitCents, marginRatio, belowMinimum, alerts };
}

export { Prisma };
