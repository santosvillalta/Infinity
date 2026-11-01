/**
 * Arquiteto 13-f — pedido SOB ENCOMENDA pago no site (achado do Arq. 17 lendo o código; o dono revende quase tudo sob encomenda, sem
 * estoque físico). Escrito ANTES de qualquer correção, no banco `_test`, pelo caminho real: carrinho → pedido (reserva aceita porque o
 * produto permite encomenda) → pagamento APROVADO por `applyPaymentStatus` (o mesmo que o aviso do Mercado Pago chama depois de
 * consultar o pagamento) → o pedido tem de ficar PAGO, com o pagamento gravado.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, updateProduct } from "@/modules/products/products.service";
import { publishAsLegacy } from "./helpers/legacy-publish";
import { getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { setEmailSenderForTests } from "@/modules/notifications/notifications.service";
import { ConsoleEmailSender } from "@/integrations/email/console/console-sender";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { applyPaymentStatus } from "@/modules/payments/payments.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000013f7", email: "arq13f@x", name: "Admin Arq13f", roles: ["admin"], permissions: [...roles.admin] };
const ADDR = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
let produto = ""; let oferta = ""; let comum = ""; let ofertaComum = ""; let n = 0;

/** Pedido de `qtd` de uma oferta e um pagamento local pendente para ele (sem aprovar). */
async function pedido(offerId: string, qtd: number, tag: string) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, offerId, qtd);
  const o = await placeOrder(t, null, { name: "Cliente Encomenda", email: `arq13f.${++n}@exemplo.com`, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
  const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `arq13f-${tag}-${o.orderId}` } });
  return { orderId: o.orderId, paymentId: p.id };
}
const aprova = (paymentId: string) => applyPaymentStatus(paymentId, "approved", { source: "webhook" }).then(() => null, (e: unknown) => e as Error);

async function pedidoPago(qtd: number) {
  const t = Cart.newCartToken(); await Cart.addItem(t, null, oferta, qtd);
  const o = await placeOrder(t, null, { name: "Cliente Encomenda", email: `arq13f.${++n}@exemplo.com`, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
  const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
  const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `arq13f-${o.orderId}` } });
  const erro = await applyPaymentStatus(p.id, "approved", { source: "webhook" }).then(() => null, (e: unknown) => e as Error);
  return { orderId: o.orderId, paymentId: p.id, erro };
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  setEmailSenderForTests(new ConsoleEmailSender());
  const p = await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" }, include: { offers: true } });
  await db.product.update({ where: { id: p.id }, data: { needsReview: false, allowBackorder: true } });   // sob encomenda, SEM estoque
  await setChannelPrice(admin, { channelCode: "site", offerId: p.offers[0].id, regularPriceCents: 25000 });
  await addImage(admin, p.id, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, p.id, { weightGrams: 200, heightMm: 50, widthMm: 50, lengthMm: 50 });
  await publishAsLegacy(admin, p.id);
  produto = p.id; oferta = p.offers[0].id;
  const c = await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV412" }, include: { offers: true } });     // SEM encomenda, com estoque
  await db.product.update({ where: { id: c.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: c.offers[0].id, regularPriceCents: 27000 });
  await addImage(admin, c.id, { url: "/u.jpg", alt: "f" });
  await updateProduct(admin, c.id, { weightGrams: 200, heightMm: 50, widthMm: 50, lengthMm: 50 });
  await recordMovement(admin, { productId: c.id, type: "in_", quantity: 5 });
  await publishAsLegacy(admin, c.id);
  comum = c.id; ofertaComum = c.offers[0].id;
  await db.setting.upsert({ where: { key: "store.origin_zip" }, create: { key: "store.origin_zip", value: "01001-000", type: "string", group: "loja", label: "CEP" }, update: { value: "01001-000" } });
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
}, 180_000);
afterAll(async () => { setEmailSenderForTests(null); await truncateAll(); await db.$disconnect(); });

