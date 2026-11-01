/**
 * Etapa 24B.1 — carrinho e checkout em etapas. O visual mudou; as garantias do servidor NÃO:
 * preço/frete/estoque recalculados, reserva na mesma transação, idempotência. Aqui entram os testes
 * das superfícies novas: revisão = pedido, recusa de divergência (`expected`), pacote × unidades, IDOR de linha.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement, getStock, cancelOrderStock } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import * as Cart from "@/modules/cart/cart.service";
import { clearShippingCache } from "@/modules/shipping/shipping.service";
import { placeOrder, getCheckoutReview, CheckoutChangedError, compareWithExpected } from "@/modules/checkout/checkout.service";
import { recordOrderEvents } from "@/modules/analytics/collect";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000024", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const T = () => Cart.newCartToken();
const DADOS = { name: "Cliente Revisão", email: "revisao@exemplo.com", phone: "(11) 99999-0000",
  address: { zip: "04567-000", street: "Rua de Teste", number: "10", district: "Centro", city: "São Paulo", state: "SP" } };
const TABLE = "internal_table:table";
let pix = ""; let off100 = ""; let off500 = ""; let pcb = ""; let pcbOffer = "";

/** O que a tela manda em `expected`: exatamente os valores que a revisão (servidor) devolveu. */
function expectedFrom(r: Awaited<ReturnType<typeof getCheckoutReview>>) {
  return { totalCents: r.totalCents!, shippingCents: r.shipping!.priceCents, lines: r.lines.map((l) => ({ offerId: l.offerId, quantity: l.quantity, unitPriceCents: l.unitPriceCents! })) };
}
const orderCount = (email: string) => db.order.count({ where: { customerSnapshot: { path: ["email"], equals: email } } });

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  // estes testes cobrem a contagem em pacotes na recusa; o teto de exibição vai alto para o número aparecer (a recusa SEM número tem teste próprio: arq15-estoque-teto)
  await db.setting.upsert({ where: { key: "store.stock_display_threshold" }, update: { value: 1_000_000 }, create: { key: "store.stock_display_threshold", value: 1_000_000, type: "number", group: "store", label: "teste" } });
  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  off500 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 500 } } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  for (const [p, prices, stock] of [[pix, [[off100, 4975], [off500, 18573]], 100_000], [pcb, [[pcbOffer, 35000]], 3]] as const) {
    await db.product.update({ where: { id: p }, data: { needsReview: false } });
    for (const [o, c] of prices) await setChannelPrice(admin, { channelCode: "site", offerId: o, regularPriceCents: c });
    await addImage(admin, p, { url: `/uploads/${p}.jpg`, alt: "foto" });
    await updateProduct(admin, p, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    await recordMovement(admin, { productId: p, type: "in_", quantity: stock });
    await setProductStatus(admin, p, "active");
  }
  await updateSetting(admin, "store.origin_zip", "01001-000");
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio padrão (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
});
beforeEach(() => clearShippingCache());
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("24B.1 — carrinho: pacote × unidades", () => {
  it("linha expõe packQty e unidade física; mensagem de estoque fala em pacotes quando é pack", async () => {
    const t = T(); await Cart.addItem(t, null, off500, 2);
    const [l] = (await Cart.getCart(t)).lines;
    expect(l).toMatchObject({ quantity: 2, packQty: 500, baseUnit: { one: "unidade", many: "unidades" }, offerLabel: "500 unidades", lineTotalCents: 2 * 18573 });
    // 100.000 unidades em estoque = 200 pacotes de 500: pedir 201 é recusado com a contagem em PACOTES
    await expect(Cart.setQuantity(t, off500, 201)).rejects.toThrow(/200 pacotes/);
    await expect(Cart.addItem(t, null, pcbOffer, 4)).rejects.toThrow(/3 unidades/);   // oferta unitária conta unidades
  });

  it("alterar quantidade só vale para item que está NESTE carrinho (oferta de fora ou carrinho alheio → não encontrado)", async () => {
    const mine = T(); const other = T();
    await Cart.addItem(mine, null, off100, 1); await Cart.addItem(other, null, pcbOffer, 1);
    await expect(Cart.setQuantity(mine, pcbOffer, 2)).rejects.toThrow(/não encontrad/i);   // não "adiciona" por baixo
    expect((await Cart.getCart(mine)).lines.map((l) => l.offerId)).toEqual([off100]);
    await Cart.removeItem(mine, pcbOffer);                                                   // remover algo de outro carrinho: nada acontece
    expect((await Cart.getCart(other)).lines).toHaveLength(1);
    await expect(Cart.setQuantity(mine, "nao-e-uuid", 2)).rejects.toThrow();
    await expect(Cart.setQuantity(mine, off100, 1.5)).rejects.toThrow();
    await expect(Cart.setQuantity(mine, off100, -3)).rejects.toThrow();
  });
});

