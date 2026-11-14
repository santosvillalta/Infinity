/**
 * TOKENS do convite para avaliar (R-218 — docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md §2 e §4). Funções puras, nunca lançam.
 *  - Link de avaliar: `pedido . produto . validade(s) . assinatura` (HMAC-SHA256, segredo do servidor). Preso a UM pedido + UM produto, vence em
 *    `inviteTokenDays`. O "uso único" NÃO está aqui (o token não tem estado): está na tabela `product_review_invite_uses` (chave primária pedido+produto).
 *  - Link de descadastro: `pedido . assinatura`, SEM validade (o e-mail de meses atrás continua descadastrando). Só resolve o e-mail no servidor.
 *  - Código do e-mail normalizado (SHA-256, sem segredo desde o r230 M-2): o que `review_invite_optouts` guarda (nunca o e-mail). O formato antigo (HMAC) ainda é lido.
 * Rótulos distintos (`review-invite|`, `review-optout|`, `review-optout-email|`/`-v2|`) e `grant|` do `accessGrantMac`: um token nunca serve no lugar de outro
 * nem como permissão de pedido (`order|`).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { accessGrantMac, serverSecret } from "@/lib/access-grant";
import { productReviews as cfg } from "@config/product-feedback";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const INVITE = new RegExp(`^(${UUID})\\.(${UUID})\\.(\\d{10})\\.([A-Za-z0-9_-]{43})$`);
const OPTOUT = new RegExp(`^(${UUID})\\.([A-Za-z0-9_-]{43})$`);
const MAX_LEN = 200;

/** os dois lados já passaram pela regex (ASCII, 43 bytes): nunca lança */
function same(a: string, b: string) { const x = Buffer.from(a, "utf8"); const y = Buffer.from(b, "utf8"); return x.length === y.length && timingSafeEqual(x, y); }
const inviteMac = (orderId: string, productId: string, exp: number) => accessGrantMac(`review-invite|${orderId}|${productId}|${exp}`);

export function signInviteToken(orderId: string, productId: string, nowMs: number, ttlDays: number = cfg.inviteTokenDays): string {
  const o = orderId.toLowerCase(); const p = productId.toLowerCase();
  const exp = Math.floor(nowMs / 1000) + Math.round(ttlDays * 86_400);
  return `${o}.${p}.${exp}.${inviteMac(o, p, exp)}`;
}

export type InviteTokenCheck = { ok: true; orderId: string; productId: string; exp: number } | { ok: false; reason: "malformed" | "bad_signature" | "expired" };
export function verifyInviteToken(raw: unknown, nowMs: number): InviteTokenCheck {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_LEN) return { ok: false, reason: "malformed" };
  const m = INVITE.exec(raw);
  if (!m) return { ok: false, reason: "malformed" };
  const [, orderId, productId, expRaw, mac] = m as unknown as [string, string, string, string, string];
  const exp = Number(expRaw);
  if (!same(mac, inviteMac(orderId, productId, exp))) return { ok: false, reason: "bad_signature" };
  if (exp * 1000 > nowMs + cfg.inviteTokenDays * 86_400_000 + 60_000) return { ok: false, reason: "bad_signature" };    // prazo maior que o emitido → forjado
  if (exp * 1000 <= nowMs) return { ok: false, reason: "expired" };
  return { ok: true, orderId, productId, exp };
}

const optOutMac = (orderId: string) => accessGrantMac(`review-optout|${orderId}`);
export const signOptOutToken = (orderId: string) => { const o = orderId.toLowerCase(); return `${o}.${optOutMac(o)}`; };
/** o id do pedido, ou null (mal formado/adulterado) */
export function verifyOptOutToken(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_LEN) return null;
  const m = OPTOUT.exec(raw);
  if (!m) return null;
  return same(m[2]!, optOutMac(m[1]!)) ? m[1]! : null;
}

const normEmail = (email: string) => String(email).trim().toLowerCase();
/**
 * Código do e-mail na lista de descadastro (base64url, 43 caracteres): SHA-256 do e-mail normalizado, SEM segredo (r230 M-2): trocar o AUTH_SECRET não
 * reinscreve ninguém. Não é sigilo contra quem já tem o banco (o cadastro dos clientes está lá com o e-mail), é só "não guardar o e-mail onde não precisa".
 */
export const emailOptOutHash = (email: string) => createHash("sha256").update(`review-optout-email-v2|${normEmail(email)}`).digest("base64url");
/** Formato ANTIGO (HMAC com o segredo do servidor, PR #230): ainda é LIDO para respeitar linhas gravadas por ele; nunca mais é gravado. */
export const legacyEmailOptOutHash = (email: string) => createHmac("sha256", serverSecret()).update(`review-optout-email|${normEmail(email)}`).digest("base64url");
/** O que procurar na lista: o formato novo e o antigo. */
export const emailOptOutHashes = (email: string) => [emailOptOutHash(email), legacyEmailOptOutHash(email)];
