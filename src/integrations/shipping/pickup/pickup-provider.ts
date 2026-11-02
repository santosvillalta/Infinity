import type { ShippingProvider, ShippingOption } from "@/modules/shipping/ports/shipping-provider";
import { getSetting } from "@/modules/settings/settings.service";

/** Retirada no endereço da loja. Só existe se `store.pickup_address` estiver configurado (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md C6). */
export class PickupProvider implements ShippingProvider {
  id = "pickup";
  async isConfigured() {
    const a = await getSetting<string>("store.pickup_address", "");
    return !!a && !a.startsWith("[CONFIGURAR");
  }
  async quote(): Promise<ShippingOption[]> {
    if (!(await this.isConfigured())) return [];
    // decisão do dono (plano da retirada expressa, §10.11): o endereço só aparece na página do pedido, com o pagamento aprovado
    return [{ providerId: this.id, serviceCode: "pickup", displayName: "Retirar na loja", priceCents: 0, priceStatus: "free", etaDays: null, estimated: false, note: "O endereço aparece na página do pedido depois do pagamento aprovado" }];
  }
}
