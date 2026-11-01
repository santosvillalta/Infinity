import type { ShippingProvider, QuoteInput, ShippingOption } from "@/modules/shipping/ports/shipping-provider";
import { db } from "@/lib/db";

/**
 * Fallback obrigatório: tabela por faixa de CEP e peso, editável no painel (`shipping_methods.config`).
 * Sem faixas cadastradas NÃO inventa preço: devolve [] e o checkout cai em "a combinar".
 * config: { rules: [{ zipFrom, zipTo, maxWeightGrams, priceCents, etaDays? }], freeAboveCents? } — o `freeAboveCents` NÃO é lido aqui: o
 * frete grátis (com teto) é a política da loja, para todas as opções (`modules/shipping/free-shipping.ts`, R-190).
 */
type Rule = { zipFrom: string; zipTo: string; maxWeightGrams: number; priceCents: number; etaDays?: number | null };
type Config = { rules?: Rule[] };

export class InternalTableProvider implements ShippingProvider {
  id = "internal_table";
  private async method() { return db.shippingMethod.findFirst({ where: { provider: this.id, isActive: true } }); }
  async isConfigured() { return (((await this.method())?.config as Config | null)?.rules ?? []).length > 0; }

  async quote(input: QuoteInput): Promise<ShippingOption[]> {
    const method = await this.method();
    const cfg = (method?.config as Config | null) ?? {};
    const rules = cfg.rules ?? [];
    if (!method || rules.length === 0) return [];
    const weight = input.packages.reduce((s, p) => s + p.weightGrams * p.quantity, 0);
    const rule = rules.find((r) => input.destinationZip >= r.zipFrom && input.destinationZip <= r.zipTo && weight <= r.maxWeightGrams);
    if (!rule) return [];
    return [{ providerId: this.id, serviceCode: "table", displayName: method.displayName, priceCents: rule.priceCents, priceStatus: "quoted", etaDays: rule.etaDays ?? null, estimated: true, note: "Valor de tabela — confirmamos o envio depois" }];
  }
}
