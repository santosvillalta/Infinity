/** Custos: versionados por data, nunca sobrescritos. Venda antiga guarda unit_cost_snapshot; aqui só se cria vigência nova. */
import { z } from "zod";
import { db, type Db } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";

/** Leitor do banco: o cliente global ou a transação de quem chama (a venda lê o custo DENTRO da própria transação). */
type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];
type Reader = Db | Tx;

export const costInputSchema = z.object({
  productId: z.string().uuid(),
  unitCostCents: z.coerce.number().int().min(0),
  validFrom: z.coerce.date().optional(),
  note: z.string().trim().max(500).optional(),
});

/** Custo vigente por unidade base na data (NULL se desconhecido) — usa a função SQL product_cost_at (mesma da view financeira). */
export async function costAt(productId: string, at: Date = new Date(), client: Reader = db): Promise<number | null> {
  const [r] = await client.$queryRaw<{ c: number | null }[]>`SELECT product_cost_at(${productId}::uuid, ${at}::timestamptz) AS c`;
  return r?.c ?? null;
}

/**
 * `costAt` de VÁRIOS produtos numa consulta só (Arq. 29: a prévia de promoção pedia o custo produto a produto). A MESMA função SQL
 * (`product_cost_at`) — nenhuma regra de custo é repetida aqui. Produto sem custo (ou inexistente) → null, como em `costAt`.
 */
export async function costAtMany(productIds: string[], at: Date = new Date(), client: Reader = db): Promise<Map<string, number | null>> {
  const ids = [...new Set(productIds)];
  const out = new Map<string, number | null>(ids.map((id) => [id, null]));
  if (ids.length === 0) return out;
  const rows = await client.$queryRaw<{ id: string; c: number | null }[]>`SELECT p.id::text AS id, product_cost_at(p.id, ${at}::timestamptz) AS c FROM unnest(${ids}::uuid[]) AS p(id)`;
  for (const r of rows) out.set(r.id, r.c ?? null);
  return out;
}

/** Custo de bundle = Σ custo vigente dos componentes × qtd; NULL se sem BOM ou se algum componente não tem custo. */
export async function bundleCostAt(bundleId: string, at: Date = new Date(), client: Reader = db): Promise<number | null> {
  const items = await client.bundleItem.findMany({ where: { bundleProductId: bundleId } });
  if (items.length === 0) return null;
  let total = 0;
  for (const i of items) { const c = await costAt(i.componentProductId, at, client); if (c === null) return null; total += c * i.quantity; }
  return total;
}

/**
 * Custo por unidade base que a VENDA grava (`unit_cost_snapshot_cents`; R-129, docs/03-funcionalidades/PACOTE_FINANCEIRO.md):
 * kit = `bundleCostAt` (soma dos componentes na data; NULL se faltar composição ou custo de algum componente — nunca zero),
 * produto simples = `costAt`. A MESMA conta de Custos e Preços. Usado pelo checkout, pelo orçamento e pela importação do ML.
 */
export async function saleUnitCostAt(product: { id: string; kind: "simple" | "bundle" }, at: Date, client: Reader = db): Promise<number | null> {
  return product.kind === "bundle" ? bundleCostAt(product.id, at, client) : costAt(product.id, at, client);
}

/**
 * `saleUnitCostAt` de VÁRIOS produtos (Arq. 29: prévia de promoção e tela Custos): simples = `costAtMany` (uma consulta para todos); kit =
 * `bundleCostAt` (soma das peças, uma vez por kit). A mesma conta de `saleUnitCostAt`, sem repetir o produto a cada oferta.
 */
export async function saleUnitCostAtMany(products: { id: string; kind: string }[], at: Date, client: Reader = db): Promise<Map<string, number | null>> {
  const unique = [...new Map(products.map((p) => [p.id, p])).values()];
  const out = await costAtMany(unique.filter((p) => p.kind !== "bundle").map((p) => p.id), at, client);
  await Promise.all(unique.filter((p) => p.kind === "bundle").map(async (p) => { out.set(p.id, await bundleCostAt(p.id, at, client)); }));
  return out;
}

export async function setProductCost(user: SessionUser, raw: unknown) {
  requirePermission(user, "costs.write");
  const input = costInputSchema.parse(raw);
  const p = await db.product.findUnique({ where: { id: input.productId }, select: { kind: true, deletedAt: true } });
  if (!p || p.deletedAt) throw new NotFoundError("Produto");
  if (p.kind === "bundle") throw new ValidationError("Custo de kit é derivado dos componentes (bundle_calc) — informe o custo das peças", "productId");
  const validFrom = input.validFrom ?? new Date();
  return db.$transaction((tx) => setProductCostTx(tx, user, { productId: input.productId, unitCostCents: input.unitCostCents, validFrom, note: input.note }));
}

/**
 * Miolo de `setProductCost` dentro da transação de quem chama (o painel e a planilha de produtos — uma regra só): fecha a vigência
 * atual e cria a nova, com auditoria. Quem chama já conferiu a permissão, o produto (não é kit) e o valor.
 */
export async function setProductCostTx(tx: Tx, user: SessionUser, input: { productId: string; unitCostCents: number; validFrom: Date; note?: string; source?: "manual" | "spreadsheet"; importId?: string }) {
  const { productId, unitCostCents, validFrom, note } = input;
  const current = await tx.productCost.findFirst({ where: { productId, validTo: null }, orderBy: { validFrom: "desc" } });
  if (current && current.validFrom > validFrom) throw new ValidationError("Nova vigência não pode ser anterior à vigência atual — o histórico não é reescrito", "validFrom");
  if (current) await tx.productCost.update({ where: { id: current.id }, data: { validTo: validFrom } });
  const c = await tx.productCost.create({ data: { productId, unitCostCents, validFrom, source: input.source ?? "manual", note, createdById: user.id, importId: input.importId ?? null } });
  await audit({ actorType: "user", actorId: user.id, action: "product.cost.set", entityType: "product", entityId: productId,
    before: current ? { unitCostCents: current.unitCostCents, validFrom: current.validFrom } : null,
    after: { unitCostCents: c.unitCostCents, validFrom, note, ...(input.importId ? { importId: input.importId } : {}) } }, tx);
  return c;
}

export async function listCosts(user: SessionUser, productId: string) {
  requirePermission(user, "costs.read");
  return db.productCost.findMany({ where: { productId }, orderBy: { validFrom: "desc" } });
}
