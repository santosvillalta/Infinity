import { db } from "@/lib/db";
import { slugify } from "@/lib/slug";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { brandInputSchema } from "@/modules/products/products.schema";
import { visiblePlaceholders, placeholderSentence } from "@/modules/products/products.service";
import { ProductStatus } from "@/generated/prisma/enums";

export async function listBrands(user: SessionUser) {
  requirePermission(user, "products.read");
  return db.brand.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { products: true } } } });
}
export async function createBrand(user: SessionUser, raw: unknown) {
  requirePermission(user, "products.write");
  const input = brandInputSchema.parse(raw);
  const slug = input.slug ?? slugify(input.name);
  if (await db.brand.findUnique({ where: { slug } })) throw new ConflictError(`Slug ${slug} já existe`, "slug");
  return db.$transaction(async (tx) => {
    const b = await tx.brand.create({ data: { ...input, slug } });
    await audit({ actorType: "user", actorId: user.id, action: "brand.created", entityType: "brand", entityId: b.id, after: input }, tx);
    return b;
  });
}
export async function updateBrand(user: SessionUser, id: string, raw: unknown) {
  requirePermission(user, "products.write");
  const input = brandInputSchema.partial().parse(raw);
  const before = await db.brand.findUnique({ where: { id } });
  if (!before) throw new NotFoundError("Marca");
  // marca de produto NA LOJA não recebe nome provisório: o cliente veria (mesma regra de updateProduct)
  const found = visiblePlaceholders({ brandName: input.name });
  if (found.length) {
    const naLoja = await db.product.count({ where: { brandId: id, status: ProductStatus.active } });
    if (naLoja) throw new ValidationError(`Esta marca está em ${naLoja} produto${naLoja > 1 ? "s" : ""} na loja e o cliente veria o texto provisório: ${placeholderSentence(found)}. Troque pelo nome definitivo antes de salvar.`, "name");
  }
  return db.$transaction(async (tx) => {
    const b = await tx.brand.update({ where: { id }, data: input });
    await audit({ actorType: "user", actorId: user.id, action: "brand.updated", entityType: "brand", entityId: id, before, after: input }, tx);
    return b;
  });
}
export async function deleteBrand(user: SessionUser, id: string) {
  requirePermission(user, "products.write");
  const b = await db.brand.findUnique({ where: { id }, include: { _count: { select: { products: true } } } });
  if (!b) throw new NotFoundError("Marca");
  if (b._count.products) throw new ValidationError("Marca com produtos não pode ser excluída");
  await db.$transaction(async (tx) => {
    await tx.brand.delete({ where: { id } });
    await audit({ actorType: "user", actorId: user.id, action: "brand.deleted", entityType: "brand", entityId: id, before: { name: b.name } }, tx);
  });
}
