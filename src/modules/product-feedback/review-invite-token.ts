/**
 * TOKENS do convite para avaliar (R-218 — docs/03-funcionalidades/CONVITE_AVALIACAO_EMAIL.md §2 e §4). Funções puras, nunca lançam.
 *  - Link de avaliar: `pedido . produto . validade(s) . assinatura` (HMAC-SHA256, segredo do servidor). Preso a UM pedido + UM produto, vence em
 *    `inviteTokenDays`. O "uso único" NÃO está aqui (o token não tem estado): está na tabela `product_review_invite_uses` (chave primária pedido+produto).
 *  - Link de descadastro: `pedido . assinatura`, SEM validade (o e-mail de meses atrás continua descadastrando). Só resolve o e-mail no servidor.
 *  - HMAC do e-mail normalizado: o que `review_invite_optouts` guarda (nunca o e-mail).
 * Rótulos distintos (`review-invite|`, `review-optout|`, `review-optout-email|`) e `grant|` do `accessGrantMac`: um token nunca serve no lugar de outro
 * nem como permissão de pedido (`order|`).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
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

/** HMAC (base64url, 43 caracteres) do e-mail em minúsculas e sem espaços nas pontas. Segredo do servidor: trocar AUTH_SECRET muda o valor (doc §6). */
export const emailOptOutHash = (email: string) => createHmac("sha256", serverSecret()).update(`review-optout-email|${String(email).trim().toLowerCase()}`).digest("base64url");
