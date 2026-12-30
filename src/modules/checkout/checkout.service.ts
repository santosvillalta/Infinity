/**
 * CHECKOUT — cria o pedido a partir do carrinho.
 * Regras (briefing Etapa 12):
 *  - tudo é revalidado e recalculado aqui: itens, ofertas, quantidades, preços, cupom, disponibilidade;
 *  - o navegador envia apenas identificação, contato, endereço, entrega e observações;
 *  - pedido + snapshots + reserva de estoque acontecem numa ÚNICA transação (nunca pedido sem reserva
 *    nem reserva sem pedido), com idempotência por chave (retry não duplica);
 *  - frete real é Etapa 13 e pagamento é Etapa 14: aqui só existe um método de entrega PROVISÓRIO,
 *    com custo zero e sem prazo, explicitamente marcado como "a combinar".
 */
import { z } from "zod";
import { hasControlChars } from "@/lib/text";
import { db, Prisma, type Db } from "@/lib/db";
import { ConflictError, DomainError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { discountView, getCart } from "@/modules/cart/cart.service";
import { belowOrderMinimum, minimumBasis, type MinimumInput } from "@/modules/cart/order-minimum";
import { resolveUnitPrice } from "@/modules/pricing/pricing.service";
import { freeShippingNoEffect, resolveOrderDiscount } from "@/modules/coupons/coupons.service";
import type { PartnerContext } from "@/modules/partners/partners.service";
import { saleUnitCostAt } from "@/modules/costs/costs.service";
import { getStock, InsufficientStockError, kitParts, lockProductRows, mayExceedStock, physicalNeeds } from "@/modules/inventory/inventory.service";
import { getSetting } from "@/modules/settings/settings.service";
import { checkoutConfig } from "@config/checkout";
import { ReservationStatus } from "@/generated/prisma/enums";
import { sendOrderEmail } from "@/modules/notifications/notifications.service";
import { packagesForCart, quoteShipping, resolveSelectedOption, PROVISIONAL_OPTION, optionId } from "@/modules/shipping/shipping.service";
import { createPickupHandoff, eligibility, pickupExpressStatus, pickupFactsForCart, pickupItemNotice, PICKUP_EXPRESS_PROVIDER, type PickupFacts, type PickupPackage } from "@/modules/pickup-express";
import { env } from "@config/env";
import { quoteValuesFingerprint } from "@/modules/quotes/quote-values";
import { notAnonymized } from "@/lib/anonymized-email";
import { dispatchDaysFor, dispatchDaysForCart } from "@/modules/shipping/dispatch-days";
import { auditGuestHoldRefusal, guestHoldMessage, guestShelfHold, type GuestHoldOver } from "./guest-hold";
import { lineLimitProblem } from "@/modules/pricing/line-limits";
import { orderFromEmptiedCart } from "./repeated-order";

type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

/**
 * Entrega provisória: usada apenas quando NÃO há cotação possível (sem CEP de origem, sem medidas,
 * sem transportadora disponível). Custo zero, sem prazo — nunca finge ser um cálculo real.
 */
export const PROVISIONAL_SHIPPING = { provider: PROVISIONAL_OPTION.providerId, serviceCode: PROVISIONAL_OPTION.serviceCode, displayName: PROVISIONAL_OPTION.displayName, costCents: 0, priceStatus: PROVISIONAL_OPTION.priceStatus, etaDays: null, provisional: true } as const;

const zipSchema = z.string().trim().transform((v) => v.replace(/\D/g, "")).refine((v) => v.length === 8, "CEP deve ter 8 dígitos");

export const checkoutInputSchema = z.object({
  name: z.string().trim().min(3, "Informe o nome completo").max(120).refine((v) => !hasControlChars(v), "O nome tem um caractere que não pode ser usado."),   // B-6 (revisão do #101)
  email: z.string().trim().toLowerCase().email("E-mail inválido").refine(notAnonymized, "E-mail inválido"),
  phone: z.string().trim().min(10, "Telefone inválido").max(20),
  document: z.string().trim().max(20).optional().nullable().transform((v) => (v ? v.replace(/\D/g, "") : null)),
  address: z.object({
    zip: zipSchema, street: z.string().trim().min(3).max(150), number: z.string().trim().min(1).max(20),
    complement: z.string().trim().max(60).optional().nullable(), district: z.string().trim().min(2).max(80),
    city: z.string().trim().min(2).max(80), state: z.string().trim().length(2).toUpperCase(),
    recipient: z.string().trim().max(120).optional().nullable(),
  }),
  notes: z.string().trim().max(500).optional().nullable(),
  /** Identificador da opção escolhida ("provider:service"). Preço e prazo são recotados no servidor. */
  shippingOptionId: z.string().trim().max(120).optional().nullable(),
  /** Retirada expressa: "Entendi como funciona" marcado na tela (plano §2.3). Só vale junto da opção; o servidor exige e grava a data. */
  pickupTermsAccepted: z.boolean().optional(),
  /** Enviado pelo navegador só para desduplicar retries; nunca influencia valores. */
  idempotencyKey: z.string().uuid().optional(),
  /**
   * O que a tela de revisão MOSTROU (valores que vieram do servidor). Nunca é usado para cobrar: serve só
   * para RECUSAR o pedido se o recalculado divergir — preço, frete ou carrinho não mudam em silêncio (24B.1).
   */
  expected: z.object({
    totalCents: z.number().int().min(0).max(1_000_000_000),
    shippingCents: z.number().int().min(0).max(100_000_000),
    lines: z.array(z.object({ offerId: z.string().uuid(), quantity: z.number().int().positive().max(100_000), unitPriceCents: z.number().int().min(0).max(1_000_000_000) }).strict()).max(checkoutConfig.maxItemsPerCart),
    /** Só com o link de um parceiro: o desconto mostrado era o DELE? Com valores iguais, só isto denuncia a troca do vencedor (dono, 20/12). */
    partnerDiscount: z.boolean().optional(),
    /** R-231: o código que a caixa do cupom mostrava (`null` = nenhum). Só decide se um envio repetido é o mesmo. */
    couponCode: z.string().max(40).nullable().optional(),
  }).strict().optional(),
});
export type CheckoutInput = z.infer<typeof checkoutInputSchema>;
export type CheckoutExpected = NonNullable<CheckoutInput["expected"]>;

/**
 * O pedido recalculado divergiu do que o cliente revisou. Nada é gravado (a transação é desfeita).
 * `reason` orienta a tela: preço → revisar valores; frete → recalcular entrega; carrinho → voltar ao carrinho.
 */
export class CheckoutChangedError extends ValidationError {
  constructor(public readonly reason: "price" | "shipping" | "cart", public readonly changedOfferIds: string[] = []) {
    super(reason === "price" ? "O preço foi atualizado. Revise antes de continuar."
      : reason === "shipping" ? "O valor do frete mudou. Calcule novamente as opções de entrega."
      : "Seu carrinho mudou. Revise os itens antes de continuar.", reason === "shipping" ? "shipping" : reason === "cart" ? "cart" : "price");
    this.name = "CheckoutChangedError";
  }
}

/** Compara o recalculado com o revisado. Puro; só aponta divergência — nunca escolhe o valor do navegador. */
export function compareWithExpected(expected: CheckoutExpected | undefined, actual: { lines: { offerId: string; quantity: number; unitPriceCents: number }[]; shippingCents: number; totalCents: number; partnerDiscount?: boolean }): CheckoutChangedError | null {
  if (!expected) return null;
  const key = (l: { offerId: string; quantity: number }) => `${l.offerId}:${l.quantity}`;
  const seen = new Set(expected.lines.map(key));
  if (expected.lines.length !== actual.lines.length || actual.lines.some((l) => !seen.has(key(l)))) return new CheckoutChangedError("cart");
  const changed = actual.lines.filter((l) => expected.lines.find((e) => e.offerId === l.offerId)!.unitPriceCents !== l.unitPriceCents).map((l) => l.offerId);
  if (changed.length) return new CheckoutChangedError("price", changed);
  if (expected.shippingCents !== actual.shippingCents) return new CheckoutChangedError("shipping");
  if (expected.totalCents !== actual.totalCents) return new CheckoutChangedError("price");   // ex.: cupom deixou de valer
  // mesmo total com outro desconto (empate + parceiro pausado): gastaria o cupom que a tela disse que não seria gasto.
  // r250-c C-3: campo AUSENTE = a tela não mostrou desconto de parceiro (false) — um parceiro que aparece depois da revisão também recusa.
  if ((expected.partnerDiscount ?? false) !== !!actual.partnerDiscount) return new CheckoutChangedError("price");
  return null;
}

/**
 * Formulário do checkout → entrada do serviço. Função pura para ser testada sem navegador:
 * foi aqui que a Etapa 21 encontrou o `shippingOptionId` sendo descartado.
 * Nenhum campo monetário é lido do formulário.
 */
export function checkoutInputFromForm(fd: { get(name: string): FormDataEntryValue | null }): Record<string, unknown> {
  const str = (k: string) => { const v = fd.get(k); return v == null ? null : String(v); };
  return {
    name: str("name"), email: str("email"), phone: str("phone"), document: str("document") || null,
    notes: str("notes") || null, shippingOptionId: str("shippingOptionId") || null, idempotencyKey: str("idempotencyKey") || undefined,
    address: { zip: str("zip"), street: str("street"), number: str("number"), complement: str("complement") || null,
      district: str("district"), city: str("city"), state: str("state"), recipient: str("recipient") || null },
  };
}

/** `withoutAccount`: na repetição idempotente do checkout, se o pedido existente foi feito SEM conta (R-87 × R-96). */
export type CheckoutResult = { orderId: string; orderNumber: string; totalCents: number; reused: boolean; withoutAccount?: boolean };

/** Erro com a lista do que o cliente precisa corrigir no carrinho. */
export class CheckoutBlockedError extends ValidationError {
  constructor(public readonly issues: string[]) { super(issues[0] ?? "Revise os itens do carrinho.", "cart"); this.name = "CheckoutBlockedError"; }
}

/** Fatos do carrinho para a retirada expressa. Chave desligada → `undefined`: a cotação e o checkout ficam como sempre foram (plano §7.6). */
const activePickupFacts = async (cartToken: string) => ((await pickupExpressStatus()).active ? pickupFactsForCart(cartToken) : undefined);
function pickupNoticeFor(f: PickupFacts, zip: string, packages: PickupPackage[]) {
  const e = eligibility({ enabled: true, secret: env.PICKUP_CODE_SECRET, zip, packages, inStock: f.inStock });
  if (!e.ok && e.reason === "zip") return null;                                   // fora de SP: a opção só não aparece, sem erro (desenho 2c)
  if (!f.complete) return pickupItemNotice("missing_dimensions", f);              // `packages` não traz o item sem medidas: o motivo vem dos fatos
  return e.ok ? null : pickupItemNotice(e.reason, f);
}

/** Resumo para a tela de revisão — sempre do servidor, nunca do navegador. */
export async function getCheckoutSummary(cartToken: string, customerId: string | null = null, destinationZip?: string | null, partner: PartnerContext | null = null) {
  const cart = await getCart(cartToken, customerId, partner);
  const { packages, missingDimensions, subtotalCents } = destinationZip ? await packagesForCart(cartToken) : { packages: [], missingDimensions: [] as string[], subtotalCents: cart.subtotalCents };
  const pickupFacts = destinationZip ? await activePickupFacts(cartToken) : undefined;
  const quote = destinationZip ? await quoteShipping(destinationZip, packages, subtotalCents, pickupFacts).catch(() => null) : null;
  const shippingOptions = quote?.options ?? [];
  return {
    shippingOptions: shippingOptions.map((o) => ({ ...o, id: optionId(o) })),
    /** Retirada expressa que ficou de fora por causa de um item em CEP válido: qual e por quê (plano §2.3). */
    pickupNotice: destinationZip && pickupFacts && !shippingOptions.some((o) => o.providerId === PICKUP_EXPRESS_PROVIDER) ? pickupNoticeFor(pickupFacts, destinationZip, packages) : null,
    /** R-183: o prazo das opções é do transporte; o pedido é despachado em até `dispatchDays` dias úteis depois do pagamento */
    dispatchDays: cart.lines.length ? await dispatchDaysForCart(cartToken) : null,
    // R-209: o item sem medidas é o motivo (e não o genérico da cotação vazia): o cliente e o dono sabem qual produto segura o frete
    shippingUnavailableReason: missingDimensions.length ? `Não foi possível calcular o frete: falta o peso e as medidas de ${missingDimensions.join(", ")}.` : (quote?.unavailableReason ?? null),
    shippingMissingDimensions: missingDimensions,
    lines: cart.lines, subtotalCents: cart.subtotalCents, discountCents: cart.discountCents,
    shipping: PROVISIONAL_SHIPPING, shippingCents: PROVISIONAL_SHIPPING.costCents,
    totalCents: Math.max(0, cart.subtotalCents - cart.discountCents) + PROVISIONAL_SHIPPING.costCents,
    coupon: cart.coupon, couponProblem: cart.couponProblem, partner: cart.partner,
    issues: cart.lines.flatMap((l) => l.problems.map((p) => `${l.productName} (${l.offerLabel}): ${p.message}`)),
    ready: cart.checkoutReady, minOrderCents: cart.minOrderCents, belowMinOrder: cart.belowMinOrder, empty: cart.lines.length === 0,
  };
}

/**
 * Revisão final (24B.1): os MESMOS cálculos de `placeOrder` — preço por `getCart`/`resolveUnitPrice`, cupom
 * revalidado, frete RECOTADO por `resolveSelectedOption` (o navegador manda só o id da opção) e
 * total = subtotal − desconto + frete. A tela mostra isto e devolve em `expected`; se o pedido recalculado
 * divergir, `placeOrder` recusa. Lança `ShippingUnavailableError`/`ValidationError("shipping")` como o pedido.
 */
export async function getCheckoutReview(cartToken: string, customerId: string | null, destinationZip: unknown, shippingOptionId: string | null, partner: PartnerContext | null = null) {
  const cart = await getCart(cartToken, customerId, partner);
  const issues = cart.lines.flatMap((l) => l.problems.map((p) => `${l.productName} (${l.offerLabel}): ${p.message}`));
  // C-1: o carrinho já barra pelo mínimo (ex.: mínimo mudado com o checkout aberto) — a revisão diz o motivo, com a mesma frase do pedido
  if (!issues.length && cart.lines.length && cart.belowMinOrder) issues.push(belowMinimum({ subtotalCents: cart.subtotalCents, discountCents: cart.discountCents, partnerDiscount: !!cart.coupon?.partner }, cart.minOrderCents));
  // Arq 49: `couponProblem` (só leitura, a MESMA frase do carrinho) — a caixa do cupom do checkout avisa o cupom que deixou de valer
  const base = { lines: cart.lines, subtotalCents: cart.subtotalCents, discountCents: cart.discountCents, coupon: cart.coupon, couponProblem: cart.couponProblem, partner: cart.partner, issues, ready: cart.checkoutReady, empty: cart.lines.length === 0 };
  if (!cart.checkoutReady) return { ...base, shipping: null, couponNotice: null, totalCents: null };
  // R-180 (M-1 da revisão do #189): o visitante sabe do teto "sem conta" AQUI, não só ao clicar "Finalizar" — a mesma regra do pedido, só
  // leitura e sem trava (a decisão final continua no `placeOrder`, sob a trava dos produtos)
  if (!customerId) {
    const over = await guestHoldForCart(cartToken);
    if (over.length) return { ...base, ready: false, issues: [...issues, ...over.map(guestHoldMessage)], shipping: null, couponNotice: null, totalCents: null };
  }
  const { packages, subtotalCents } = await packagesForCart(cartToken);
  const o = await resolveSelectedOption(destinationZip, packages, subtotalCents, shippingOptionId, await activePickupFacts(cartToken));
  // agora a entrega é conhecida — o cupom de frete grátis é comparado com o desconto do parceiro (a MESMA regra do pedido, com a MESMA opção
  // recotada; r250 M-2 e dono, 20/12). Só nesse caso o desconto pode diferir do carrinho; o pedido mínimo é reconferido com ele
  const d = cart.partner?.dependsOnShipping ? await discountView({ typedCode: cart.partner.overriddenBy, partner, subtotalCents: cart.subtotalCents, customerId, shipping: o })
    : { coupon: cart.coupon, couponProblem: cart.couponProblem, partner: cart.partner, discountCents: cart.discountCents };
  const shown = { ...base, ...d };
  const min = { subtotalCents: cart.subtotalCents, discountCents: d.discountCents, partnerDiscount: !!d.coupon?.partner };
  if (belowOrderMinimum(min, cart.minOrderCents)) return { ...shown, ready: false, issues: [...issues, belowMinimum(min, cart.minOrderCents)], shipping: null, couponNotice: null, totalCents: null };
  const s = couponShipping(o, d.coupon?.freeShipping ?? false);
  // R-181: total ≤ 0 não vira pedido (o pagamento online não aceita R$ 0,00) — o cliente sabe aqui, antes de "Finalizar"
  if (cart.subtotalCents - d.discountCents + s.shippingCents <= 0) return { ...shown, ready: false, issues: [...issues, nothingToPay(s.priceStatus)], shipping: null, couponNotice: null, totalCents: null };
  return { ...shown,
    shipping: { id: optionId(o), name: o.displayName, priceCents: s.shippingCents, priceStatus: s.priceStatus, etaDays: o.etaDays, estimated: o.estimated, note: o.note ?? null,
      // R-183: o prazo prometido é despacho (o maior dos itens, a regra da página do produto) + transporte — nunca só o da transportadora
      // retirada expressa: o prazo é o do `note` (minutos, dentro do horário), sem despacho
      dispatchDays: o.providerId === PICKUP_EXPRESS_PROVIDER ? null : await dispatchDaysForCart(cartToken), pickupClosed: o.pickupClosed ?? false, priceLabel: o.priceLabel ?? null },
    // 2ª passada da revisão final (B-1): o cliente fica sabendo que o frete grátis do cupom não vale nesta entrega (a combinar)
    couponNotice: s.notApplied === "not_quoted" ? FREE_SHIPPING_COUPON_NOT_QUOTED : null,
    totalCents: cart.subtotalCents - d.discountCents + s.shippingCents };
}

export const FREE_SHIPPING_COUPON_NOT_QUOTED = "O frete grátis do cupom vale só para entregas com frete calculado no site. Nesta entrega, o frete é combinado depois.";
/** Pedido mínimo: a MESMA conta (`order-minimum.ts`) e a mesma frase na revisão e no pedido. */
const belowMinimum = (i: MinimumInput, cents: number) => `Pedido mínimo de R$ ${(cents / 100).toFixed(2).replace(".", ",")} (${minimumBasis(i)}).`;
/** R-181: pedido sem valor a pagar — recusado na revisão e no pedido, sem gastar o cupom nem reservar estoque. */
export const NOTHING_TO_PAY = "O desconto cobre o pedido inteiro e não sobra valor para pagar online. Fale conosco pelo WhatsApp para concluir esta compra.";
/** B-2 da revisão do #189: com frete "a combinar", o motivo é outro — o desconto cobre os produtos e o frete ainda não tem valor. */
export const NOTHING_TO_PAY_UNQUOTED = "O desconto cobre os produtos e o frete ainda vai ser combinado, então este pedido não pode ser pago pelo site agora. Fale conosco pelo WhatsApp para combinar o frete e concluir a compra.";
const nothingToPay = (priceStatus: "quoted" | "free" | "not_quoted") => (priceStatus === "not_quoted" ? NOTHING_TO_PAY_UNQUOTED : NOTHING_TO_PAY);

/** R-180 na revisão: o que ESTE carrinho seguraria (unidades físicas por produto; kit pelas peças), somado ao que já está segurado sem conta. */
async function guestHoldForCart(cartToken: string) {
  const items = await db.cartItem.findMany({ where: { cart: { sessionToken: cartToken } }, select: { quantity: true, offer: { select: { productId: true, minQty: true, packQty: true } } } });
  const pending = await physicalNeeds(db as unknown as Tx, items.map((i) => ({ productId: i.offer.productId, baseUnits: i.quantity * i.offer.packQty })));
  return guestShelfHold(db, items.map((i) => ({ productId: i.offer.productId, minQty: i.offer.minQty, packQty: i.offer.packQty })), { pending });
}

/**
 * R-148: cupom de frete grátis — a MESMA conta na revisão e no pedido (o `expected` bate). Só frete COTADO vira zero e
 * "grátis"; frete já grátis ou "a combinar" fica como está, e o pedido não gasta o uso do cupom (autorrevisão, B-1/B-2).
 */
function couponShipping(o: { priceCents: number; priceStatus: "quoted" | "free" | "not_quoted" }, freeShipping: boolean) {
  const noEffect = freeShippingNoEffect(o);
  const freeByCoupon = freeShipping && !noEffect;
  /** por que o cupom de frete grátis NÃO foi aplicado (a equipe vê no pedido; "a combinar" também vira aviso na revisão) */
  const notApplied = freeShipping ? noEffect : null;
  return { freeByCoupon, notApplied, shippingCents: freeByCoupon ? 0 : o.priceCents, priceStatus: freeByCoupon ? "free" as const : o.priceStatus };
}
export type CheckoutReview = Awaited<ReturnType<typeof getCheckoutReview>>;

/**
 * Cliente do pedido. COM sessão: a própria conta, atualizada com os dados que ela digitou. SEM sessão (R-87, decisão do
 * dono): um cliente existente NUNCA é alterado — quem comprou pode não ser o dono do e-mail; os dados ficam só no pedido
 * (`customer_snapshot`, `shipping_address`). `linked`: o cliente já ligado (orçamento), também sem alteração.
 */
async function upsertCustomer(tx: Tx, input: CheckoutInput, customerId: string | null, linked: string | null = null) {
  if (customerId) {
    // LGPD, PR-L2 (§14.5): conta anonimizada no meio da compra → falha (nunca grava os dados digitados num cadastro excluído)
    return tx.customer.update({ where: { id: customerId, deletedAt: null }, data: { name: input.name, phone: input.phone, ...(input.document ? { document: input.document, documentType: input.document.length > 11 ? "cnpj" : "cpf" } : {}) } });
  }
  if (!linked) {
    // LGPD, PR-L2 (§14.5, corrida): FOR SHARE espera a anonimização em curso; depois dela o e-mail mudou e a linha não casa mais →
    // o pedido nasce num cadastro NOVO com o e-mail real, nunca preso ao cadastro excluído
    const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM customers WHERE email = ${input.email} AND deleted_at IS NULL FOR SHARE`;
    if (row) return tx.customer.findUniqueOrThrow({ where: { id: row.id } });
  }
  const existing = linked ? await tx.customer.findUnique({ where: { id: linked } }) : await tx.customer.findUnique({ where: { email: input.email } });
  if (existing) return existing;
  return tx.customer.create({ data: { email: input.email, name: input.name, phone: input.phone, isGuest: true, ...(input.document ? { document: input.document, documentType: input.document.length > 11 ? "cnpj" : "cpf" } : {}) } });
}

/**
 * Cria o pedido. Transação única: valida → recalcula → grava pedido e itens (com snapshots) → reserva estoque.
 * Qualquer falha desfaz tudo (sem pedido órfão, sem reserva órfã). Idempotente por `idempotencyKey`.
 */
/**
 * Revisão do PR #78 (M-1): a composição que decidiu O QUE TRAVAR foi lida antes da trava. Depois de travar o kit e as peças, ela é lida
 * de novo: se apareceu peça fora do conjunto travado (peça nova no kit, kit que passou a "estoque pelas peças") ou kit que ficou sem
 * composição, recusa sem gravar nada — senão a peça nova seria reservada sem trava (a corrida do R-135 de volta). Com o kit travado,
 * a composição não muda mais até o fim da transação: `setBundleItems` trava o kit antes de gravar (2ª revisão, B-1n — antes, esvaziar
 * a composição não inseria nada e não esperava).
 */
async function assertKitPartsUnchanged(tx: Prisma.TransactionClient, productIds: readonly string[], before: { partIds: string[]; kitsWithoutParts: string[] }) {
  const again = await kitParts(tx, productIds);
  const locked = new Set([...productIds, ...before.partIds]);
  if (again.partIds.some((id) => !locked.has(id)) || again.kitsWithoutParts.some((id) => !before.kitsWithoutParts.includes(id)))
    throw new CheckoutBlockedError(["A composição de um kit mudou enquanto o pedido era feito. Tente de novo."]);
}

/** R-238: o que o cliente lê de um kit à venda sem as peças informadas (texto aprovado pelo dono, 28/12). */
const kitUnavailable = (name: string) => `${name}: indisponível no momento. Tire este kit do carrinho para continuar ou fale com a gente no WhatsApp.`;

/** Os problemas das linhas, já por extenso; o kit sem peças tem o texto dele (o carrinho o mostra como sem estoque). */
async function lineIssues(lines: Awaited<ReturnType<typeof getCart>>["lines"]): Promise<string[]> {
  if (!lines.some((l) => l.problems.length)) return [];
  const offers = new Map((await db.productOffer.findMany({ where: { id: { in: lines.map((l) => l.offerId) } }, select: { id: true, productId: true } })).map((o) => [o.id, o.productId]));
  const withoutParts = new Set((await kitParts(db, [...offers.values()])).kitsWithoutParts);
  return [...new Set(lines.flatMap((l) => (l.problems.length && withoutParts.has(offers.get(l.offerId)!)
    ? [kitUnavailable(l.productName)] : l.problems.map((p) => `${l.productName} (${l.offerLabel}): ${p.message}`))))];
}

/** R-227: a linha travada inclui as PEÇAS — kit com peça excluída não está mais disponível. Só lê a composição quando há excluído. */
async function usesDeleted(tx: Prisma.TransactionClient, productId: string, excluidos: ReadonlySet<string>) {
  if (excluidos.has(productId)) return true;   // o próprio item: nem lê a composição (de um excluído ela não se lê)
  return excluidos.size > 0 && [...(await physicalNeeds(tx, [{ productId, baseUnits: 1 }])).keys()].some((id) => excluidos.has(id));
}

/** `partner` (Arq 51): o parceiro do cookie, conferido por quem chama (`currentPartner`); revalidado aqui sob a trava do cupom. */
export async function placeOrder(cartToken: string, customerId: string | null, raw: unknown, partner: PartnerContext | null = null): Promise<CheckoutResult> {
  const input = checkoutInputSchema.parse(raw);

  if (input.idempotencyKey) {
    const existing = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true, number: true, totalCents: true, placedWithoutAccount: true } });
    if (existing) return { orderId: existing.id, orderNumber: String(existing.number), totalCents: existing.totalCents, reused: true, withoutAccount: existing.placedWithoutAccount };
  }

  try {
    return await orderFromCart(cartToken, customerId, input, partner);
  } catch (e) {
    // R-231: o envio que chega depois de o primeiro esvaziar o carrinho falha em qualquer passo; sendo o mesmo envio, vai para o pedido
    // só nas recusas da loja: falha de banco sai como veio, sem pedir outra conexão (a espera já tem fim, R-230b)
    const made = e instanceof DomainError ? await orderFromEmptiedCart(db, cartToken, customerId, input).catch(() => null) : null;
    if (made) return made;
    throw e;
  }
}

async function orderFromCart(cartToken: string, customerId: string | null, input: CheckoutInput, partner: PartnerContext | null): Promise<CheckoutResult> {
  const view = await getCart(cartToken, customerId, partner);
  if (view.lines.length === 0) throw new CheckoutBlockedError(["Seu carrinho está vazio."]);
  const issues = await lineIssues(view.lines);
  if (issues.length) throw new CheckoutBlockedError(issues);
  const minOrderCents = await getSetting<number>("checkout.min_order_cents", checkoutConfig.minOrderCentsFallback);

  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  const now = new Date();

  // FRETE: recotado aqui, com as medidas reais e o CEP informado. O navegador só mandou o identificador.
  const { packages, subtotalCents: cartSubtotal } = await packagesForCart(cartToken);
  const chosen = await resolveSelectedOption(input.address.zip, packages, cartSubtotal, input.shippingOptionId, await activePickupFacts(cartToken));
  const pickupExpress = chosen.providerId === PICKUP_EXPRESS_PROVIDER;
  // plano §2.3: sem o aceite gravado não há pedido de retirada expressa (a tela já exige; o servidor não confia nela)
  if (pickupExpress && input.pickupTermsAccepted !== true) throw new ValidationError("Marque \"Entendi como funciona a retirada por aplicativo\" para continuar.", "pickup_terms");

  let createdOrderId = "";
  let recusadas: GuestHoldOver[] = [];   // R-230: o rastro da recusa é gravado depois da transação, sem pedir outra conexão com ela aberta
  try {
    const out = await db.$transaction(async (tx): Promise<CheckoutResult> => {
      // R-231: um envio do carrinho por vez — a linha fica travada até o fim e os itens são lidos depois. O cadastro é pego ANTES: a
      // anonimização trava o cadastro e depois apaga o carrinho, e a ordem tem de ser a mesma. Sem sessão (R-242), o do e-mail digitado.
      // Trava LEVE nos dois: a mais forte trocaria a ordem com a compra com conta, que atualiza o cadastro depois de travar os produtos
      if (customerId) await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId}::uuid FOR KEY SHARE`;
      else await tx.$queryRaw`SELECT id FROM customers WHERE email = ${input.email} AND deleted_at IS NULL FOR KEY SHARE`;
      await tx.$queryRaw`SELECT id FROM carts WHERE session_token = ${cartToken} FOR UPDATE`;
      const cart = await tx.cart.findUnique({ where: { sessionToken: cartToken }, include: { items: { include: { offer: { include: { product: true } } } } } });
      if (!cart || cart.items.length === 0) {
        const made = await orderFromEmptiedCart(tx, cartToken, customerId, input);
        if (made) return made;
        throw new CheckoutBlockedError(["Seu carrinho está vazio."]);
      }

      // trava os produtos envolvidos (ordem determinística) antes de recalcular disponibilidade — R-135: também as PEÇAS dos kits de
      // estoque pelas peças (o que será reservado), senão duas compras leem a mesma última peça como livre
      const productIds = [...new Set(cart.items.map((i) => i.offer.productId))];
      const kp = await kitParts(tx, productIds);
      const semComposicao = cart.items.find((i) => kp.kitsWithoutParts.includes(i.offer.productId));
      if (semComposicao) throw new CheckoutBlockedError([kitUnavailable(semComposicao.offer.product.name)]);
      const excluidos = await lockProductRows(tx, [...productIds, ...kp.partIds]);
      await assertKitPartsUnchanged(tx, productIds, kp);

      const items: Prisma.OrderItemCreateManyOrderInput[] = [];
      let subtotalCents = 0;
      for (const item of cart.items) {
        const { offer } = item; const p = offer.product;
        const label = `${p.name} (${offer.label})`;
        if (p.status !== "active" || p.deletedAt || (await usesDeleted(tx, p.id, excluidos))) throw new CheckoutBlockedError([`${label}: produto não está mais disponível.`]);
        if (!offer.isActive) throw new CheckoutBlockedError([`${label}: opção de embalagem não está mais disponível.`]);
        if (item.quantity < offer.minQty || (item.quantity - offer.minQty) % offer.qtyStep !== 0) throw new CheckoutBlockedError([`${label}: quantidade inválida para esta opção.`]);

        // PREÇO SEMPRE RESOLVIDO AQUI (o navegador não envia preço algum)
        const price = await resolveUnitPrice({ offerId: offer.id, channelCode: "site", quantity: item.quantity }, tx);
        const baseUnits = item.quantity * offer.packQty;

        if (!p.allowBackorder) {
          const stock = await getStock(p.id, tx);
          if (baseUnits > stock.available) throw new CheckoutBlockedError([`${label}: esta quantidade não está mais disponível em estoque. Ajuste no carrinho.`]);
        }
        subtotalCents += price.lineTotalCents;
        items.push({
          productId: p.id, offerId: offer.id, skuSnapshot: p.sku, nameSnapshot: p.name, offerLabelSnapshot: offer.label,
          packQtySnapshot: offer.packQty, quantity: item.quantity, baseUnits,
          unitPriceCents: price.unitPriceCents, totalCents: price.lineTotalCents,
          // R-129: kit grava a soma dos custos dos componentes (NULL se faltar algum — nunca zero), lida nesta transação
          unitCostSnapshotCents: await saleUnitCostAt(p, now, tx),
          // 26A.4: de onde veio o preço (mesmo cálculo acima — nada recalculado) → desempenho real de promoções
          priceSource: price.source, promotionId: price.promotionId, regularUnitPriceCents: price.regularPriceCents,
        });
      }

      let discountCents = 0; let couponCode: string | null = null; let freeShipping = false;
      // R-147: trava o(s) cupom(ns) e conta os usos nesta transação; R-146: o cliente do cupom é o da SESSÃO (sem sessão, o cupom com
      // limite por cliente não vale — nunca o `cart.customerId` de uma sessão antiga nem o cliente do e-mail). Arq 51: a MESMA regra do
      // carrinho e da revisão decide qual desconto vale (o MAIOR, empate = parceiro); o parceiro pausado agora não dá desconto nem marca
      const d = await resolveOrderDiscount({ typedCode: cart.couponCode, partner: partner ? { id: partner.id, couponCode: partner.couponCode } : null, subtotalCents, customerId, at: now, client: tx, lock: true, shipping: chosen });
      if (d.applied) { discountCents = d.applied.discountCents; couponCode = d.applied.code; freeShipping = d.applied.freeShipping; }
      const partnerMark = partner && d.partnerActive ? { partnerId: partner.id, partnerName: partner.name } : null;
      const min = { subtotalCents, discountCents, partnerDiscount: !!d.applied?.partner };   // C-1: o desconto do parceiro não conta para o mínimo
      if (belowOrderMinimum(min, minOrderCents)) throw new CheckoutBlockedError([belowMinimum(min, minOrderCents)]);

      const ship = couponShipping(chosen, freeShipping);              // R-148
      // frete grátis sem frete a zerar: o uso não é gasto, e o pedido registra o cupom e o motivo para a equipe (2ª passada, B-1)
      // r250 M-2: com o parceiro, o desconto dele já entrou no lugar (`typedNoEffect`) e o `couponCode` é o dele — só registra o digitado
      const couponNotApplied = d.typedNoEffect ?? (ship.notApplied && couponCode ? { code: couponCode, reason: ship.notApplied } : null);
      // dono, 20/12: o digitado perdeu para o do parceiro — não gasta uso (o resgate é o do `couponCode`); fica o registro para a equipe
      const couponOutweighed = d.typedOutweighed ? { code: d.typedOutweighed.code, savingsCents: d.typedOutweighed.savingsCents } : null;
      if (ship.notApplied) couponCode = null;
      const shippingCents = ship.shippingCents;
      const totalCents = subtotalCents - discountCents + shippingCents;
      // R-181: R$ 0,00 não tem como ser pago (o Checkout Pro recusa) — recusa antes de gravar: o cupom não é gasto e nada é reservado
      if (totalCents <= 0) throw new CheckoutBlockedError([nothingToPay(ship.priceStatus)]);
      // o cliente revisou valores do servidor; se algo mudou desde então, recusa (nada é gravado) em vez de cobrar diferente
      const changed = compareWithExpected(input.expected, { lines: items.map((i) => ({ offerId: i.offerId!, quantity: i.quantity, unitPriceCents: i.unitPriceCents })), shippingCents, totalCents, partnerDiscount: !!d.applied?.partner });
      if (changed) throw changed;

      const customer = await upsertCustomer(tx, input, customerId);

      const order = await tx.order.create({
        data: {
          channelId: site.id, customerId: customer.id, status: "awaiting_payment", source: "site",
          placedWithoutAccount: !customerId,                       // R-87: sem sessão, a conta não prova quem comprou
          idempotencyKey: input.idempotencyKey ?? null,
          subtotalCents, discountCents, shippingCents, taxCents: 0, totalCents, couponCode,
          // Arq 51: marca de origem CONGELADA (parceiro + foto do nome) e se o desconto deste pedido foi o do parceiro
          ...(partnerMark ? { ...partnerMark, partnerDiscount: !!d.applied?.partner && couponCode !== null } : {}),
          customerSnapshot: { name: input.name, email: input.email, phone: input.phone, document: input.document },
          shippingAddress: { recipient: input.address.recipient ?? input.name, zip: input.address.zip, street: input.address.street, number: input.address.number, complement: input.address.complement ?? null, district: input.address.district, city: input.address.city, state: input.address.state },
          shippingSelected: { provider: chosen.providerId, serviceCode: chosen.serviceCode, displayName: chosen.displayName, costCents: chosen.priceCents,
            /** "quoted" | "free" | "not_quoted": distingue frete grátis real de frete ainda não cotado. */
            priceStatus: ship.priceStatus, etaDays: chosen.etaDays, estimated: chosen.estimated, provisional: chosen.priceStatus === "not_quoted",
            // R-183: prazo de despacho mostrado na revisão (mesma regra), gravado para a página do pedido e os e-mails
            // retirada expressa: sem despacho (o prazo é o do cartão); o aceite fica aqui e na linha da retirada (plano §2.3)
            dispatchDays: pickupExpress ? null : await dispatchDaysFor(items.map((i) => i.productId), tx),
            ...(pickupExpress ? { pickupTermsAcceptedAt: now.toISOString(), priceLabel: chosen.priceLabel ?? null } : {}),
            // R-148: frete zerado pelo cupom — o valor cotado fica para a equipe (custo do envio), o cliente não paga
            ...(ship.freeByCoupon ? { freeByCoupon: true, quotedCents: chosen.priceCents } : {}),
            // R-190: frete grátis com teto — quanto a loja pagou e o valor cotado (o cliente paga `costCents`; o estorno usa `shipping_cents`)
            ...(chosen.storeSubsidyCents ? { storeSubsidyCents: chosen.storeSubsidyCents, fullPriceCents: chosen.priceCents + chosen.storeSubsidyCents } : {}),
            ...(couponNotApplied ? { couponNotApplied } : {}), ...(couponOutweighed ? { couponOutweighed } : {}) },
          notesCustomer: input.notes ?? null,
          items: { createMany: { data: items } },
        },
      });

      // endereço salvo na conta (evita repedir na próxima compra) — só COM sessão: sem ela, o endereço é só do pedido (R-87)
      if (customerId) {
        const addr = order.shippingAddress as Record<string, string>;
        const already = await tx.address.findFirst({ where: { customerId: customer.id, zip: addr.zip, number: addr.number } });
        if (!already) await tx.address.create({ data: { customerId: customer.id, recipient: addr.recipient, zip: addr.zip, street: addr.street, number: addr.number, complement: addr.complement ?? null, district: addr.district, city: addr.city, state: addr.state, isDefault: true } });
      }

      // RESERVA na mesma transação — pedido e reserva nascem juntos ou nenhum dos dois existe.
      // Quantidades são AGREGADAS por produto: duas ofertas do mesmo produto (100 e 1.000 un.) geram
      // uma única reserva, respeitando o índice único (order_id, product_id) WHERE status = 'active'.
      const expiresAt = new Date(Date.now() + checkoutConfig.reservationTtlMinutes * 60_000);
      // R-135: o que reservar fisicamente (kit de estoque pelas peças → as peças) vem da fonte única do estoque, a mesma do orçamento
      const needByProduct = await physicalNeeds(tx, items.map((it) => ({ productId: it.productId, baseUnits: it.baseUnits })));
      // RG-2 (Revisor Geral, 31/10): a encomenda vale POR ITEM. Antes, um item de prateleira no carrinho impedia o item sob encomenda
      // sem estoque ("todos os itens precisam permitir"): venda perdida em laço. Agora o produto físico pode passar do livre só se TODO
      // item do carrinho que o usa aceita encomenda (o próprio produto, ou o kit que o tem como peça)
      const itemsBackorder = new Map<string, boolean>();
      for (const it of items) {
        const itemBackorder = cart.items.find((c) => c.offerId === it.offerId)!.offer.product.allowBackorder;
        for (const pid of (await physicalNeeds(tx, [{ productId: it.productId, baseUnits: 1 }])).keys()) itemsBackorder.set(pid, (itemsBackorder.get(pid) ?? true) && itemBackorder);
      }
      for (const [productId, quantity] of [...needByProduct].sort(([a], [b]) => a.localeCompare(b))) {
        const stock = await getStock(productId, tx);
        // retirada expressa: reconferido com os produtos travados — encomenda não sai em 60 min, mesmo que o item aceite venda sem estoque
        if (pickupExpress && quantity > stock.available) throw new CheckoutBlockedError(["Um item acabou de sair do estoque físico e a retirada expressa não vale mais para este pedido. Volte e escolha outra entrega."]);
        // revisão do PR #78 (B-2): vender sem estoque exige também a regra da PEÇA (a do gatilho) — sem isso, o gatilho recusava com erro cru.
        // R-188: a regra é a de `mayExceedStock`, a MESMA que o carrinho, a página e a vitrine usam (`sellCeiling`)
        const partBackorder = (await tx.product.findUnique({ where: { id: productId }, select: { allowBackorder: true } }))?.allowBackorder ?? false;
        if (quantity > stock.available && !mayExceedStock(itemsBackorder.get(productId) ?? false, partBackorder)) throw new InsufficientStockError(productId, stock.available, quantity);
        await tx.stockReservation.create({ data: { productId, orderId: order.id, customerId: customer.id, quantity, expiresAt } });
      }
      // R-180: sem conta, os pedidos não pagos seguram juntos só parte da prateleira (os produtos já estão travados; a soma inclui esta reserva)
      if (!customerId) {
        const over = await guestShelfHold(tx, cart.items.map((c) => ({ productId: c.offer.productId, minQty: c.offer.minQty, packQty: c.offer.packQty })), { own: needByProduct });
        if (over.length) { recusadas = over; throw new CheckoutBlockedError(over.map(guestHoldMessage)); }
      }

      if (pickupExpress) await createPickupHandoff(tx, order.id, now);
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      // R-87: o carrinho só é ligado à conta COM sessão (senão a dona do e-mail herdaria o carrinho de quem comprou ao entrar)
      await tx.cart.update({ where: { id: cart.id }, data: { couponCode: null, lastOrderId: order.id, ...(customerId ? { customerId: customer.id } : {}) } });
      if (couponCode) await tx.couponRedemption.create({ data: { couponId: (await tx.coupon.findUniqueOrThrow({ where: { code: couponCode } })).id, orderId: order.id, customerId: customer.id } });

      await audit({ actorType: customerId ? "customer" : "system", actorId: customerId ?? null, action: "order.placed", entityType: "order", entityId: order.id,
        after: { number: String(order.number), subtotalCents, discountCents, shippingCents, totalCents, items: items.length, shipping: optionId(chosen), shippingPriceStatus: chosen.priceStatus,
          ...(partnerMark ? { partner: partner!.slug, partnerDiscount: !!d.applied?.partner && couponCode !== null } : {}) } }, tx);

      createdOrderId = order.id;
      return { orderId: order.id, orderNumber: String(order.number), totalCents, reused: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 20_000 });
    // aviso "pedido recebido" só depois que a transação confirmou (Etapa 15); falha de e-mail não desfaz o pedido
    if (createdOrderId) await sendOrderEmail(createdOrderId, "order_placed").catch(() => undefined);
    return out;
  } catch (e) {
    // corrida de idempotência: outra requisição criou o pedido enquanto esta rodava — pela chave única (P2002) ou
    // porque, quando esta leu o carrinho, a primeira já o tinha consumido (duplo clique/retry → mesmo pedido, nunca erro)
    if (input.idempotencyKey && ((e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") || e instanceof CheckoutBlockedError)) {
      // como na busca antecipada: diz se o pedido gravado foi feito sem conta (conferência do delta dos baixos, BAIXA-1)
      const existing = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true, number: true, totalCents: true, placedWithoutAccount: true } });
      if (existing) return { orderId: existing.id, orderNumber: String(existing.number), totalCents: existing.totalCents, reused: true, withoutAccount: existing.placedWithoutAccount };
    }
    throw e;
  } finally {
    if (recusadas.length) await auditGuestHoldRefusal(recusadas, "checkout");
  }
}

