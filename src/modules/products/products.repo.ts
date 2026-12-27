import { db, Prisma } from "@/lib/db";
import type { ProductListFilter } from "./products.schema";
import { PLACEHOLDER_MARKERS } from "@/lib/text";
import { OFFER_ORDER } from "./offer-order";

/** Produto com texto provisório num campo que o cliente vê (mesmos campos da regra de publicação; o checklist confere o texto exato). */
const hasVisiblePlaceholder: Prisma.ProductWhereInput[] = PLACEHOLDER_MARKERS.flatMap((m) => { const c = { contains: `[${m}` };
  return [{ name: c }, { shortDescription: c }, { technicalHtml: c }, { warrantyText: c }, { seoTitle: c }, { seoDescription: c }, { brand: { name: c } }, { offers: { some: { isActive: true, label: c } } }]; });

/** Acesso ADMINISTRATIVO. Pode retornar tudo; quem chama já passou por requirePermission. */
export const adminProductInclude = {
  category: true, brand: true,
  images: { orderBy: { sortOrder: "asc" as const } },
  offers: { orderBy: OFFER_ORDER },
  aliases: true,
  bundleItems: { include: { component: { select: { id: true, sku: true, name: true } } } },
  costs: { orderBy: { validFrom: "desc" as const }, take: 5 },
  listings: { select: { id: true, externalTitle: true, externalSku: true, externalPriceCents: true, externalStock: true, skuMismatch: true, titleIncomplete: true, needsReview: true } },
} satisfies Prisma.ProductInclude;

export type AdminProduct = Prisma.ProductGetPayload<{ include: typeof adminProductInclude }>;

export async function findAdminProductById(id: string) {
  return db.product.findFirst({ where: { id, deletedAt: null }, include: adminProductInclude });
}

export async function listAdminProducts(f: ProductListFilter) {
  // R-227: arquivado só aparece quando pedido (aba "Arquivados", `status=archived`)
  const filtros: Prisma.ProductWhereInput = {
    deletedAt: null,
    ...(f.categoryId ? { categoryId: f.categoryId } : {}),
    // "Só os que precisam de revisão" inclui produto com texto provisório visível (ex.: publicado antes da regra)
    ...(f.needsReview === true ? { AND: [{ OR: [{ needsReview: true }, ...hasVisiblePlaceholder] }] } : f.needsReview === false ? { needsReview: false } : {}),
    ...(f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { sku: { contains: f.q.toUpperCase() } }, { aliases: { some: { alias: { contains: f.q, mode: "insensitive" } } } }] } : {}),
  };
  const where: Prisma.ProductWhereInput = { ...filtros, status: f.status ?? { not: "archived" } };
  const [items, total, archivedTotal] = await Promise.all([
    db.product.findMany({ where, orderBy: [{ updatedAt: "desc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize,
      include: { category: { select: { name: true } }, brand: { select: { name: true } }, images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 }, offers: { select: { id: true, label: true, packQty: true } } } }),
    db.product.count({ where }),
    db.product.count({ where: { deletedAt: null, status: "archived" } }),
  ]);
  // busca sem nada na lista: diz quantos arquivados ela acharia, para a pessoa não achar que o produto sumiu
  const archivedMatches = f.q && total === 0 && f.status !== "archived" ? await db.product.count({ where: { ...filtros, status: "archived" } }) : 0;
  return { items, total, page: f.page, pageSize: f.pageSize, archivedTotal, archivedMatches };
}

export async function skuExists(sku: string) { return !!(await db.product.findUnique({ where: { sku }, select: { id: true } })); }
export async function slugExists(slug: string, exceptId?: string) {
  const p = await db.product.findUnique({ where: { slug }, select: { id: true } });
  return !!p && p.id !== exceptId;
}
