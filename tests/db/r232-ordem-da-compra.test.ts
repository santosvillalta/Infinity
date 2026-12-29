/**
 * R-245 — o "Colocar no meu carrinho" do link atualiza os produtos na MESMA ordem da compra (por `id`), qualquer que seja a ordem em que
 * o link foi montado (`src/modules/products/live-product.ts`). Serviço real, banco `_test`.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import * as S from "@/modules/shared-cart/shared-cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { lockProductRows, recordMovement } from "@/modules/inventory/inventory.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { checkoutConfig } from "@config/checkout";

const MAX = checkoutConfig.maxItemsPerCart;   // 50
const produtos: { productId: string; offerId: string }[] = [];
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  await truncateAll(); await setupStore();
  for (let n = 0; n < MAX; n++) {
    const sku = `ORDEM-${String(n).padStart(2, "0")}`;
    const p = await db.product.create({ data: { sku, name: `Peça de ordem ${n}`, slug: sku.toLowerCase(), status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
    const o = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
    await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 1000 });
    await recordMovement(admin, { productId: p.id, type: "in_", quantity: 10_000 });
    produtos.push({ productId: p.id, offerId: o.id });
  }
  produtos.sort((a, b) => a.productId.localeCompare(b.productId));
  expect(ctx.off100).toBeTruthy();
}, 300_000);

/** link com os `n` primeiros produtos, montado na ordem INVERSA da compra */
const linkInvertido = (n: number) => S.createSharedCart(admin, { name: `Ordem ${n}`, validityDays: 7, items: produtos.slice(0, n).reverse().map((p) => ({ offerId: p.offerId, quantity: 1 })) });
const comprar = (token: string) => placeOrder(token, null, { name: "Cliente Teste", email: "ordem@x.test", phone: "11999990000",
  address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });

describe.each([12, MAX])("R-245 — link com %i itens fora da ordem da compra", (n) => {
  it("o clique e a trava da compra, ao mesmo tempo: os dois terminam", async () => {
    const link = await linkInvertido(n);
    const ids = produtos.slice(0, n).map((p) => p.productId);
    let soltar!: () => void, avisar!: () => void;
    const portao = new Promise<void>((r) => { soltar = r; }), travou = new Promise<void>((r) => { avisar = r; });
    // a compra, com a trava de verdade, parada depois do primeiro produto
    const compra = db.$transaction(async (tx) => {
      await lockProductRows(tx, [ids[0]!]); avisar(); await portao;
      await lockProductRows(tx, ids);
    }, { timeout: 60_000, maxWait: 10_000 });
    await travou;
    const clique = S.addSharedCartToCart(link.code, Cart.newCartToken(), null);
    const terminados = Promise.allSettled([compra, clique]);
    let esperando = 0;
    for (let i = 0; i < 1000 && !esperando; i++) {
      [{ esperando }] = await db.$queryRaw<[{ esperando: number }]>`SELECT count(*)::int AS esperando FROM pg_locks WHERE NOT granted AND locktype IN ('transactionid','tuple')`;
      if (!esperando) await pausa(30);
    }
    expect(esperando).toBeGreaterThan(0);                 // o clique chegou a esperar a compra: a corrida aconteceu
    soltar();
    const [c, k] = await terminados;
    expect(c.status).toBe("fulfilled");
    expect(k).toMatchObject({ status: "fulfilled", value: { added: n, unavailable: 0, full: 0 } });
  }, 120_000);

  it("compras de verdade enquanto duas pessoas clicam sem parar: todas as compras terminam", async () => {
    const link = await linkInvertido(n);
    let parar = false;
    const falhasNoClique: unknown[] = [];
    const clicando = [0, 1].map(async () => {
      while (!parar) await S.addSharedCartToCart(link.code, Cart.newCartToken(), null).catch((e) => falhasNoClique.push(e));
    });
    const falhasNaCompra: string[] = [];
    for (let i = 0; i < 6; i++) {
      const token = Cart.newCartToken();
      await Cart.addLinesKeepingLargest(token, null, produtos.slice(0, n).map((p) => ({ offerId: p.offerId, quantity: 1 })));
      await comprar(token).catch((e: Error) => falhasNaCompra.push(e.message.slice(-200)));
    }
    parar = true; await Promise.all(clicando);
    expect(falhasNaCompra).toEqual([]);
    expect(falhasNoClique).toEqual([]);
  }, 300_000);
});
