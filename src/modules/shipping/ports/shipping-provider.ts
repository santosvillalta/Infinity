/** Porta de frete. Adapters em src/integrations/shipping. Nenhum valor é inventado: provider sem dados devolve []. */
export type ShippingPackage = { weightGrams: number; heightMm: number; widthMm: number; lengthMm: number; quantity: number; unitPriceCents: number };
export type QuoteInput = { originZip: string; destinationZip: string; packages: ShippingPackage[]; subtotalCents: number };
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
};
export interface ShippingProvider {
  id: string;
  isConfigured(): Promise<boolean> | boolean;
  quote(input: QuoteInput): Promise<ShippingOption[]>;
}
