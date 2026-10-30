/**
 * R-157 (docs/05-seguranca/R-157_PROMOCAO_SEM_CATEGORIA.md) — escrito ANTES da correção, no banco `_test`.
 * Produto SEM categoria recebia TODAS as promoções de categoria, na vitrine e no carrinho/checkout: o filtro de `resolveUnitPrice`
 * usava `categoryId: product.categoryId ?? undefined`, e o Prisma ignora o `undefined`. A prévia de impacto da tela de promoções já
 * contava só os produtos DA categoria — o preço cobrado não batia com o que o dono aprovou. Agora: promoção de categoria vale só para
 * produto daquela categoria; promoção para todos e por produto continuam valendo para quem não tem categoria. Uma regra só para o
 * carrinho/checkout (`resolveUnitPrice`), a página (`publicOfferPrice`) e a vitrine em lote (`publicOfferPriceMany`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { publicOfferPrice, publicOfferPriceMany, resolveUnitPrice, setChannelPrice } from "@/modules/pricing/pricing.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000001571", email: "r157@x", name: "Admin R157", roles: ["admin"], permissions: [...roles.admin] };
const AT = new Date();
const DAY = 86_400_000;
let comCat = ""; let semCat = ""; let categoria = ""; let semCatProduto = "";

const promo = (data: { name: string; type: "percent" | "fixed"; value: number; scope: "all" | "category" | "products"; categoryId?: string; productIds?: string[] }) =>
  db.promotion.create({ data: { name: data.name, type: data.type, value: data.value, scope: data.scope, categoryId: data.categoryId ?? null,
    startsAt: new Date(AT.getTime() - DAY), endsAt: null, isActive: true, publishedAt: new Date(AT.getTime() - DAY),
    ...(data.productIds ? { items: { create: data.productIds.map((productId) => ({ productId })) } } : {}) } });

/** O mesmo preço pelos três caminhos: carrinho/checkout, página e vitrine em lote. */
async function precoNosTres(offerId: string) {
  const carrinho = await resolveUnitPrice({ offerId, channelCode: "site", quantity: 1, at: AT });
  const pagina = await publicOfferPrice(offerId, "site", AT);
  const vitrine = (await publicOfferPriceMany([offerId], "site", AT)).get(offerId);
  expect(pagina).toEqual(vitrine);
  expect(pagina?.unitPriceCents).toBe(carrinho.unitPriceCents);
  return { cents: carrinho.unitPriceCents, source: carrinho.source };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const a = await db.productOffer.findFirstOrThrow({ where: { product: { sku: "RCV-MRV412" } }, include: { product: true } });
  const b = await db.productOffer.findFirstOrThrow({ where: { product: { sku: "RCV-DH7512" } }, include: { product: true } });
  await setChannelPrice(admin, { channelCode: "site", offerId: a.id, regularPriceCents: 30000 });
  await setChannelPrice(admin, { channelCode: "site", offerId: b.id, regularPriceCents: 26370 });
  await db.product.update({ where: { id: b.product.id }, data: { categoryId: null } });            // produto SEM categoria
  comCat = a.id; semCat = b.id; categoria = a.product.categoryId!; semCatProduto = b.product.id;
  await promo({ name: "Receptoras -R$ 10", type: "fixed", value: 1000, scope: "category", categoryId: categoria });
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-157 — promoção de categoria só para produto da categoria", () => {
  it("só promoção de categoria: o produto da categoria recebe; o SEM categoria paga o preço normal (carrinho, página e vitrine)", async () => {
    expect(await precoNosTres(comCat)).toEqual({ cents: 29000, source: "promotion" });
    expect(await precoNosTres(semCat)).toEqual({ cents: 26370, source: "regular" });      // antes: 25370 (desconto de outra categoria)
  });
  it("promoção para TODOS continua valendo para quem não tem categoria", async () => {
    const geral = await promo({ name: "Tudo 10%", type: "percent", value: 10, scope: "all" });
    expect(await precoNosTres(comCat)).toEqual({ cents: 27000, source: "promotion" });   // a melhor entre −R$ 10 e −10%
    expect(await precoNosTres(semCat)).toEqual({ cents: 23733, source: "promotion" });   // só a geral
    await db.promotion.update({ where: { id: geral.id }, data: { isActive: false, publishedAt: null } });
  });
  it("promoção POR PRODUTO continua valendo para o produto sem categoria", async () => {
    await promo({ name: "DH7512 -R$ 20", type: "fixed", value: 2000, scope: "products", productIds: [semCatProduto] });
    expect(await precoNosTres(semCat)).toEqual({ cents: 24370, source: "promotion" });
  });
});
