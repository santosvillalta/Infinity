/**
 * Arquiteto 29 — prova de que a vitrine em LOTE mostra exatamente o que a conta ITEM A ITEM mostra, num catálogo com tudo o que complica:
 * promoção, pacote (várias ofertas), kit pelas peças, sob encomenda, esgotado (com reserva), sob consulta e sem preço. Banco `_test`.
 * A versão "item a item" é a da PÁGINA do produto (`getPublicProductPage`: `publicOfferPrice` por oferta + `getSellableStock`, a mesma fonte do
 * carrinho) — um caminho de código separado dos cartões em lote (`publicOfferPriceMany`, `publicAvailabilityMany`). Também CONTA as consultas
 * (antes/depois) e registra o resultado no console, para o PR.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { countQueries } from "./helpers/query-counter";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { setBundleItems } from "@/modules/products/products.service";
import { recordMovement, reserve } from "@/modules/inventory/inventory.service";
import { browseCatalog, getPublicProductPage, homeData, type PublicCard } from "@/modules/catalog/catalog.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000029a1", email: "arq29v@x", name: "Admin Arq29 vitrine", roles: ["admin"], permissions: [...roles.admin] };
const AT = new Date(); const DAY = 86_400_000;
const sku = async (s: string) => db.product.findUniqueOrThrow({ where: { sku: s }, include: { offers: { orderBy: { packQty: "asc" } } } });
const preco = (offerId: string, regularPriceCents: number, extra: Record<string, unknown> = {}) => setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents, ...extra });
const SKUS = ["PCB-P39", "RCV-MRV412", "PIX-P39-OUT", "KIT-RCV-10", "RCV-DH7508", "RCV-DH7512", "CI-PENDENTE", "PIX-P29", "PCB-P29"];
const slugs: Record<string, string> = {};

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const P = Object.fromEntries(await Promise.all(SKUS.map(async (s) => [s, await sku(s)])));
  for (const s of SKUS) { await db.product.update({ where: { id: P[s].id }, data: { status: "active", needsReview: false } }); slugs[s] = P[s].slug; }
  // 1) comum, com promoção por produto (10%) e reserva ativa: 20 em mãos − 3 reservadas
  await preco(P["PCB-P39"].offers[0].id, 35000);
  await recordMovement(admin, { productId: P["PCB-P39"].id, type: "in_", quantity: 20 }); await reserve({ productId: P["PCB-P39"].id, quantity: 3 });
  await db.promotion.create({ data: { name: "PCB 10%", type: "percent", value: 10, scope: "products", startsAt: new Date(AT.getTime() - DAY), isActive: true, publishedAt: new Date(AT.getTime() - DAY), items: { create: [{ productId: P["PCB-P39"].id }] } } });
  // 2) pacote: duas ofertas ativas do mesmo produto, preços diferentes
  for (const o of P["PIX-P39-OUT"].offers) { if (o.packQty === 500) await db.productOffer.update({ where: { id: o.id }, data: { isActive: false } }); else await preco(o.id, o.packQty === 100 ? 4975 : 34935); }
  await recordMovement(admin, { productId: P["PIX-P39-OUT"].id, type: "in_", quantity: 1000 });
  // 3) comum + kit pelas peças (a peça e o pixel)
  await preco(P["RCV-MRV412"].offers[0].id, 30000);
  await recordMovement(admin, { productId: P["RCV-MRV412"].id, type: "in_", quantity: 25 });
  await setBundleItems(admin, P["KIT-RCV-10"].id, [{ componentProductId: P["RCV-MRV412"].id, quantity: 10 }, { componentProductId: P["PIX-P39-OUT"].id, quantity: 100 }]);
  await preco(P["KIT-RCV-10"].offers[0].id, 60000);
  // 4) sob encomenda: aceita vender sem estoque
  await preco(P["RCV-DH7508"].offers[0].id, 25000, { promoPriceCents: 20000, promoStartsAt: new Date(AT.getTime() - DAY), promoEndsAt: new Date(AT.getTime() + DAY) });
  await db.product.update({ where: { id: P["RCV-DH7508"].id }, data: { allowBackorder: true } });
  // 5) esgotado: tem 5 em mãos, todos reservados
  await preco(P["RCV-DH7512"].offers[0].id, 26370);
  await recordMovement(admin, { productId: P["RCV-DH7512"].id, type: "in_", quantity: 5 }); await reserve({ productId: P["RCV-DH7512"].id, quantity: 5 });
  // 6) sob consulta (só orçamento), com preço e estoque
  await preco(P["CI-PENDENTE"].offers[0].id, 34935);
  await recordMovement(admin, { productId: P["CI-PENDENTE"].id, type: "in_", quantity: 9 });
  await db.product.update({ where: { id: P["CI-PENDENTE"].id }, data: { saleMode: "quote" } });
  // 7) sem preço no site, com estoque
  await recordMovement(admin, { productId: P["PIX-P29"].id, type: "in_", quantity: 500 });
  // 8) preço promocional manual vigente, sem estoque e sem encomenda
  await preco(P["PCB-P29"].offers[0].id, 35000, { promoPriceCents: 33000 });
}, 240_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

/** O cartão que a conta ITEM A ITEM (a da página do produto) prevê para o produto. */
async function cartaoPelaPagina(slug: string) {
  const page = (await getPublicProductPage(slug))!;
  const priced = page.offers.map((o) => o.price).filter((x): x is NonNullable<typeof x> => x !== null);
  const best = priced.length ? priced.reduce((a, b) => (b.unitPriceCents < a.unitPriceCents ? b : a)) : null;
  return { slug, fromPriceCents: best?.unitPriceCents ?? null, fromRegularCents: best?.regularPriceCents ?? null, onSale: best?.onSale ?? false, availability: page.availability,
    quoteOnly: page.saleMode === "quote" || page.availability === "quote_only",
    purchasable: best !== null && page.saleMode !== "quote" && ["in_stock", "low_stock", "backorder"].includes(page.availability) };
}
const doCartao = (c: PublicCard) => ({ slug: c.slug, fromPriceCents: c.fromPriceCents, fromRegularCents: c.fromRegularCents, onSale: c.onSale, availability: c.availability, quoteOnly: c.quoteOnly, purchasable: c.purchasable });