/** Consulta pública do pedido criado (sem dados internos): usada na página de confirmação. */
export async function getOrderConfirmation(orderId: string) {
  const o = await db.order.findUnique({
    where: { id: orderId },
    select: { id: true, number: true, status: true, placedAt: true, subtotalCents: true, discountCents: true, shippingCents: true, totalCents: true, couponCode: true, partnerName: true, partnerDiscount: true, partner: { select: { display: true } }, customerSnapshot: true, shippingAddress: true, shippingSelected: true, notesCustomer: true,
      items: { select: { nameSnapshot: true, skuSnapshot: true, offerLabelSnapshot: true, packQtySnapshot: true, quantity: true, unitPriceCents: true, totalCents: true } },
      reservations: { select: { expiresAt: true, status: true }, where: { status: ReservationStatus.active }, orderBy: { expiresAt: "asc" }, take: 1 } },
  });
  if (!o) return null;
  const { reservations, ...rest } = o;
  return { ...rest, number: String(o.number), reservationExpiresAt: reservations[0]?.expiresAt ?? null };
}

// ------------------------------------------------------------------ conversão de orçamento (Etapa 16)
export const quoteOrderSchema = checkoutInputSchema.omit({ shippingOptionId: true, idempotencyKey: true, pickupTermsAccepted: true }).partial({ name: true, email: true, phone: true });

