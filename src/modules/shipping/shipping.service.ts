/**
 * FRETE — cotação no servidor. Regras:
 *  - provedores atrás da porta `ShippingProvider`, na ordem de `config/shipping.ts`;
 *  - Melhor Envio primeiro; se não estiver configurado, falhar ou estourar o timeout → fallback (tabela interna);
 *  - retirada sempre entra quando configurada;
 *  - nada é inventado: sem dados (CEP de origem, peso/dimensões, tabela) devolvemos `unavailable` com o motivo,
 *    e o checkout usa a entrega PROVISÓRIA ("a combinar"), como na Etapa 12;
 *  - a escolha do cliente é só um identificador; preço e prazo são sempre recotados no servidor.
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { shippingConfig } from "@config/shipping";
import { getSetting } from "@/modules/settings/settings.service";
import { MelhorEnvioProvider } from "@/integrations/shipping/melhorenvio/melhorenvio-provider";
import { InternalTableProvider } from "@/integrations/shipping/internal-table/internal-table-provider";
import { PickupProvider } from "@/integrations/shipping/pickup/pickup-provider";
import { PickupExpressProvider } from "@/integrations/shipping/pickup-express/pickup-express-provider";
import { pickupExpressStatus, pickupFactsForOffer, type PickupFacts } from "@/modules/pickup-express";
import type { ShippingOption, ShippingPackage, ShippingProvider } from "./ports/shipping-provider";
import { applyFreeShipping, freeShippingHighlight, getFreeShippingPolicy } from "./free-shipping";
import { OFFER_PACKAGE_FIELDS, PRODUCT_DIMENSION_FIELDS, offerPackage } from "./offer-package";

export type { ShippingOption } from "./ports/shipping-provider";

/** Frete NÃO cotado. priceCents 0 aqui é "ainda não calculado", não é frete grátis (priceStatus "not_quoted"). */
export const PROVISIONAL_OPTION: ShippingOption = { providerId: "provisional", serviceCode: "to_be_arranged", displayName: "A combinar após a confirmação", priceCents: 0, priceStatus: "not_quoted", etaDays: null, estimated: true, note: "Combinamos o envio e o valor com você antes do pagamento." };

/** Erro claro quando não há como cotar e a loja não autorizou pedidos "a combinar". */
export class ShippingUnavailableError extends ValidationError {
  constructor(reason: string) { super(`${reason} Não é possível finalizar a compra pelo site até que o frete esteja configurado — fale conosco para concluir o pedido.`, "shipping"); this.name = "ShippingUnavailableError"; }
}

/** Pedido sem cotação só é permitido se a loja habilitar explicitamente (padrão: não). */
export const allowUnquotedShipping = () => getSetting<boolean>("checkout.allow_unquoted_shipping", false);

export type QuoteResult = { options: ShippingOption[]; unavailableReason: string | null; usedFallback: boolean; originZip: string | null };

const registry: Record<string, () => ShippingProvider> = {
  melhorenvio: () => new MelhorEnvioProvider(),
  internal_table: () => new InternalTableProvider(),
  pickup: () => new PickupProvider(),
  // retirada expressa: registrada aqui, mas NÃO em `shippingConfig.providers` — roda fora do cache (`quoteShipping`), porque chave, estoque e horário valem na hora
  pickup_express: () => new PickupExpressProvider(),
};

export const zipSchema = z.string().trim().transform((v) => v.replace(/\D/g, "")).refine((v) => /^\d{8}$/.test(v), "CEP deve ter 8 dígitos");

type CacheEntry = { at: number; result: QuoteResult };
const cache = new Map<string, CacheEntry>();
const cacheKey = (zip: string, pkgs: ShippingPackage[], subtotal: number) => `${zip}|${subtotal}|${pkgs.map((p) => `${p.weightGrams}x${p.heightMm}x${p.widthMm}x${p.lengthMm}:${p.quantity}`).sort().join(",")}`;
export function clearShippingCache() { cache.clear(); }

/** CEP de origem configurado (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md A1). Placeholder conta como ausente. */
export async function getOriginZip(): Promise<string | null> {
  const raw = await getSetting<string>("store.origin_zip", "");
  const digits = (raw ?? "").replace(/\D/g, "");
  return /^\d{8}$/.test(digits) ? digits : null;
}

