import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { productListOverview } from "@/modules/products/products.service";

/** Lista de produtos do painel: preço atual na loja (pack menor) e estoque disponível — só leitura, nada muda. */
const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000b1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };   // sem products.read
const estoque: SessionUser = { ...admin, roles: ["estoque"], permissions: [...roles.estoque] };
let pix = ""; let rcv = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" } })).id;
  const offers = await db.productOffer.findMany({ where: { productId: pix }, orderBy: { packQty: "asc" } });
  await setChannelPrice(admin, { channelCode: "site", offerId: offers[0].id, regularPriceCents: 4975 });          // 100 un
  await setChannelPrice(admin, { channelCode: "site", offerId: offers[offers.length - 1].id, regularPriceCents: 40000 });
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 2500 });
});
afterAll(async () => { await truncateAll(); });

describe("lista de produtos do painel: preço e estoque", () => {
  it("exige products.read (o mesmo da lista)", async () => {
    await expect(productListOverview(atend, [pix])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(productListOverview(estoque, [pix])).resolves.toBeTruthy();
  });

  it("preço atual na loja do MENOR pack, com o rótulo do pack, e quantas opções há", async () => {
    const o = (await productListOverview(admin, [pix]))[pix];
    expect(o.price).toEqual({ cents: 4975, offerLabel: expect.any(String), onSale: false });
    expect(o.offers).toBe(await db.productOffer.count({ where: { productId: pix } }));
  });

  it("estoque DISPONÍVEL derivado do estoque (o mesmo da tela de estoque), em unidade base", async () => {
    expect((await productListOverview(admin, [pix]))[pix].available).toBe(2500);
  });

  it("sem preço na loja → null (a tela diz “sem preço”), nunca zero; leitura não muda nada", async () => {
    const antes = await db.channelPrice.count();
    const o = (await productListOverview(admin, [rcv]))[rcv];
    expect(o.price).toBeNull();
    expect(o.available).toBe(0);
    expect(await db.channelPrice.count()).toBe(antes);
    expect(await productListOverview(admin, [])).toEqual({});
  });
});

describe("revisão do #41: pack inativo e falha de um produto", () => {
  it("menor pack DESATIVADO: usa o próximo pack ativo (não diz “sem preço”) e não conta o inativo nas opções", async () => {
    const offers = await db.productOffer.findMany({ where: { productId: pix }, orderBy: { packQty: "asc" } });
    await db.productOffer.update({ where: { id: offers[0].id }, data: { isActive: false } });
    try {
      const o = (await productListOverview(admin, [pix]))[pix];
      expect(o.price).toEqual({ cents: 40000, offerLabel: offers[offers.length - 1].label, onSale: false });   // único outro pack com preço
      expect(o.offers).toBe(offers.length - 1);
    } finally { await db.productOffer.update({ where: { id: offers[0].id }, data: { isActive: true } }); }
  });

  it("falha ao ler um produto (ex.: removido entre a lista e a leitura) não derruba a lista: só ele fica sem preço e estoque", async () => {
    const sumiu = "00000000-0000-4000-8000-00000000dead";
    const r = await productListOverview(admin, [pix, sumiu]);
    expect(r[sumiu]).toEqual({ price: null, offers: 0, available: null });
    expect(r[pix].available).toBe(2500);
  });
});