/**
 * Cria um pedido a partir de um orçamento aceito, reaproveitando as MESMAS regras do checkout:
 * validação de produto/oferta/quantidade, snapshots, reserva de estoque agregada por produto e
 * `awaiting_payment`. A diferença é a origem do preço: aqui vale o **preço negociado do orçamento**
 * (aprovado pelo administrador), não o preço de catálogo — por isso o total também é somado aqui.
 * Idempotente por `orders.quoteId` (único): converter duas vezes devolve o mesmo pedido.
 */
export async function placeOrderFromQuote(quoteId: string, raw: unknown, actor: { userId?: string } = {}): Promise<CheckoutResult> {
  if (!z.string().uuid().safeParse(quoteId).success) throw new NotFoundError("Orçamento");
  const existing = await db.order.findUnique({ where: { quoteId }, select: { id: true, number: true, totalCents: true } });
  if (existing) return { orderId: existing.id, orderNumber: String(existing.number), totalCents: existing.totalCents, reused: true };
  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  const now = new Date();

  const out = await db.$transaction(async (tx): Promise<CheckoutResult> => {
    // Revisão do trilho (A1): trava a LINHA do orçamento e lê itens/preços DENTRO da transação. Edição do painel e resposta do
    // cliente travam a mesma linha: esperam esta conversão (e depois a encontram convertida) ou terminam antes (e esta lê o
    // valor novo) — o pedido nunca sai com valores diferentes do orçamento. Conversão concorrente (clique duplo, outra aba)
    // espera aqui e devolve o MESMO pedido, em vez de esbarrar no índice único de `orders.quote_id`.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM quotes WHERE id = ${quoteId}::uuid FOR UPDATE`;
    if (!locked.length) throw new NotFoundError("Orçamento");
    const already = await tx.order.findUnique({ where: { quoteId }, select: { id: true, number: true, totalCents: true } });
    if (already) return { orderId: already.id, orderNumber: String(already.number), totalCents: already.totalCents, reused: true };
    const quote = await tx.quote.findUniqueOrThrow({ where: { id: quoteId }, include: { items: { include: { offer: { include: { product: true } } } } } });
    if (quote.status !== "accepted") throw new ValidationError("Só orçamentos aceitos pelo cliente viram pedido.", "status");
    if (quote.items.length === 0) throw new CheckoutBlockedError(["Orçamento sem itens."]);
    if (quote.items.some((i) => i.unitPriceCents == null)) throw new CheckoutBlockedError(["Há itens sem preço definido no orçamento."]);
    if (quote.items.some((i) => !i.offerId)) throw new CheckoutBlockedError(["Itens sem produto do catálogo precisam ser cadastrados antes da conversão."]);
    // R-73: com o Checkout Pro como única forma de pagamento, frete "a combinar" viraria pedido pago SEM o frete — define antes
    if (quote.shippingCents == null) throw new CheckoutBlockedError(["O orçamento está sem frete: reabra para análise, defina o frete (0 se for retirada ou por conta do cliente) e envie de novo para o cliente aprovar."]);
    const input = quoteOrderSchema.parse({ ...(raw as object), name: (raw as { name?: string }).name ?? quote.name, email: (raw as { email?: string }).email ?? quote.email, phone: (raw as { phone?: string }).phone ?? quote.phone });

    // R-135: trava os produtos do orçamento E as peças dos kits de estoque pelas peças (o que será reservado), em ordem de id
    const productIds = [...new Set(quote.items.map((i) => i.offer!.productId))];
    const kp = await kitParts(tx, productIds);
    const semComposicao = quote.items.find((i) => kp.kitsWithoutParts.includes(i.offer!.productId));
    if (semComposicao) throw new CheckoutBlockedError([`${semComposicao.offer!.product.name}: composição do kit não confirmada.`]);
    const excluidos = await lockProductRows(tx, [...productIds, ...kp.partIds]);
    await assertKitPartsUnchanged(tx, productIds, kp);

    const items: Prisma.OrderItemCreateManyOrderInput[] = [];
    let subtotalCents = 0;
    for (const qi of quote.items) {
      const offer = qi.offer!; const p = offer.product; const label = `${p.name} (${offer.label})`;
      if (p.status !== "active" || p.deletedAt || (await usesDeleted(tx, p.id, excluidos))) throw new CheckoutBlockedError([`${label}: produto não está mais disponível.`]);
      if (!offer.isActive) throw new CheckoutBlockedError([`${label}: opção de embalagem não está mais disponível.`]);
      const baseUnits = qi.quantity * offer.packQty;
      // RG-3/RG-5 (revisão do #184, A-1): a MESMA trava do carrinho — preço negociado ≤ 0 ou linha acima dos tetos não vira pedido (orçamento antigo incluído)
      const overLimit = lineLimitProblem({ unitPriceCents: qi.unitPriceCents!, quantity: qi.quantity, packQty: offer.packQty });
      if (overLimit) throw new CheckoutBlockedError([`${label}: ${overLimit}`]);
      if (!p.allowBackorder) {
        const stock = await getStock(p.id, tx);
        if (baseUnits > stock.available) {
          // revisão do PR #78 (B-6): kit pelas peças — diz QUAL peça falta (a equipe sabe o que repor)
          const falta: string[] = [];
          if (p.kind === "bundle" && p.bundleStockMode === "from_components")
            for (const b of await tx.bundleItem.findMany({ where: { bundleProductId: p.id }, include: { component: { select: { sku: true } } }, orderBy: { componentProductId: "asc" } }))
              if (baseUnits * b.quantity > (await getStock(b.componentProductId, tx)).available) falta.push(b.component.sku);
          throw new CheckoutBlockedError([`${label}: estoque insuficiente (disponível para ${Math.floor(stock.available / offer.packQty)} unidade(s))${falta.length ? `; falta a peça ${falta.join(", ")}` : ""}.`]);
        }
      }
      subtotalCents += qi.unitPriceCents! * qi.quantity;
      items.push({ productId: p.id, offerId: offer.id, skuSnapshot: p.sku, nameSnapshot: p.name, offerLabelSnapshot: offer.label, packQtySnapshot: offer.packQty,
        quantity: qi.quantity, baseUnits, unitPriceCents: qi.unitPriceCents!, totalCents: qi.unitPriceCents! * qi.quantity, priceSource: "quote",
        unitCostSnapshotCents: await saleUnitCostAt(p, now, tx) });   // R-129: kit = soma dos componentes
    }

    const discountCents = Math.min(quote.discountCents, subtotalCents);
    const shippingCents = quote.shippingCents;
    // R-102 (defesa em profundidade): o pedido sai EXATAMENTE com os valores que o cliente aprovou — sem a foto da aprovação
    // (aceito antes desta versão) ou com qualquer diferença (itens, desconto, frete, total), nada é criado
    const snap = quote.acceptedSnapshot as { totalCents?: number; discountCents?: number; shippingCents?: number; fingerprint?: string; items?: { id: string; quantity: number; unitPriceCents: number | null }[] } | null;
    // revisão do PR #43 (M2): também a impressão digital (descrição, produto e opção de cada item), não só números
    const fingerprint = quoteValuesFingerprint({ discountCents: quote.discountCents, shippingCents: quote.shippingCents, items: quote.items });
    const same = !!snap && snap.fingerprint === fingerprint && snap.totalCents === subtotalCents - discountCents + shippingCents && snap.discountCents === discountCents && snap.shippingCents === shippingCents
      && Array.isArray(snap.items) && snap.items.length === quote.items.length
      && quote.items.every((qi) => snap.items!.some((si) => si.id === qi.id && si.quantity === qi.quantity && si.unitPriceCents === qi.unitPriceCents));
    if (!same) throw new ValidationError("Os valores do orçamento não conferem com os aprovados pelo cliente. Reabra para análise e envie de novo para nova aprovação.", "status");
    // R-181: total R$ 0,00 viraria pedido impagável (o Checkout Pro recusa valor 0) — nada é gravado
    if (subtotalCents - discountCents + shippingCents <= 0) throw new ValidationError("O orçamento ficou em R$ 0,00 (o desconto cobre os itens e não há frete), e o pagamento online não aceita esse valor. Reabra para análise e ajuste os valores, ou combine a entrega com o cliente pelo WhatsApp.", "status");
    // R-102 (A2, decisão do dono): o frete do orçamento é um valor DEFINIDO pela equipe — 0 é retirada ou frete por conta do
    // cliente, nunca "Grátis". `quoted` mostra "R$ 0,00"; o frete grátis do checkout comum (`free`) não muda
    const shippingStatus = "quoted" as const;
    // R-87: o pedido de orçamento é público (sem sessão) — o cliente ligado pelo e-mail nunca é alterado e o pedido é marcado
    const customer = await upsertCustomer(tx, input as CheckoutInput, null, quote.customerId);
    const order = await tx.order.create({ data: {
      channelId: site.id, customerId: customer.id, status: "awaiting_payment", source: "quote", quoteId: quote.id, placedWithoutAccount: true,
      subtotalCents, discountCents, shippingCents, taxCents: 0, totalCents: subtotalCents - discountCents + shippingCents,
      customerSnapshot: { name: input.name, email: input.email, phone: input.phone, document: input.document ?? quote.document },
      shippingAddress: { recipient: input.address.recipient ?? input.name, zip: input.address.zip, street: input.address.street, number: input.address.number, complement: input.address.complement ?? null, district: input.address.district, city: input.address.city, state: input.address.state },
      shippingSelected: { provider: "quote", serviceCode: "negotiated", displayName: "Frete acordado no orçamento", costCents: shippingCents, priceStatus: shippingStatus, etaDays: null, estimated: true, provisional: false,
        // M3 da revisão do #190: o orçamento não mostra prazo de despacho ao cliente — o pedido grava "nenhum prazo prometido" (null) e os
        // e-mails não recalculam uma promessa que ele não viu (`orderDispatchDays`: null gravado = sem linha de prazo)
        dispatchDays: null },
      notesCustomer: input.notes ?? quote.message ?? null,
      items: { createMany: { data: items } },
    } });

    const expiresAt = new Date(Date.now() + checkoutConfig.reservationTtlMinutes * 60_000);
    // R-135: reserva o que é FÍSICO (kit de estoque pelas peças → as peças), pela mesma fonte do site; antes reservava o próprio kit,
    // que não tem estoque, e o banco recusava. "Vender sem estoque" é o da peça (a mesma regra do trigger)
    const needByProduct = await physicalNeeds(tx, items.map((it) => ({ productId: it.productId, baseUnits: it.baseUnits })));
    for (const [productId, quantity] of [...needByProduct].sort(([a], [b]) => a.localeCompare(b))) {
      const stock = await getStock(productId, tx);
      const backorder = (await tx.product.findUnique({ where: { id: productId }, select: { allowBackorder: true } }))?.allowBackorder ?? false;
      if (quantity > stock.available && !backorder) {
        // revisão do PR #78 (B-6): a recusa diz a peça (SKU e nome), não o id
        const part = await tx.product.findUnique({ where: { id: productId }, select: { sku: true, name: true } });
        throw new CheckoutBlockedError([`Peça ${part?.sku ?? productId} (${part?.name ?? "?"}): estoque insuficiente (disponível ${stock.available}, pedido ${quantity}).`]);
      }
      await tx.stockReservation.create({ data: { productId, orderId: order.id, customerId: customer.id, quantity, expiresAt } });
    }

    // SEC-01/F4: só converte se ainda está aceito (recusa/expiração concorrentes desfazem a transação inteira, pedido incluso)
    const converted = await tx.quote.updateMany({ where: { id: quote.id, status: "accepted" }, data: { status: "converted" } });
    if (converted.count !== 1) throw new ConflictError("O orçamento mudou durante a conversão (não está mais aceito). Recarregue e confira.", "status");
    await audit({ actorType: actor.userId ? "user" : "system", actorId: actor.userId ?? null, action: "quote.converted", entityType: "quote", entityId: quote.id,
      before: { status: quote.status }, after: { status: "converted", orderId: order.id, orderNumber: String(order.number), totalCents: subtotalCents - discountCents + shippingCents } }, tx);
    await audit({ actorType: actor.userId ? "user" : "system", actorId: actor.userId ?? null, action: "order.placed", entityType: "order", entityId: order.id,
      after: { number: String(order.number), source: "quote", quoteId: quote.id, subtotalCents, discountCents, shippingCents, items: items.length } }, tx);

    return { orderId: order.id, orderNumber: String(order.number), totalCents: subtotalCents - discountCents + shippingCents, reused: false };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 20_000 });

  if (!out.reused) await sendOrderEmail(out.orderId, "order_placed").catch(() => undefined);
  return out;
}
