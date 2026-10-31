/**
 * Arquiteto 13-d — acompanhamento das revisões do #169 e do #170 (coordenacao/r169-revisao.md B-4, r170-revisao.md M-1 e B-3), escrito
 * ANTES da mudança, no banco `_test`. Dinheiro: o preço mostrado e o cobrado têm de ficar IDÊNTICOS.
 *  - B-4 do #169: a lista de produtos do painel (`productListOverview`) pedia preço e estoque produto a produto. Passa a pedir em lote;
 *    o resultado tem de ser igual ao da conta antiga, que este teste refaz à mão com `publicOfferPrice` e `getStock`.
 *  - B-3 do #170: duas promoções com o MESMO início e o mesmo preço final — qual vai para o pedido dependia da ordem que o banco
 *    devolvesse. Agora o desempate é estável (id). O valor cobrado nunca muda; só fica definido qual promoção é registrada.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { publicOfferPrice, resolveUnitPrice, setChannelPrice } from "@/modules/pricing/pricing.service";
import { getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { productListOverview, setBundleItems } from "@/modules/products/products.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000013d9", email: "arq13d@x", name: "Admin Arq13d", roles: ["admin"], permissions: [...roles.admin] };
const AT = new Date();
const DAY = 86_400_000;
const offerOf = (sku: string, packQty = 1) => db.productOffer.findFirstOrThrow({ where: { product: { sku }, packQty }, include: { product: true } });
let ids: string[] = [];

/** A conta ANTIGA da lista do painel, refeita aqui: menor pack ativo com preço; estoque por `getStock`; produto que falha → nulos. */
async function contaAntiga(id: string) {
  const mine = await db.productOffer.findMany({ where: { productId: id, isActive: true }, orderBy: { packQty: "asc" }, select: { id: true, label: true } });
  try {
    let price: { cents: number; offerLabel: string; onSale: boolean } | null = null;
    for (const o of mine) { const p = await publicOfferPrice(o.id); if (p) { price = { cents: p.unitPriceCents, offerLabel: o.label, onSale: p.onSale }; break; } }
    return { price, offers: mine.length, available: (await getStock(id)).available as number | null };
  } catch { return { price: null, offers: mine.length, available: null }; }
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const p100 = await offerOf("PIX-P39-OUT", 100); const p1000 = await offerOf("PIX-P39-OUT", 1000);
  await setChannelPrice(admin, { channelCode: "site", offerId: p1000.id, regularPriceCents: 34935 });   // o menor pack (100) SEM preço
  await recordMovement(admin, { productId: p100.product.id, type: "in_", quantity: 2500 });
  const pcb = await offerOf("PCB-P39");                                                                     // com promoção de produto
  await setChannelPrice(admin, { channelCode: "site", offerId: pcb.id, regularPriceCents: 35000 });
  await db.promotion.create({ data: { name: "PCB 10%", type: "percent", value: 10, scope: "products", startsAt: new Date(AT.getTime() - DAY), isActive: true,
    publishedAt: new Date(AT.getTime() - DAY), items: { create: [{ productId: pcb.product.id }] } } });
  const rcv = await offerOf("RCV-MRV412");
  await setChannelPrice(admin, { channelCode: "site", offerId: rcv.id, regularPriceCents: 27000 });
  await recordMovement(admin, { productId: rcv.product.id, type: "in_", quantity: 30 });
  const kit = await offerOf("KIT-RCV-10");                                                                  // kit pelas peças
  await setBundleItems(admin, kit.product.id, [{ componentProductId: rcv.product.id, quantity: 10 }]);
  await setChannelPrice(admin, { channelCode: "site", offerId: kit.id, regularPriceCents: 250000 });
  const semOferta = await offerOf("RCV-DH7512");                                                            // todas as ofertas inativas
  await db.productOffer.updateMany({ where: { productId: semOferta.product.id }, data: { isActive: false } });
  ids = [p100.product.id, pcb.product.id, rcv.product.id, kit.product.id, semOferta.product.id, (await offerOf("RCV-DH7508")).product.id,
    "00000000-0000-4000-8000-0000000013df"];                                                                 // inexistente
}, 180_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Arq13-d — lista de produtos do painel em lote = conta antiga", () => {
  it("cada produto: o mesmo preço (pack, rótulo, promoção), o mesmo número de opções e o mesmo estoque", async () => {
    const novo = await productListOverview(admin, ids);
    for (const id of ids) expect(novo[id], id).toEqual(await contaAntiga(id));
    // valores à mão, para o teste não depender só da conta antiga
    expect(novo[ids[0]].price).toEqual({ cents: 34935, offerLabel: "1.000 unidades", onSale: false });   // pulou o pack sem preço
    expect(novo[ids[1]].price).toEqual({ cents: 31500, offerLabel: "Unidade", onSale: true });
    expect(novo[ids[3]].available).toBe(3);                                                               // 30 placas ÷ 10
    expect(novo[ids[4]]).toEqual({ price: null, offers: 0, available: 0 });
    expect(novo[ids[6]]).toEqual({ price: null, offers: 0, available: null });                           // inexistente
  });
});

describe("Arq13-d — empate de promoções no mesmo início (B-3 do #170)", () => {
  it("mesmo início e mesmo preço final: o valor não muda e a promoção registrada é sempre a de menor id", async () => {
    const o = await offerOf("RCV-MRV208N");
    await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 20000 });
    const inicio = new Date(AT.getTime() - DAY);
    const mk = (id: string, name: string) => db.promotion.create({ data: { id, name, type: "fixed", value: 1000, scope: "products", startsAt: inicio,
      isActive: true, publishedAt: inicio, items: { create: [{ productId: o.product.id }] } } });
    // criada primeiro a de id MAIOR: a ordem de inserção não pode decidir
    await mk("ffffffff-0000-4000-8000-0000000013d1", "Empate B");
    await mk("00000000-0000-4000-8000-0000000013d2", "Empate A");
    for (let i = 0; i < 5; i++) {
      const r = await resolveUnitPrice({ offerId: o.id, channelCode: "site", quantity: 1, at: AT });
      expect(r.unitPriceCents).toBe(19000);
      expect(r.promotionId).toBe("00000000-0000-4000-8000-0000000013d2");
    }
  });
});
