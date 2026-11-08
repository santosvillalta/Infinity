/** Cupons: nível de PEDIDO (R11). Validação no servidor; desconto calculado sobre o subtotal já resolvido. */
import { z } from "zod";
import { db, Prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { percentOf } from "@/lib/money";
import { couponSubjectHash } from "@/modules/customers/customer-auth.service";
import { checkoutConfig } from "@config/checkout";

export const couponInputSchema = z.object({
  code: z.string().trim().toUpperCase().min(3).max(30).regex(/^[A-Z0-9-]+$/),
  type: z.enum(["percent", "fixed", "free_shipping"]),
  value: z.coerce.number().int().min(0).default(0),
  minSubtotalCents: z.coerce.number().int().min(0).default(0),
  maxUses: z.coerce.number().int().positive().optional().nullable(),
  maxUsesPerCustomer: z.coerce.number().int().positive().optional().nullable(),
  startsAt: z.coerce.date().optional().nullable(),
  endsAt: z.coerce.date().optional().nullable(),
  isActive: z.coerce.boolean().default(true),
});

export type CouponResult = { valid: true; code: string; type: "percent" | "fixed" | "free_shipping"; discountCents: number; freeShipping: boolean } | { valid: false; reason: string };

/**
 * Usos do cupom por este cliente: os pedidos dele + as marcas (LGPD, PR-L2, G-19/D-10) que um cadastro anonimizado com o MESMO e-mail
 * deixou — sem isso, excluir a conta zerava o limite (cupom de primeira compra reusado). A marca é o HMAC do e-mail, com prazo.
 */
async function usesByCustomer(client: Client, couponId: string, customerId: string, at: Date) {
  const [own, me] = await Promise.all([client.couponRedemption.count({ where: { couponId, customerId } }), client.customer.findUnique({ where: { id: customerId }, select: { email: true } })]);
  if (!me) return own;
  const marks = await client.couponSubjectMark.aggregate({ where: { couponId, subjectHash: couponSubjectHash(me.email), expiresAt: { gt: at } }, _sum: { uses: true } });
  return own + (marks._sum.uses ?? 0);
}

type Client = Prisma.TransactionClient | typeof db;

/** Pedido que já foi pago (o desconto foi de fato concedido). */
export const PAID_ORDER_STATUSES = ["paid", "preparing", "shipped", "delivered"] as const;

/**
 * R-213 (docs/03-funcionalidades/CUPONS_PAINEL.md §3): o uso ocupa a vaga do limite TOTAL só se o pedido foi pago ou ainda segura
 * estoque — reserva `active` (a mesma régua do estoque: o job só a libera depois do TTL e do teto da cobrança desconhecida, R-37)
 * ou criado há menos do TTL (pedido sem reserva). Cancelado, estornado ou não pago com a reserva liberada devolve a vaga: um robô
 * sem conta não esgota mais o cupom com pedidos que não paga. Na dúvida conta (lado seguro).
 */
export function heldUseWhere(couponId: string, at: Date): Prisma.CouponRedemptionWhereInput {
  const ttlCutoff = new Date(at.getTime() - checkoutConfig.reservationTtlMinutes * 60_000);
  return { couponId, order: { OR: [{ status: { in: [...PAID_ORDER_STATUSES] } },
    { status: "awaiting_payment", OR: [{ createdAt: { gt: ttlCutoff } }, { reservations: { some: { status: "active" } } }] }] } };
}
async function heldUses(client: Client, couponId: string, at: Date) { return client.couponRedemption.count({ where: heldUseWhere(couponId, at) }); }

/** R-146: sem sessão não há como saber QUEM usa — e procurar pelo e-mail digitado diria a qualquer um se aquele e-mail já comprou. */
export const COUPON_NEEDS_ACCOUNT = "Este cupom é só para clientes com conta. Entre na sua conta para usar.";
/** R-149: a mesma frase para cupom que não existe ou não serve mais (sem oráculo de existência). */
export const COUPON_UNAVAILABLE = "Cupom inválido ou indisponível.";

/**
 * R-147: trava o cupom na transação do pedido. Os usos são contados DEPOIS, pela mesma transação (READ COMMITTED: cada
 * consulta vê o que o pedido anterior confirmou) — dois checkouts no último uso ficam em série. Ordem: produtos → cupom.
 * `NO KEY UPDATE` basta (a chave do cupom não muda): dois pedidos se excluem, e a checagem de chave estrangeira de quem grava
 * uma linha apontando para o cupom (`KEY SHARE`) não espera à toa.
 */
export async function lockCoupon(tx: Prisma.TransactionClient, code: string) {
  await tx.$queryRaw`SELECT id FROM coupons WHERE code = ${code.trim().toUpperCase()} FOR NO KEY UPDATE`;
}

/**
 * `customerId` = quem está NA SESSÃO (R-146) — nunca o cliente guardado no carrinho nem o achado pelo e-mail. `client`: a
 * transação do pedido, depois de `lockCoupon` (R-147); fora do pedido (carrinho, revisão) é só uma prévia.
 */
export async function validateCoupon(code: string, subtotalCents: number, customerId: string | null, at = new Date(), client: Client = db): Promise<CouponResult> {
  const c = await client.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
  // R-149: o que não serve a ninguém (não existe, desligado, ainda não começou, vencido, esgotado) tem UMA frase — senão um robô
  // separa "não existe" de "existe mas acabou". As explicações abaixo só aparecem para cupom que VALE (e que aplicar já revelaria).
  if (!c || !c.isActive) return { valid: false, reason: COUPON_UNAVAILABLE };
  if (c.startsAt && c.startsAt > at) return { valid: false, reason: COUPON_UNAVAILABLE };
  if (c.endsAt && c.endsAt <= at) return { valid: false, reason: COUPON_UNAVAILABLE };
  if (c.maxUses != null && (await heldUses(client, c.id, at)) >= c.maxUses) return { valid: false, reason: COUPON_UNAVAILABLE };
  if (subtotalCents < c.minSubtotalCents) return { valid: false, reason: `Cupom válido a partir de R$ ${(c.minSubtotalCents / 100).toFixed(2)}` };
  if (c.maxUsesPerCustomer != null && !customerId) return { valid: false, reason: COUPON_NEEDS_ACCOUNT };
  if (c.maxUsesPerCustomer != null && customerId && (await usesByCustomer(client, c.id, customerId, at)) >= c.maxUsesPerCustomer) return { valid: false, reason: "Você já usou este cupom" };
  const discountCents = c.type === "percent" ? percentOf(subtotalCents, c.value) : c.type === "fixed" ? Math.min(c.value, subtotalCents) : 0;
  return { valid: true, code: c.code, type: c.type, discountCents, freeShipping: c.type === "free_shipping" };
}

export async function upsertCoupon(user: SessionUser, raw: unknown) {
  requirePermission(user, "coupons.write");
  const i = couponInputSchema.parse(raw);
  if (i.type === "percent" && (i.value < 1 || i.value > 100)) throw new ValidationError("Percentual entre 1 e 100", "value");
  if (i.type === "fixed" && i.value < 1) throw new ValidationError("Valor fixo deve ser positivo", "value");
  if (i.startsAt && i.endsAt && i.endsAt <= i.startsAt) throw new ValidationError("Fim deve ser depois do início", "endsAt");
  return db.$transaction(async (tx) => {
    const before = await tx.coupon.findUnique({ where: { code: i.code } });
    const c = await tx.coupon.upsert({ where: { code: i.code }, update: i, create: i });
    await audit({ actorType: "user", actorId: user.id, action: before ? "coupon.updated" : "coupon.created", entityType: "coupon", entityId: c.id, before, after: i }, tx);
    return c;
  });
}
export async function listCoupons(user: SessionUser) { requirePermission(user, "coupons.write"); return db.coupon.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { redemptions: true } } } }); }
export async function deactivateCoupon(user: SessionUser, code: string) {
  requirePermission(user, "coupons.write");
  const c = await db.coupon.findUnique({ where: { code } }); if (!c) throw new NotFoundError("Cupom");
  await db.$transaction(async (tx) => { await tx.coupon.update({ where: { code }, data: { isActive: false } }); await audit({ actorType: "user", actorId: user.id, action: "coupon.deactivated", entityType: "coupon", entityId: c.id }, tx); });
}