describe("Arq29 — cartões em lote = conta item a item", () => {
  it("valores escritos à mão: promoção, pacote, kit, encomenda, esgotado, sob consulta e sem preço", async () => {
    const lista = (await browseCatalog({ pageSize: 48 })).items;
    const c = (s: string) => doCartao(lista.find((x) => x.slug === slugs[s])!);
    expect(c("PCB-P39")).toMatchObject({ fromPriceCents: 31500, fromRegularCents: 35000, onSale: true, availability: "in_stock", purchasable: true });     // 35000 − 10%; 17 livres
    expect(c("PIX-P39-OUT")).toMatchObject({ fromPriceCents: 4975, onSale: false, purchasable: true });                                                        // o menor pacote
    expect(c("RCV-MRV412")).toMatchObject({ fromPriceCents: 30000, availability: "in_stock", purchasable: true });
    expect(c("KIT-RCV-10")).toMatchObject({ fromPriceCents: 60000, availability: "low_stock", purchasable: true });                                            // min(25/10, 1000/100) = 2 kits
    expect(c("RCV-DH7508")).toMatchObject({ fromPriceCents: 20000, fromRegularCents: 25000, onSale: true, availability: "backorder", purchasable: true });     // sob encomenda
    expect(c("RCV-DH7512")).toMatchObject({ fromPriceCents: 26370, availability: "out_of_stock", purchasable: false });                                        // 5 em mãos, 5 reservadas
    expect(c("CI-PENDENTE")).toMatchObject({ fromPriceCents: 34935, availability: "quote_only", quoteOnly: true, purchasable: false });                        // só orçamento
    expect(c("PIX-P29")).toMatchObject({ fromPriceCents: null, purchasable: false });                                                                          // sem preço
    expect(c("PCB-P29")).toMatchObject({ fromPriceCents: 33000, onSale: true, availability: "out_of_stock", purchasable: false });                             // preço manual, sem estoque
  });

  it("cada cartão do catálogo, da home e do filtro 'só disponíveis' = a previsão item a item (página do produto)", async () => {
    const prevista = new Map<string, Awaited<ReturnType<typeof cartaoPelaPagina>>>();
    for (const s of SKUS) prevista.set(slugs[s], await cartaoPelaPagina(slugs[s]));
    const catalogo = (await browseCatalog({ pageSize: 48 })).items;
    expect(catalogo.length).toBe(SKUS.length);
    for (const card of catalogo) expect(doCartao(card), card.slug).toEqual(prevista.get(card.slug));
    const home = await homeData();
    for (const card of [...home.featured, ...home.latest]) expect(doCartao(card), `home ${card.slug}`).toEqual(prevista.get(card.slug));
    // filtro e ordenação por preço usam as mesmas chaves em lote: o conjunto e a ordem têm de bater com a previsão
    const disponiveis = (await browseCatalog({ pageSize: 48, onlyAvailable: true })).items.map((x) => x.slug).sort();
    expect(disponiveis).toEqual([...prevista.values()].filter((x) => x.purchasable).map((x) => x.slug).sort());
    const porPreco = (await browseCatalog({ pageSize: 48, sort: "price_asc" })).items.map((x) => x.fromPriceCents);
    const comPreco = porPreco.filter((x): x is number => x !== null);
    expect(comPreco).toEqual([...comPreco].sort((a, b) => a - b));
    expect(porPreco.slice(comPreco.length).every((x) => x === null), "sem preço vai para o fim").toBe(true);
  });

  it("CONSULTAS: a lista pede preço e estoque em lote — conta fixa, bem abaixo da conta item a item", async () => {
    const itemAItem = await countQueries(async () => { for (const s of SKUS) await getPublicProductPage(slugs[s]); });
    const lote = await countQueries(() => browseCatalog({ pageSize: 48 }));
    const lote2 = await countQueries(async () => { await db.product.update({ where: { sku: "PIX-P29" }, data: { status: "draft" } }); return browseCatalog({ pageSize: 48 }); });   // 1 produto a menos
    console.log(`[Arq29] vitrine com ${SKUS.length} produtos: item a item (página do produto de cada um) = ${itemAItem.queries} consultas; cartões em lote = ${lote.queries} consultas (${lote2.queries - 1} com um produto a menos)`);
    expect(lote.queries, "a conta da lista não depende do número de produtos").toBeLessThanOrEqual(lote2.queries - 1 + 2);
    expect(lote.queries).toBeLessThan(itemAItem.queries);
    expect(lote.queries).toBeLessThanOrEqual(45);
  });
});
