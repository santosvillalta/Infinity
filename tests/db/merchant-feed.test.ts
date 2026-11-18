import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "@config/env";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { getPublicProductPage, quoteOfferPrice } from "@/modules/catalog/catalog.service";
import { jsonLdOffer } from "@/modules/seo/google-offer";
import { getMerchantFeedXml, loadMerchantFeed, resetMerchantFeedCache } from "@/modules/seo/merchant-feed";
import { merchantFeed } from "@config/seo-feed";

/**
 * Feed do Google Merchant Center com o banco real (docs/03-funcionalidades/GOOGLE_MERCHANT_FEED.md §2, §3 e §5):
 * o preço do feed é o MESMO do carrinho, só produto publicado entra, nada interno vaza, loja fechada = arquivo vazio.
 */
const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000e", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let pix = ""; let pixOffer = ""; let pcb = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pixOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix }, data: { needsReview: false, shortDescription: "Pixel para reposição em painéis P3.9 outdoor." } });
  await setChannelPrice(admin, { channelCode: "site", offerId: pixOffer, regularPriceCents: 4975 });
  await addImage(admin, pix, { url: "/uploads/pixel.jpg", alt: "Pixel P3.9" });
  await updateProduct(admin, pix, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 5000 });
  await setProductStatus(admin, pix, "active");
  // um segundo produto que fica rascunho (nunca deve entrar)
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  await db.product.update({ where: { id: pcb }, data: { status: "draft" } });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

const original = { url: env.NEXT_PUBLIC_SITE_URL, indexing: env.SEARCH_INDEXING };
beforeEach(() => { env.NEXT_PUBLIC_SITE_URL = "https://loja.exemplo.com.br"; env.SEARCH_INDEXING = "on"; resetMerchantFeedCache(); });
afterEach(() => { env.NEXT_PUBLIC_SITE_URL = original.url; env.SEARCH_INDEXING = original.indexing; resetMerchantFeedCache(); });

const priceCents = (price: string) => Math.round(Number(price.replace(" BRL", "")) * 100);

