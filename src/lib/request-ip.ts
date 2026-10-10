import { headers } from "next/headers";
import { rateLimitIpKey } from "./client-ip";

/** IP do cliente para rate limit (primeiro de x-forwarded-for). Nunca é gravado nem usado em analytics.
 *  ATENÇÃO: o primeiro valor de X-Forwarded-For é do visitante (forjável). Fluxos novos usam `trustedRequestIp`. */
export async function requestIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}

/**
 * Chave de limite por IP de origem CONFIÁVEL (`rateLimitIpKey`: política explícita CLIENT_IP_SOURCE/TRUSTED_PROXY_HOPS,
 * IPv6 normalizado, cauda do X-Forwarded-For). null SÓ quando não há política (`none`): aí quem chama pula o limite por IP
 * (chave comum trancaria todos). Header abusivo com política configurada NÃO vira null — cai no balde `ip-indisponivel`.
 */
export async function trustedRequestIp(): Promise<string | null> {
  return rateLimitIpKey(await headers());
}
