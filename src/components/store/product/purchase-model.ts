/**
 * Regras de APRESENTAÇÃO da compra na página de produto (24A.3B) — puro, testável.
 * Só ajuda o cliente a montar um pedido válido; a autoridade continua sendo o servidor
 * (`quoteOfferPrice`, `cart.addItem`, `quoteOfferShipping` revalidam tudo).
 */
import { formatBRL } from "@/lib/money";

export const MAX_QUANTITY = 100_000;

/**
 * Leva qualquer entrada para a quantidade válida mais próxima: ≥ mínimo, no passo, ≤ máximo — e ≤ `maxQty` (o estoque disponível,
 * `maxOrderableQuantity`; null/ausente = sem teto): o cliente não escolhe o que não existe. Com teto abaixo do mínimo devolve o mínimo
 * (quem chama já desabilita a compra: não há quantidade válida).
 */
export function snapQuantity(raw: number, minQty: number, qtyStep: number, maxQty?: number | null): number {
  const min = Math.max(1, minQty); const step = Math.max(1, qtyStep);
  const cap = Math.min(MAX_QUANTITY, maxQty ?? Number.POSITIVE_INFINITY);
  if (!Number.isFinite(raw) || raw <= min || cap < min) return min;
  const snapped = min + Math.round((Math.min(raw, cap) - min) / step) * step;
  return snapped > cap ? min + Math.floor((cap - min) / step) * step : snapped;
}

/** Botões −/+ andam exatamente um passo, sem sair da faixa (nem passar do estoque). */
export function stepQuantity(current: number, dir: 1 | -1, minQty: number, qtyStep: number, maxQty?: number | null): number {
  const here = snapQuantity(current, minQty, qtyStep, maxQty);
  const next = here + dir * Math.max(1, qtyStep);
  const cap = Math.min(MAX_QUANTITY, maxQty ?? Number.POSITIVE_INFINITY);
  return next < minQty ? Math.max(1, minQty) : next > cap ? here : next;
}

/** O texto de estoque ao cliente: o número quando é pouco, "Em estoque" quando é muito (o número real não vai ao navegador), nada na encomenda. */
export function stockLabel(v: { maxQuantity: number | null; plenty: boolean }, packQty: number, unit: { one: string; many: string }): string | null {
  return v.plenty ? "Em estoque" : availableText(v.maxQuantity, packQty, unit);
}

/** "3 unidades disponíveis" / "1 pacote disponível" — o que o cliente pode escolher (null = sem teto: não mostra). */
export function availableText(maxQuantity: number | null, packQty: number, unit: { one: string; many: string }): string | null {
  if (maxQuantity == null) return null;
  return `${maxQuantity.toLocaleString("pt-BR")} ${quantityNoun(maxQuantity, packQty, unit)} ${maxQuantity === 1 ? "disponível" : "disponíveis"}`;
}

/** O que o seletor conta: em pack (packQty > 1) conta PACOTES; em oferta unitária conta a própria unidade.
 *  É a mesma semântica do carrinho/pedido (`quantity` = nº de ofertas; unidades físicas = quantity × packQty). */
export function quantityNoun(quantity: number, packQty: number, unit: { one: string; many: string }): string {
  if (packQty > 1) return quantity === 1 ? "pacote" : "pacotes";
  return quantity === 1 ? unit.one : unit.many;
}

/** "2 × 100 unidades = 200 unidades" — pack é forma de venda do mesmo produto. */
export function physicalUnits(quantity: number, packQty: number, unit: { one: string; many: string }): string {
  const total = quantity * packQty;
  return `${total.toLocaleString("pt-BR")} ${total === 1 ? unit.one : unit.many}`;
}

/** Referência "≈ R$ 0,50 por unidade" num pack: SÓ exibição, derivada do preço que o servidor devolveu
 *  (nunca usada para cobrar). Sem pack (1 unidade) não há o que mostrar. */
export function perUnitLabel(packPriceCents: number, packQty: number, unit: { one: string }): string | null {
  if (packQty <= 1 || packPriceCents <= 0) return null;
  const centsPerUnit = packPriceCents / packQty;
  // abaixo de R$ 0,10 por unidade, 4 casas (senão viraria "R$ 0,00"); acima, 2 casas
  const value = (centsPerUnit / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: centsPerUnit < 10 ? 4 : 2 });
  return `≈ ${value} por ${unit.one}`;
}

/** Economia só quando o servidor indica promoção real (preço atual < regular). Percentual inteiro, para baixo. */
export function savingsPercent(unitPriceCents: number, regularPriceCents: number): number | null {
  if (!(regularPriceCents > 0) || unitPriceCents >= regularPriceCents) return null;
  return Math.floor(((regularPriceCents - unitPriceCents) / regularPriceCents) * 100);
}

/** Preço do frete: zero só é "Grátis" quando o servidor disse que é grátis; sem cotação é "a combinar". `priceLabel`: a opção diz o próprio rótulo (retirada expressa: a corrida é do cliente). */
export function shippingPriceLabel(o: { priceCents: number; priceStatus: "quoted" | "free" | "not_quoted"; priceLabel?: string | null }): string {
  if (o.priceLabel) return o.priceLabel;
  if (o.priceStatus === "free") return "Grátis";
  if (o.priceStatus === "not_quoted") return "A combinar";
  return formatBRL(o.priceCents);
}

export function etaLabel(days: number | null, estimated: boolean): string | null {
  if (days == null) return null;
  const base = days === 0 ? "no mesmo dia" : `até ${days} ${days === 1 ? "dia útil" : "dias úteis"}`;
  return estimated ? `${base} (estimativa)` : base;
}

/**
 * R-183: prazo PROMETIDO no checkout = despacho (o maior prazo dos itens) + transporte. Sem prazo de despacho, fica o do transporte
 * (`etaLabel`, como antes). Texto em minúscula para compor ("Prazo: …"). Sem prazo nenhum → null (nada inventado).
 * M2 da revisão do #190: o trecho da transportadora é dela, não da loja — com despacho, o total sai SEMPRE como "prazo estimado" (o
 * Melhor Envio devolve `estimated: false`, mas o prazo é da transportadora). Retirada: "pronto para retirar", nunca "despacho/envio".
 */
export function deliveryPromise(dispatchDays: number | null, etaDays: number | null, estimated: boolean, pickup = false): string | null {
  if (!dispatchDays || dispatchDays <= 0) return etaLabel(etaDays, estimated);
  if (pickup) return `pronto para retirar em até ${businessDays(dispatchDays)} depois do pagamento`;
  if (etaDays == null) return `despacho em até ${businessDays(dispatchDays)} depois do pagamento`;
  const parts = `despacho em até ${businessDays(dispatchDays)} + entrega ${etaDays === 0 ? "no mesmo dia do envio" : `em até ${businessDays(etaDays)}`}`;
  return `até ${businessDays(dispatchDays + etaDays)} depois do pagamento, prazo estimado (${parts})`;
}
/** "1 dia útil" / "N dias úteis". */
export const businessDays = (n: number) => `${n} ${n === 1 ? "dia útil" : "dias úteis"}`;

/** Máscara leve de CEP para digitação ("01310100" → "01310-100"). O servidor valida de verdade. */
export function formatZipInput(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}
