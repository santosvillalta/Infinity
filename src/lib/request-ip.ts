import { headers } from "next/headers";
import { resolveClientIp } from "./client-ip";

/** IP do cliente para rate limit (primeiro de x-forwarded-for). Nunca é gravado nem usado em analytics.
 *  ATENÇÃO: o primeiro valor de X-Forwarded-For é do visitante (forjável). Fluxos novos usam `trustedRequestIp`. */
export async function requestIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}

/**
 * IP de origem CONFIÁVEL (política explícita de `client-ip.ts`: CLIENT_IP_SOURCE/TRUSTED_PROXY_HOPS, normalizado — IPv6
 * equivalentes viram a mesma chave) ou null quando a infraestrutura não garante quem escreveu o header. Quem recebe null
 * NÃO cria chave comum ("desconhecido" trancaria todos os clientes): pula o limite por IP e fica com os outros limites.
 */
export async function trustedRequestIp(): Promise<string | null> {
  return resolveClientIp(await headers()).ip;
}