describe("24B.1 — revisão = pedido (servidor é a autoridade)", () => {
  it("revisão recota o frete pelo id e o total é o mesmo que o pedido grava", async () => {
    const t = T(); await Cart.addItem(t, null, off500, 2); await Cart.addItem(t, null, off100, 1);
    const r = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);
    expect(r.shipping).toMatchObject({ id: TABLE, priceCents: 2500, priceStatus: "quoted", etaDays: 3 });
    expect(r.totalCents).toBe(2 * 18573 + 4975 + 2500);
    const o = await placeOrder(t, null, { ...DADOS, email: "rev1@exemplo.com", shippingOptionId: TABLE, expected: expectedFrom(r), idempotencyKey: crypto.randomUUID() });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId }, include: { reservations: true } });
    expect(order.totalCents).toBe(r.totalCents); expect(order.shippingCents).toBe(2500);
    expect(order.reservations[0]).toMatchObject({ quantity: 2 * 500 + 100, status: "active" });   // reserva em unidades base, agregada
  });

  it("opção de frete inexistente/adulterada falha com campo 'shipping' — na revisão e no pedido", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    await expect(getCheckoutReview(t, null, DADOS.address.zip, "internal_table:gratis")).rejects.toMatchObject({ field: "shipping" });
    await expect(placeOrder(t, null, { ...DADOS, email: "frete-adulterado@exemplo.com", shippingOptionId: "internal_table:gratis" })).rejects.toMatchObject({ field: "shipping" });
    expect(await orderCount("frete-adulterado@exemplo.com")).toBe(0);
  });
});

describe("24B.1 — divergência entre o revisado e o recalculado é RECUSADA (nada gravado)", () => {
  it("preço mudou depois da revisão → 'price' com o item; sem pedido, sem reserva, carrinho intacto; revisão nova passa", async () => {
    const t = T(); await Cart.addItem(t, null, pcbOffer, 1);
    const r = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);
    await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 36000 });
    const before = (await getStock(pcb)).reserved;
    const err = await placeOrder(t, null, { ...DADOS, email: "preco@exemplo.com", shippingOptionId: TABLE, expected: expectedFrom(r) }).catch((e) => e);
    expect(err).toBeInstanceOf(CheckoutChangedError);
    expect(err).toMatchObject({ reason: "price", changedOfferIds: [pcbOffer], message: "O preço foi atualizado. Revise antes de continuar." });
    expect(await orderCount("preco@exemplo.com")).toBe(0);
    expect((await getStock(pcb)).reserved).toBe(before);
    expect((await Cart.getCart(t)).lines).toHaveLength(1);
    const r2 = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);                   // o cliente revisa de novo e confirma
    expect(r2.totalCents).toBe(36000 + 2500);
    const ok = await placeOrder(t, null, { ...DADOS, email: "preco@exemplo.com", shippingOptionId: TABLE, expected: expectedFrom(r2) });
    expect(ok.totalCents).toBe(36000 + 2500);
    await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35000 });
    await cancelOrderStock(ok.orderId);
  });

  it("valor do frete mudou → 'shipping' (a tela recalcula a entrega)", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);
    await db.shippingMethod.updateMany({ where: { serviceCode: "table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 3100, etaDays: 3 }] } } });
    clearShippingCache();
    await expect(placeOrder(t, null, { ...DADOS, email: "frete@exemplo.com", shippingOptionId: TABLE, expected: expectedFrom(r) })).rejects.toMatchObject({ reason: "shipping", field: "shipping" });
    expect(await orderCount("frete@exemplo.com")).toBe(0);
    await db.shippingMethod.updateMany({ where: { serviceCode: "table" }, data: { config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
  });

  it("carrinho mudou em outra aba (quantidade) ou oferta trocada no `expected` → 'cart'", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);
    await Cart.setQuantity(t, off100, 3);
    await expect(placeOrder(t, null, { ...DADOS, email: "aba@exemplo.com", shippingOptionId: TABLE, expected: expectedFrom(r) })).rejects.toMatchObject({ reason: "cart" });
    const r2 = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);
    const swapped = { ...expectedFrom(r2), lines: [{ offerId: off500, quantity: 3, unitPriceCents: 1 }] };
    await expect(placeOrder(t, null, { ...DADOS, email: "aba@exemplo.com", shippingOptionId: TABLE, expected: swapped })).rejects.toMatchObject({ reason: "cart" });
    expect(await orderCount("aba@exemplo.com")).toBe(0);
  });

  it("total/frete/preço adulterados para BAIXO não viram cobrança menor: o pedido é recusado", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 2);
    const r = await getCheckoutReview(t, null, DADOS.address.zip, TABLE); const e = expectedFrom(r);
    for (const bad of [{ ...e, totalCents: 1 }, { ...e, shippingCents: 0 }, { ...e, lines: e.lines.map((l) => ({ ...l, unitPriceCents: 1 })) }]) {
      await expect(placeOrder(t, null, { ...DADOS, email: "baixo@exemplo.com", shippingOptionId: TABLE, expected: bad })).rejects.toBeInstanceOf(CheckoutChangedError);
    }
    await expect(placeOrder(t, null, { ...DADOS, email: "baixo@exemplo.com", shippingOptionId: TABLE, expected: { ...e, totalCents: -5 } })).rejects.toThrow();   // schema
    expect(await orderCount("baixo@exemplo.com")).toBe(0);
    const ok = await placeOrder(t, null, { ...DADOS, email: "baixo@exemplo.com", shippingOptionId: TABLE, expected: e });
    expect(ok.totalCents).toBe(2 * 4975 + 2500);                                                // o valor gravado é o do servidor
  });

  it("estoque acabou entre a revisão e a finalização → bloqueado sem reserva nem pedido", async () => {
    const t = T(); await Cart.addItem(t, null, pcbOffer, 2);
    // R-180: sem conta, 2 das 3 peças passam do teto "sem conta" (metade do físico) — a revisão já avisa; o caso deste teste é COM conta
    const guest = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);
    expect(guest).toMatchObject({ ready: false, shipping: null });
    expect(guest.issues.join(" ")).toMatch(/sem entrar na conta/);
    const me = (await db.customer.create({ data: { email: "estoque24@exemplo.com", name: "Cliente Revisão", isGuest: false, emailVerifiedAt: new Date() } })).id;
    const r = await getCheckoutReview(t, me, DADOS.address.zip, TABLE);
    const avail = (await getStock(pcb)).available;
    await recordMovement(admin, { productId: pcb, type: "out", quantity: avail - 1, note: "vendido em outro canal" });
    await expect(placeOrder(t, me, { ...DADOS, email: "estoque24@exemplo.com", shippingOptionId: TABLE, expected: expectedFrom(r) })).rejects.toThrow(/não está mais disponível/);
    expect(await orderCount("estoque24@exemplo.com")).toBe(0);
    await recordMovement(admin, { productId: pcb, type: "in_", quantity: avail - 1 });
  });
});

