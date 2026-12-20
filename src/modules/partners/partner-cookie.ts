/**
 * Cookie do clique no link de parceiro (docs/03-funcionalidades/LINK_PARCEIRO.md §3): `apelido.expira.assinatura`. Nenhum dado pessoal.
 * Assinado (HMAC-SHA256 com o segredo do servidor, rótulo `partner|`, separado das outras assinaturas) para que ninguém estique a
 * validade à mão; o apelido sozinho não dá nada além do que o próprio link público já dá. Forjado, adulterado ou vencido → null.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverSecret } from "@/lib/access-grant";
import { partnersConfig as P } from "@config/partners";
import { PARTNER_SLUG } from "./partner-link";

const mac = (slug: string, exp: number) => createHmac("sha256", serverSecret()).update(`partner|${slug}|${exp}`).digest("base64url").slice(0, 32);

export type PartnerClick = { slug: string; expiresAt: Date };

/** Valor do cookie para um clique agora, válido por `days` dias. */
export function encodePartnerCookie(slug: string, days: number, now = new Date()): { value: string; maxAge: number; expiresAt: Date } {
  if (!PARTNER_SLUG.test(slug)) throw new Error("apelido de parceiro inválido");
  const d = Math.min(Math.max(1, Math.floor(days)), P.maxCookieDays);
  const exp = Math.floor(now.getTime() / 1000) + d * 86_400;
  return { value: `${slug}.${exp}.${mac(slug, exp)}`, maxAge: d * 86_400, expiresAt: new Date(exp * 1000) };
}

/** Lê o cookie: só aceita formato certo, assinatura certa e dentro da validade (e nunca além do teto de dias). */
export function decodePartnerCookie(raw: string | null | undefined, now = new Date()): PartnerClick | null {
  if (!raw || raw.length > 120) return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null;
  const [slug, expText, sig] = parts;
  if (!PARTNER_SLUG.test(slug) || !/^\d{9,11}$/.test(expText)) return null;
  const exp = Number(expText);
  const nowSec = Math.floor(now.getTime() / 1000);
  if (exp <= nowSec || exp > nowSec + P.maxCookieDays * 86_400) return null;
  const want = Buffer.from(mac(slug, exp)); const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return { slug, expiresAt: new Date(exp * 1000) };
}

/** Opções do cookie (iguais na gravação e na limpeza). */
export const partnerCookieOptions = (maxAge: number) => ({ httpOnly: true, sameSite: "lax" as const, path: "/", maxAge, secure: process.env.NODE_ENV === "production" });
