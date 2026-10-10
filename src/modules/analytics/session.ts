/**
 * Sessão pseudônima de analytics (30 min, renovada a cada evento). Cookie próprio, httpOnly, sem vínculo
 * com cliente, pedido ou carrinho. Não é identificador de pessoa: métricas falam em "sessões", nunca em "pessoas".
 */
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { rateLimitIpKey } from "@/lib/client-ip";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, optedOut, type RequestContext } from "./collect";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Contexto para eventos do servidor (Server Actions). Cria/renova a sessão só se o visitante não recusou rastreio. */
export async function analyticsContext(opts: { create: boolean } = { create: true }): Promise<RequestContext> {
  const h = await headers(); const jar = await cookies();
  const optOut = optedOut(h);
  let sessionId = jar.get(SESSION_COOKIE)?.value ?? null;
  if (sessionId && !UUID.test(sessionId)) sessionId = null;                 // valor forjado é ignorado
  if (!optOut && opts.create) {
    sessionId = sessionId ?? randomUUID();
    jar.set(SESSION_COOKIE, sessionId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_TTL_SECONDS, secure: process.env.NODE_ENV === "production" && process.env.APP_ENV !== "e2e" });
  }
  let siteHost: string | null = null;
  try { siteHost = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").hostname; } catch { /* sem domínio */ }
  return { sessionId: optOut ? null : sessionId, userAgent: h.get("user-agent"), optOut, ip: rateLimitIpKey(h), siteHost };   // R-33: chave de limite de origem confiável, nunca gravada
}
