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
import { quantityLimits } from "@config/quantity-limits";
import { ZERO_PRICE_MSG } from "./line-limits";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { pricingConfig } from "@config/pricing";
import { percentOf } from "@/lib/money";
import { costAt, bundleCostAt, saleUnitCostAtMany } from "@/modules/costs/costs.service";
import { getMinMarginPercent, getTaxRatePercent } from "@/modules/settings/settings.service";
import type { ChannelCode } from "@/generated/prisma/enums";
import { assertProductsAlive } from "@/modules/products/live-product";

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

/**
 * RG-3: preço final de R$ 0,00 NUNCA é vendido. Quando a regra de preço escolhe 0 (promoção "R$ X off" maior que o preço, 100% off), a opção
 * fica "sob consulta" — a MESMA resposta da vitrine, da página, do carrinho e do checkout (a regra está em `pickUnitPrice`).
 */
export class ZeroPriceError extends PriceUnavailableError {
  constructor(public readonly promotionName: string | null) {
    super(promotionName ? `preço final zerado (R$ 0,00) pela promoção "${promotionName}" — a opção fica sob consulta até ajustar o preço ou a promoção` : "preço final zerado (R$ 0,00) — a opção fica sob consulta até ajustar o preço");
    this.name = "ZeroPriceError";
  }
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

  // promotion — entidade com escopo e período; aplicada SOBRE O REGULAR, nunca acumulada
  const promos = (await activePromotions(tx, [offer.product.id], at)).filter((p) => promotionApplies(p, offer.product));
  const { unitPriceCents, source, candidates, promotionId } = pickUnitPrice(cp, promos, quantity, at);
  return { offerId, productId: offer.product.id, channelId: channel.id, quantity, at, unitPriceCents, source, regularPriceCents: cp.regularPriceCents, candidates,
    lineTotalCents: unitPriceCents * quantity, promotionId };
}

/**
 * Promoções vigentes em `at` (qualquer escopo), início mais recente primeiro; os itens vêm só dos produtos pedidos. Empate no início →
 * menor id (B-3 da revisão do #170): o VALOR cobrado não depende disso (vence o menor preço); só fica definido qual promoção vai
 * para o item do pedido quando duas dão o mesmo preço.
 */
function activePromotions(tx: Tx | Db, productIds: string[], at: Date) {
  return tx.promotion.findMany({ where: { isActive: true, startsAt: { lte: at }, OR: [{ endsAt: null }, { endsAt: { gt: at } }] },
    include: { items: { where: { productId: { in: productIds } }, select: { productId: true } } }, orderBy: [{ startsAt: "desc" }, { id: "asc" }] });
}

/**
 * R-157 (docs/05-seguranca/R-157_PROMOCAO_SEM_CATEGORIA.md): a promoção vale para o produto? "Para todos": sim. "De categoria": só se o
 * produto TEM categoria e é a mesma (antes, produto sem categoria recebia TODAS — `categoryId: undefined` não filtrava no Prisma).
 * "Por produto": se ele está na lista. Regra única do carrinho/checkout, da página e da vitrine em lote — a mesma da prévia de impacto
 * da tela de promoções.
 */
export function promotionApplies(p: { scope: string; categoryId: string | null; items: { productId: string }[] }, product: { id: string; categoryId: string | null }) {
  if (p.scope === "all") return true;
  if (p.scope === "category") return product.categoryId != null && p.categoryId === product.categoryId;
  if (p.scope === "products") return p.items.some((i) => i.productId === product.id);
  return false;
}

type PriceRow = { regularPriceCents: number; promoPriceCents: number | null; promoStartsAt: Date | null; promoEndsAt: Date | null;
  wholesalePriceCents: number | null; wholesaleMinQty: number | null; tiers: { minQty: number; unitPriceCents: number }[] };
type PromoRow = { id: string; name: string; type: "percent" | "fixed"; value: number };

/**
 * A ESCOLHA do preço unitário (precedência de config/pricing.ts) sobre os dados já lidos: preço do canal (faixas em ordem decrescente
 * de quantidade mínima) e promoções vigentes que valem para o produto, na ordem da consulta (início mais recente primeiro). Uma regra
 * só para o carrinho/checkout (`resolveUnitPrice`) e para a vitrine em lote (`publicOfferPriceMany`) — Arquiteto 13-c.
 */
