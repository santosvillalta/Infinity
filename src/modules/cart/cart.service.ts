/**
 * CARRINHO — guarda INTENÇÃO de compra (oferta + quantidade), nunca preço.
 * Regras (briefing Etapa 11):
 *  - o navegador só envia oferta, quantidade e o token da sessão; preço, desconto, subtotal e
 *    disponibilidade são SEMPRE recalculados aqui (`getCart`), a cada leitura;
 *  - nenhuma reserva física de estoque: o carrinho só consulta disponibilidade. Reserva é do checkout (Etapa 12);
 *  - item que deixa de ser comprável NUNCA é removido em silêncio: ganha `problems[]` com motivo e sugestão;
 *  - cupom é desconto de PEDIDO (R11), validado no servidor a cada leitura;
 *  - Arq 51: o desconto do PARCEIRO (link) é o cupom do parceiro, pelo MESMO motor (`resolveOrderDiscount`): entre ele e o cupom digitado
 *    vale o MAIOR (dono, 20/12). O parceiro vem do cookie, conferido por quem chama (`currentPartner`), nunca do formulário.
 */
import { stockAdjustment } from "./stock-adjustment";
import { z } from "zod";
import { db, Prisma, type Db } from "@/lib/db";
import { DomainError, NotFoundError, ValidationError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/rate-limit";
import { checkoutConfig } from "@config/checkout";
import { resolveUnitPrice, offerPricer, PriceUnavailableError } from "@/modules/pricing/pricing.service";
import { resolveOrderDiscount, validateCoupon, type OutweighedCoupon, type ShippingFact } from "@/modules/coupons/coupons.service";
import type { PartnerContext } from "@/modules/partners/partners.service";
import type { PartnerLook } from "@/modules/partners/partner-look";
import { belowOrderMinimum } from "./order-minimum";
import type { PartnerPositions } from "@/modules/partners/partner-display";
import { getSellableStock, getSellCeilingMany } from "@/modules/inventory/inventory.service";
import { maxOrderableQuantity, publicStockView, showStockNumber, SHORTAGE_NO_NUMBER } from "@/modules/catalog/offer-availability";
import { getStockDisplayThreshold } from "@/modules/store-settings/store-settings.service";
import { getSetting } from "@/modules/settings/settings.service";
import { baseUnitLabels } from "@config/labels";
import { quantityLimits } from "@config/quantity-limits";
import { lineLimitProblem } from "@/modules/pricing/line-limits";
import { deletedProductIds } from "@/modules/products/live-product";

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

export const CART_COOKIE = "infinity_cart";
const CART_TTL_DAYS = 30;

export type CartProblem = { code: "product_inactive" | "offer_inactive" | "no_price" | "out_of_stock" | "insufficient_stock" | "below_min" | "step_mismatch" | "over_limit"; message: string; suggestedQuantity?: number };
export type CartLine = {
  offerId: string; productSlug: string; productName: string; offerLabel: string; imageUrl: string | null;
  quantity: number; unitPriceCents: number | null; regularUnitPriceCents: number | null; onSale: boolean; lineTotalCents: number;
  minQty: number; qtyStep: number; availabilityLabel: "Disponível" | "Poucas unidades" | "Indisponível" | "Sob encomenda" | "Sob consulta";
  purchasable: boolean; problems: CartProblem[];
  /** Teto do seletor (mesma conta do servidor, com reservas e kit pelas peças); null = sem teto (encomenda). */
  maxQuantity: number | null;
  /** Estoque acima do teto de exibição: só "Em estoque" (o número real não sai do servidor; maxQuantity fica null). */
  plentyInStock: boolean;
  /** Apresentação (24B.1): `quantity` conta ofertas — pacotes quando packQty > 1; unidades físicas = quantity × packQty. */
  packQty: number; baseUnit: { one: string; many: string };
};
/** Desconto do pedido que está valendo. `code` = o cupom DIGITADO; no desconto do parceiro é null (o código interno não sai do servidor). */
export type CartCoupon = { code: string | null; discountCents: number; freeShipping: boolean; partner: { name: string; percent: number } | null };
/** Arq 51: o parceiro do clique (ativo). `applied`: o desconto do pedido é o dele; `overriddenBy`: o cupom digitado que vale no lugar (economiza mais).
 *  `dependsOnShipping` (r250 M-2): o digitado é de frete grátis e a entrega ainda não foi escolhida — só o checkout decide qual vale. */
export type CartPartner = { name: string; percent: number; expiresAt: string; applied: boolean; overriddenBy: string | null; dependsOnShipping: boolean; positions: PartnerPositions; look: PartnerLook };
export type CartView = {
  token: string; customerId: string | null; lines: CartLine[]; itemCount: number;
  subtotalCents: number; discountCents: number; totalCents: number;
  coupon: CartCoupon | null; couponProblem: string | null; partner: CartPartner | null;
  problems: CartProblem[]; checkoutReady: boolean; minOrderCents: number;
  /** Abaixo do pedido mínimo pela MESMA conta do pedido (`order-minimum.ts`: o desconto do parceiro não conta; o cupom digitado conta). */
  belowMinOrder: boolean;
};

/**
 * O desconto do pedido como a tela mostra (carrinho e revisão), pela regra ÚNICA `resolveOrderDiscount`. `shipping`: a entrega já
 * recotada (só a revisão sabe); sem ela, um cupom de frete grátis digitado fica como "depende do frete" quando há parceiro.
 */
export async function discountView(i: { typedCode: string | null; partner: PartnerContext | null; subtotalCents: number; customerId: string | null; shipping?: ShippingFact | null }) {
  const p = i.partner;
  const d = await resolveOrderDiscount({ typedCode: i.typedCode, partner: p ? { id: p.id, couponCode: p.couponCode } : null, subtotalCents: i.subtotalCents, customerId: i.customerId, shipping: i.shipping });
  const coupon: CartCoupon | null = d.applied ? { code: d.applied.partner ? null : d.applied.code, discountCents: d.applied.discountCents, freeShipping: d.applied.freeShipping,
    partner: d.applied.partner && p ? { name: p.name, percent: p.percent } : null } : null;
  // r250-c C-2: carrinho sem valor (os dois descontos dão R$ 0,00) não tem "igual": a frase diz que a comparação espera haver o que comparar
  const zeroTie = !!d.typedOutweighed?.tie && d.typedOutweighed.savingsCents === 0;
  const couponProblem = p && d.typedNoEffect ? freeShippingNoEffectText(d.typedNoEffect.code, p)
    : p && d.typedOutweighed ? (zeroTie ? zeroValueText(d.typedOutweighed.code, p) : outweighedText(d.typedOutweighed, p)) : d.typedProblem;
  const partner: CartPartner | null = p && d.partnerActive ? { name: p.name, percent: p.percent, expiresAt: p.expiresAt.toISOString(), applied: !!d.applied?.partner,
    overriddenBy: d.applied && !d.applied.partner ? d.applied.code : null, dependsOnShipping: d.dependsOnShipping, positions: p.positions, look: p.look } : null;
  return { coupon, couponProblem, partner, discountCents: coupon?.discountCents ?? 0 };
}
/** r250 M-2: o frete grátis digitado não muda a entrega escolhida (já grátis, retirada ou "a combinar") — e o que vale no lugar. */
const freeShippingNoEffectText = (code: string, p: { name: string; percent: number }) => `O cupom ${code} é de frete grátis e não muda o frete desta entrega. Por isso vale o desconto ${p.name} (${p.percent}%).`;
/** r250-c C-2: nada a comparar ainda (produtos sem valor). Nenhum dos dois é prometido; o cupom não é gasto. */
const zeroValueText = (code: string, p: { name: string }) => `Seu cupom ${code} fica guardado: com o carrinho sem valor, ainda não há desconto para comparar com o desconto ${p.name}. Vale o que economizar mais.`;
/** Dono, 20/12: o cupom digitado vale, mas o desconto do parceiro economiza mais (ou o mesmo) — vale ele, e o cupom não é gasto. */
const outweighedText = (c: OutweighedCoupon, p: { name: string; percent: number }) => `O desconto ${p.name} (${p.percent}%) ${c.freeShipping
  ? `economiza ${c.tie ? "o mesmo" : "mais"} que o frete grátis do cupom ${c.code} nesta entrega` : `é ${c.tie ? "igual ao" : "maior que o"} do cupom ${c.code}`}, então vale ele. Seu cupom não é gasto neste pedido.`;

const quantitySchema = z.number().int().positive().max(quantityLimits.maxPerLine);
/** "pacote(s)" em pack, "unidade(s)" em oferta unitária — a mesma contagem de `cart_items.quantity`. */
const offerNoun = (packQty: number, n: number) => (packQty > 1 ? (n === 1 ? "pacote" : "pacotes") : n === 1 ? "unidade" : "unidades");
const offerIdSchema = z.string().uuid();

/** Atômico: duas abas/requisições simultâneas com o mesmo token não criam dois carrinhos (upsert pela chave única). */
async function findOrCreate(token: string, customerId: string | null, tx: Tx | Db = db) {
  const expiresAt = new Date(Date.now() + CART_TTL_DAYS * 86_400_000);
  return tx.cart.upsert({
    where: { sessionToken: token },
    update: { expiresAt, ...(customerId ? { customerId } : {}) },
    create: { sessionToken: token, customerId, expiresAt },
  });
}

/** Sessão inválida/expirada nunca quebra a loja: devolve um carrinho vazio com o mesmo token. */
export async function getCart(token: string, customerId: string | null = null, partner: PartnerContext | null = null): Promise<CartView> {
  const cart = await db.cart.findUnique({ where: { sessionToken: token }, include: { items: { include: { offer: { include: { product: { include: { images: { where: { isPrimary: true }, take: 1 } } } } } } } } });
  const minOrderCents = await getSetting<number>("checkout.min_order_cents", checkoutConfig.minOrderCentsFallback);
  if (!cart || cart.expiresAt < new Date()) return { token, customerId, lines: [], itemCount: 0, subtotalCents: 0, discountCents: 0, totalCents: 0, coupon: null, couponProblem: null, partner: partner ? { name: partner.name, percent: partner.percent, expiresAt: partner.expiresAt.toISOString(), applied: false, overriddenBy: null, dependsOnShipping: false, positions: partner.positions, look: partner.look } : null, problems: [], checkoutReady: false, minOrderCents, belowMinOrder: false };

  const lines: CartLine[] = [];
  const displayThreshold = await getStockDisplayThreshold();
  for (const item of cart.items) {
    const { offer } = item; const p = offer.product;
    const problems: CartProblem[] = [];
    if (p.status !== "active" || p.deletedAt) problems.push({ code: "product_inactive", message: "Este produto não está mais disponível na loja." });
    if (!offer.isActive) problems.push({ code: "offer_inactive", message: "Esta opção de embalagem não está mais disponível." });
    if (item.quantity < offer.minQty) problems.push({ code: "below_min", message: `A quantidade mínima é ${offer.minQty}.`, suggestedQuantity: offer.minQty });
    else if ((item.quantity - offer.minQty) % offer.qtyStep !== 0) {
      const fixed = offer.minQty + Math.ceil((item.quantity - offer.minQty) / offer.qtyStep) * offer.qtyStep;
      problems.push({ code: "step_mismatch", message: `A quantidade deve variar de ${offer.qtyStep} em ${offer.qtyStep}.`, suggestedQuantity: fixed });
    }

    let unitPriceCents: number | null = null; let regular: number | null = null;
    try {
      const r = await resolveUnitPrice({ offerId: offer.id, channelCode: "site", quantity: Math.max(item.quantity, offer.minQty) });
      unitPriceCents = r.unitPriceCents; regular = r.regularPriceCents;
    } catch (e) {
      if (!(e instanceof PriceUnavailableError)) throw e;
      if (!problems.some((x) => x.code === "below_min" || x.code === "step_mismatch" || x.code === "offer_inactive")) problems.push({ code: "no_price", message: "Este item está sob consulta no momento. Fale conosco para um orçamento." });
    }

    // RG-5 (valor e unidades da linha cabem no inteiro do banco — a MESMA conta do orçamento): mensagem clara em vez de erro cru no pedido
    const overLimit = unitPriceCents !== null ? lineLimitProblem({ unitPriceCents, quantity: item.quantity, packQty: offer.packQty }) : null;
    if (overLimit) problems.push({ code: "over_limit", message: overLimit });

    // R-188: o que bloqueia sai do teto do CHECKOUT (`sellCeiling`: kit pelas peças → a regra da peça), não só da marca do item — antes o
    // carrinho liberava o kit marcado com peça sem a marca e o checkout recusava em laço. O rótulo continua saindo do físico
    const stock = await getSellableStock(p.id, db, p.allowBackorder);
    const ceiling = stock.ceiling ?? Infinity;
    const needed = item.quantity * offer.packQty;
    let availabilityLabel: CartLine["availabilityLabel"] = "Disponível";
    if (p.saleMode === "quote" || unitPriceCents === null) availabilityLabel = "Sob consulta";
    else if (ceiling <= 0) { availabilityLabel = "Indisponível"; problems.push({ code: "out_of_stock", message: "Sem estoque no momento." }); }
    else if (needed > ceiling) {
      const max = Math.floor(ceiling / offer.packQty);
      availabilityLabel = "Poucas unidades";
      // acima do teto de exibição o número NÃO aparece (nem na mensagem nem no "Ajustar para N"): o valor cadastrado pode ser fictício
      const known = showStockNumber(ceiling, displayThreshold);
      problems.push({ code: "insufficient_stock", message: max >= offer.minQty ? (known ? `Esta quantidade não está mais disponível. Só temos estoque para ${max} ${offerNoun(offer.packQty, max)} desta opção.` : SHORTAGE_NO_NUMBER) : "Esta quantidade não está mais disponível.", suggestedQuantity: max >= offer.minQty && known ? max : undefined });
    } else if (stock.available <= 0) availabilityLabel = "Sob encomenda";
    else if (stock.available - needed <= Math.max(p.stockMin, 3)) availabilityLabel = "Poucas unidades";

    // só onde há compra: sob consulta, sem preço, produto/opção fora da loja → sem número (nem teto, nem "N disponíveis"); estoque grande → só "em estoque"
    const sellable = p.saleMode !== "quote" && unitPriceCents !== null && !problems.some((x) => x.code === "product_inactive" || x.code === "offer_inactive");
    const shownStock = publicStockView(sellable ? maxOrderableQuantity({ availableBaseUnits: stock.ceiling ?? 0, packQty: offer.packQty, minQty: offer.minQty, qtyStep: offer.qtyStep, allowBackorder: stock.ceiling === null }) : null, stock.ceiling ?? stock.available, displayThreshold);
    const purchasable = problems.length === 0 && unitPriceCents !== null;
    lines.push({
      offerId: offer.id, productSlug: p.slug, productName: p.name, offerLabel: offer.label, imageUrl: p.images[0]?.url ?? null,
      quantity: item.quantity, unitPriceCents, regularUnitPriceCents: regular, onSale: unitPriceCents !== null && regular !== null && unitPriceCents < regular,
      lineTotalCents: purchasable ? unitPriceCents! * item.quantity : 0,
      minQty: offer.minQty, qtyStep: offer.qtyStep, availabilityLabel, purchasable, problems,
      // B-1 da r206: item sob encomenda (físico zerado) não aparece "Em estoque" ao mesmo tempo
      maxQuantity: shownStock.maxQuantity, plentyInStock: shownStock.plenty && stock.available > 0,
      packQty: offer.packQty, baseUnit: baseUnitLabels[p.baseUnit] ?? baseUnitLabels.un,
    });
  }

  const subtotalCents = lines.reduce((s, l) => s + l.lineTotalCents, 0);
  // R-146: o cliente do cupom é quem está NA SESSÃO — o `cart.customerId` pode ser de uma sessão que já saiu. Arq 51: a regra ÚNICA de
  // qual desconto vale (o maior entre o digitado e o do parceiro), a mesma da revisão e do pedido
  const { coupon, couponProblem, partner: partnerView, discountCents } = await discountView({ typedCode: cart.couponCode, partner, subtotalCents, customerId });
  const blocking = lines.flatMap((l) => l.problems);
  // Arq 51: pedido mínimo pela MESMA conta da revisão e do `placeOrder`. Antes o carrinho deixava seguir e o pedido recusava
  const belowMinOrder = belowOrderMinimum({ subtotalCents, discountCents, partnerDiscount: !!coupon?.partner }, minOrderCents);
  const checkoutReady = lines.length > 0 && blocking.length === 0 && !belowMinOrder;
  return { token, customerId: cart.customerId, lines, itemCount: lines.reduce((s, l) => s + l.quantity, 0), subtotalCents, discountCents, totalCents: Math.max(0, subtotalCents - discountCents), coupon, couponProblem, partner: partnerView, problems: blocking, checkoutReady, minOrderCents, belowMinOrder };
}


/**
 * Valida a intenção antes de gravar. Não reserva estoque — só confere o que é possível hoje.
 * R-230: quem está numa transação passa a dela em `client`; TODA leitura daqui usa esse cliente (uma conexão por pedido).
 */
export async function assertAddable(offerId: string, quantity: number, client: Tx | Db = db) {
  const offer = await client.productOffer.findUnique({ where: { id: offerId }, include: { product: { select: { status: true, deletedAt: true, saleMode: true, id: true } } } });
  assertOfferRules(offer, quantity);
  let priced;
  try { priced = await resolveUnitPrice({ offerId, channelCode: "site", quantity }, client); }
  catch (e) { if (e instanceof PriceUnavailableError) throw new ValidationError(ON_REQUEST, "price"); throw e; }
  assertLineLimit(offer, quantity, priced.unitPriceCents);
  // R-188: o mesmo teto do checkout (kit pelas peças → a regra da peça); `null` = encomenda, sem teto
  const { ceiling } = await getSellableStock(offer.product.id, client);
  if (overCeiling(offer, quantity, ceiling)) throw ceilingRefusal(offer, ceiling!, await getStockDisplayThreshold(client));
  return offer;
}

const ON_REQUEST = "Este item está sob consulta. Fale conosco para um orçamento.";
type OfferRules = { isActive: boolean; minQty: number; qtyStep: number; packQty: number; product: { id: string; status: string; deletedAt: Date | null } };

// as recusas de `assertAddable`, na ordem, usadas por ele (um item) e por `checkAddableMany` (vários): uma regra só
function assertOfferRules<T extends OfferRules>(offer: T | null | undefined, quantity: number): asserts offer is T {
  if (!offer) throw new NotFoundError("Opção de compra");
  if (offer.product.deletedAt || offer.product.status !== "active") throw new ValidationError("Este produto não está disponível na loja.", "product");
  if (!offer.isActive) throw new ValidationError("Esta opção de embalagem não está disponível.", "offer");
  if (quantity < offer.minQty) throw new ValidationError(`A quantidade mínima é ${offer.minQty}.`, "quantity");
  if ((quantity - offer.minQty) % offer.qtyStep !== 0) throw new ValidationError(`A quantidade deve variar de ${offer.qtyStep} em ${offer.qtyStep}.`, "quantity");
}
function assertLineLimit(offer: OfferRules, quantity: number, unitPriceCents: number) {
  const overLimit = lineLimitProblem({ unitPriceCents, quantity, packQty: offer.packQty });
  if (overLimit) throw new ValidationError(overLimit, "quantity");
}
const overCeiling = (offer: OfferRules, quantity: number, ceiling: number | null) => ceiling !== null && quantity > Math.floor(ceiling / offer.packQty);
function ceilingRefusal(offer: OfferRules, ceiling: number, threshold: number) {
  const max = Math.floor(ceiling / offer.packQty);
  // acima do teto de exibição a recusa NÃO traz o número (o valor cadastrado pode ser fictício); até o teto continua com ele
  return new ValidationError(max >= offer.minQty ? (showStockNumber(ceiling, threshold) ? `Esta quantidade não está disponível. Só temos estoque para ${max} ${offerNoun(offer.packQty, max)} desta opção.` : SHORTAGE_NO_NUMBER) : "Esta quantidade não está disponível no momento.", "quantity");
}

export type Addable = { ok: true; productId: string; unitPriceCents: number } | { ok: false; error: DomainError };

/**
 * `assertAddable` de VÁRIAS linhas (carrinho por link) com um número fixo de consultas. Mesmas regras, na mesma ordem, e o mesmo preço e
 * teto (`offerPricer`, `getSellCeilingMany`); a resposta vem na ordem das linhas. `tests/db/r232-lote.test.ts` compara item a item.
 * Só leitura; o checkout e o pedido continuam um item por vez.
 */
export async function checkAddableMany(lines: { offerId: string; quantity: number }[]): Promise<Addable[]> {
  if (lines.length === 0) return [];
  const offerIds = [...new Set(lines.map((l) => l.offerId))];
  const offers = await db.productOffer.findMany({ where: { id: { in: offerIds } }, include: { product: { select: { status: true, deletedAt: true, id: true } } } });
  const offerOf = new Map(offers.map((o) => [o.id, o]));
  const [priceOf, ceilings, threshold] = await Promise.all([offerPricer(offerIds), getSellCeilingMany([...new Set(offers.map((o) => o.productId))]), getStockDisplayThreshold()]);
  return lines.map(({ offerId, quantity }): Addable => {
    try {
      const offer = offerOf.get(offerId);
      assertOfferRules(offer, quantity);
      const price = priceOf(offerId, quantity);
      if (!price) throw new ValidationError(ON_REQUEST, "price");
      assertLineLimit(offer, quantity, price.unitPriceCents);
      const ceiling = ceilings.get(offer.product.id) ?? null;
      if (overCeiling(offer, quantity, ceiling)) throw ceilingRefusal(offer, ceiling!, threshold);
      return { ok: true, productId: offer.product.id, unitPriceCents: price.unitPriceCents };
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      return { ok: false, error: e };
    }
  });
}

/**
 * Grava a linha de uma oferta (caminho ÚNICO do "Adicionar ao carrinho" e do "Comprar agora"): mesma trava do carrinho, mesmo limite de
 * linhas e mesma validação (`assertAddable` sobre a quantidade FINAL). Só a conta da quantidade final muda (`combine`).
 */
async function writeLine(token: string, customerId: string | null, rawOfferId: unknown, rawQuantity: unknown, combine: (current: number, chosen: number) => number) {
  const offerId = offerIdSchema.parse(rawOfferId);
  const quantity = quantitySchema.parse(Number(rawQuantity));
  return db.$transaction(async (tx) => {
    const cart = await findOrCreate(token, customerId, tx);
    // serializa gravações concorrentes no MESMO carrinho: a segunda lê a quantidade já gravada pela primeira
    await tx.$queryRaw`SELECT id FROM carts WHERE id = ${cart.id}::uuid FOR UPDATE`;
    const existing = await tx.cartItem.findUnique({ where: { cartId_offerId: { cartId: cart.id, offerId } } });
    return writeLocked(tx, cart.id, offerId, existing?.quantity ?? null, combine(existing?.quantity ?? 0, quantity));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

/** Com o carrinho JÁ travado: confere e grava `target` na linha da oferta (`atual` = quantidade que já está, ou null). Recusa sem gravar nada. */
async function writeLocked(tx: Tx, cartId: string, offerId: string, atual: number | null, target: number) {
  const offer = await assertAddable(offerId, target, tx);
  if (atual === null && await tx.cartItem.count({ where: { cartId } }) >= checkoutConfig.maxItemsPerCart) throw new ValidationError("Carrinho cheio. Finalize ou remova itens antes de adicionar outros.");
  // R-227: a linha do produto NÃO fica presa durante a conferência (a compra esperaria). Item que já está: a condição vai na própria gravação,
  // sem trava. Item novo: trava só no instante de gravar (a mesma que o banco já toma ao inserir a linha filha) e recusa o excluído.
  const atualizada = atual !== null && (await tx.cartItem.updateMany({ where: { cartId, offerId, product: { deletedAt: null } }, data: { quantity: target } })).count;
  if (!atualizada) {
    if ((await deletedProductIds(tx, [offer.productId])).size) throw new ValidationError("Este produto não está disponível na loja.", "product");
    await tx.cartItem.upsert({ where: { cartId_offerId: { cartId, offerId } }, update: { quantity: target }, create: { cartId, offerId, productId: offer.productId, quantity: target } });
  }
  return { previousQuantity: atual ?? 0, quantity: target };
}

/**
 * R-232: as linhas de um carrinho enviado por link. Fica a MAIOR quantidade entre a que já está e a do link (como em `mergeGuestCart`):
 * clicar de novo não dobra e quem já tinha mais não perde. Fica de fora, e é contado à parte, o que a loja não vende hoje
 * (`unavailable`) e o que não cabe no teto de linhas do carrinho (`full`).
 * Duas fases (R-245): primeiro a conferência de cada linha, só leitura e fora da transação — o que se grava é sempre a quantidade do link,
 * então ela não depende do carrinho; depois a gravação curta, com o carrinho travado e os produtos tomados de uma vez, por `id`, a mesma
 * ordem da compra (`live-product.ts`), qualquer que seja a ordem em que o link foi montado.
 */
export async function addLinesKeepingLargest(token: string, customerId: string | null, lines: { offerId: string; quantity: number }[]) {
  const pedidas = lines.map((l) => ({ offerId: offerIdSchema.parse(l.offerId), quantity: quantitySchema.parse(l.quantity) }));
  const conferidas = await checkAddableMany(pedidas);
  const linhas = pedidas.map((l, n) => { const c = conferidas[n]!; return { ...l, productId: c.ok ? c.productId : null }; });
  return db.$transaction(async (tx) => {
    const cart = await findOrCreate(token, customerId, tx);
    await tx.$queryRaw`SELECT id FROM carts WHERE id = ${cart.id}::uuid FOR UPDATE`;
    const atuais = new Map((await tx.cartItem.findMany({ where: { cartId: cart.id }, select: { offerId: true, quantity: true } })).map((i) => [i.offerId, i.quantity]));
    let added = 0, unavailable = 0, full = 0, noCarrinho = atuais.size;
    const gravar: { offerId: string; quantity: number; productId: string }[] = [];
    for (const { offerId, quantity, productId } of linhas) {
      const atual = atuais.get(offerId);
      if (atual !== undefined && atual >= quantity) added++;                     // já está no carrinho com isso ou mais: nada a gravar
      else if (!productId) unavailable++;
      else if (atual === undefined && noCarrinho >= checkoutConfig.maxItemsPerCart) full++;
      else { if (atual === undefined) noCarrinho++; gravar.push({ offerId, quantity, productId }); }
    }
    // R-227: quem foi excluído depois da conferência fica de fora
    const excluidos = await deletedProductIds(tx, gravar.map((l) => l.productId));
    const novas: Prisma.CartItemCreateManyInput[] = [];
    for (const { offerId, quantity, productId } of gravar.sort((a, b) => a.productId.localeCompare(b.productId))) {
      if (excluidos.has(productId)) { unavailable++; continue; }
      const nova = { cartId: cart.id, offerId, productId, quantity };
      // quem já estava pode ter sido removido agora (remover não trava o carrinho): por isso `upsert`
      if (atuais.has(offerId)) await tx.cartItem.upsert({ where: { cartId_offerId: { cartId: cart.id, offerId } }, update: { quantity }, create: nova });
      else novas.push(nova);
      added++;
    }
    if (novas.length) await tx.cartItem.createMany({ data: novas });
    return { added, unavailable, full };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 20_000 });
}

/** Adiciona (ou soma, se já houver a mesma oferta — item 15). Só oferta + quantidade vêm do cliente. */
export async function addItem(token: string, customerId: string | null, rawOfferId: unknown, rawQuantity: unknown) {
  await writeLine(token, customerId, rawOfferId, rawQuantity, (current, chosen) => current + chosen);
}

/**
 * "Comprar agora" (R-210/R-211, docs/03-funcionalidades/R-210_COMPRAR_AGORA.md): a linha da oferta fica com EXATAMENTE a quantidade
 * escolhida — idempotente (clique duplo, resposta perdida e reenvio não somam) — e as outras linhas do carrinho não mudam. Mesmas regras
 * do `addItem`; o checkout e o pedido continuam lendo o carrinho como sempre. Devolve a quantidade anterior (o analítico conta só o aumento).
 */
export async function setItemForBuyNow(token: string, customerId: string | null, rawOfferId: unknown, rawQuantity: unknown) {
  return writeLine(token, customerId, rawOfferId, rawQuantity, (_current, chosen) => chosen);
}

/** R-238 (texto aprovado pelo dono): o item já não está no carrinho desta tela. */
export const CART_ITEM_GONE = "Este produto não está mais no seu carrinho. Atualize a página para ver os itens atuais.";

/** Define a quantidade exata (0 remove). */
export async function setQuantity(token: string, rawOfferId: unknown, rawQuantity: unknown) {
  const offerId = offerIdSchema.parse(rawOfferId);
  const quantity = z.number().int().min(0).max(quantityLimits.maxPerLine).parse(Number(rawQuantity));
  const cart = await db.cart.findUnique({ where: { sessionToken: token } });
  if (!cart) throw new NotFoundError("Carrinho");
  if (quantity === 0) { await db.cartItem.deleteMany({ where: { cartId: cart.id, offerId } }); return; }
  // só altera item que JÁ está neste carrinho (oferta de fora não entra por aqui — isso é addItem)
  const noCarrinho = () => db.cartItem.findUnique({ where: { cartId_offerId: { cartId: cart.id, offerId } }, select: { cartId: true } });
  if (!(await noCarrinho())) throw new ValidationError(CART_ITEM_GONE, "cart");
  await assertAddable(offerId, quantity);
  // R-227: a condição na própria gravação, sem trava no produto (excluído depois da conferência não muda)
  const { count } = await db.cartItem.updateMany({ where: { cartId: cart.id, offerId, product: { deletedAt: null } }, data: { quantity } });
  // R-238: ou o item saiu do carrinho durante a conferência, ou o produto foi excluído no meio (aí a linha continua lá)
  if (!count) throw (await noCarrinho()) ? new ValidationError("Este produto não está disponível na loja.", "product") : new ValidationError(CART_ITEM_GONE, "cart");
}

/**
 * R-243 (BAIXA 2 da r274): o estoque caiu com itens no carrinho — reduz, de uma vez, cada linha ao máximo que ainda dá para comprar.
 * Teto calculado aqui (o mesmo de `getCart`), só DIMINUI (condição na própria gravação) e não apaga nada.
 */
export async function adjustToStock(token: string) {
  const cart = await db.cart.findUnique({ where: { sessionToken: token }, select: { id: true } });
  if (!cart) return;
  for (const l of (await getCart(token)).lines) {
    const target = stockAdjustment(l);
    if (target != null) await db.cartItem.updateMany({ where: { cartId: cart.id, offerId: l.offerId, quantity: { gt: target } }, data: { quantity: target } });
  }
}

export async function removeItem(token: string, rawOfferId: unknown) {
  const offerId = offerIdSchema.parse(rawOfferId);
  const cart = await db.cart.findUnique({ where: { sessionToken: token } });
  if (!cart) return;
  await db.cartItem.deleteMany({ where: { cartId: cart.id, offerId } });
}

export async function clearCart(token: string) {
  const cart = await db.cart.findUnique({ where: { sessionToken: token } });
  if (cart) await db.cartItem.deleteMany({ where: { cartId: cart.id } });
}

const couponCartLimiter = createRateLimiter(checkoutConfig.couponAttempts.perCart);
const couponIpLimiter = createRateLimiter(checkoutConfig.couponAttempts.perIp);
export const COUPON_TOO_MANY = "Muitas tentativas de cupom. Aguarde alguns minutos e tente de novo.";

export const CART_TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;   // `newCartToken` = randomUUID

/**
 * Chave do limite por IP. IPv6: a faixa /64 — uma casa costuma ter a /64 inteira, e trocar de endereço não pode zerar o limite
 * (autorrevisão do R-149, M-2). Chave que não é endereço (`ip-indisponivel:<origem>`) fica como veio.
 */
export function couponIpKey(ip: string): string {
  if (!/^[0-9a-f:]+$/i.test(ip) || !ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : []; const t = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return `${full.slice(0, 4).map((g) => parseInt(g || "0", 16).toString(16)).join(":")}::/64`;
}

/**
 * Cupom: só o código vem do cliente; o desconto é sempre recalculado em getCart. R-149: limite de tentativas, conferido ANTES de
 * olhar o cupom. A barreira contra robô é a do IP confiável (`ip` vem da action; IPv6 por /64; sem política de IP, null — R-33,
 * só em desenvolvimento): conferida PRIMEIRO, e no teto nada mais é gravado (nem balde de carrinho — autorrevisão, M-1). O limite
 * por carrinho só vale para token no formato que a loja emite (cookie forjado não cria balde) e protege a conta de quem compra.
 */
export async function applyCoupon(token: string, rawCode: unknown, customerId: string | null = null, ip: string | null = null) {
  if (ip && !couponIpLimiter.hit(`cupom:ip:${couponIpKey(ip)}`).allowed) throw new ValidationError(COUPON_TOO_MANY, "coupon");
  if (!CART_TOKEN.test(token)) throw new ValidationError("Não foi possível aplicar o cupom. Atualize a página e tente de novo.", "coupon");
  if (!couponCartLimiter.hit(`cupom:carrinho:${token}`).allowed) throw new ValidationError(COUPON_TOO_MANY, "coupon");
  const code = z.string().trim().min(3).max(30).parse(rawCode).toUpperCase();
  const cart = await findOrCreate(token, customerId);
  const view = await getCart(token, customerId);
  const r = await validateCoupon(code, view.subtotalCents, customerId);          // R-146: a sessão, não o carrinho
  if (!r.valid) throw new ValidationError(r.reason, "coupon");
  await db.cart.update({ where: { id: cart.id }, data: { couponCode: code } });
}
export async function removeCoupon(token: string) {
  const cart = await db.cart.findUnique({ where: { sessionToken: token } });
  if (cart) await db.cart.update({ where: { id: cart.id }, data: { couponCode: null } });
}

/**
 * Mesclagem visitante → logado, determinística:
 *  - itens do visitante vencem em quantidade quando maior (o que ele acabou de escolher);
 *  - nada é descartado em silêncio: a soma é limitada apenas pelas regras da oferta na leitura seguinte;
 *  - cupom do visitante só entra se o carrinho do cliente não tiver um.
 * Devolve o token do carrinho que deve continuar em uso.
 */
export async function mergeGuestCart(guestToken: string, customerId: string): Promise<string> {
  return db.$transaction(async (tx) => {
    const guest = await tx.cart.findUnique({ where: { sessionToken: guestToken }, include: { items: true } });
    const mine = await tx.cart.findFirst({ where: { customerId }, orderBy: { updatedAt: "desc" }, include: { items: true } });
    if (!guest || guest.items.length === 0) { if (mine) return mine.sessionToken; if (guest) { await tx.cart.update({ where: { id: guest.id }, data: { customerId } }); } return guestToken; }
    if (!mine) { await tx.cart.update({ where: { id: guest.id }, data: { customerId } }); return guestToken; }
    const excluidos = await deletedProductIds(tx, guest.items.map((i) => i.productId));   // R-227: item excluído não passa para a conta
    for (const gi of guest.items) {
      if (excluidos.has(gi.productId)) continue;
      const existing = mine.items.find((i) => i.offerId === gi.offerId);
      if (existing) { if (gi.quantity > existing.quantity) await tx.cartItem.update({ where: { cartId_offerId: { cartId: mine.id, offerId: gi.offerId } }, data: { quantity: gi.quantity } }); }
      else await tx.cartItem.create({ data: { cartId: mine.id, offerId: gi.offerId, productId: gi.productId, quantity: gi.quantity } });
    }
    if (!mine.couponCode && guest.couponCode) await tx.cart.update({ where: { id: mine.id }, data: { couponCode: guest.couponCode } });
    await tx.cartItem.deleteMany({ where: { cartId: guest.id } });
    await tx.cart.delete({ where: { id: guest.id } });
    return mine.sessionToken;
  });
}

export function newCartToken() { return crypto.randomUUID(); }
