import type { PickupFacts } from "@/modules/pickup-express";

/** Porta de frete. Adapters em src/integrations/shipping. Nenhum valor é inventado: provider sem dados devolve []. */
export type ShippingPackage = { weightGrams: number; heightMm: number; widthMm: number; lengthMm: number; quantity: number; unitPriceCents: number };
/** `pickupFacts`: só a retirada expressa lê (estoque e medidas do carrinho), fora do cache de cotação. */
export type QuoteInput = { originZip: string; destinationZip: string; packages: ShippingPackage[]; subtotalCents: number; pickupFacts?: PickupFacts };
/**
 * Origem do valor do frete — impede que "sem cotação" seja confundido com "frete grátis":
 *  - "quoted": preço calculado pelo provedor ou pela tabela configurada;
 *  - "free": zero DELIBERADO (regra de frete grátis, retirada) — venda com frete grátis de verdade;
 *  - "not_quoted": nenhum provedor cotou; zero aqui significa "ainda a combinar", nunca grátis.
 */
export type ShippingPriceStatus = "quoted" | "free" | "not_quoted";

export type ShippingOption = {
  providerId: string; serviceCode: string; displayName: string; priceCents: number; priceStatus: ShippingPriceStatus;
  /** null quando o provedor não informa prazo — nunca estimado por conta própria. */
  etaDays: number | null;
  /** true = não é cotação real (tabela interna/retirada/provisório); a interface avisa o cliente. */
  estimated: boolean;
  note?: string;
  /** R-190: quanto do frete cotado a loja paga (frete grátis com teto); o preço acima já vem descontado. Nunca vem de provedor. */
  storeSubsidyCents?: number;
  /** Retirada expressa fora do horário: o `note` já diz quando retirar; a tela repete o aviso antes de pagar (plano §2.3). */
  pickupClosed?: boolean;
  /** Rótulo próprio no lugar do preço, em toda tela (retirada expressa: "Corrida por sua conta", nunca o tratamento genérico de `priceStatus: "free"`). */
  priceLabel?: string;
};
export interface ShippingProvider {
  id: string;
  isConfigured(): Promise<boolean> | boolean;
  quote(input: QuoteInput): Promise<ShippingOption[]>;
}
