/**
 * Fotos dos produtos nos pedidos do PAINEL (Operação de hoje, lista e detalhe do pedido) — "como no Mercado Livre".
 * Só LEITURA, exige `orders.read`, e ESCOPADA por pedido: recebe IDs de pedidos e só lê fotos de produtos que estão nos
 * itens deles (nunca um produto qualquer). A foto é a ATUAL do produto: o pedido guarda nome, SKU e preço da venda, não a
 * imagem, e nada aqui escreve no pedido. Foto principal = mesma regra da loja (marcada como principal; senão, a de menor
 * ordem). Sem foto → `url: null`: a tela mostra a ilustração da peça pela categoria (a mesma da loja).
 * Consultas: número constante por chamada (itens dos pedidos + produtos com categoria e a 1ª imagem), nunca uma por item.
 */
import { db, type Prisma } from "@/lib/db";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";

export type ProductThumb = { url: string | null; categoryName: string | null };
export type OrderItemPreview = { productId: string; name: string; quantity: number; thumb: ProductThumb };
/** `shown`: até `limit` itens, maior valor primeiro (desempate pelo nome) · `total`: linhas do pedido · `extra`: o "+N". */
export type OrderPreview = { shown: OrderItemPreview[]; total: number; extra: number };

const NO_PHOTO = (categoryName: string | null): ProductThumb => ({ url: null, categoryName });

/** FONTE ÚNICA da foto de um item de pedido (painel e área do cliente): categoria + 1ª imagem pela regra da loja. */
export const PRODUCT_THUMB_SELECT = { category: { select: { name: true } },
  images: { select: { url: true }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 } } satisfies Prisma.ProductSelect;
export const toThumb = (p: { category: { name: string } | null; images: { url: string }[] } | null): ProductThumb =>
  p ? { url: p.images[0]?.url ?? null, categoryName: p.category?.name ?? null } : NO_PHOTO(null);

async function readThumbs(productIds: string[]): Promise<Record<string, ProductThumb>> {
  const ids = [...new Set(productIds)];
  if (ids.length === 0) return {};
  const rows = await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, ...PRODUCT_THUMB_SELECT } });
  return Object.fromEntries(rows.map((r) => [r.id, toThumb(r)]));
}

async function itemsOf(orderIds: string[]) {
  if (orderIds.length === 0) return [];
  return db.orderItem.findMany({ where: { orderId: { in: orderIds } },
    select: { orderId: true, productId: true, nameSnapshot: true, quantity: true, totalCents: true } });
}

/** Foto de cada produto que está nos itens destes pedidos (detalhe do pedido e Operação de hoje). */
export async function orderProductThumbs(user: SessionUser, orderIds: string[]): Promise<Record<string, ProductThumb>> {
  requirePermission(user, "orders.read");
  return readThumbs((await itemsOf(orderIds)).map((i) => i.productId));
}

export async function orderItemPreviews(user: SessionUser, orderIds: string[], limit = 3): Promise<Record<string, OrderPreview>> {
  requirePermission(user, "orders.read");
  const items = await itemsOf(orderIds);
  const byOrder = new Map<string, typeof items>();
  for (const i of items) { const list = byOrder.get(i.orderId); if (list) list.push(i); else byOrder.set(i.orderId, [i]); }
  const shown = [...byOrder.entries()].map(([orderId, list]) => [orderId,
    [...list].sort((a, b) => b.totalCents - a.totalCents || a.nameSnapshot.localeCompare(b.nameSnapshot, "pt-BR")).slice(0, limit)] as const);
  const thumbs = await readThumbs(shown.flatMap(([, l]) => l.map((i) => i.productId)));
  return Object.fromEntries(shown.map(([orderId, list]) => {
    const total = byOrder.get(orderId)!.length;
    return [orderId, { total, extra: total - list.length,
      shown: list.map((i) => ({ productId: i.productId, name: i.nameSnapshot, quantity: i.quantity, thumb: thumbs[i.productId] ?? NO_PHOTO(null) })) }];
  }));
}
