/**
 * R-186 + R-187 — docs/03-funcionalidades/R-186_R-187_VITRINE_ESTOQUE_PAGINADOS.md. Banco `_test` próprio.
 * (a) a vitrine ordenada/filtrada por preço devolve EXATAMENTE o que o algoritmo antigo devolvia (todos os cartões, ordena, filtra, corta);
 * (b) o cache das chaves de ordenação: fica velho só na ORDEM, o cartão é de agora, e `clearCatalogSortCache` renova;
 * (c) tela Estoque paginada, com o estoque igual ao de `getStock`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { catalogListing, type CatalogFilter, type PublicCard } from "@/modules/catalog/catalog.service";
import { clearCatalogSortCache, setCatalogSortCacheTtlForTests } from "@/modules/catalog/sort-cache";
import { getStock, listStockOverview, recordMovement, STOCK_OVERVIEW_PAGE_SIZE } from "@/modules/inventory/inventory.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000018a1", email: "a18@x", name: "a18", roles: ["admin"], permissions: [...roles.admin] };
const PAGE = 5;
let firstOffer = "";

/** 14 produtos publicados com o que muda o cartão: preço empatado, faixa, promoção de produto, sob consulta, sem preço, encomenda, esgotado. */
beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await db.product.updateMany({ data: { status: "draft" } });                          // só os produtos do teste ficam publicados
  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  const category = await db.category.findFirst({ where: { deletedAt: null, isActive: true }, select: { id: true } });
  const promo = await db.promotion.create({ data: { name: "teste 20%", type: "percent", value: 20, scope: "products", startsAt: new Date(Date.now() - 60_000), isActive: true, publishedAt: new Date() } });
  for (let k = 0; k < 14; k++) {
    const id = randomUUID();
    await db.product.create({ data: { id, sku: `R186-${k}`, name: `[TESTE] Produto ${String(k).padStart(2, "0")}`, slug: `r186-${k}`, status: "active", needsReview: false,
      categoryId: category?.id ?? null, saleMode: k === 3 ? "quote" : "both", allowBackorder: k === 5, isFeatured: k % 4 === 0, stockMin: 3 } });
    const offerIds: string[] = [];
    for (const [j, packQty] of [1, 10].slice(0, 1 + (k % 2)).entries()) {
      const offer = await db.productOffer.create({ data: { productId: id, packQty, label: packQty === 1 ? "Unidade" : "10 unidades", minQty: 1, qtyStep: 1, isDefault: j === 0, sortOrder: j } });
      offerIds.push(offer.id);
      if (k === 4) continue;                                                               // sem preço
      const cp = await db.channelPrice.create({ data: { channelId: site.id, productId: id, offerId: offer.id, regularPriceCents: (k === 7 || k === 8 ? 2_500 : 1_000 + ((k * 3_701) % 9_000)) * packQty } });
      if (k === 9) await db.priceTier.create({ data: { channelPriceId: cp.id, minQty: 1, unitPriceCents: 900 * packQty } });   // faixa alcançada na menor compra
    }
    if (k === 0) firstOffer = offerIds[0];
    if (k === 10) await db.promotionItem.create({ data: { promotionId: promo.id, productId: id } });
    if (k !== 5 && k !== 6) await db.inventoryMovement.create({ data: { productId: id, type: "in_", quantity: 2 + k, note: "teste" } });   // 5 encomenda, 6 esgotado
  }
}, 180_000);
afterAll(async () => { setCatalogSortCacheTtlForTests(null); await truncateAll(); await db.$disconnect(); });

/** Todos os cartões pelo caminho SEM preço (inalterado: pagina no banco e monta cartões), na ordem do banco da `sort`. */
async function allCards(sort: "featured" | "name"): Promise<PublicCard[]> {
  const out: PublicCard[] = [];
  for (let page = 1; ; page++) { const r = await catalogListing({ sort, page, pageSize: 48 }); out.push(...r.items); if (out.length >= r.total) return out; }
}
/** O algoritmo ANTIGO de `runBrowse` com dependência de preço, copiado como era (main 3328c018). */
function oldAlgorithm(cards: PublicCard[], f: CatalogFilter) {
  let c = [...cards];
  if (f.minCents != null) c = c.filter((x) => x.fromPriceCents != null && x.fromPriceCents >= f.minCents!);
  if (f.maxCents != null) c = c.filter((x) => x.fromPriceCents != null && x.fromPriceCents <= f.maxCents!);
  if (f.onlyAvailable) c = c.filter((x) => x.purchasable);
  if (f.sort === "price_asc" || f.sort === "price_desc") {
    const dir = f.sort === "price_asc" ? 1 : -1;
    c.sort((a, b) => (a.fromPriceCents == null ? 1 : b.fromPriceCents == null ? -1 : (a.fromPriceCents - b.fromPriceCents) * dir));
  }
  const page = f.page ?? 1;
  return { items: c.slice((page - 1) * PAGE, page * PAGE), total: c.length };
}

