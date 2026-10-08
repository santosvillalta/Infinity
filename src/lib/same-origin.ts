import { headers } from "next/headers";
import { env } from "@config/env";

/**
 * Defesa de CSRF para Server Actions sensíveis (SEC-01). O Next confere Origin × Host, mas aceita requisição SEM Origin
 * e confia em X-Forwarded-Host. Aqui a regra é estrita e independe de proxy: Origin PRESENTE e igual à origem pública
 * configurada (NEXT_PUBLIC_SITE_URL). Navegadores sempre mandam Origin em POST de Server Action; ausência = cliente
 * fora do navegador ou requisição forjada → recusa.
 */
export function isAllowedOrigin(origin: string | null | undefined, siteUrl: string = env.NEXT_PUBLIC_SITE_URL): boolean {
  if (!origin || origin === "null") return false;
  try { return new URL(origin).origin === new URL(siteUrl).origin; } catch { return false; }
}

export async function requestHasAllowedOrigin(): Promise<boolean> {
  return isAllowedOrigin((await headers()).get("origin"));
}
