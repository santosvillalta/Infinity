/** Etapa 24A.3A — catálogo, busca, categorias, filtros e facetas contra Postgres real (banco *_test). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, updateProduct } from "@/modules/products/products.service";
import { publishAsLegacy } from "./helpers/legacy-publish";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { catalogListing } from "@/modules/catalog/catalog.service";
import { FORBIDDEN_PUBLIC_KEYS } from "@/modules/products/products.public-repo";
import { loadCatalog } from "@/app/(storefront)/c/load-catalog";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000004", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const ids: Record<string, string> = {};
/** Quantidade característica: se aparecer como número no JSON público, houve vazamento de estoque exato. */
const STOCK = 4321;

/** Publica de verdade (preço no site, foto, medidas, estoque, active) — mesmo caminho do painel. */
async function publish(sku: string, priceCents: number) {
  const p = await db.product.findUniqueOrThrow({ where: { sku }, include: { offers: { orderBy: { packQty: "asc" } } } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: p.offers[0].id, regularPriceCents: priceCents });
  await addImage(admin, p.id, { url: `/uploads/${p.id}.jpg`, alt: "foto" });
  await updateProduct(admin, p.id, { weightGrams: 100, heightMm: 10, widthMm: 100, lengthMm: 100 });
  await recordMovement(admin, { productId: p.id, type: "in_", quantity: STOCK });
  await publishAsLegacy(admin, p.id);                                            // marca provisória = dado anterior à regra
  ids[sku] = p.id;
}
async function setAttr(sku: string, slug: string, v: { text?: string; num?: number }) {
  const a = await db.attribute.findUniqueOrThrow({ where: { slug } });
  await db.productAttributeValue.create({ data: { productId: ids[sku], attributeId: a.id, valueText: v.text ?? null, valueNumber: v.num ?? null } });
}
const skus = async (raw: Record<string, string>, category?: string) => (await loadCatalog(raw, category)).result.items.map((i) => i.sku).sort();

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  await publish("PIX-P39-OUT", 4975);
  await publish("RCV-MRV208N", 30000);
  await publish("RCV-DH7508", 25000);
  await setAttr("PIX-P39-OUT", "pitch", { num: 3.9 });
  await setAttr("PIX-P39-OUT", "ambiente", { text: "Outdoor" });
  await setAttr("RCV-MRV208N", "tensao", { num: 5 });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("24A.3A — busca", () => {
  it("por código, por tipo de peça (nome da categoria) e por nome", async () => {
    expect(await skus({ q: "MRV208" })).toEqual(["RCV-MRV208N"]);
    expect(await skus({ q: "DH7508" })).toEqual(["RCV-DH7508"]);
    expect(await skus({ q: "placa receptora" })).toEqual(["RCV-DH7508", "RCV-MRV208N"]);
    expect(await skus({ q: "pixel p3.9" })).toContain("PIX-P39-OUT");
  });
  it("sem resultado: lista vazia, total 0, facetas ainda calculadas (sem erro)", async () => {
    const { result } = await loadCatalog({ q: "zzzz-nada-disso" });
    expect(result.total).toBe(0); expect(result.items).toEqual([]);
    expect(result.facets.categories.every((c) => c.count === 0)).toBe(true);
  });
  it("produto em rascunho nunca aparece — nem por busca, nem nas contagens", async () => {
    expect(await skus({ q: "PCB P3.9" })).not.toContain("PCB-P39");
    const { result } = await loadCatalog({});
    expect(result.total).toBe(3);
    expect(result.facets.categories.find((c) => c.slug === "placas-receptoras")?.count).toBe(2); // seed tem 5 receptoras, 2 publicadas
  });
});

