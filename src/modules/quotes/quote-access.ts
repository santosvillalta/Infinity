/**
 * SEC-01 — controle de acesso à visão PÚBLICA de orçamento (mesmo princípio de `orders/order-access.ts`).
 * Número + e-mail NÃO dão acesso (o número é sequencial; o e-mail é fácil de descobrir). Vale uma destas provas:
 *  - este navegador validou o código enviado ao e-mail do orçamento → permissão em cookie httpOnly, por orçamento,
 *    ASSINADA no servidor (HMAC) e com prazo (`customerAccount.quoteAccess.ttlHours`). A assinatura cobre o orçamento, o
 *    prazo e o DESTINATÁRIO da época (que não vai no cookie): trocar o e-mail do orçamento revoga as permissões emitidas;
 *  - a sessão da conta do cliente, com e-mail COMPROVADO, é a do e-mail ATUAL do orçamento.
 * O navegador nunca escolhe o que pode ver: o servidor confere estrutura, prazo e assinatura a cada leitura/ação.
 * Cookie malformado/adulterado é IGNORADO (nunca lança): o cliente sempre pode pedir um código novo.
 */
import { timingSafeEqual } from "node:crypto";
import { customerAccount } from "@config/customer-account";
import { accessGrantMac } from "@/modules/customers/customer-auth.service";

const C = customerAccount.quoteAccess;
export const QUOTES_COOKIE = C.cookie;
/**
 * Acesso de quem chama, já RESOLVIDO no servidor: `viewerEmail` = e-mail da sessão de consulta por código (SEC-01B,
 * `resolveQuoteViewerSession`); `customerEmail` = e-mail comprovado da conta; `grantCookie` = valor cru da permissão por
 * orçamento do SEC-01 (compatibilidade, conferida aqui contra o orçamento).
 */
export type QuoteAccess = { viewerEmail?: string | null; grantCookie?: string | null; customerEmail?: string | null };

/** id (UUID minúsculo) . expiração (segundos, 10 dígitos) . HMAC-SHA256 base64url (43 caracteres ASCII). Nada além. */
const GRANT = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{10})\.([A-Za-z0-9_-]{43})$/;
/** teto do valor do cookie: `maxQuotes` permissões de ~90 bytes cabem com folga; acima disso é lixo e é ignorado */
const MAX_COOKIE = 2048;

type Grant = { quoteId: string; exp: number; mac: string };
const recipientKey = (email: string) => email.trim().toLowerCase();
const sign = (quoteId: string, exp: number, recipient: string) => accessGrantMac(`quote|${quoteId}|${exp}|${recipientKey(recipient)}`);
/** os dois lados já passaram pela regex (ASCII, 43 bytes) — comprimento em bytes igual garantido; nunca lança */
function sameMac(a: string, b: string) {
  const x = Buffer.from(a, "utf8"); const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Estrutura e prazo (sem assinatura: ela depende do destinatário, conferido em `grantMatches`). Revisão do trilho (A4):
 * NÃO desduplica antes da assinatura — uma entrada forjada para o mesmo orçamento nunca esconde a válida; quem decide é a
 * assinatura de cada uma. `addQuoteGrant` mantém uma entrada por orçamento.
 */
function parse(raw: string | undefined | null, nowMs: number): Grant[] {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_COOKIE) return [];
  const out: Grant[] = [];
  for (const part of raw.split(",").slice(0, C.maxQuotes * 2)) {
    const m = GRANT.exec(part.trim());
    if (!m) continue;
    const exp = Number(m[2]);
    if (exp * 1000 <= nowMs) continue;                                   // vencida
    if (exp * 1000 > nowMs + C.ttlHours * 3_600_000 + 60_000) continue; // prazo maior que o emitido → forjada
    out.push({ quoteId: m[1], exp, mac: m[3] });
  }
  return out;
}

/** Este navegador tem permissão válida para ESTE orçamento, emitida para o destinatário ATUAL? */
export function grantMatches(raw: string | undefined | null, quote: { id: string; email: string }, nowMs = Date.now()): boolean {
  const id = quote.id.toLowerCase();
  return parse(raw, nowMs).some((g) => g.quoteId === id && sameMac(g.mac, sign(id, g.exp, quote.email)));
}

/** Novo valor do cookie com a permissão deste orçamento (renovada); mantém só entradas bem-formadas e no prazo; no máximo `maxQuotes`. */
export function addQuoteGrant(raw: string | undefined | null, quoteId: string, recipient: string, nowMs = Date.now()): string {
  const id = quoteId.toLowerCase();
  const exp = Math.floor(nowMs / 1000) + C.ttlHours * 3600;
  const keep = parse(raw, nowMs).filter((g) => g.quoteId !== id).map((g) => `${g.quoteId}.${g.exp}.${g.mac}`);
  return [...keep, `${id}.${exp}.${sign(id, exp, recipient)}`].slice(-C.maxQuotes).join(",");
}

export const QUOTE_VIEWER_COOKIE = customerAccount.quoteViewer.cookie;
export const quoteViewerCookieOptions = () => ({
  httpOnly: true, sameSite: "lax" as const, path: "/orcamento", maxAge: customerAccount.quoteViewer.ttlHours * 3600, secure: process.env.NODE_ENV === "production",
});

export const quoteCookieOptions = () => ({
  httpOnly: true, sameSite: "lax" as const, path: "/orcamento", maxAge: C.ttlHours * 3600, secure: process.env.NODE_ENV === "production",
});
