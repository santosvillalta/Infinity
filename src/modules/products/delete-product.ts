/**
 * R-227, B2 — "Excluir" um produto arquivado (docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md §3.3). Excluir é preencher `deleted_at`: a
 * linha, as fotos e o histórico ficam; o código, o endereço e o código de barras continuam presos. Quem impede a exclusão é decidido AQUI,
 * uma regra só para a tela e para o servidor, e o servidor confere de novo com a linha do produto travada (a mesma que a trava do B1 usa).
 */
import { db, Prisma } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { audit } from "@/modules/audit/audit.service";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { lockProductRows } from "@/modules/inventory/inventory.service";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
export const BUSY_PRODUCT_MESSAGE = "Este produto está em uso agora. Tente de novo em instantes.";
const ALREADY_DELETED = "Este produto já foi excluído.";

/**
 * Por produto, o PRIMEIRO motivo que impede excluir (a ordem é a do número). Uma consulta só, para a lista (vários) e para a exclusão (um).
 * Vínculo novo com produto no banco: decidir aqui (`config/__tests__/product-references.test.ts` avisa).
 */
async function blockers(client: Tx | typeof db, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const list = Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`));
  // o que aponta para o produto OU para uma opção dele
  const byOffer = (table: string, rank: number) => Prisma.sql`SELECT t.product_id, ${rank}::int AS rank, NULL::text AS detail FROM ${Prisma.raw(table)} t WHERE t.product_id IN (${list})
    UNION ALL SELECT o.product_id, ${rank}::int, NULL FROM ${Prisma.raw(table)} t JOIN product_offers o ON o.id = t.offer_id WHERE o.product_id IN (${list})`;
  const byProduct = (table: string, rank: number) => Prisma.sql`SELECT t.product_id, ${rank}::int AS rank, NULL::text AS detail FROM ${Prisma.raw(table)} t WHERE t.product_id IN (${list})`;
  const rows = await client.$queryRaw<{ id: string; rank: number; detail: string | null }[]>(Prisma.sql`
    SELECT DISTINCT ON (x.product_id) x.product_id::text AS id, x.rank, x.detail FROM (
      ${byOffer("order_items", 1)}
      UNION ALL ${byOffer("channel_order_items", 2)}
      UNION ALL ${byOffer("quote_items", 3)}
      UNION ALL ${byProduct("product_reviews", 4)}
      UNION ALL ${byProduct("product_review_invite_uses", 4)}
      UNION ALL ${byProduct("product_questions", 5)}
      UNION ALL ${byProduct("support_cases", 6)}
      UNION ALL ${byProduct("stock_reservations", 7)}
      UNION ALL SELECT t.product_id, 8, NULL FROM cart_items t JOIN carts c ON c.id = t.cart_id WHERE t.product_id IN (${list}) AND c.expires_at > now()
      UNION ALL SELECT t.product_id, 9, NULL FROM shared_cart_items t JOIN shared_carts s ON s.id = t.shared_cart_id
        WHERE t.product_id IN (${list}) AND s.disabled_at IS NULL AND s.expires_at > now()
      UNION ALL SELECT b.component_product_id, 10, k.name FROM bundle_items b JOIN products k ON k.id = b.bundle_product_id WHERE b.component_product_id IN (${list})
      UNION ALL ${byOffer("marketplace_listings", 11)}
      UNION ALL ${byOffer("marketplace_listing_variants", 11)}
      UNION ALL SELECT t.product_id, 12, SUM(t.quantity)::text FROM inventory_movements t WHERE t.product_id IN (${list}) GROUP BY t.product_id HAVING SUM(t.quantity) > 0
    ) x ORDER BY x.product_id, x.rank, x.detail`);
  return new Map(rows.map((r) => [r.id, reason(r.rank, r.detail)]));
}

function reason(rank: number, detail: string | null): string {
  switch (rank) {
    case 1: return "Este produto já foi vendido num pedido e precisa continuar no histórico.";
    case 2: return "Este produto tem venda do Mercado Livre e precisa continuar no histórico.";
    case 3: return "Este produto está num orçamento.";
    case 4: return "Este produto tem avaliação de cliente.";
    case 5: return "Este produto tem pergunta de cliente.";
    case 6: return "Este produto está num atendimento.";
    case 7: return "Este produto já teve reserva de estoque.";
    case 8: return "Este produto está no carrinho de um cliente. Tente de novo depois que o carrinho vencer.";
    case 9: return "Este produto está num carrinho enviado por link que ainda vale. Desligue o link em “Carrinho para cliente”.";
    case 10: return `Este produto é peça do kit “${detail ?? ""}”. Tire a peça do kit antes.`;
    case 11: return "Este produto está ligado a um anúncio do Mercado Livre.";
    default: return `Este produto ainda tem ${Number(detail).toLocaleString("pt-BR")} em estoque. Zere o estoque por contagem antes.`;
  }
}

/** Para a tela: quais destes NÃO podem ser excluídos, e por quê. */
export async function deletionBlockers(user: SessionUser, ids: string[]): Promise<Map<string, string>> {
  requirePermission(user, "products.delete");
  return blockers(db, ids);
}

/**
 * Cópia das linhas que descrevem o produto, COMPLETA e nos nomes do banco: é o que o suporte usa para desfazer (§3.4). Sem dado de
 * cliente. Uma consulta só.
 */
async function snapshot(tx: Tx, id: string): Promise<Prisma.InputJsonValue> {
  const rows = (table: string, where: Prisma.Sql) => Prisma.sql`${table}::text, (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM ${Prisma.raw(table)} t WHERE ${where})`;
  const own = Prisma.sql`t.product_id = ${id}::uuid`;
  const [r] = await tx.$queryRaw<{ copy: Prisma.InputJsonValue }[]>(Prisma.sql`SELECT jsonb_build_object(
    ${rows("products", Prisma.sql`t.id = ${id}::uuid`)},
    ${rows("product_offers", own)}, ${rows("channel_prices", own)},
    ${rows("price_tiers", Prisma.sql`t.channel_price_id IN (SELECT c.id FROM channel_prices c WHERE c.product_id = ${id}::uuid)`)},
    ${rows("product_images", own)}, ${rows("product_videos", own)}, ${rows("product_costs", own)}, ${rows("product_attribute_values", own)},
    ${rows("product_aliases", Prisma.sql`t.product_id = ${id}::uuid OR t.offer_id IN (SELECT o.id FROM product_offers o WHERE o.product_id = ${id}::uuid)`)},
    ${rows("search_aliases", own)}, ${rows("promotion_items", own)},
    ${rows("bundle_items", Prisma.sql`t.bundle_product_id = ${id}::uuid`)},
    ${rows("slug_redirects", own)}
  ) AS copy`);
  return r!.copy;
}

const isBusy = (e: unknown) => {
  const x = e as { code?: string; meta?: { code?: string } };
  return x?.meta?.code === "55P03" || x?.meta?.code === "40P01" || x?.code === "P2034" || /55P03|40P01|lock timeout|deadlock detected/i.test(String((e as Error)?.message ?? ""));
};

export async function deleteArchivedProduct(user: SessionUser, id: string): Promise<{ sku: string; name: string }> {
  requirePermission(user, "products.delete");
  try {
    return await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
      // a mesma linha e a mesma força que a reserva usa: toda escrita por produto espera aqui (B1), e o que entrou antes é visto abaixo
      const deleted = await lockProductRows(tx, [id]);
      const p = await tx.product.findUnique({ where: { id }, select: { sku: true, name: true, status: true } });
      if (!p) throw new NotFoundError("Produto");
      if (deleted.has(id)) throw new ConflictError(ALREADY_DELETED);
      if (p.status !== "archived") throw new ConflictError("Só produto arquivado pode ser excluído. Recarregue a página.");
      const why = (await blockers(tx, [id])).get(id);
      if (why) throw new ConflictError(why);
      const before = await snapshot(tx, id);

      // códigos e apelidos ficam livres (a importação do ML volta a perguntar); sugestões deixam de apontar para ele
      await tx.productAlias.deleteMany({ where: { OR: [{ productId: id }, { offer: { productId: id } }] } });
      for (const a of await tx.productAlias.findMany({ where: { candidateProductIds: { has: id } }, select: { alias: true, candidateProductIds: true } }))
        await tx.productAlias.update({ where: { alias: a.alias }, data: { candidateProductIds: a.candidateProductIds.filter((c) => c !== id) } });
      await tx.searchAlias.deleteMany({ where: { productId: id } });
      await tx.cartItem.deleteMany({ where: { productId: id } });           // só sobra o de carrinho vencido (o no prazo impede)
      await tx.promotionItem.deleteMany({ where: { productId: id } });
      await tx.bundleItem.deleteMany({ where: { bundleProductId: id } });   // a composição, quando o excluído é o kit
      await tx.attentionItem.updateMany({ where: { productId: id, state: { notIn: ["resolvido", "ignorado"] } }, data: { state: "resolvido", resolvedAt: new Date(), version: { increment: 1 } } });

      const at = new Date();
      const done = await tx.product.updateMany({ where: { id, deletedAt: null, status: "archived" }, data: { deletedAt: at, isFeatured: false } });
      if (done.count !== 1) throw new ConflictError(ALREADY_DELETED);
      await audit({ actorType: "user", actorId: user.id, action: "product.deleted", entityType: "product", entityId: id, before, after: { deletedAt: at.toISOString() } }, tx);
      return { sku: p.sku, name: p.name };
    }, { timeout: 30_000 });
  } catch (e) {
    if (isBusy(e)) throw new ConflictError(BUSY_PRODUCT_MESSAGE);
    throw e;
  }
}