describe("24A.3A — categoria e filtros", () => {
  it("categoria: só produtos publicados dela (mesma base do catálogo)", async () => {
    expect(await skus({}, "placas-receptoras")).toEqual(["RCV-DH7508", "RCV-MRV208N"]);
    expect(await skus({}, "fontes")).toEqual([]);
  });
  it("atributo filtrável: número aceita ponto ou vírgula; texto sem diferenciar maiúsculas", async () => {
    expect(await skus({ pitch: "3.9" })).toEqual(["PIX-P39-OUT"]);
    expect(await skus({ pitch: "3,9" })).toEqual(["PIX-P39-OUT"]);
    expect(await skus({ ambiente: "outdoor" })).toEqual(["PIX-P39-OUT"]);
    expect(await skus({ tensao: "5" }, "placas-receptoras")).toEqual(["RCV-MRV208N"]);
    expect(await skus({ pitch: "2.5" })).toEqual([]);
  });
  it("facetas: só atributos com valor real; marca placeholder fica de fora; há preço público", async () => {
    const { result } = await loadCatalog({});
    expect(result.facets.attributes.map((a) => a.slug).sort()).toEqual(["ambiente", "pitch", "tensao"]); // "compatibilidade" sem valor não aparece
    expect(result.facets.attributes.find((a) => a.slug === "pitch")?.values).toEqual([{ value: "3.9", count: 1 }]);
    expect(result.facets.brands.map((b) => b.name)).toEqual(["Novastar"]);
    expect(result.facets.hasPrices).toBe(true);
  });
  it("marca por slug", async () => {
    expect(await skus({ marca: "novastar" })).toEqual(["RCV-MRV208N"]);
  });
  it("parâmetros fora da allowlist ou inválidos são ignorados, sem erro", async () => {
    const { state, result } = await loadCatalog({ sort: "hack", page: "-3", marca: "<script>", foo: "bar", disp: "yes", q: "x".repeat(500) });
    expect(state).toMatchObject({ sort: undefined, page: 1, brandSlug: undefined, attributes: {}, onlyAvailable: false });
    expect(state.q!.length).toBeLessThanOrEqual(80);
    expect(result.total).toBe(0);
  });
  it("atributo NÃO filtrável não vira filtro, mesmo presente na URL", async () => {
    await db.attribute.update({ where: { slug: "ambiente" }, data: { isFilterable: false } });
    try { expect((await loadCatalog({ ambiente: "outdoor" })).state.attributes).toEqual({}); }
    finally { await db.attribute.update({ where: { slug: "ambiente" }, data: { isFilterable: true } }); }
  });
});

describe("24A.3A — ordenação e paginação", () => {
  it("página no banco: páginas distintas, total estável, página além do fim vazia", async () => {
    const p1 = await catalogListing({ sort: "name", page: 1, pageSize: 2 });
    const p2 = await catalogListing({ sort: "name", page: 2, pageSize: 2 });
    expect(p1.total).toBe(3); expect(p2.total).toBe(3);
    expect(p1.items).toHaveLength(2); expect(p2.items).toHaveLength(1);
    expect(new Set([...p1.items, ...p2.items].map((i) => i.id)).size).toBe(3);
    expect((await catalogListing({ page: 99, pageSize: 2 })).items).toEqual([]);
  });
  it("ordenação por preço (resolvido no servidor) e 'só disponíveis' continuam corretos", async () => {
    expect((await catalogListing({ sort: "price_asc" })).items.map((i) => i.fromPriceCents)).toEqual([4975, 25000, 30000]);
    expect((await catalogListing({ sort: "price_desc" })).items[0].sku).toBe("RCV-MRV208N");
    expect((await catalogListing({ onlyAvailable: true })).items.every((i) => i.purchasable)).toBe(true);
  });
  it("nome A–Z", async () => {
    const names = (await catalogListing({ sort: "name" })).items.map((i) => i.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});

describe("24A.3A — nada interno na resposta pública", () => {
  it("itens e facetas sem custo, margem, estoque exato, alias, canal", async () => {
    const { result } = await loadCatalog({ q: "receptora" });
    const json = JSON.stringify(result);
    for (const k of FORBIDDEN_PUBLIC_KEYS) expect(json).not.toContain(`"${k}"`);
    expect(json).not.toMatch(/"(stock|quantity|onHand|cost|margin|fee)[A-Za-z]*"\s*:/i);
    expect(json).not.toContain("Receiving/receiver Card Novastar Mrv208-n"); // alias nunca exposto
    expect(json).not.toMatch(new RegExp(`[:\\[,]${STOCK}[,\\]}]`)); // a quantidade em estoque não aparece como valor
  });
});
