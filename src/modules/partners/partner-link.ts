/**
 * Link de parceiro — partes PURAS (sem banco, sem segredo): formato do apelido, destino seguro e o desvio do `?parceiro=` feito pelo
 * middleware. docs/03-funcionalidades/LINK_PARCEIRO.md §3.
 */
import { partnersConfig as P } from "@config/partners";

/** Apelido do link: minúsculas, números e hífen, 1 a 40, sem hífen nas pontas (o banco tem o mesmo CHECK). */
export const PARTNER_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** Normaliza o que veio na URL; formato inválido → null (o link segue sem nada e sem erro). */
export function normalizePartnerSlug(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  return PARTNER_SLUG.test(s) ? s : null;
}

/**
 * Destino depois do link: só caminho INTERNO da loja (evita open redirect). `//x`, `/\x`, esquema, controle, `/admin`, `/api` e o próprio
 * link → home. Mantém a consulta (ex.: `?q=pixel` e a campanha de um anúncio), sem o `parceiro`. O destino viaja CODIFICADO no cabeçalho do
 * redirecionamento (o nginx guarda ~4 KB de cabeçalhos da resposta): acima do teto perde só a consulta, nunca a página (r250 B-4; 1.500
 * pela r250-b N-2: com 2.000, os cabeçalhos da resposta chegavam a 3.987 bytes). As
 * conferências de segurança são as mesmas e vêm antes, sobre o caminho já normalizado.
 */
const MAX_RAW = 16_000, MAX_PATH = 500, MAX_ENCODED = 1_500;
export function safePartnerDest(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > MAX_RAW) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) return "/";
  let u: URL;
  try { u = new URL(raw, "http://loja.invalid"); } catch { return "/"; }
  if (u.origin !== "http://loja.invalid") return "/";
  // o `new URL` resolve "." e "..": "/x/..//evil.com" vira o caminho "//evil.com", que no redirecionamento é outro SITE
  if (u.pathname.startsWith("//")) return "/";
  if (/^\/(admin|api|_next)(\/|$)/i.test(u.pathname) || u.pathname === P.linkPath || u.pathname.startsWith(`${P.linkPath}/`)) return "/";
  if (u.pathname.length > MAX_PATH) return "/";
  u.searchParams.delete(P.queryParam);
  const q = u.searchParams.toString();
  const full = `${u.pathname}${q ? `?${q}` : ""}`;
  return encodeURIComponent(full).length <= MAX_ENCODED ? full : u.pathname;
}

/**
 * Middleware: página da loja com `?parceiro=<apelido>` → `/parceiro/<apelido>?para=<a mesma página sem o parâmetro>` (a rota grava o
 * cookie e volta). Fora da loja (`/admin`, `/api`, `/_next`, o próprio link) ou sem o parâmetro → null (nada muda). Apelido em formato
 * inválido → só tira o parâmetro (volta à página limpa, sem cookie e sem erro).
 */
export function partnerLinkRedirect(url: URL): URL | null {
  if (!url.searchParams.has(P.queryParam)) return null;
  if (/^\/(admin|api|_next)(\/|$)/i.test(url.pathname) || url.pathname === P.linkPath || url.pathname.startsWith(`${P.linkPath}/`)) return null;
  const slug = normalizePartnerSlug(url.searchParams.get(P.queryParam));
  const rest = new URLSearchParams(url.searchParams); rest.delete(P.queryParam);
  const dest = `${url.pathname}${rest.toString() ? `?${rest.toString()}` : ""}`;
  if (!slug) return new URL(safePartnerDest(dest), url.origin);
  const hop = new URL(`${P.linkPath}/${slug}`, url.origin);
  const safe = safePartnerDest(dest);
  if (safe !== "/") hop.searchParams.set("para", safe);
  return hop;
}
