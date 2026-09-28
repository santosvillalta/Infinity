/** Cupons: nível de PEDIDO (R11). Validação no servidor; desconto calculado sobre o subtotal já resolvido. */
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { percentOf } from "@/lib/money";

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

export async function validateCoupon(code: string, subtotalCents: number, customerId: string | null, at = new Date()): Promise<CouponResult> {
  const c = await db.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
  if (!c || !c.isActive) return { valid: false, reason: "Cupom inválido" };
  if (c.startsAt && c.startsAt > at) return { valid: false, reason: "Cupom ainda não está ativo" };
  if (c.endsAt && c.endsAt <= at) return { valid: false, reason: "Cupom expirado" };
  if (subtotalCents < c.minSubtotalCents) return { valid: false, reason: `Cupom válido a partir de R$ ${(c.minSubtotalCents / 100).toFixed(2)}` };
  if (c.maxUses != null && (await db.couponRedemption.count({ where: { couponId: c.id } })) >= c.maxUses) return { valid: false, reason: "Cupom esgotado" };
  if (c.maxUsesPerCustomer != null && customerId && (await db.couponRedemption.count({ where: { couponId: c.id, customerId } })) >= c.maxUsesPerCustomer) return { valid: false, reason: "Você já usou este cupom" };
  const discountCents = c.type === "percent" ? percentOf(subtotalCents, c.value) : c.type === "fixed" ? Math.min(c.value, subtotalCents) : 0;
  return { valid: true, code: c.code, type: c.type, discountCents, freeShipping: c.type === "free_shipping" };
}

export async function upsertCoupon(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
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
export async function listCoupons(user: SessionUser) { requirePermission(user, "products.read"); return db.coupon.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { redemptions: true } } } }); }
export async function deactivateCoupon(user: SessionUser, code: string) {
  requirePermission(user, "products.write");
  const c = await db.coupon.findUnique({ where: { code } }); if (!c) throw new NotFoundError("Cupom");
  await db.$transaction(async (tx) => { await tx.coupon.update({ where: { code }, data: { isActive: false } }); await audit({ actorType: "user", actorId: user.id, action: "coupon.deactivated", entityType: "coupon", entityId: c.id }, tx); });
}