/** Monta os volumes do carrinho. Produto sem peso/dimensões (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md A2) impede cotação real. */
export async function packagesForCart(cartToken: string): Promise<{ packages: ShippingPackage[]; missingDimensions: string[]; subtotalCents: number }> {
  const { getCart } = await import("@/modules/cart/cart.service");
  const view = await getCart(cartToken);
  const packages: ShippingPackage[] = []; const missingDimensions: string[] = [];
  for (const line of view.lines) {
    const offer = await db.productOffer.findUnique({ where: { id: line.offerId }, select: { ...OFFER_PACKAGE_FIELDS, product: { select: { name: true, ...PRODUCT_DIMENSION_FIELDS } } } });
    if (!offer) continue;
    // R-216: um volume por pacote da linha — o do PACOTE preenchido no painel, senão unidade × pacote (config/shipping.ts: one_volume_per_item)
    const v = offerPackage(offer);
    if (!v) { missingDimensions.push(offer.product.name); continue; }
    packages.push({ weightGrams: v.weightGrams, heightMm: v.heightMm, widthMm: v.widthMm, lengthMm: v.lengthMm, quantity: line.quantity, unitPriceCents: line.unitPriceCents ?? 0 });
  }
  // R-209 (r224 ALTA-1): FALHA FECHADA — um item sem peso e medidas (nem da unidade nem do pacote) deixa o carrinho INTEIRO sem volume. Antes,
  // o item só saía da conta e o checkout cobrava o frete dos outros (frete a menos, sem aviso). Sem volume, a cotação não tem opção e o
  // pedido não fecha — ou sai "a combinar", se a loja ligou `checkout.allow_unquoted_shipping` —, a mesma saída do carrinho de item único.
  if (missingDimensions.length) return { packages: [], missingDimensions, subtotalCents: view.subtotalCents };
  return { packages, missingDimensions, subtotalCents: view.subtotalCents };
}

/** Frete estimado na PÁGINA DO PRODUTO (antes do carrinho): oferta + quantidade → volume, com a mesma regra de
 *  `packagesForCart`. Só oferta ativa de produto publicado; subtotal pelo preço do servidor (sem preço → 0, o que
 *  nunca vira frete grátis: a regra de frete grátis exige subtotal). O checkout recota tudo de novo. */
export async function quoteOfferShipping(destinationZipRaw: unknown, rawOfferId: unknown, rawQuantity: unknown): Promise<QuoteResult> {
  const offerId = z.string().uuid().parse(rawOfferId);
  const quantity = z.number().int().positive().max(100_000).parse(Number(rawQuantity));
  const offer = await db.productOffer.findFirst({ where: { id: offerId, isActive: true, product: { status: "active", deletedAt: null } },
    include: { product: { select: PRODUCT_DIMENSION_FIELDS } } });
  if (!offer) throw new ValidationError("Esta opção não está disponível.", "offer");
  if (quantity < offer.minQty || (quantity - offer.minQty) % offer.qtyStep !== 0) throw new ValidationError("Quantidade inválida para esta opção.", "quantity");
  const v = offerPackage(offer);                                           // R-216: pacote do painel, senão unidade × pacote
  if (!v) {
    return { options: [], unavailableReason: "Este produto ainda não tem peso e medidas cadastrados para calcular o frete.", usedFallback: false, originZip: await getOriginZip() };
  }
  const { resolveUnitPrice } = await import("@/modules/pricing/pricing.service");
  const unit = await resolveUnitPrice({ offerId, channelCode: "site", quantity }).then((r) => r.unitPriceCents).catch(() => 0);
  const pkg: ShippingPackage = { weightGrams: v.weightGrams, heightMm: v.heightMm, widthMm: v.widthMm, lengthMm: v.lengthMm, quantity, unitPriceCents: unit };
  // retirada expressa: a linha aparece só com a chave ligada e o item elegível; desligada, a estimativa fica como sempre foi (plano §2.2)
  const pickupFacts = (await pickupExpressStatus()).active ? await pickupFactsForOffer(offerId, quantity) : undefined;
  return quoteShipping(destinationZipRaw, [pkg], unit * quantity, pickupFacts);
}

/**
 * R-190 para a vitrine (Arq 23, PR B): a MESMA política que `quoteShipping` aplica, só para mostrar "a loja paga até X do frete a partir de Y"
 * na página do produto. `null` quando não há frete subsidiado (sem "a partir de" ou teto 0) — a página não mostra a linha.
 */
