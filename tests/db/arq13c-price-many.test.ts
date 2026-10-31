/**
 * Arquiteto 13-c — "vitrine mais rápida" (pedido do dono, 30/10; B-1 da revisão do #166), escrito ANTES da mudança, no banco `_test`.
 * Os cartões pediam o preço oferta por oferta (`publicOfferPrice`: ~5 consultas cada). Agora a lista pede todos de uma vez
 * (`publicOfferPriceMany`). Dinheiro: o preço mostrado tem de ser IDÊNTICO ao de antes. Para o teste não comparar a função com ela
 * mesma, cada caso tem também o valor esperado escrito à mão (regra: promoção > faixa > atacado > preço promocional > regular).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { publicOfferPrice, publicOfferPriceMany, setChannelPrice } from "@/modules/pricing/pricing.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000013f1", email: "arq13c@x", name: "Admin Arq13c", roles: ["admin"], permissions: [...roles.admin] };
const AT = new Date();
const DAY = 86_400_000;
const offer = async (sku: string, packQty = 1) => db.productOffer.findFirstOrThrow({ where: { product: { sku }, packQty }, include: { product: true } });
const preco = (offerId: string, regularPriceCents: number, extra: Record<string, unknown> = {}) => setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents, ...extra });
const promo = (data: { name: string; type: "percent" | "fixed"; value: number; scope: "all" | "category" | "products"; categoryId?: string; productIds?: string[];
  startsAt?: Date; endsAt?: Date | null; isActive?: boolean }) =>
  db.promotion.create({ data: { name: data.name, type: data.type, value: data.value, scope: data.scope, categoryId: data.categoryId ?? null,
    startsAt: data.startsAt ?? new Date(AT.getTime() - DAY), endsAt: data.endsAt ?? null, isActive: data.isActive ?? true,
    publishedAt: (data.isActive ?? true) ? new Date(AT.getTime() - DAY) : null,
    ...(data.productIds ? { items: { create: data.productIds.map((productId) => ({ productId })) } } : {}) } });

/** offerId → preço esperado (null = sem preço na vitrine). */
const esperado = new Map<string, { unitPriceCents: number; regularPriceCents: number; source: string; onSale: boolean } | null>();

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const a = await offer("RCV-MRV412");                                   // só regular
  await preco(a.id, 30000); esperado.set(a.id, { unitPriceCents: 30000, regularPriceCents: 30000, source: "regular", onSale: false });
  const b = await offer("RCV-DH7508");                                   // preço promocional vigente
  await preco(b.id, 25000, { promoPriceCents: 20000, promoStartsAt: new Date(AT.getTime() - DAY), promoEndsAt: new Date(AT.getTime() + DAY) });
  esperado.set(b.id, { unitPriceCents: 20000, regularPriceCents: 25000, source: "promo_price", onSale: true });
  const c = await offer("RCV-MRV208N");                                  // preço promocional vencido
  await preco(c.id, 21593, { promoPriceCents: 15000, promoStartsAt: new Date(AT.getTime() - 3 * DAY), promoEndsAt: new Date(AT.getTime() - DAY) });
  esperado.set(c.id, { unitPriceCents: 21593, regularPriceCents: 21593, source: "regular", onSale: false });
  const d = await offer("PCB-P39");                                      // promoção por produto, 10% (vence o preço promocional manual)
  await preco(d.id, 35000, { promoPriceCents: 34000 });
  await promo({ name: "PCB 10%", type: "percent", value: 10, scope: "products", productIds: [d.product.id] });
  esperado.set(d.id, { unitPriceCents: 31500, regularPriceCents: 35000, source: "promotion", onSale: true });
  const e100 = await offer("PIX-P39-OUT", 100); const e1000 = await offer("PIX-P39-OUT", 1000);   // promoção por categoria, R$ 5 de desconto
  await preco(e100.id, 4975); await preco(e1000.id, 34935);
  await promo({ name: "Pixels -5", type: "fixed", value: 500, scope: "category", categoryId: e100.product.categoryId! });
  await promo({ name: "Pixels 50% (rascunho)", type: "percent", value: 50, scope: "category", categoryId: e100.product.categoryId!, isActive: false });
  await promo({ name: "Pixels 40% (amanhã)", type: "percent", value: 40, scope: "all", startsAt: new Date(AT.getTime() + DAY) });
  await promo({ name: "Pixels 30% (vencida)", type: "percent", value: 30, scope: "all", startsAt: new Date(AT.getTime() - 3 * DAY), endsAt: new Date(AT.getTime() - DAY) });
  esperado.set(e100.id, { unitPriceCents: 4475, regularPriceCents: 4975, source: "promotion", onSale: true });
  esperado.set(e1000.id, { unitPriceCents: 34435, regularPriceCents: 34935, source: "promotion", onSale: true });
  const e500 = await offer("PIX-P39-OUT", 500);                          // oferta inativa: sem preço na vitrine
  await preco(e500.id, 20000); await db.productOffer.update({ where: { id: e500.id }, data: { isActive: false } });
  esperado.set(e500.id, null);
  const pin = await offer("PIX-P39-IN", 1000);                           // faixa + promoção de categoria: a promoção vence (precedência)
  await preco(pin.id, 34935);
  const cpPin = await db.channelPrice.findFirstOrThrow({ where: { offerId: pin.id } });
  await db.priceTier.create({ data: { channelPriceId: cpPin.id, minQty: 1, unitPriceCents: 30000 } });
  esperado.set(pin.id, { unitPriceCents: 34435, regularPriceCents: 34935, source: "promotion", onSale: true });
  const f = await offer("CI-PENDENTE");                                  // faixa a partir da quantidade mínima (categoria sem promoção)
  await preco(f.id, 34935);
  const cp = await db.channelPrice.findFirstOrThrow({ where: { offerId: f.id } });
  await db.priceTier.create({ data: { channelPriceId: cp.id, minQty: 1, unitPriceCents: 30000 } });
  await db.priceTier.create({ data: { channelPriceId: cp.id, minQty: 5, unitPriceCents: 28000 } });   // não alcançada na menor compra
  esperado.set(f.id, { unitPriceCents: 30000, regularPriceCents: 34935, source: "tier", onSale: true });
  const g = await offer("KIT-RCV-10");                                   // kit; atacado só a partir de 2 → não vale na menor compra
  await preco(g.id, 60000, { wholesalePriceCents: 50000, wholesaleMinQty: 2 });
  esperado.set(g.id, { unitPriceCents: 60000, regularPriceCents: 60000, source: "regular", onSale: false });
  const h = await offer("PIX-P29", 100);                                 // sem preço no site
  esperado.set(h.id, null);
  const i = await offer("RCV-DH7512");                                   // preço desativado
  await preco(i.id, 26370, { isActive: false }); esperado.set(i.id, null);
  const k = await offer("PCB-P29");                                      // produto excluído
  await preco(k.id, 35000); await db.product.update({ where: { id: k.product.id }, data: { deletedAt: new Date() } }); esperado.set(k.id, null);
  esperado.set("00000000-0000-4000-8000-0000000013ff", null);            // oferta inexistente
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Arq13-c — preço da vitrine em lote = preço oferta a oferta", () => {
  it("cada oferta: o valor escrito à mão, e igual ao de publicOfferPrice", async () => {
    const ids = [...esperado.keys()];
    const many = await publicOfferPriceMany(ids, "site", AT);
    for (const id of ids) {
      expect(many.get(id) ?? null, id).toEqual(esperado.get(id));
      expect(many.get(id) ?? null, id).toEqual(await publicOfferPrice(id, "site", AT));
    }
  });
  it("produto sem categoria NÃO recebe promoção de categoria (R-157; antes recebia todas) — igual no lote e no individual", async () => {
    const o = await offer("RCV-MRV412");
    await db.product.update({ where: { id: o.product.id }, data: { categoryId: null } });
    const um = await publicOfferPrice(o.id, "site", AT);
    expect(um).toEqual({ unitPriceCents: 30000, regularPriceCents: 30000, source: "regular", onSale: false });   // antes: 29500
    expect((await publicOfferPriceMany([o.id], "site", AT)).get(o.id)).toEqual(um);
  });
  it("lista vazia não consulta nada; oferta repetida não muda o resultado", async () => {
    expect((await publicOfferPriceMany([], "site", AT)).size).toBe(0);
    const d = await offer("PCB-P39");
    const m = await publicOfferPriceMany([d.id, d.id], "site", AT);
    expect(m.size).toBe(1); expect(m.get(d.id)).toEqual(esperado.get(d.id));
  });
});
