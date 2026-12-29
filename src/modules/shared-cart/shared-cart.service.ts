/**
 * R-232 — carrinho montado pela loja e enviado por link (docs/03-funcionalidades/R-232_CARRINHO_POR_LINK.md).
 * O link guarda só oferta e quantidade: preço, estoque e regras são sempre os da loja na hora (`cart.service`). Abrir não grava nada.
 */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { DomainError, NotFoundError, ValidationError } from "@/lib/errors";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { audit } from "@/modules/audit/audit.service";
import { addLinesKeepingLargest, checkAddableMany } from "@/modules/cart/cart.service";
import { assertProductsAlive } from "@/modules/products/live-product";
import { baseUnitLabels } from "@config/labels";
import { checkoutConfig } from "@config/checkout";
import { sharedCartConfig } from "@config/shared-cart";
import { quantityLimits } from "@config/quantity-limits";
import { physicalUnits } from "@/components/store/product/purchase-model";
import { ensureCard, purgeSharedCartCards, storedCard } from "./card-store";

export const LINK_GONE = "Este link não está mais disponível";
export const UNAVAILABLE_NOW = "Indisponível no momento";
const TOO_MUCH = `A quantidade máxima por linha é ${quantityLimits.maxPerLine.toLocaleString("pt-BR")}.`;
export const TOO_MANY_LINKS = `Você já tem ${sharedCartConfig.maxActiveLinks} links valendo. Desligue um que não usa para criar outro.`;

/** 128 bits em base64url (22 caracteres). Fora do formato nem consulta o banco. */
const CODE = /^[A-Za-z0-9_-]{22}$/;
const newCode = () => randomBytes(16).toString("base64url");

const createSchema = z.object({
  name: z.string().trim().min(1, "Dê um nome para você reconhecer este carrinho.").max(sharedCartConfig.nameMaxLength),
  validityDays: z.coerce.number().refine((d) => (sharedCartConfig.validityDays as readonly number[]).includes(d), "Escolha a validade do link."),
  items: z.array(z.object({ offerId: z.string().uuid(), quantity: z.coerce.number().int().positive().max(quantityLimits.maxPerLine, TOO_MUCH) }))
    .min(1, "Adicione pelo menos um produto.").max(checkoutConfig.maxItemsPerCart, "Há produtos demais neste carrinho.")
    .refine((l) => new Set(l.map((i) => i.offerId)).size === l.length, "Há um produto repetido."),
});

export type SharedCartStatus = "active" | "expired" | "disabled";
const statusOf = (c: { disabledAt: Date | null; expiresAt: Date }, now = new Date()): SharedCartStatus =>
  c.disabledAt ? "disabled" : c.expiresAt <= now ? "expired" : "active";

const itemsInclude = {
  items: {
    orderBy: { position: "asc" as const },
    include: {
      offer: { select: { label: true, packQty: true } },
      product: { select: { name: true, slug: true, baseUnit: true, images: { orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }], take: 1, select: { url: true, alt: true } } } },
    },
  },
};
type StoredItem = {
  offerId: string; quantity: number;
  offer: { label: string; packQty: number }; product: { name: string; slug: string; baseUnit: keyof typeof baseUnitLabels; images: { url: string; alt: string | null }[] };
};

export type SharedCartLine = {
  offerId: string; productName: string; offerLabel: string; packQty: number; baseUnit: { one: string; many: string }; quantity: number; imageUrl: string | null;
  unitPriceCents: number | null; lineTotalCents: number; unavailable: string | null;
};

/**
 * Cada item pela mesma conferência do carrinho (`checkAddableMany`, as regras de `assertAddable`). A recusa por quantidade (estoque,
 * mínimo, passo) mostra a frase da loja; o resto, "Indisponível no momento". Item indisponível fica fora do total.
 * Vários carrinhos numa leitura só (a lista do painel): o número de consultas não cresce com os itens nem com os links.
 */
async function describeGroups(groups: StoredItem[][]) {
  const checks = await checkAddableMany(groups.flat());
  let next = 0;
  return groups.map((items) => {
    const lines: SharedCartLine[] = items.map((i) => {
      const c = checks[next++]!;
      const unitPriceCents = c.ok ? c.unitPriceCents : null;
      return {
        offerId: i.offerId, productName: i.product.name, offerLabel: i.offer.label, packQty: i.offer.packQty,
        baseUnit: baseUnitLabels[i.product.baseUnit] ?? baseUnitLabels.un, quantity: i.quantity,
        imageUrl: i.product.images[0]?.url ?? null, unitPriceCents, lineTotalCents: unitPriceCents === null ? 0 : unitPriceCents * i.quantity,
        unavailable: c.ok ? null : c.error.field === "quantity" ? c.error.message : UNAVAILABLE_NOW,
      };
    });
    return { items: lines, totalCents: lines.reduce((t, l) => t + l.lineTotalCents, 0), unavailableCount: lines.filter((l) => l.unavailable).length };
  });
}
const describeItems = async (items: StoredItem[]) => (await describeGroups([items]))[0]!;

