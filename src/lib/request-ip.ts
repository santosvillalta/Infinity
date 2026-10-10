import { headers } from "next/headers";
import { rateLimitIpKey } from "./client-ip";

/**
 * Chave de limite por IP de origem CONFIÁVEL (`rateLimitIpKey`: política explícita CLIENT_IP_SOURCE/TRUSTED_PROXY_HOPS,
 * IPv6 normalizado, cauda do X-Forwarded-For). null SÓ quando não há política (`none`): aí quem chama pula o limite por IP
 * (chave comum trancaria todos). Header abusivo com política configurada NÃO vira null — cai no balde `ip-indisponivel`.
 * R-33: é a ÚNICA fonte de IP para limites da loja. O antigo `requestIp` (1º valor do X-Forwarded-For, escrito pelo
 * visitante; "local" sem header) foi removido. Nunca é gravado nem usado como identidade.
 */
export async function trustedRequestIp(): Promise<string | null> {
  return rateLimitIpKey(await headers());
}