describe("feed do Merchant Center — banco real", () => {
  it("o preço do item é o do carrinho (resolveUnitPrice) e o estoque vira faixa, nunca número", async () => {
    const { items } = await loadMerchantFeed(merchantFeed);
    const i = items.find((x) => x.id === "PIX-P39-OUT-100")!;
    expect(i).toBeTruthy();
    const cart = await quoteOfferPrice(pixOffer, 1);
    if (!cart.ok) throw new Error("preço do carrinho indisponível");
    expect(priceCents(i.price)).toBe(cart.unitPriceCents);
    expect(i.price.endsWith(" BRL")).toBe(true);
    expect(i.availability).toBe("in_stock");
    expect(i.link).toBe("https://loja.exemplo.com.br/p/pixel-led-p3-9-outdoor");
    expect(i.imageLink).toBe("https://loja.exemplo.com.br/uploads/pixel.jpg");
  });

  it("ALTA-1/2: produto com DOIS pacotes precificados (padrão ≠ mais barato) — feed e JSON-LD da página têm o mesmo preço e a mesma disponibilidade, e o item diz que é pacote", async () => {
    const o1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
    await db.productOffer.update({ where: { id: pixOffer }, data: { isDefault: false } });
    await db.productOffer.update({ where: { id: o1000 }, data: { isDefault: true, minQty: 1, isActive: true } });
    await setChannelPrice(admin, { channelCode: "site", offerId: o1000, regularPriceCents: 40000 });
    try {
      const { items } = await loadMerchantFeed(merchantFeed);
      const i = items.find((x) => x.id === "PIX-P39-OUT-1000")!;
      expect(i).toBeTruthy();
      expect(items.map((x) => x.id)).not.toContain("PIX-P39-OUT-100");              // um item por produto: o do pacote que a tela mostra
      const page = (await getPublicProductPage("pixel-led-p3-9-outdoor"))!;
      const ld = jsonLdOffer(page)!;
      expect(priceCents(i.price)).toBe(ld.priceCents);                           // mesmo preço do JSON-LD
      const cart = await quoteOfferPrice(o1000, 1);
      if (!cart.ok) throw new Error("preço do carrinho indisponível");
      expect(priceCents(i.price)).toBe(cart.unitPriceCents);                     // e do carrinho
      expect(i.availability).toBe(ld.availability === "out_of_stock" ? "out_of_stock" : "in_stock");   // mesma disponibilidade
      expect(i.title).toMatch(/ — 1\.000 unidades$/);                            // diz qual pacote é
      expect(i.multipack).toBe(1000);
      expect(i.shippingWeight).toBe("200000 g");                                 // 200 g × 1.000 (o peso cadastrado é da unidade)
    } finally {
      await db.productOffer.update({ where: { id: o1000 }, data: { isDefault: false } });
      await db.productOffer.update({ where: { id: pixOffer }, data: { isDefault: true } });
    }
  });

  it("mudou o preço no painel: a próxima montagem traz o novo, igual ao carrinho (sem cache velho)", async () => {
    const antes = await loadMerchantFeed(merchantFeed);
    await setChannelPrice(admin, { channelCode: "site", offerId: pixOffer, regularPriceCents: 5555 });
    try {
      const { items } = await loadMerchantFeed(merchantFeed);
      const cart = await quoteOfferPrice(pixOffer, 1);
      if (!cart.ok) throw new Error("preço do carrinho indisponível");
      expect(priceCents(items.find((x) => x.id === "PIX-P39-OUT-100")!.price)).toBe(cart.unitPriceCents);
      expect(items.find((x) => x.id === "PIX-P39-OUT-100")!.price).not.toBe(antes.items.find((x) => x.id === "PIX-P39-OUT-100")!.price);
    } finally { await setChannelPrice(admin, { channelCode: "site", offerId: pixOffer, regularPriceCents: 4975 }); }
  });

  it("só produto PUBLICADO entra: rascunho, inativo e arquivado ficam de fora", async () => {
    expect((await loadMerchantFeed(merchantFeed)).items.map((x) => x.id)).not.toContain("PCB-P39");   // rascunho
    for (const status of ["inactive", "archived"] as const) {
      await db.product.update({ where: { id: pix }, data: { status } });
      try { expect((await loadMerchantFeed(merchantFeed)).items.map((x) => x.id)).not.toContain("PIX-P39-OUT-100"); }
      finally { await db.product.update({ where: { id: pix }, data: { status: "active" } }); }
    }
  });

  it("o XML pronto tem só campos permitidos e nenhum dado interno (custo, estoque, SKU de canal)", async () => {
    const custos = await db.productCost.findMany({ select: { unitCostCents: true } });
    const xml = await getMerchantFeedXml();
    expect(xml).toContain("<g:id>PIX-P39-OUT-100</g:id>");
    const tags = new Set([...xml.matchAll(/<(g:[a-z_]+)>/g)].map((m) => m[1]));
    const permitidas = ["g:id", "g:title", "g:description", "g:link", "g:image_link", "g:additional_image_link", "g:availability", "g:price", "g:condition", "g:brand", "g:gtin", "g:mpn", "g:identifier_exists", "g:multipack", "g:product_type", "g:shipping_weight"];
    for (const t of tags) expect(permitidas).toContain(t);
    expect(xml).not.toMatch(/stockOnHand|stockReserved|unitCost|needsReview|margin|supplier/i);
    // o único número de dinheiro do arquivo é o <g:price>: um custo de 4 ou mais dígitos nunca aparece como valor solto
    for (const c of custos.filter((x) => x.unitCostCents >= 1000 && x.unitCostCents !== 4975)) expect(xml).not.toContain(`>${(c.unitCostCents / 100).toFixed(2)} BRL<`);
  });

  it("loja FECHADA ao Google: arquivo vazio mesmo com produto publicado", async () => {
    env.SEARCH_INDEXING = "off";
    const xml = await getMerchantFeedXml();
    expect(xml).not.toContain("<item>");
    expect(xml).toContain("<channel>");
  });
});
