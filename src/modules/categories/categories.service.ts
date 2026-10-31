import { db } from "@/lib/db";
import { slugify } from "@/lib/slug";
import { recordSlugChange } from "@/modules/catalog/slug-redirects";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { categoryInputSchema } from "@/modules/products/products.schema";

export async function listCategories(user: SessionUser) {
  requirePermission(user, "products.read");
  return db.category.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { parent: { select: { name: true } }, _count: { select: { products: true, children: true } } } });
}

/** Árvore pública (loja): só ativas. */
export async function publicCategoryTree() {
  const all = await db.category.findMany({ where: { deletedAt: null, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, slug: true, parentId: true, description: true, imageUrl: true } });
  type Node = (typeof all)[number] & { children: Node[] };
  const byId = new Map<string, Node>(all.map((c) => [c.id, { ...c, children: [] }]));
  const roots: Node[] = [];
  for (const n of byId.values()) (n.parentId && byId.get(n.parentId) ? byId.get(n.parentId)!.children : roots).push(n);
  return roots;
}

export async function createCategory(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
  const input = categoryInputSchema.parse(raw);
  const slug = input.slug ?? slugify(input.name);
  if (await db.category.findUnique({ where: { slug } })) throw new ConflictError(`Slug ${slug} já existe`, "slug");
  return db.$transaction(async (tx) => {
    const c = await tx.category.create({ data: { ...input, slug } });
    await audit({ actorType: "user", actorId: user.id, action: "category.created", entityType: "category", entityId: c.id, after: input }, tx);
    return c;
  });
}

export async function updateCategory(user: SessionUser, id: string, raw: unknown) {
  requirePermission(user, "products.write");
  const input = categoryInputSchema.partial().parse(raw);
  const before = await db.category.findUnique({ where: { id } });
  if (!before) throw new NotFoundError("Categoria");
  if (input.parentId === id) throw new ValidationError("Categoria não pode ser pai de si mesma", "parentId");
  if (input.parentId) { // evita ciclo: o novo pai não pode ser descendente
    let cur: string | null = input.parentId;
    while (cur) { if (cur === id) throw new ValidationError("Ciclo na árvore de categorias", "parentId"); const p: { parentId: string | null } | null = await db.category.findUnique({ where: { id: cur }, select: { parentId: true } }); cur = p?.parentId ?? null; }
  }
  return db.$transaction(async (tx) => {
    const c = await tx.category.update({ where: { id }, data: input });
    await recordSlugChange(tx, "category", id, before.slug, c.slug);                  // RG-9: o endereço antigo redireciona para o atual
    await audit({ actorType: "user", actorId: user.id, action: "category.updated", entityType: "category", entityId: id, before, after: input }, tx);
    return c;
  });
}

/** Soft delete; bloqueado se houver produtos ou subcategorias. */
export async function deleteCategory(user: SessionUser, id: string) {
  requirePermission(user, "products.write");
  const c = await db.category.findUnique({ where: { id } });
  if (!c) throw new NotFoundError("Categoria");
  const [products, children] = await Promise.all([
    db.product.count({ where: { categoryId: id, deletedAt: null } }),
    db.category.count({ where: { parentId: id, deletedAt: null } }),
  ]);
  if (products || children) throw new ValidationError("Categoria com produtos ou subcategorias não pode ser excluída — mova-os antes");
  await db.$transaction(async (tx) => {
    await tx.category.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await audit({ actorType: "user", actorId: user.id, action: "category.deleted", entityType: "category", entityId: id, before: { name: c.name } }, tx);
  });
}