describe("R-186 — vitrine: mesmas listas do algoritmo antigo, sem ler o catálogo inteiro", () => {
  const cases: CatalogFilter[] = [];
  for (const sort of ["price_asc", "price_desc"] as const) for (const page of [1, 2, 3]) cases.push({ sort, page });
  cases.push({ onlyAvailable: true }, { onlyAvailable: true, page: 2 }, { onlyAvailable: true, sort: "price_desc" }, { onlyAvailable: true, sort: "name" },
    { minCents: 2_000, maxCents: 6_000 }, { minCents: 2_500, maxCents: 2_500, sort: "price_asc" }, { maxCents: 1_500, sort: "price_desc", page: 2 }, { minCents: 99_999_999 });

  it.each(cases)("%o → mesmos cartões, mesma ordem, mesmo total", async (f) => {
    const reference = oldAlgorithm(await allCards(f.sort === "name" ? "name" : "featured"), f);
    const got = await catalogListing({ ...f, pageSize: PAGE });
    expect(got.total).toBe(reference.total);
    expect(got.items).toEqual(reference.items);
  });

  it("B-5 da revisão do #192: página NaN, negativa ou fracionária vira página 1 (ou a parte inteira) também chamando o serviço direto", async () => {
    for (const page of [Number.NaN, -3, 0]) expect((await catalogListing({ sort: "price_asc", page, pageSize: PAGE })).page).toBe(1);
    expect((await catalogListing({ sort: "price_asc", page: 2.7, pageSize: PAGE })).page).toBe(2);
  });

  it("o recorte cobre os casos que mudam o cartão (sanidade do cenário)", async () => {
    const cards = await allCards("featured");
    expect(cards).toHaveLength(14);
    expect(cards.some((c) => c.fromPriceCents == null)).toBe(true);                             // sem preço
    expect(cards.some((c) => c.quoteOnly && c.fromPriceCents != null)).toBe(true);              // sob consulta (com preço cadastrado)
    expect(cards.some((c) => c.availability === "backorder" && c.purchasable)).toBe(true);      // sob encomenda sem estoque
    expect(cards.some((c) => c.onSale)).toBe(true);                                              // promoção/faixa
    expect(cards.some((c) => !c.purchasable && c.fromPriceCents != null)).toBe(true);           // esgotado com preço
    expect(cards.filter((c) => c.fromPriceCents === 2_500).length).toBeGreaterThanOrEqual(2);   // empate: a ordem do banco desempata
  });
});

describe("R-186 — cache das chaves de ordenação (60 s em produção)", () => {
  it("dentro do prazo a ORDEM pode ser a de antes, mas o preço do cartão é de agora; limpar o cache renova", async () => {
    setCatalogSortCacheTtlForTests(60_000);
    try {
      const before = await catalogListing({ sort: "price_asc", pageSize: 48 });
      const first = before.items.find((c) => c.sku === "R186-0")!;
      await setChannelPrice(admin, { channelCode: "site", offerId: firstOffer, regularPriceCents: 1 });   // R$ 0,01: iria para o topo
      const cached = await catalogListing({ sort: "price_asc", pageSize: 48 });
      expect(cached.items.map((c) => c.id)).toEqual(before.items.map((c) => c.id));            // ordem do cache
      expect(cached.items.find((c) => c.id === first.id)!.fromPriceCents).toBe(1);              // cartão: preço de agora
      clearCatalogSortCache();                                                                   // o que `revalidateStore` faz
      expect((await catalogListing({ sort: "price_asc", pageSize: 48 })).items[0].id).toBe(first.id);
    } finally {
      await setChannelPrice(admin, { channelCode: "site", offerId: firstOffer, regularPriceCents: 1_000 });
      setCatalogSortCacheTtlForTests(null);
    }
  });
});

describe("R-187 — tela Estoque paginada, estoque em lote", () => {
  it("páginas de 100 na ordem do SKU, total certo, estoque igual ao de getStock; 'só abaixo do mínimo' filtra antes de paginar", async () => {
    const all = await db.product.count({ where: { deletedAt: null } });
    const p1 = await listStockOverview(admin, {});
    expect(p1.total).toBe(all);
    expect(p1.pageSize).toBe(STOCK_OVERVIEW_PAGE_SIZE);
    expect(p1.rows.length).toBe(Math.min(all, STOCK_OVERVIEW_PAGE_SIZE));
    expect(p1.rows.map((r) => r.sku)).toEqual([...p1.rows.map((r) => r.sku)].sort());
    for (const r of p1.rows.filter((x) => x.sku.startsWith("R186-"))) expect(r.stock).toEqual(await getStock(r.id));
    const busca = await listStockOverview(admin, { q: "r186" });
    expect(busca.total).toBe(14);
    const baixos = await listStockOverview(admin, { q: "R186", lowOnly: true });
    const esperado = (await Promise.all(busca.rows.map(async (r) => ({ sku: r.sku, s: await getStock(r.id), min: r.stockMin })))).filter((x) => x.s.available <= x.min).map((x) => x.sku);
    expect(baixos.rows.map((r) => r.sku)).toEqual(esperado);
    expect(baixos.total).toBe(esperado.length);
    expect((await listStockOverview(admin, { q: "R186", page: 2 })).rows).toEqual([]);         // página além do fim: vazia, total certo
    expect((await listStockOverview(admin, { page: -3 })).page).toBe(1);
  });

  it("depois de uma saída, o estoque da tela acompanha (sem cache)", async () => {
    const p = await db.product.findUniqueOrThrow({ where: { sku: "R186-13" } });
    await recordMovement(admin, { productId: p.id, type: "out", quantity: 1, note: "teste" });
    const row = (await listStockOverview(admin, { q: "R186-13" })).rows[0];
    expect(row.stock).toEqual(await getStock(p.id));
  });
});