export function pickUnitPrice(cp: PriceRow, promos: PromoRow[], quantity: number, at: Date) {
  const regular = cp.regularPriceCents;
  const candidates: ResolvedPrice["candidates"] = [];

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
  // piso: preço final > 0 (RG-3) — uma regra só, para carrinho/checkout/página/vitrine
  if (chosen.unitPriceCents <= 0) throw new ZeroPriceError(chosen.source === "promotion" && bestPromo ? bestPromo.p.name : null);

  return { unitPriceCents: chosen.unitPriceCents, source: chosen.source, candidates, promotionId: chosen.source === "promotion" && bestPromo ? bestPromo.p.id : null };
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

export type PublicOfferPrice = NonNullable<Awaited<ReturnType<typeof publicOfferPrice>>>;

/**
 * `publicOfferPrice` de VÁRIAS ofertas (cartões da vitrine, do catálogo e da busca) com um número FIXO de consultas (~7: ofertas+produtos, canal, preços+faixas, promoções+itens —
 * o Prisma busca cada relação à parte), em vez de ~5 por oferta
 * (pedido do dono "vitrine mais rápida", 30/10; B-1 da revisão do #166). Mesmas condições e a MESMA regra (`pickUnitPrice`): cada
 * oferta recebe as promoções que a consulta de `resolveUnitPrice` lhe daria, na mesma ordem. Sem preço (oferta inexistente ou
 * inativa, produto excluído, sem preço ativo no canal) → null. O teste `tests/db/arq13c-price-many.test.ts` compara item a item.
 * Só para MOSTRAR: carrinho, checkout e orçamento continuam em `resolveUnitPrice`, uma oferta por vez.
 */
export async function publicOfferPriceMany(offerIds: string[], channelCode: "site" = "site", at = new Date()): Promise<Map<string, PublicOfferPrice | null>> {
  const ids = [...new Set(offerIds)];
  const priceOf = await offerPricer(ids, channelCode, at);
  return new Map(ids.map((id) => [id, priceOf(id)]));
}

/**
 * Carrega de uma vez o que o preço das ofertas pedidas precisa e devolve a conta (`pickUnitPrice`) para QUALQUER quantidade delas — sem
 * quantidade, a menor compra válida. Não confere mínimo nem passo: quem chama confere (`checkAddableMany`, do carrinho por link).
 */
export async function offerPricer(offerIds: string[], channelCode: "site" = "site", at = new Date()): Promise<(offerId: string, quantity?: number) => PublicOfferPrice | null> {
  const ids = [...new Set(offerIds)];
  const none = () => null;
  if (ids.length === 0) return none;
  const [offers, channel] = await Promise.all([
    db.productOffer.findMany({ where: { id: { in: ids } }, select: { id: true, isActive: true, minQty: true, product: { select: { id: true, deletedAt: true, categoryId: true } } } }),
    db.salesChannel.findUnique({ where: { code: channelCode as ChannelCode } }),
  ]);
  const priced = offers.filter((o) => !o.product.deletedAt && o.isActive);
  if (!channel || priced.length === 0) return none;
  const productIds = [...new Set(priced.map((o) => o.product.id))];
  const [cps, promos] = await Promise.all([
    db.channelPrice.findMany({ where: { channelId: channel.id, offerId: { in: priced.map((o) => o.id) }, isActive: true }, include: { tiers: { orderBy: { minQty: "desc" } } } }),
    activePromotions(db, productIds, at),                                    // a mesma consulta de `resolveUnitPrice`
  ]);
  const cpOf = new Map(cps.map((cp) => [cp.offerId, cp]));
  const offerOf = new Map(priced.map((o) => [o.id, o]));
  return (offerId, quantity) => {
    const o = offerOf.get(offerId), cp = o && cpOf.get(o.id); if (!o || !cp) return null;
    const valid = promos.filter((p) => promotionApplies(p, o.product));       // a mesma regra de `resolveUnitPrice` (R-157)
    let r: ReturnType<typeof pickUnitPrice>;
    try { r = pickUnitPrice(cp, valid, quantity ?? o.minQty, at); }         // sem quantidade: a menor compra válida, como em `publicOfferPrice`
    catch (e) { if (e instanceof ZeroPriceError) return null; throw e; }    // preço zerado = sem preço (a mesma resposta de `publicOfferPrice`)
    return { unitPriceCents: r.unitPriceCents, regularPriceCents: cp.regularPriceCents, source: r.source, onSale: r.unitPriceCents < cp.regularPriceCents };
  };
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

const TOO_BIG_PRICE_MSG = "O preço máximo é R$ 1.000.000,00 (confira se não digitou a mais).";
export function validatePriceRules(i: Pick<z.infer<typeof channelPriceInputSchema>, "regularPriceCents" | "promoPriceCents" | "promoStartsAt" | "promoEndsAt" | "wholesalePriceCents" | "wholesaleMinQty">, offer: { minQty: number; qtyStep: number }) {
  // RG-3: nenhum preço gravado é R$ 0,00 (a planilha já recusava; o painel não)
  const max = quantityLimits.maxUnitPriceCents;                        // B-7: preço de milhões estourava o inteiro do banco com erro cru
  if (i.regularPriceCents > max) throw new ValidationError(TOO_BIG_PRICE_MSG, "regularPriceCents");
  if (i.promoPriceCents != null && i.promoPriceCents > max) throw new ValidationError(TOO_BIG_PRICE_MSG, "promoPriceCents");
  if (i.wholesalePriceCents != null && i.wholesalePriceCents > max) throw new ValidationError(TOO_BIG_PRICE_MSG, "wholesalePriceCents");
  if (i.regularPriceCents <= 0) throw new ValidationError(ZERO_PRICE_MSG, "regularPriceCents");
  if (i.promoPriceCents != null && i.promoPriceCents <= 0) throw new ValidationError(ZERO_PRICE_MSG, "promoPriceCents");
  if (i.wholesalePriceCents != null && i.wholesalePriceCents <= 0) throw new ValidationError(ZERO_PRICE_MSG, "wholesalePriceCents");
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
  await assertProductsAlive(tx, [offer.productId]);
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

/**
 * RG-3, aviso ao SALVAR um preço: com a promoção vigente, o preço final desta opção fica R$ 0,00? Devolve o texto para o painel (ou null).
 * Não bloqueia (o piso já tira a opção da venda); o aviso evita que ela suma "em silêncio". Só leitura.
 */
export async function zeroPriceWarning(offerId: string, channelCode: "site" = "site"): Promise<string | null> {
  const offer = await db.productOffer.findUnique({ where: { id: offerId }, select: { minQty: true } });
  if (!offer) return null;
  try { await resolveUnitPrice({ offerId, channelCode, quantity: offer.minQty }); }
  catch (e) {
    if (e instanceof ZeroPriceError) return `${e.promotionName ? `Com a promoção "${e.promotionName}" vigente` : "Com os descontos vigentes"} este preço fica R$ 0,00 e a opção sai da venda (sob consulta). Ajuste o preço ou a promoção.`;
    if (e instanceof PriceUnavailableError) return null;
    throw e;
  }
  // B-1 (revisão do #184): promoção AGENDADA que ainda vai começar e zera o preço — a opção sairia da venda nesse dia sem ninguém saber
  const upcoming = await db.promotion.findMany({ where: { isActive: true, startsAt: { gt: new Date() }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }, orderBy: { startsAt: "asc" }, take: 5, select: { name: true, startsAt: true } });
  for (const p of upcoming) {
    try { await resolveUnitPrice({ offerId, channelCode, quantity: offer.minQty, at: new Date(p.startsAt.getTime() + 1_000) }); }
    catch (e) {
      if (e instanceof ZeroPriceError) {
        const day = p.startsAt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
        return `Com a promoção "${p.name}" (a partir de ${day}) este preço fica R$ 0,00 e a opção sai da venda (sob consulta) nessa data. Ajuste o preço ou a promoção.`;
      }
      if (!(e instanceof PriceUnavailableError)) throw e;
    }
  }
  return null;
}

export type ZeroedOffer = { offerId: string; sku: string; productName: string; offerLabel: string; reason: "promotion" | "stored_zero"; promotionName: string | null };

/**
 * M-3 (revisão do #184): inventário do que o piso tirou da venda — opção ativa de produto na loja cujo preço final é R$ 0,00, seja por
 * promoção ("R$ X off" maior que o preço: `promotion`) ou por preço já gravado em zero (regular, promocional, atacado ou faixa: `stored_zero`,
 * dado antigo que o painel não grava mais). Mesma regra de preço (`pickUnitPrice`), em lote (poucas consultas). Só leitura. Alimenta a
 * prontidão ("Preços zerados") e a tela de preços, para o dono saber o que sumiu da venda e por quê.
 */
export async function listZeroedOffers(channelCode: "site" = "site", at = new Date()): Promise<ZeroedOffer[]> {
  const channel = await db.salesChannel.findUnique({ where: { code: channelCode } });
  if (!channel) return [];
  const cps = await db.channelPrice.findMany({ where: { channelId: channel.id, isActive: true, offer: { isActive: true, product: { status: "active", deletedAt: null } } },
    include: { tiers: { orderBy: { minQty: "desc" } }, offer: { select: { id: true, label: true, minQty: true, product: { select: { id: true, sku: true, name: true, categoryId: true } } } } } });
  if (cps.length === 0) return [];
  const promos = await activePromotions(db, [...new Set(cps.map((c) => c.offer!.product.id))], at);
  const out: ZeroedOffer[] = [];
  for (const cp of cps) {
    const o = cp.offer!; const base = { offerId: o.id, sku: o.product.sku, productName: o.product.name, offerLabel: o.label };
    const storedZero = cp.regularPriceCents <= 0 || (cp.promoPriceCents != null && cp.promoPriceCents <= 0) || (cp.wholesalePriceCents != null && cp.wholesalePriceCents <= 0) || cp.tiers.some((t) => t.unitPriceCents <= 0);
    if (storedZero) { out.push({ ...base, reason: "stored_zero", promotionName: null }); continue; }
    try { pickUnitPrice(cp, promos.filter((p) => promotionApplies(p, o.product)), o.minQty, at); }
    catch (e) { if (e instanceof ZeroPriceError) out.push({ ...base, reason: "promotion", promotionName: e.promotionName }); else throw e; }
  }
  return out.sort((a, b) => a.sku.localeCompare(b.sku));
}

/** Substitui as faixas de quantidade de um preço. Validação: crescentes em qtd, decrescentes em preço, abaixo do regular, alcançáveis pelo passo. */
export async function setPriceTiers(user: SessionUser, channelPriceId: string, rawTiers: unknown[]) {
  requirePermission(user, "products.write");
  const tiers = rawTiers.map((t) => tierInputSchema.parse(t)).sort((a, b) => a.minQty - b.minQty);
  const cp = await db.channelPrice.findUnique({ where: { id: channelPriceId }, include: { offer: true, tiers: true } });
  if (!cp || !cp.offer) throw new NotFoundError("Preço");
  let lastQty = cp.offer.minQty; let lastPrice = cp.regularPriceCents;
  for (const t of tiers) {
    if (t.unitPriceCents <= 0) throw new ValidationError(ZERO_PRICE_MSG, "unitPriceCents");     // RG-3: faixa a R$ 0,00 não existe
    if (t.minQty <= lastQty && t !== tiers[0]) throw new ValidationError("Faixas devem ter quantidades crescentes e distintas", "minQty");
    if (t.minQty <= cp.offer.minQty) throw new ValidationError(`Faixa deve começar acima da quantidade mínima da oferta (${cp.offer.minQty})`, "minQty");
    if ((t.minQty - cp.offer.minQty) % cp.offer.qtyStep !== 0) throw new ValidationError(`Faixa ${t.minQty} não é alcançável com passo ${cp.offer.qtyStep}`, "minQty");
    if (t.unitPriceCents >= lastPrice) throw new ValidationError("Cada faixa deve ser mais barata que a anterior e que o regular", "unitPriceCents");
    lastQty = t.minQty; lastPrice = t.unitPriceCents;
  }
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.actor_id', ${user.id}, true), set_config('app.price_reason', 'manual', true)`;
    await assertProductsAlive(tx, [cp.productId]);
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
 * A CONTA da margem estimada (uma só, para `estimateMargin` e `estimateMarginMany`): receita − custo do pacote − imposto configurado − taxa do canal.
 * Custo ausente → lucro/margem NULL + alerta (nunca zero). Frete não entra (é por pedido).
 */
function marginFrom(i: { unitPriceCents: number; packQty: number; unitCost: number | null; taxRate: number; fee: { feePercent: unknown; feeFixedCents: number } | null; minMargin: number }): MarginEstimate {
  const costPerPack = i.unitCost === null ? null : i.unitCost * i.packQty;
  const taxCents = percentOf(i.unitPriceCents, i.taxRate);
  const feeCents = i.fee ? percentOf(i.unitPriceCents, Number(i.fee.feePercent)) + i.fee.feeFixedCents : 0;
  const alerts: string[] = [];
  if (costPerPack === null) alerts.push("Produto sem custo cadastrado — margem desconhecida");
  const profitCents = costPerPack === null ? null : i.unitPriceCents - costPerPack - taxCents - feeCents;
  const marginRatio = profitCents === null || i.unitPriceCents <= 0 ? null : profitCents / i.unitPriceCents;
  const belowMinimum = marginRatio !== null && marginRatio * 100 < i.minMargin;
  if (belowMinimum) alerts.push(`Margem ${(marginRatio! * 100).toFixed(1)}% abaixo do mínimo configurado (${i.minMargin}%)`);
  if (profitCents !== null && profitCents < 0) alerts.push("Prejuízo: preço abaixo do custo + encargos");
  return { unitPriceCents: i.unitPriceCents, packQty: i.packQty, unitCostCents: i.unitCost, costPerPackCents: costPerPack, taxCents, feeCents, profitCents, marginRatio, belowMinimum, alerts };
}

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
  const taxRate = await getTaxRatePercent();
  const fee = await db.channelFeeRule.findFirst({ where: { channelId: r.channelId, validFrom: { lte: at } }, orderBy: { validFrom: "desc" } });
  const minMargin = await getMinMarginPercent();
  return marginFrom({ unitPriceCents: r.unitPriceCents, packQty: offer.packQty, unitCost, taxRate, fee, minMargin });
}

/**
 * `estimateMargin` de VÁRIAS ofertas do SITE, cada uma na SUA quantidade mínima (a tela Custos), com um número FIXO de consultas (Arq. 29; antes
 * ~11 por oferta): preço pela vitrine em lote (`publicOfferPriceMany`, a mesma regra do carrinho), custo em lote (`saleUnitCostAtMany`) e imposto,
 * taxa do canal e margem mínima lidos UMA vez. A conta é a mesma (`marginFrom`). Sem preço no site (a oferta que `estimateMargin` recusaria com
 * `PriceUnavailableError`) → null. O teste `tests/db/arq29-custos-lote.test.ts` compara oferta a oferta.
 */
export async function estimateMarginMany(user: SessionUser, offerIds: string[], at: Date = new Date()): Promise<Map<string, MarginEstimate | null>> {
  requirePermission(user, "costs.read");
  const ids = [...new Set(offerIds)];
  const out = new Map<string, MarginEstimate | null>(ids.map((id) => [id, null]));
  if (ids.length === 0) return out;
  const [priceOf, offers, channel, taxRate, minMargin] = await Promise.all([
    publicOfferPriceMany(ids, "site", at),
    db.productOffer.findMany({ where: { id: { in: ids } }, select: { id: true, packQty: true, product: { select: { id: true, kind: true } } } }),
    db.salesChannel.findUnique({ where: { code: "site" } }),
    getTaxRatePercent(), getMinMarginPercent(),
  ]);
  const priced = offers.filter((o) => priceOf.get(o.id));
  if (!channel || priced.length === 0) return out;
  const [costOf, fee] = await Promise.all([
    saleUnitCostAtMany(priced.map((o) => o.product), at),
    db.channelFeeRule.findFirst({ where: { channelId: channel.id, validFrom: { lte: at } }, orderBy: { validFrom: "desc" } }),
  ]);
  for (const o of priced) out.set(o.id, marginFrom({ unitPriceCents: priceOf.get(o.id)!.unitPriceCents, packQty: o.packQty, unitCost: costOf.get(o.product.id) ?? null, taxRate, fee, minMargin }));
  return out;
}

export { Prisma };
