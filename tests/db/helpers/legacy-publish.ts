import { db } from "../setup";
import type { SessionUser } from "@/modules/auth/rbac";
import { setProductStatus } from "@/modules/products/products.service";
import { findPlaceholder } from "@/lib/text";

/**
 * Publica pelo service. Desde a regra de texto provisório, produto com marca "[CONFIRMAR_MARCA_DH]" não é publicado;
 * o catálogo ANTERIOR à regra tem produto assim, e vários testes cobrem justamente como a loja o trata (marca escondida
 * na página, fora das facetas e da busca). Só nesse caso: publica sem a marca e devolve a marca original pelo banco —
 * o mesmo estado de antes, sem afrouxar nenhuma asserção. Qualquer outro bloqueio de publicação continua valendo.
 */
export async function publishAsLegacy(admin: SessionUser, id: string) {
  const p = await db.product.findUniqueOrThrow({ where: { id }, select: { brandId: true, brand: { select: { name: true } } } });
  if (!p.brandId || !findPlaceholder(p.brand?.name)) return setProductStatus(admin, id, "active");
  await db.product.update({ where: { id }, data: { brandId: null } });
  const r = await setProductStatus(admin, id, "active");
  await db.product.update({ where: { id }, data: { brandId: p.brandId } });
  return r;
}