export async function publicFreeShippingPolicy(): Promise<{ capCents: number; freeAboveCents: number } | null> {
  return freeShippingHighlight(await getFreeShippingPolicy());
}

/**
 * Cotação com cache (config/shipping.ts) e fallback. Nunca lança por falha de provedor externo. R-190: o frete grátis com teto entra aqui,
 * DEPOIS do cache (o cache guarda o preço do provedor; a política é lida a cada chamada — mudar o teto vale na hora).
 */
export async function quoteShipping(destinationZipRaw: unknown, packages: ShippingPackage[], subtotalCents: number, pickupFacts?: PickupFacts): Promise<QuoteResult> {
  const quoted = await quoteProviders(destinationZipRaw, packages, subtotalCents);
  const options = quoted.options.length === 0 ? quoted.options : applyFreeShipping(quoted.options, subtotalCents, await getFreeShippingPolicy());
  // retirada expressa (plano §2.1/§2.3): só com os fatos do carrinho, no topo da lista e sem subsídio (é grátis); desligada ou inelegível, o resultado fica como antes
  const express = pickupFacts ? await registry.pickup_express().quote({ originZip: quoted.originZip ?? "", destinationZip: zipSchema.parse(destinationZipRaw), packages, subtotalCents, pickupFacts }).catch(() => [] as ShippingOption[]) : [];
  // M-3 da revisão do #214: se só a expressa existe, o motivo de não haver as outras entregas continua no resultado (a tela avisa ao lado da opção)
  return express.length ? { ...quoted, options: [...express, ...options] } : { ...quoted, options };
}

async function quoteProviders(destinationZipRaw: unknown, packages: ShippingPackage[], subtotalCents: number): Promise<QuoteResult> {
  const destinationZip = zipSchema.parse(destinationZipRaw);
  const originZip = await getOriginZip();
  if (!originZip) return { options: [], unavailableReason: "CEP de origem ainda não configurado pela loja.", usedFallback: false, originZip: null };
  if (packages.length === 0) return { options: [], unavailableReason: "Itens sem peso e medidas cadastrados.", usedFallback: false, originZip };

  const key = cacheKey(destinationZip, packages, subtotalCents);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < shippingConfig.quoteCacheTtlSeconds * 1000) return hit.result;

  const input = { originZip, destinationZip, packages, subtotalCents };
  const options: ShippingOption[] = []; let usedFallback = false;
  for (const id of shippingConfig.providers) {
    const provider = registry[id]?.(); if (!provider) continue;
    if (id === "internal_table" && options.some((o) => o.providerId === "melhorenvio")) continue; // fallback só quando o principal falha
    if (!(await provider.isConfigured())) continue;
    const got = await provider.quote(input).catch(() => [] as ShippingOption[]);
    if (got.length && id === "internal_table") usedFallback = true;
    options.push(...got);
  }
  options.sort((a, b) => a.priceCents - b.priceCents);
  const result: QuoteResult = { options, unavailableReason: options.length ? null : "Nenhuma transportadora disponível para este CEP no momento.", usedFallback, originZip };
  cache.set(key, { at: Date.now(), result });
  return result;
}

/** Recota e valida a escolha do cliente. Só `providerId:serviceCode` vem do navegador; preço nunca. */
export async function resolveSelectedOption(destinationZip: unknown, packages: ShippingPackage[], subtotalCents: number, selection: string | null | undefined, pickupFacts?: PickupFacts): Promise<ShippingOption> {
  const quote = await quoteShipping(destinationZip, packages, subtotalCents, pickupFacts);
  if (quote.options.length === 0) {
    // ausência de cotação NUNCA vira frete grátis: ou bloqueia a finalização, ou sai marcada como "a combinar"
    if (!(await allowUnquotedShipping())) throw new ShippingUnavailableError(quote.unavailableReason ?? "Não foi possível calcular o frete para este endereço.");
    return PROVISIONAL_OPTION;
  }
  if (!selection) throw new ValidationError("Escolha uma forma de entrega.", "shipping");
  const [providerId, ...rest] = String(selection).split(":");
  const serviceCode = rest.join(":");
  const found = quote.options.find((o) => o.providerId === providerId && o.serviceCode === serviceCode);
  if (!found) throw new ValidationError("A forma de entrega escolhida não está mais disponível. Escolha outra.", "shipping");
  return found;
}

export const optionId = (o: ShippingOption) => `${o.providerId}:${o.serviceCode}`;
