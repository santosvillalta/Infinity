/**
 * SEC-01 — controle de acesso à visão PÚBLICA de orçamento (mesmo princípio de `orders/order-access.ts`).
 * Número + e-mail NÃO dão acesso (o número é sequencial; o e-mail é fácil de descobrir). Vale uma destas provas:
 *  - este navegador validou o código enviado ao e-mail do orçamento → permissão em cookie httpOnly, por orçamento,
 *    ASSINADA no servidor (HMAC) e com prazo (`customerAccount.quoteAccess.ttlHours`); sem e-mail no cookie;
 *  - a sessão da conta do cliente, com e-mail COMPROVADO, é a do e-mail do orçamento.
 * O navegador nunca escolhe o que pode ver: o servidor confere a assinatura, o prazo e o orçamento a cada leitura/ação.
 */
import { customerAccount } from "@config/customer-account";
import { accessGrantMac } from "@/modules/customers/customer-auth.service";
import { timingSafeEqual } from "node:crypto";

const C = customerAccount.quoteAccess;
export const QUOTES_COOKIE = C.cookie;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type QuoteAccess = { grantedQuoteIds?: string[]; customerEmail?: string | null };

const sign = (quoteId: string, exp: number) => accessGrantMac(`quote|${quoteId.toLowerCase()}|${exp}`);
const sameMac = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

type Grant = { quoteId: string; exp: number; raw: string };
function parse(raw: string | undefined | null, nowMs: number): Grant[] {
  const out: Grant[] = [];
  for (const part of (raw ?? "").split(",").slice(-C.maxQuotes * 2)) {
    const [quoteId, expRaw, mac] = part.trim().split(".");
    if (!quoteId || !expRaw || !mac || !UUID.test(quoteId) || !/^\d{1,12}$/.test(expRaw)) continue;
    const exp = Number(expRaw);
    if (exp * 1000 <= nowMs) continue;                                   // vencida
    if (exp * 1000 > nowMs + C.ttlHours * 3_600_000 + 60_000) continue; // prazo maior que o emitido → forjada
    if (!sameMac(mac, sign(quoteId, exp))) continue;                     // assinatura inválida → ignorada
    out.push({ quoteId: quoteId.toLowerCase(), exp, raw: `${quoteId.toLowerCase()}.${exp}.${mac}` });
  }
  return out;
}

/** Orçamentos que ESTE navegador comprovou (assinatura válida e dentro do prazo). */
export function grantedQuoteIds(raw: string | undefined | null, nowMs = Date.now()): string[] {
  return [...new Set(parse(raw, nowMs).map((g) => g.quoteId))];
}

/** Novo valor do cookie com a permissão deste orçamento (renovada); descarta vencidas/inválidas; no máximo `maxQuotes`. */
export function addQuoteGrant(raw: string | undefined | null, quoteId: string, nowMs = Date.now()): string {
  const id = quoteId.toLowerCase();
  const exp = Math.floor(nowMs / 1000) + C.ttlHours * 3600;
  const keep = parse(raw, nowMs).filter((g) => g.quoteId !== id).map((g) => g.raw);
  return [...keep, `${id}.${exp}.${sign(id, exp)}`].slice(-C.maxQuotes).join(",");
}

export const quoteCookieOptions = () => ({
  httpOnly: true, sameSite: "lax" as const, path: "/orcamento", maxAge: C.ttlHours * 3600, secure: process.env.NODE_ENV === "production",
});