/** O que a imagem mostra de cada item: nome, quantidade por extenso e foto. Sem preço. */
export const cardItems = (lines: SharedCartLine[]) => lines.map((l) => ({ name: l.productName, amount: physicalUnits(l.quantity, l.packQty, l.baseUnit), imageUrl: l.imageUrl }));

export async function createSharedCart(user: SessionUser, raw: unknown) {
  requirePermission(user, "shared_carts.write");
  const input = createSchema.parse(raw);
  const checks = await checkAddableMany(input.items);        // só entra o que a loja venderia hoje (mínimo, passo, pacote, estoque)
  const items = input.items.map((i, position) => {
    const c = checks[position]!;
    if (!c.ok) throw c.error;
    return { offerId: i.offerId, productId: c.productId, quantity: i.quantity, position };
  });
  await purgeSharedCartCards();
  const created = await db.$transaction(async (tx) => {
    // um de cada vez: dois pedidos juntos não passam do teto
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('shared_carts'))`;
    if (await tx.sharedCart.count({ where: { disabledAt: null, expiresAt: { gt: new Date() } } }) >= sharedCartConfig.maxActiveLinks) throw new ValidationError(TOO_MANY_LINKS, "items");
    await assertProductsAlive(tx, items.map((i) => i.productId));   // R-227: excluído no meio não entra
    const c = await tx.sharedCart.create({
      data: { code: newCode(), name: input.name, createdById: user.id, expiresAt: new Date(Date.now() + input.validityDays * 86_400_000), items: { create: items } },
      select: { id: true, code: true },
    });
    await audit({ actorType: "user", actorId: user.id, action: "shared_cart.created", entityType: "shared_cart", entityId: c.id,
      after: { items: items.length, validityDays: input.validityDays } }, tx);
    return c;
  });
  // a imagem nasce com o link, mas o link não depende dela
  try {
    const c = await db.sharedCart.findUniqueOrThrow({ where: { id: created.id }, include: itemsInclude });
    await ensureCard(c.id, cardItems((await describeItems(c.items)).items));
  } catch (e) { console.error("imagem do link não montada", e instanceof Error ? e.name : "erro"); }
  return created;
}

export async function listSharedCarts(user: SessionUser) {
  requirePermission(user, "shared_carts.write");
  await purgeSharedCartCards();
  const now = new Date();
  const newest = { orderBy: { createdAt: "desc" as const }, include: itemsInclude };
  const [active, gone] = await Promise.all([
    db.sharedCart.findMany({ ...newest, where: { disabledAt: null, expiresAt: { gt: now } } }),   // no máximo `maxActiveLinks`
    db.sharedCart.findMany({ ...newest, where: { OR: [{ disabledAt: { not: null } }, { expiresAt: { lte: now } }] }, take: sharedCartConfig.listSize }),
  ]);
  const rows = [...active, ...gone];
  const described = await describeGroups(rows.map((c) => c.items));
  return rows.map((c, n) => ({ id: c.id, code: c.code, name: c.name, expiresAt: c.expiresAt, status: statusOf(c, now), itemCount: c.items.length,
    totalCents: described[n]!.totalCents, unavailableCount: described[n]!.unavailableCount }));
}

/** Um link no painel (tela do link pronto). */
export async function getSharedCart(user: SessionUser, id: string) {
  requirePermission(user, "shared_carts.write");
  const c = await db.sharedCart.findUnique({ where: { id: z.string().uuid().parse(id) }, include: itemsInclude });
  if (!c) return null;
  const view = { id: c.id, code: c.code, name: c.name, expiresAt: c.expiresAt, status: statusOf(c), ...(await describeItems(c.items)) };
  if (view.status !== "active") return { ...view, card: null };
  // a prévia é a imagem guardada; se a última montagem ficou na imagem fixa, tenta de novo
  let card = await ensureCard(c.id, cardItems(view.items));
  if (card.kind === "loja") card = await ensureCard(c.id, cardItems(view.items), { again: true });
  return { ...view, card: { version: card.version, kind: card.kind } };
}

/** "Montar imagem de novo": a nova imagem ganha endereço novo. */
export async function rebuildSharedCard(user: SessionUser, id: string) {
  requirePermission(user, "shared_carts.write");
  const c = await db.sharedCart.findUnique({ where: { id: z.string().uuid().parse(id) }, include: itemsInclude });
  if (!c || statusOf(c) !== "active") throw new ValidationError(LINK_GONE, "link");
  await ensureCard(c.id, cardItems((await describeItems(c.items)).items), { again: true });
}

/** Ofertas que dá para pôr num link (produto publicado e oferta ativa), para a busca por nome ou código da tela de montar. */
export async function listOfferOptions(user: SessionUser) {
  requirePermission(user, "shared_carts.write");
  const rows = await db.productOffer.findMany({
    where: { isActive: true, product: { status: "active", deletedAt: null } },
    orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }, { packQty: "asc" }],
    select: { id: true, label: true, packQty: true, minQty: true, qtyStep: true, product: { select: { name: true, sku: true } } },
  });
  return rows.map((o) => ({ offerId: o.id, productName: o.product.name, sku: o.product.sku, offerLabel: o.label, packQty: o.packQty, minQty: o.minQty, qtyStep: o.qtyStep }));
}

const previewSchema = z.array(z.object({ offerId: z.string().uuid(), quantity: z.number().int().positive() })).max(checkoutConfig.maxItemsPerCart);

/** "Total hoje, sem frete" enquanto a loja monta: as mesmas conferências do cliente, sem gravar nada. */
export async function previewItems(user: SessionUser, raw: unknown) {
  requirePermission(user, "shared_carts.write");
  const wanted = previewSchema.parse(raw);
  const offers = await db.productOffer.findMany({ where: { id: { in: wanted.map((i) => i.offerId) } }, select: { id: true, ...itemsInclude.items.include.offer.select, product: itemsInclude.items.include.product } });
  const byId = new Map(offers.map((o) => [o.id, o]));
  const items = wanted.flatMap((i) => { const o = byId.get(i.offerId); return o ? [{ offerId: i.offerId, quantity: i.quantity, offer: o, product: o.product }] : []; });
  return describeItems(items);
}

/** Desliga o link. Repetir não muda a data nem o registro. */
export async function disableSharedCart(user: SessionUser, id: string) {
  requirePermission(user, "shared_carts.write");
  const uuid = z.string().uuid().parse(id);
  await db.$transaction(async (tx) => {
    const { count } = await tx.sharedCart.updateMany({ where: { id: uuid, disabledAt: null }, data: { disabledAt: new Date() } });
    await tx.sharedCartCard.deleteMany({ where: { sharedCartId: uuid } });
    if (count) await audit({ actorType: "user", actorId: user.id, action: "shared_cart.disabled", entityType: "shared_cart", entityId: uuid }, tx);
  });
}

/** Para "Duplicar": nome e itens, que a tela de montar usa como ponto de partida. */
export async function getSharedCartForCopy(user: SessionUser, id: string) {
  requirePermission(user, "shared_carts.write");
  const c = await db.sharedCart.findUnique({ where: { id: z.string().uuid().parse(id) }, include: { items: { orderBy: { position: "asc" } } } });
  if (!c) throw new NotFoundError("Carrinho para cliente");
  return { name: c.name, items: c.items.map((i) => ({ offerId: i.offerId, quantity: i.quantity })) };
}

/** Link que ainda vale: inexistente, fora do formato, vencido e desligado são a mesma coisa (null). */
async function findActive(code: string) {
  if (!CODE.test(code)) return null;
  const c = await db.sharedCart.findUnique({ where: { code }, include: itemsInclude });
  return c && statusOf(c) === "active" ? c : null;
}

/** O endereço da imagem só precisa saber se o link vale: não lê itens, preço nem estoque. */
export async function activeSharedCartId(code: string) {
  if (!CODE.test(code)) return null;
  const c = await db.sharedCart.findUnique({ where: { code }, select: { id: true, disabledAt: true, expiresAt: true } });
  return c && statusOf(c) === "active" ? c.id : null;
}

/** A imagem pronta do link: o registro guardado; sem ele, monta com os itens de hoje. */
export async function sharedCartImage(id: string) {
  const stored = await storedCard(id);
  if (stored) return stored;
  const c = await db.sharedCart.findUniqueOrThrow({ where: { id }, include: itemsInclude });
  return ensureCard(id, cardItems((await describeItems(c.items)).items));
}

export const sharedCartCodeExists = async (code: string) => CODE.test(code) && (await db.sharedCart.count({ where: { code } })) > 0;

/** O que o cliente vê. Sem nome interno, sem quem criou. Não grava nada. */
export async function viewSharedCart(code: string) {
  const c = await findActive(code);
  return c ? { id: c.id, code: c.code, ...(await describeItems(c.items)) } : null;
}

/** "Colocar no meu carrinho": soma ao que já existe (fica a maior quantidade); o indisponível fica de fora. */
export async function addSharedCartToCart(code: string, token: string, customerId: string | null) {
  const c = await findActive(code);
  if (!c) throw new ValidationError(LINK_GONE, "link");
  return addLinesKeepingLargest(token, customerId, c.items.map((i) => ({ offerId: i.offerId, quantity: i.quantity })));
}
