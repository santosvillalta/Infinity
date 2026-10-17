/**
 * R-135 (docs/03-funcionalidades/R-135_KIT_RESERVA_PECAS.md) — kit de estoque pelas PEÇAS, no banco `_test`, escrito ANTES da
 * correção:
 *  - o orçamento com kit vira pedido, reserva as peças (não o kit) e o pagamento baixa as peças;
 *  - a reserva das peças trava as peças: uma transação que segura a última peça (reserva ainda não confirmada) e uma compra do kit
 *    ao mesmo tempo nunca terminam com a peça reservada acima do estoque (site e orçamento) — corrida DETERMINÍSTICA;
 *  - kit sem composição no orçamento é recusado com a mensagem do site.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setBundleItems, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus } from "@/modules/payments/payments.service";
import * as Q from "@/modules/quotes/quotes.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000001f5", email: "r135@x", name: "Admin R135", roles: ["admin"], permissions: [...roles.admin] };
const ADDR = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
let pix = ""; let pcb = ""; let rcv = ""; let kit = ""; let kitOffer = ""; let kitRcv = ""; let kitRcvOffer = ""; let kitVazio = ""; let kitVazioOffer = "";
let n = 0;

/** Orçamento ACEITO pelo cliente com `qty` de uma oferta (frete R$ 20,00). */
async function orcamentoAceito(offerId: string, qty = 1) {
  const email = `r135.${++n}@exemplo.com`;
  const r = await Q.requestQuote({ name: "Cliente R135", email, phone: "11999994444", items: [{ offerId, quantity: qty }] });
  await Q.changeQuoteStatus(admin, r.quoteId, "in_progress");
  await Q.updateQuoteTerms(admin, r.quoteId, { discountCents: 0, shippingCents: 2000, validUntil: new Date(Date.now() + 5 * 86_400_000) });
  await Q.changeQuoteStatus(admin, r.quoteId, "sent");
  await Q.respondToQuote({ quoteId: r.quoteId, accept: true, seenValues: (await Q.quoteValuesFingerprintOf(r.quoteId))! }, { customerEmail: email }, { ip: `r135-${n}` });
  return { quoteId: r.quoteId, email };
}
const converter = (q: { quoteId: string; email: string }) => Q.convertQuoteToOrder(admin, q.quoteId, { name: "Cliente R135", email: q.email, phone: "11999994444", address: ADDR });
const compraSite = async (offerId: string) => {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, 1);
  return placeOrder(t, null, { name: "Cliente R135", email: `r135.site.${++n}@exemplo.com`, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
};
const reservado = async (productId: string) => (await db.stockReservation.aggregate({ where: { productId, status: "active" }, _sum: { quantity: true } }))._sum.quantity ?? 0;

/**
 * Corrida determinística: uma transação RESERVA a última unidade da peça e só confirma depois que `contender` já começou (e, com a
 * correção, está esperando a trava da peça). Devolve o resultado do contender.
 */
async function comPecaSegura<T>(productId: string, contender: () => Promise<T>) {
  let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
  let signal!: () => void; const holding = new Promise<void>((r) => { signal = r; });
  const holder = db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE`;   // quem reserva trava o produto antes (ordem única)
    await tx.stockReservation.create({ data: { productId, quantity: 1, expiresAt: new Date(Date.now() + 15 * 60_000) } });
    signal(); await gate;
  }, { timeout: 30_000, maxWait: 10_000 });
  // se a transação de apoio cair antes de segurar a peça, o teste falha na hora (sem esperar o prazo)
  await Promise.race([holding, holder.then(() => { throw new Error("a transação de apoio terminou antes de segurar a peça"); })]);
  const c = contender().then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e: e as Error }));
  for (let i = 0; i < 60; i++) {   // espera o contender chegar numa trava (ou terminar)
    const [{ w }] = await db.$queryRaw<{ w: number }[]>`SELECT count(*)::int AS w FROM pg_locks WHERE NOT granted`;
    if (w > 0) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  release(); await holder;
  return c;
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  rcv = (await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV412" } })).id;
  await recordMovement(admin, { productId: pix, type: "in_", quantity: 100_000 });
  await recordMovement(admin, { productId: pcb, type: "in_", quantity: 100 });
  await recordMovement(admin, { productId: rcv, type: "in_", quantity: 1 });   // a ÚLTIMA peça da corrida
  const pub = async (sku: string, nome: string, bom: { componentProductId: string; quantity: number }[]) => {
    const k = await db.product.findUniqueOrThrow({ where: { sku }, include: { offers: true } });
    if (bom.length) await setBundleItems(admin, k.id, bom);
    await db.product.update({ where: { id: k.id }, data: { needsReview: false, name: nome } });
    await setChannelPrice(admin, { channelCode: "site", offerId: k.offers[0].id, regularPriceCents: 60000 });
    await addImage(admin, k.id, { url: "/u.jpg", alt: "f" });
    await updateProduct(admin, k.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    if (bom.length) await setProductStatus(admin, k.id, "active");
    else await db.product.update({ where: { id: k.id }, data: { status: "active" } });   // só no teste: kit sem composição "no ar"
    return { id: k.id, offer: k.offers[0].id };
  };
  ({ id: kit, offer: kitOffer } = await pub("KIT-MANUT-P39", "Kit R135 (pixels + PCB)", [{ componentProductId: pix, quantity: 100 }, { componentProductId: pcb, quantity: 1 }]));
  ({ id: kitRcv, offer: kitRcvOffer } = await pub("KIT-RCV-10", "Kit R135 (1 placa)", [{ componentProductId: rcv, quantity: 1 }]));
  ({ id: kitVazio, offer: kitVazioOffer } = await pub("KIT-PCB-P39-PENDENTE", "Kit R135 sem composição", []));
  await db.setting.upsert({ where: { key: "store.origin_zip" }, create: { key: "store.origin_zip", value: "01001-000", type: "string", group: "loja", label: "CEP" }, update: { value: "01001-000" } });
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
}, 180_000);
// cada corrida termina com a peça livre de novo, mesmo se uma asserção falhar
afterEach(async () => { if (rcv) await db.stockReservation.updateMany({ where: { productId: rcv, status: "active" }, data: { status: "released" } }); });
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("R-135 — orçamento com kit de estoque pelas peças", () => {
  it("vira pedido, reserva as PEÇAS (não o kit) e o pagamento baixa as peças", async () => {
    const antes = { pix: (await getStock(pix)).onHand, pcb: (await getStock(pcb)).onHand };
    const o = await converter(await orcamentoAceito(kitOffer, 2));
    const res = await db.stockReservation.findMany({ where: { orderId: o.orderId, status: "active" }, select: { productId: true, quantity: true } });
    expect(res.map((r) => [r.productId, r.quantity]).sort()).toEqual([[pix, 200], [pcb, 2]].sort());
    expect(res.some((r) => r.productId === kit)).toBe(false);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `r135-${o.orderId}` } });
    await applyPaymentStatus(p.id, "approved", { source: "manual" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect((await getStock(pix)).onHand).toBe(antes.pix - 200);
    expect((await getStock(pcb)).onHand).toBe(antes.pcb - 2);
  });

  it("sem peça suficiente: recusado, sem pedido", async () => {
    const q = await orcamentoAceito(kitOffer, 500);   // 500 PCBs > 100 em estoque
    await expect(converter(q)).rejects.toThrow();
    expect(await db.order.count({ where: { quoteId: q.quoteId } })).toBe(0);
  });

  it("kit sem composição: recusado com a mensagem do site (composição do kit não confirmada)", async () => {
    const q = await orcamentoAceito(kitVazioOffer, 1);
    await expect(converter(q)).rejects.toThrow(/composição do kit não confirmada/i);
    expect(await db.order.count({ where: { quoteId: q.quoteId } })).toBe(0);
    void kitVazio; void kitRcv;   // ids guardados para depurar; o teste usa as ofertas
  });
});

describe("R-135 — a reserva das peças trava as peças (corrida determinística)", () => {
  it("site: a última peça segura por outra reserva ainda não confirmada → a compra do kit é recusada; nunca acima do estoque", async () => {
    const r = await comPecaSegura(rcv, () => compraSite(kitRcvOffer));
    expect(r.ok).toBe(false);
    expect(await reservado(rcv)).toBeLessThanOrEqual((await getStock(rcv)).onHand);
  });

  it("orçamento: a mesma corrida na conversão → recusada; nunca acima do estoque", async () => {
    const q = await orcamentoAceito(kitRcvOffer, 1);
    const r = await comPecaSegura(rcv, () => converter(q));
    expect(r.ok).toBe(false);
    expect(await reservado(rcv)).toBeLessThanOrEqual((await getStock(rcv)).onHand);
    expect(await db.order.count({ where: { quoteId: q.quoteId } })).toBe(0);
  });
});