describe("Arq13-f — pedido sob encomenda pago no site", () => {
  it("estoque 0 + encomenda: o pagamento aprovado confirma o pedido (pago) e grava o pagamento", async () => {
    expect((await getStock(produto)).onHand).toBe(0);
    const r = await pedidoPago(2);
    expect(r.erro?.message ?? null).toBeNull();                                        // antes: o banco recusava a baixa
    expect((await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).status).toBe("approved");
    expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).status).toBe("paid");
    expect((await getStock(produto)).onHand).toBe(-2);                                  // a dívida da encomenda com o cliente
    expect(await db.paymentException.count({ where: { orderId: r.orderId } })).toBe(0);
  });
  it("idempotente: o mesmo aviso de novo não dá uma segunda baixa", async () => {
    const r = await pedidoPago(1);
    const antes = (await getStock(produto)).onHand;
    expect(await aprova(r.paymentId)).toBeNull();
    expect((await getStock(produto)).onHand).toBe(antes);
    expect(await db.inventoryMovement.count({ where: { type: "sale", note: `pedido ${r.orderId}` } })).toBe(1);
  });
  it("estoque 1 e pede 2: pago; saldo −1; auditoria da venda sob encomenda com saldo antes e depois", async () => {
    await recordMovement(admin, { productId: produto, type: "in_", quantity: 1 - (await getStock(produto)).onHand, note: "repõe até 1" });
    const r = await pedidoPago(2);
    expect(r.erro?.message ?? null).toBeNull();
    expect((await getStock(produto)).onHand).toBe(-1);
    const a = await db.auditLog.findFirst({ where: { action: "inventory.backorder.sold", entityId: produto }, orderBy: { createdAt: "desc" } });
    expect(a?.after).toMatchObject({ orderId: r.orderId, quantity: 2, onHandBefore: 1, onHandAfter: -1 });
  });
  it("reserva VENCIDA e pago tarde (Pix): realoca e fica pago, sem exceção falsa de estoque", async () => {
    const r = await pedido(oferta, 1, "tarde");
    await db.stockReservation.updateMany({ where: { orderId: r.orderId }, data: { status: "released" } });     // o job de vencimento passou
    expect(await aprova(r.paymentId)).toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).status).toBe("paid");
    expect(await db.paymentException.count({ where: { orderId: r.orderId } })).toBe(0);
    expect(await db.stockReservation.count({ where: { orderId: r.orderId, status: "consumed" } })).toBe(1);
  });
  it("SEM encomenda e o físico reservado sumiu (dado anterior à trava do RG-1, ou movimento direto no banco): pago + exceção; nunca negativo", async () => {
    const r = await pedido(ofertaComum, 2, "comum");
    // o painel agora RECUSA a saída que invade o reservado (RG-1, abaixo); aqui o físico some por fora do serviço, como antes da trava
    await db.inventoryMovement.create({ data: { productId: comum, type: "out", quantity: -(await getStock(comum)).onHand, note: "retirado antes da trava" } });   // 0 com 2 reservadas
    expect(await aprova(r.paymentId)).toBeNull();                                      // antes: o banco recusava e tudo voltava atrás
    expect((await db.payment.findUniqueOrThrow({ where: { id: r.paymentId } })).status).toBe("approved");
    expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).status).toBe("paid");
    expect(await db.paymentException.count({ where: { orderId: r.orderId, kind: "paid_without_stock", status: "open" } })).toBe(1);
    expect((await getStock(comum)).onHand).toBe(0);                                    // nunca negativo sem encomenda
    expect(await db.stockReservation.count({ where: { orderId: r.orderId, status: "active" } })).toBe(1);   // segue reservada até repor
  });
  it("R-178 (RG-7): encomenda DESLIGADA depois da venda — vale a marca da reserva: pago como encomenda, sem exceção", async () => {
    const base = (await getStock(produto)).onHand;                                     // já negativo pelos testes anteriores
    const ativa = await pedido(oferta, 1, "desligada-ativa");
    const vencida = await pedido(oferta, 1, "desligada-vencida");
    await db.stockReservation.updateMany({ where: { orderId: vencida.orderId }, data: { status: "released" } });
    await db.product.update({ where: { id: produto }, data: { allowBackorder: false } });
    try {
      for (const r of [ativa, vencida]) {
        expect(await aprova(r.paymentId)).toBeNull();
        expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).status).toBe("paid");
        expect(await db.paymentException.count({ where: { orderId: r.orderId } })).toBe(0);
      }
      expect((await getStock(produto)).onHand).toBe(base - 2);
    } finally { await db.product.update({ where: { id: produto }, data: { allowBackorder: true } }); }
  });
});