describe("24B.1 — replay, duplo clique e analytics", () => {
  it("mesma chave: o 2º envio devolve o MESMO pedido mesmo que o preço tenha mudado depois (sem duplicar, sem recusar)", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);
    const key = crypto.randomUUID(); const input = { ...DADOS, email: "replay@exemplo.com", shippingOptionId: TABLE, expected: expectedFrom(r), idempotencyKey: key };
    const [a, b] = await Promise.all([placeOrder(t, null, input), placeOrder(t, null, input)]);   // duplo clique
    expect(a.orderId).toBe(b.orderId);
    await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 5100 });
    const c = await placeOrder(t, null, input);                                                     // refresh/retry depois
    expect(c).toMatchObject({ orderId: a.orderId, reused: true });
    expect(await db.order.count({ where: { idempotencyKey: key } })).toBe(1);
    expect(await db.stockReservation.count({ where: { orderId: a.orderId } })).toBe(1);
    await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  });

  it("eventos do pedido não carregam nome, e-mail, telefone nem endereço", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 1);
    const r = await getCheckoutReview(t, null, DADOS.address.zip, TABLE);
    const o = await placeOrder(t, null, { ...DADOS, email: "pii@exemplo.com", shippingOptionId: TABLE, expected: expectedFrom(r) });
    await recordOrderEvents({ sessionId: null }, "order_placed", o.orderId);
    const rows = await db.analyticsEvent.findMany({ where: { orderId: o.orderId } });
    expect(rows.length).toBeGreaterThan(0);
    const dump = JSON.stringify(rows);
    for (const pii of ["pii@exemplo.com", "Cliente Revisão", "99999", "Rua de Teste", "04567"]) expect(dump).not.toContain(pii);
  });

  it("compareWithExpected: sem `expected` não interfere (fluxos antigos/orçamento seguem iguais)", () => {
    expect(compareWithExpected(undefined, { lines: [], shippingCents: 0, totalCents: 0 })).toBeNull();
  });
});
