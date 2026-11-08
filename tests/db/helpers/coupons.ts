/**
 * SÓ TESTE (revisão r221, M-1): grava um cupom direto pelo código, sem os tetos da tela — para os testes do CHECKOUT montarem
 * cenários (ex.: valor fixo sem compra mínima, para provar `Math.min` e R-181). Antes era `upsertCoupon` em `coupons.service.ts`, uma
 * porta lateral que furava os tetos; no código de produção o único jeito de criar/editar cupom é `coupons-admin.service.ts`
 * (teste estático `config/__tests__/coupons-single-writer.test.ts`).
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/modules/audit/audit.service";
import type { SessionUser } from "@/modules/auth/rbac";

const schema = z.object({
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

export async function upsertCoupon(user: SessionUser, raw: unknown) {
  const i = schema.parse(raw);
  return db.$transaction(async (tx) => {
    const before = await tx.coupon.findUnique({ where: { code: i.code } });
    const c = await tx.coupon.upsert({ where: { code: i.code }, update: i, create: i });
    await audit({ actorType: "user", actorId: user.id, action: before ? "coupon.updated" : "coupon.created", entityType: "coupon", entityId: c.id, before, after: i }, tx);
    return c;
  });
}