describe("R-178 (RG-7) — encomenda paga DEPOIS de a reserva vencer", () => {
  it("parcial: físico 1, pedido 3, reserva vencida → pago, sem exceção, saldo −2", async () => {
    await recordMovement(admin, { productId: produto, type: "in_", quantity: 1 - (await getStock(produto)).onHand, note: "repõe até 1" });
    const r = await pedido(oferta, 3, "parcial-vencida");
    await db.stockReservation.updateMany({ where: { orderId: r.orderId }, data: { status: "released" } });
    expect(await aprova(r.paymentId)).toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).status).toBe("paid");
    expect(await db.paymentException.count({ where: { orderId: r.orderId } })).toBe(0);
    expect((await getStock(produto)).onHand).toBe(-2);
  });
  it("misto com as duas reservas vencidas e a prateleira vendida por fora: a encomenda baixa; só a prateleira vira exceção", async () => {
    const ocupado = Math.max(0, -(await getStock(comum)).available);
    await recordMovement(admin, { productId: comum, type: "in_", quantity: ocupado + 2, note: "prateleira livre para o teste" });
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ofertaComum, 1); await Cart.addItem(t, null, oferta, 1);
    const o = await placeOrder(t, null, { name: "Cliente Misto", email: `arq13f.${++n}@exemplo.com`, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
    await db.stockReservation.updateMany({ where: { orderId: o.orderId }, data: { status: "released" } });
    const livre = (await getStock(comum)).available;
    if (livre > 0) await recordMovement(admin, { productId: comum, type: "out", quantity: livre, note: "vendida no balcão" });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    const p = await db.payment.create({ data: { orderId: o.orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `arq13f-misto-venc-${o.orderId}` } });
    const encomendaAntes = (await getStock(produto)).onHand;
    expect(await aprova(p.id)).toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    const ex = await db.paymentException.findFirstOrThrow({ where: { orderId: o.orderId, kind: "paid_without_stock" } });
    const skus = ((ex.detail as { items: { sku: string }[] }).items).map((i) => i.sku);
    expect(skus).toEqual(["RCV-MRV412"]);                                                // só a prateleira; a encomenda não entra
    expect((await getStock(produto)).onHand).toBe(encomendaAntes - 1);                  // a baixa da encomenda não voltou junto
  });
});

describe("Arq13-f — pedido que já ficou 'pago sem estoque' (o caminho de hoje)", () => {
  it("depois da correção, 'Alocar estoque agora' resolve a exceção de um item sob encomenda sem saldo", async () => {
    const { allocateStockForException } = await import("@/modules/payments/payment-exceptions.service");
    const r = await pedido(oferta, 1, "excecao");
    // reproduz o estado de hoje (pago + exceção): reserva vencida SEM a marca (linha anterior à migration) e encomenda desligada na hora
    await db.stockReservation.updateMany({ where: { orderId: r.orderId }, data: { status: "released", allowBackorder: false } });
    await db.product.update({ where: { id: produto }, data: { allowBackorder: false } });
    try { expect(await aprova(r.paymentId)).toBeNull(); } finally { await db.product.update({ where: { id: produto }, data: { allowBackorder: true } }); }
    const e = await db.paymentException.findFirstOrThrow({ where: { orderId: r.orderId, kind: "paid_without_stock", status: "open" } });
    const antes = (await getStock(produto)).onHand;
    expect((await allocateStockForException(admin, e.id)).resolved).toBe(true);
    expect((await db.paymentException.findUniqueOrThrow({ where: { id: e.id } })).status).toBe("resolved");
    expect((await getStock(produto)).onHand).toBe(antes - 1);
  });
});

