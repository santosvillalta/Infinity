import type { ShippingProvider, ShippingOption, QuoteInput } from "@/modules/shipping/ports/shipping-provider";
import { env } from "@config/env";
import { PICKUP_EXPRESS_PRICE_HINT, PICKUP_EXPRESS_PRICE_LABEL } from "@config/pickup-express";
import { eligibility, pickupAddress, pickupClosedDates, pickupExpressStatus, pickupOptionText, pickupRegion, pickupRegionLine, PICKUP_EXPRESS_PROVIDER } from "@/modules/pickup-express";

/**
 * Retirada expressa por app (plano §2.1): sem cobrança da loja (a corrida é do cliente, decisão 15), só com a chave ligada, segredo, endereço configurado, CEP de SP capital e itens elegíveis. O endereço NUNCA vai no `note`.
 * Fica FORA do cache de cotação (`shipping.service`): chave, estoque e horário valem na hora. Sem `pickupFacts` (quem não passa o carrinho) a opção não existe.
 */
export class PickupExpressProvider implements ShippingProvider {
  id = PICKUP_EXPRESS_PROVIDER;
  async isConfigured() { return (await pickupExpressStatus()).active && !!(await pickupAddress()); }
  async quote(input: QuoteInput): Promise<ShippingOption[]> {
    const f = input.pickupFacts;
    if (!f || !(await this.isConfigured())) return [];
    const e = eligibility({ enabled: true, secret: env.PICKUP_CODE_SECRET, zip: input.destinationZip, packages: input.packages, inStock: f.inStock });
    const text = e.ok && f.complete ? pickupOptionText(new Date(), undefined, await pickupClosedDates()) : null;
    if (!text) return [];
    return [{ providerId: this.id, serviceCode: "express", displayName: "Retirada expressa — Uber, 99 ou motoboy", priceCents: 0, priceStatus: "free", etaDays: null, estimated: false, note: `${text.note.replace(/\.$/, "")}. ${pickupRegionLine(await pickupRegion())}. ${PICKUP_EXPRESS_PRICE_HINT}`, pickupClosed: text.closed, priceLabel: PICKUP_EXPRESS_PRICE_LABEL }];
  }
}
