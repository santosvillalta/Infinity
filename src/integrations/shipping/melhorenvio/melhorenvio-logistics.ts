/**
 * Melhor Envio — capacidades LOGÍSTICAS (Etapa 25). INTEGRAÇÃO REAL PENDENTE, declarada com honestidade:
 *  - rastreio: a API do Melhor Envio rastreia ETIQUETAS compradas nela (identificadas pelo id da etiqueta no ME), não um
 *    código digitado no painel. O fluxo atual registra a expedição à mão (transportadora + código), sem comprar etiqueta
 *    pelo ME — então não há o identificador exigido. Endpoint e formato não foram validados com credencial nesta etapa.
 *  - etiqueta reversa: exige compra de etiqueta (chamada COBRADA) + endereços + contrato — fora do escopo sem credencial.
 * Por isso `capabilities` = false: o painel não oferece rastreio automático/etiqueta por aqui e nada é simulado.
 * Quando houver compra de etiqueta pelo ME, este adapter ganha `track()`/`createReturnLabel()` contra a API real.
 */
import { env } from "@config/env";
import type { LogisticsProvider } from "@/modules/shipping/ports/logistics-provider";

export class MelhorEnvioLogistics implements LogisticsProvider {
  id = "melhorenvio";
  displayName = "Melhor Envio";
  capabilities = { track: false, reverseLabel: false };
  isFixture = false;
  isConfigured() { return !!env.ME_CLIENT_SECRET; }
}
