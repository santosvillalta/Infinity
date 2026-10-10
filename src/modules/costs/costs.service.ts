/** Custos: versionados por data, nunca sobrescritos. Venda antiga guarda unit_cost_snapshot; aqui só se cria vigência nova. */
import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";

export const costInputSchema = z.object({
  productId: z.string().uuid(),
  unitCostCents: z.coerce.number().int().min(0),
  validFrom: z.coerce.date().optional(),
  note: z.string().trim().max(500).optional(),
});

/** Custo vigente por unidade base na data (NULL se desconhecido) — usa a função SQL product_cost_at (mesma da view financeira). */
export async function costAt(productId: string, at: Date = new Date()): Promise<number | null> {
  const [r] = await db.$queryRaw<{ c: number | null }[]>`SELECT product_cost_at(${productId}::uuid, ${at}::timestamptz) AS c`;
  return r?.c ?? null;
}

/** Custo de bundle = Σ custo vigente dos componentes × qtd; NULL se sem BOM ou se algum componente não tem custo. */
export async function bundleCostAt(bundleId: string, at: Date = new Date()): Promise<number | null> {
  const items = await db.bundleItem.findMany({ where: { bundleProductId: bundleId } });
  if (items.length === 0) return null;
  let total = 0;
  for (const i of items) { const c = await costAt(i.componentProductId, at); if (c === null) return null; total += c * i.quantity; }
  return total;
}

export async function setProductCost(user: SessionUser, raw: unknown) {
  requirePermission(user, "costs.write");
  const input = costInputSchema.parse(raw);
  const p = await db.product.findUnique({ where: { id: input.productId }, select: { kind: true, deletedAt: true } });
  if (!p || p.deletedAt) throw new NotFoundError("Produto");
  if (p.kind === "bundle") throw new ValidationError("Custo de kit é derivado dos componentes (bundle_calc) — informe o custo das peças", "productId");
  const validFrom = input.validFrom ?? new Date();
  return db.$transaction(async (tx) => {
    // mesma trava de produto de todo escritor de preço/custo/promoção (docs/02-arquitetura/AI_AGENT_ARCHITECTURE.md §7.1): a margem que a
    // IA reconfere com o produto travado não muda no meio da execução
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${input.productId}::uuid FOR UPDATE`;
    const current = await tx.productCost.findFirst({ where: { productId: input.productId, validTo: null }, orderBy: { validFrom: "desc" } });
    if (current && current.validFrom > validFrom) throw new ValidationError("Nova vigência não pode ser anterior à vigência atual — o histórico não é reescrito", "validFrom");
    if (current) await tx.productCost.update({ where: { id: current.id }, data: { validTo: validFrom } });
    const c = await tx.productCost.create({ data: { productId: input.productId, unitCostCents: input.unitCostCents, validFrom, source: "manual", note: input.note, createdById: user.id } });
    await audit({ actorType: "user", actorId: user.id, action: "product.cost.set", entityType: "product", entityId: input.productId,
      before: current ? { unitCostCents: current.unitCostCents, validFrom: current.validFrom } : null, after: { unitCostCents: c.unitCostCents, validFrom, note: input.note } }, tx);
    return c;
  });
}

export async function listCosts(user: SessionUser, productId: string) {
  requirePermission(user, "costs.read");
  return db.productCost.findMany({ where: { productId }, orderBy: { validFrom: "desc" } });
}