describe("RG-2 (Revisor Geral) — carrinho MISTO: item de prateleira + item sob encomenda sem estoque", () => {
  it("o pedido sai, reserva os dois e o pagamento confirma (antes: 'quantidade não disponível' em laço)", async () => {
    await recordMovement(admin, { productId: comum, type: "in_", quantity: 3, note: "repõe prateleira" });
    const prateleira = (await getStock(comum)).onHand; const encomenda = (await getStock(produto)).onHand;
    const t = Cart.newCartToken(); await Cart.addItem(t, null, ofertaComum, 1); await Cart.addItem(t, null, oferta, 2);
    const o = await placeOrder(t, null, { name: "Cliente Misto", email: `arq13f.${++n}@exemplo.com`, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" })
      .then((x) => x, (e: Error) => e);
    expect(o).not.toBeInstanceOf(Error);
    const orderId = (o as { orderId: string }).orderId;
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    const p = await db.payment.create({ data: { orderId, gateway: "teste", method: "pix", status: "pending", amountCents: order.totalCents, externalId: `arq13f-misto-${orderId}` } });
    expect(await aprova(p.id)).toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("paid");
    expect((await getStock(comum)).onHand).toBe(prateleira - 1);
    expect((await getStock(produto)).onHand).toBe(encomenda - 2);
  });
  it("misto com o item de PRATELEIRA acima do estoque continua recusado (a regra vale por item)", async () => {
    await recordMovement(admin, { productId: comum, type: "in_", quantity: 2, note: "livre para o teste" });
    const livre = (await getStock(comum)).available;
    const t = Cart.newCartToken(); await Cart.addItem(t, null, oferta, 1);
    await Cart.addItem(t, null, ofertaComum, 1);                                   // entra com 1 e passa do livre por fora (o carrinho já barraria)
    await db.cartItem.updateMany({ where: { cart: { sessionToken: t }, offerId: ofertaComum }, data: { quantity: livre + 1 } });
    const e = await placeOrder(t, null, { name: "Cliente Misto", email: `arq13f.${++n}@exemplo.com`, phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" })
      .then(() => null, (x: Error) => x);
    // B-4 da revisão do #188: recusado PELO ESTOQUE do item de prateleira (não por preço, frete ou validação)
    const comumNome = (await db.product.findUniqueOrThrow({ where: { id: comum }, select: { name: true } })).name;
    expect(e?.name).toBe("CheckoutBlockedError");
    expect((e as { issues?: string[] } | null)?.issues?.some((i) => i.startsWith(comumNome) && /não está mais disponível/.test(i))).toBe(true);
    expect(await db.cartItem.count({ where: { cart: { sessionToken: t } } })).toBe(2);       // o carrinho tinha mesmo os dois itens
  });
});

describe("RG-1 (Revisor Geral) — saída manual não invade o reservado", () => {
  it("saída, perda e estorno de entrada que deixariam o físico abaixo do reservado são recusados; dentro do livre, passam", async () => {
    const { adjustStock, reverseMovement } = await import("@/modules/inventory/inventory.service");
    const livreAntes = (await getStock(comum)).available;
    if (livreAntes > 0) await recordMovement(admin, { productId: comum, type: "out", quantity: livreAntes, note: "zera o livre" });
    const entrada = await recordMovement(admin, { productId: comum, type: "in_", quantity: 3, note: "entrada para o teste" });
    const r = await pedido(ofertaComum, 2, "rg1");                                           // físico F, reservado R, livre 1 deste lote
    const s = await getStock(comum); expect(s.available).toBe(1);
    await expect(recordMovement(admin, { productId: comum, type: "out", quantity: 2, note: "x" })).rejects.toThrow(/reservad/);
    await expect(recordMovement(admin, { productId: comum, type: "loss", quantity: 2, note: "x" })).rejects.toThrow(/reservad/);
    await expect(adjustStock(admin, { productId: comum, kind: "saida", quantity: 2, reason: "quebrou" })).rejects.toThrow(/reservad/);
    await expect(reverseMovement(admin, entrada.id, "lançado errado")).rejects.toThrow(/reservad/);
    expect((await getStock(comum)).onHand).toBe(s.onHand);                              // nada mudou
    await recordMovement(admin, { productId: comum, type: "out", quantity: 1, note: "a unidade livre" });   // só o livre: passa
    expect(await aprova(r.paymentId)).toBeNull();                                        // e o pedido paga normalmente, sem exceção
    expect((await db.order.findUniqueOrThrow({ where: { id: r.orderId } })).status).toBe("paid");
    expect(await db.paymentException.count({ where: { orderId: r.orderId } })).toBe(0);
  });
});

describe("Arq13-f — concorrência", () => {
  it("dois pagamentos de encomenda aprovados ao mesmo tempo: os dois pagos, uma baixa cada, saldo exato", async () => {
    const antes = (await getStock(produto)).onHand;
    const [a, b] = [await pedido(oferta, 2, "conc-a"), await pedido(oferta, 3, "conc-b")];
    const erros = await Promise.all([aprova(a.paymentId), aprova(b.paymentId), aprova(a.paymentId)]);   // + um aviso repetido no meio
    expect(erros).toEqual([null, null, null]);
    for (const o of [a, b]) expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).status).toBe("paid");
    expect((await getStock(produto)).onHand).toBe(antes - 5);
    expect(await db.inventoryMovement.count({ where: { type: "sale", note: { in: [`pedido ${a.orderId}`, `pedido ${b.orderId}`] } } })).toBe(2);
  });
});

describe("Arq13-f — a regra do banco (2ª barreira)", () => {
  it("saída manual que deixaria negativo continua recusada, mesmo em produto sob encomenda", async () => {
    await expect(recordMovement(admin, { productId: produto, type: "out", quantity: 5, note: "x" })).rejects.toThrow(/negativo|reservad/);   // a trava do serviço (RG-1) ou o banco
  });
  it("venda sem reserva negativa é recusada; venda de reserva de produto SEM encomenda também", async () => {
    await expect(db.inventoryMovement.create({ data: { productId: produto, type: "sale", quantity: -999 } })).rejects.toThrow(/negativo/);
    await expect(db.inventoryMovement.create({ data: { productId: comum, type: "sale", quantity: -999, referenceType: "stock_reservation",
      referenceId: "00000000-0000-4000-8000-0000000013fe" } })).rejects.toThrow(/negativo/);
  });
});
