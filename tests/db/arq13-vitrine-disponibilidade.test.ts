/**
 * Arquiteto 13 — bug 2 (docs/03-funcionalidades/ARQ13_FOTO_GRANDE_E_VITRINE.md), escrito ANTES da correção, no banco `_test`.
 * O cartão da vitrine (início, catálogo) dizia "Indisponível" para produto COM estoque que a página do produto dizia "Disponível":
 * o cartão lia o cache de estoque do PRÓPRIO produto (sempre 0 no kit montado pelas peças) e ignorava o pacote mínimo; a página
 * usa `getStock` (a mesma do carrinho e da reserva). Agora os dois respondem igual, pela mesma fonte.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setBundleItems, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { browseCatalog, getPublicProductPage, homeData } from "@/modules/catalog/catalog.service";
import { productAvailability } from "@/modules/catalog/offer-availability";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000013a1", email: "arq13@x", name: "Admin Arq13", roles: ["admin"], permissions: [...roles.admin] };
let rcv = ""; let kitSlug = ""; let pixSlug = ""; let pix = "";

/** Cartão da vitrine (início e catálogo) × página do produto, para o mesmo slug. */
async function vitrineEPagina(slug: string) {
  const home = await homeData();
  const naHome = [...home.featured, ...home.latest].find((c) => c.slug === slug)!;
  const noCatalogo = (await browseCatalog({ pageSize: 48 })).items.find((c) => c.slug === slug)!;
  const pagina = (await getPublicProductPage(slug))!;
  return { naHome, noCatalogo, pagina };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV412" } })).id;
  await recordMovement(admin, { productId: rcv, type: "in_", quantity: 30 });           // 30 placas → 30 kits de 1 placa
  const k = await db.product.findUniqueOrThrow({ where: { sku: "KIT-RCV-10" }, include: { offers: true } });
  await setBundleItems(admin, k.id, [{ componentProductId: rcv, quantity: 1 }]);
  await db.product.update({ where: { id: k.id }, data: { needsReview: false, name: "Kit Arq13 (1 placa)" } });
  await setChannelPrice(admin, { channelCode: "site", offerId: k.offers[0].id, regularPriceCents: 60000 });
  await addImage(admin, k.id, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, k.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await setProductStatus(admin, k.id, "active");
  kitSlug = k.slug;

  // pixel vendido SÓ em pacotes de 100 e 1.000: 50 em estoque não cobrem a menor compra
  const p = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" }, include: { offers: true } });
  pix = p.id;
  await db.productOffer.updateMany({ where: { productId: p.id, packQty: 500 }, data: { isActive: false } });   // oferta pendente do seed
  for (const o of p.offers.filter((o) => o.packQty !== 500)) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 4975 * (o.packQty / 100) });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false, brandId: null } });
  await addImage(admin, p.id, { url: "/p.jpg", alt: "f" });
  await updateProduct(admin, p.id, { weightGrams: 20, heightMm: 10, widthMm: 50, lengthMm: 80 });
  await recordMovement(admin, { productId: p.id, type: "in_", quantity: 50 });
  await setProductStatus(admin, p.id, "active");
  pixSlug = p.slug;
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Arq13 — vitrine e página do produto dizem a mesma coisa", () => {
  it("kit montado pelas peças, COM peças em estoque → 'Disponível' no cartão (início e catálogo), como na página", async () => {
    const { naHome, noCatalogo, pagina } = await vitrineEPagina(kitSlug);
    expect(pagina.purchasable).toBe(true);
    expect(pagina.offers[0].availability).toBe("in_stock");
    for (const card of [naHome, noCatalogo]) {
      expect(card.availability).toBe("in_stock");              // antes: "out_of_stock" (cache do próprio kit = 0)
      expect(card.purchasable).toBe(true);
    }
    expect(pagina.availability).toBe("in_stock");              // o selo da página usava a mesma conta errada
  });

  it("peça do kit acabou → 'Indisponível' no cartão e na página", async () => {
    await recordMovement(admin, { productId: rcv, type: "out", quantity: 30, note: "teste arq13" });
    const { naHome, noCatalogo, pagina } = await vitrineEPagina(kitSlug);
    expect(pagina.purchasable).toBe(false);
    for (const card of [naHome, noCatalogo]) { expect(card.availability).toBe("out_of_stock"); expect(card.purchasable).toBe(false); }
    expect(pagina.availability).toBe("out_of_stock");
    await recordMovement(admin, { productId: rcv, type: "in_", quantity: 30 });
  });

  it("estoque menor que o menor pacote → o cartão não promete o que a página não vende", async () => {
    const { naHome, noCatalogo, pagina } = await vitrineEPagina(pixSlug);
    expect(pagina.purchasable).toBe(false);
    for (const card of [naHome, noCatalogo]) { expect(card.availability).toBe("out_of_stock"); expect(card.purchasable).toBe(false); }  // antes: "in_stock"
    await recordMovement(admin, { productId: pix, type: "in_", quantity: 150 });   // 200 → cobre o pacote de 100
    const depois = await vitrineEPagina(pixSlug);
    expect(depois.pagina.purchasable).toBe(true);
    for (const card of [depois.naHome, depois.noCatalogo]) { expect(card.availability).toBe("in_stock"); expect(card.purchasable).toBe(true); }
  });
});

describe("Arq13 — regra pura da faixa do produto (a mesma conta das ofertas)", () => {
  const base = { saleMode: "direct", allowBackorder: false, stockMin: 0, offers: [{ packQty: 1, minQty: 1 }] };
  it("faixas", () => {
    expect(productAvailability({ ...base, availableBaseUnits: 10 })).toBe("in_stock");
    expect(productAvailability({ ...base, availableBaseUnits: 3 })).toBe("low_stock");
    expect(productAvailability({ ...base, availableBaseUnits: 0 })).toBe("out_of_stock");
    expect(productAvailability({ ...base, availableBaseUnits: 0, allowBackorder: true })).toBe("backorder");
    expect(productAvailability({ ...base, availableBaseUnits: 99, saleMode: "quote" })).toBe("quote_only");
  });
  it("pacote: o disponível precisa cobrir a menor compra válida de ALGUMA oferta ativa (mínimo × pacote)", () => {
    const packs = { ...base, offers: [{ packQty: 100, minQty: 1 }, { packQty: 10, minQty: 3 }] };
    expect(productAvailability({ ...packs, availableBaseUnits: 29 })).toBe("out_of_stock");
    expect(productAvailability({ ...packs, availableBaseUnits: 30 })).not.toBe("out_of_stock");
  });
});
