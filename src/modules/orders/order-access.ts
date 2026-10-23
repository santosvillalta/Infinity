/**
 * Controle de acesso às páginas PÚBLICAS de pedido (Etapa 21; endurecido na 24B.2 e no R-71).
 * O UUID do pedido sozinho NÃO dá acesso. Vale uma destas provas:
 *  - o pedido foi criado NESTE navegador, ou o cliente comprovou o e-mail com código na consulta sem conta → permissão
 *    em cookie httpOnly, por pedido, ASSINADA no servidor (HMAC) e com prazo (`customerAccount.orderAccess`);
 *  - a sessão da conta do cliente é DONA do pedido — e o pedido NÃO foi feito sem entrar na conta (R-87).
 * Desde a 24B.2, saber o e-mail da compra NÃO basta (antes `?email=` abria nome, endereço e pagamento de outra pessoa).
 * R-71: antes o cookie guardava os UUIDs sem assinatura — como o UUID está na URL, quem tinha o link montava o cookie.
 * Entrada sem assinatura válida (inclusive o formato antigo) é IGNORADA, nunca lança: o cliente pode pedir um código
 * em "Meus pedidos" ou entrar na conta.
 */
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { customerAccount } from "@config/customer-account";
import { accessGrantMac } from "@/lib/access-grant";
import { isAnonymizedEmail } from "@/lib/anonymized-email";

const C = customerAccount.orderAccess;
declare const verifiedGrant: unique symbol;
/**
 * Id de pedido cuja permissão do cookie JÁ foi conferida (assinatura + prazo). Só `parseOwnedOrders` produz um: o tipo
 * impede passar `string`/`string[]` cru (da URL, de um formulário ou do cookie sem conferir) como prova de posse. Não barra
 * `any` nem o id dado a `addOwnedOrder` (que EMITE permissão) — por isso `addOwnedOrder` só é chamada onde a posse foi
 * provada (teste `__tests__/order-access-callers.test.ts`).
 */
export type VerifiedOrderId = string & { readonly [verifiedGrant]: true };
export type OrderAccess = { ownedOrderIds?: readonly VerifiedOrderId[]; customerId?: string | null };
export const ORDERS_COOKIE = C.cookie;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** id (UUID minúsculo) . expiração (segundos, 10 dígitos) . HMAC-SHA256 base64url (43 caracteres ASCII). Nada além. */
const GRANT = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{10})\.([A-Za-z0-9_-]{43})$/;
/** `maxOrders` permissões de ~90 bytes cabem com folga; acima disso é lixo e é ignorado */
const MAX_COOKIE = 4096;
const TTL_MS = C.ttlDays * 86_400_000;

type Grant = { orderId: string; exp: number; mac: string };
const sign = (orderId: string, exp: number) => accessGrantMac(`order|${orderId}|${exp}`);
/** os dois lados já passaram pela regex (ASCII, 43 bytes): comprimento em bytes igual garantido; nunca lança */
function sameMac(a: string, b: string) {
  const x = Buffer.from(a, "utf8"); const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Permissões bem-formadas, no prazo e com assinatura válida, na ordem do cookie. Duplicado → a de maior prazo. */
function parseGrants(raw: string | undefined | null, nowMs: number): Grant[] {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_COOKIE) return [];
  const byOrder = new Map<string, Grant>();
  for (const part of raw.split(",").slice(0, C.maxOrders * 2)) {
    const m = GRANT.exec(part.trim());
    if (!m) continue;
    const exp = Number(m[2]);
    if (exp * 1000 <= nowMs) continue;                          // vencida
    if (exp * 1000 > nowMs + TTL_MS + 60_000) continue;         // prazo maior que o emitido → forjada
    if (!sameMac(m[3], sign(m[1], exp))) continue;              // sem a assinatura do servidor → não vale
    const prev = byOrder.get(m[1]);
    if (prev) byOrder.delete(m[1]);
    byOrder.set(m[1], !prev || prev.exp < exp ? { orderId: m[1], exp, mac: m[3] } : prev);
  }
  return [...byOrder.values()];
}

/**
 * LGPD, PR-L2 (R-08 §14.5): pedido com LÁPIDE — o cadastro foi excluído (anonimizado) ou a foto do pedido tem o e-mail anonimizado —
 * não abre por nenhum caminho do site. Anula as permissões de 90 dias já emitidas; vale para página, pós-venda, devolução e etiqueta,
 * conversa e pagamento (todos passam por aqui).
 */
const TOMBSTONE_SELECT = { customerSnapshot: true, customer: { select: { deletedAt: true } } } as const;
const open = (o: { customerSnapshot: unknown; customer: { deletedAt: Date | null } } | null) =>
  !!o && !o.customer.deletedAt && !isAnonymizedEmail((o.customerSnapshot as { email?: unknown } | null)?.email);

export async function canAccessOrder(orderId: string, access: OrderAccess): Promise<boolean> {
  if (!UUID.test(orderId)) return false;
  const id = orderId.toLowerCase();
  if (access.ownedOrderIds?.some((o) => o.toLowerCase() === id)) {
    return open(await db.order.findUnique({ where: { id }, select: TOMBSTONE_SELECT }));
  }
  // R-87: pedido feito sem entrar na conta — a sessão da dona do e-mail não prova quem comprou; só a permissão do pedido abre
  if (access.customerId) return open(await db.order.findFirst({ where: { id, customerId: access.customerId, placedWithoutAccount: false }, select: TOMBSTONE_SELECT }));
  return false;
}

/** Pedidos que este navegador pode abrir: só os de permissão válida (assinatura conferida aqui), no máximo `maxOrders`. */
export function parseOwnedOrders(raw: string | undefined | null, nowMs = Date.now()): VerifiedOrderId[] {
  return parseGrants(raw, nowMs).map((g) => g.orderId as VerifiedOrderId).slice(-C.maxOrders);
}

/** Novo valor do cookie com a permissão deste pedido (renovada, vai para o fim); mantém só permissões válidas. */
export function addOwnedOrder(raw: string | undefined | null, orderId: string, nowMs = Date.now()): string {
  const id = orderId.toLowerCase();
  const exp = Math.floor(nowMs / 1000) + C.ttlDays * 86_400;
  const keep = parseGrants(raw, nowMs).filter((g) => g.orderId !== id).map((g) => `${g.orderId}.${g.exp}.${g.mac}`);
  return [...keep, `${id}.${exp}.${sign(id, exp)}`].slice(-C.maxOrders).join(",");
}

/**
 * Emitir a permissão de pedido deste navegador depois do checkout? Sem conta: sim (Etapa 21). Com a conta, o pedido NOVO é
 * aberto pela sessão — nenhuma permissão portadora que sobreviveria ao "Sair" (R-96). Exceção (revisão do PR dos baixos,
 * achado 6): o pedido REPETIDO pela mesma chave da tela que foi feito SEM conta — a sessão não o abre (R-87) e a chave
 * aleatória prova que este navegador o criou. Na repetição decide o pedido gravado, com ou sem sessão: o pedido da conta
 * repetido depois de a sessão acabar também não ganha a permissão (conferência do delta, BAIXA-2). Sem a informação, vale o
 * lado do R-96.
 */
export function grantsOrderCookie(r: { loggedIn: boolean; reused: boolean; withoutAccount?: boolean }): boolean {
  return r.reused ? r.withoutAccount === true : !r.loggedIn;
}

export const ordersCookieOptions = () => ({
  httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: C.ttlDays * 86_400, secure: process.env.NODE_ENV === "production",
});
