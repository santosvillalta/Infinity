/**
 * R-243 (BAIXA 2 da r274) — o estoque caiu com vários itens no carrinho: um ajuste só, que conta UMA alteração no limite e apenas diminui.
 * Pela server action real, banco `_test`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";

const h = vi.hoisted(() => ({ token: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/request-ip", () => ({ trustedRequestIp: async () => null }));
vi.mock("@/lib/customer-session", () => ({ currentCustomer: async () => null }));
vi.mock("@/modules/analytics/session", () => ({ analyticsContext: async () => ({}) }));
vi.mock("@/modules/analytics/collect", () => ({ recordServerEvent: async () => undefined }));
vi.mock("@/modules/cart/cart.session", () => ({ ensureCartToken: async () => h.token, readCartToken: async () => h.token }));
const actions = await import("@/app/(storefront)/carrinho/actions");
import { admin, ctx, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { getSellableStock, recordMovement } from "@/modules/inventory/inventory.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { checkoutConfig } from "@config/checkout";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
/** segunda peça, vendida por unidade (o apoio só prepara o pixel) */
let outra = "";
beforeAll(async () => {
  await truncateAll(); await setupStore();
  // a loja só mostra o número (e só ajusta) com pouco estoque; no teste o limite é alto para o pacote também entrar na regra
  await db.setting.upsert({ where: { key: "store.stock_display_threshold" }, update: { value: 100_000 }, create: { key: "store.stock_display_threshold", value: 100_000, type: "number", group: "loja", label: "estoque na loja" } });
  const p = await db.product.findUniqueOrThrow({ where: { sku: "RCV-DH7508" } });
  outra = (await db.productOffer.findFirstOrThrow({ where: { productId: p.id, packQty: 1 } })).id;
  await setChannelPrice(admin, { channelCode: "site", offerId: outra, regularPriceCents: 19750 });
  // publicada direto no banco de teste: a ficha do seed ainda tem texto provisório
  await db.product.update({ where: { id: p.id }, data: { status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

const produtoDe = async (offerId: string) => (await db.productOffer.findUniqueOrThrow({ where: { id: offerId } })).productId;
const quantidade = async (token: string, offerId: string) => (await db.cartItem.findFirst({ where: { offerId, cart: { sessionToken: token } } }))?.quantity ?? null;
/** deixa o produto com exatamente `unidades` livres */
async function estoque(offerId: string, unidades: number) {
  const productId = await produtoDe(offerId);
  const agora = (await getSellableStock(productId)).available;
  if (unidades !== agora) await recordMovement(admin, { productId, type: unidades > agora ? "in_" : "out", quantity: Math.abs(unidades - agora), note: "teste" });
}

describe("R-243 — ajuste ao estoque de uma vez", () => {
  it("duas linhas acima do estoque: as duas diminuem e o limite conta uma alteração", async () => {
    const t = Cart.newCartToken(); h.token = t;
    await estoque(ctx.off100, 100_000); await estoque(outra, 100_000);
    await Cart.addItem(t, null, ctx.off100, 9); await Cart.addItem(t, null, outra, 9);
    await estoque(ctx.off100, 300); await estoque(outra, 4);

    expect(await actions.adjustCartToStockAction()).toMatchObject({ ok: true });
    expect(await quantidade(t, ctx.off100)).toBe(3);
    expect(await quantidade(t, outra)).toBe(4);
    // sobraram todas as alterações do minuto menos UMA
    for (let i = 0; i < checkoutConfig.cartWrites.perCart.max - 1; i++) expect((await actions.updateCartQuantityAction(outra, (i % 2) + 1)).error).toBeUndefined();
    expect((await actions.updateCartQuantityAction(outra, 2)).error).toMatch(/Muitas alterações/);
  });

  it("nunca aumenta; sem estoque nenhum a linha continua como está", async () => {
    const t = Cart.newCartToken(); h.token = t;
    await estoque(ctx.off100, 100_000); await estoque(outra, 100_000);
    await Cart.addItem(t, null, ctx.off100, 2); await Cart.addItem(t, null, outra, 5);
    await estoque(ctx.off100, 500); await estoque(outra, 0);

    await actions.adjustCartToStockAction();
    expect(await quantidade(t, ctx.off100)).toBe(2);
    expect(await quantidade(t, outra)).toBe(5);
  });

  it("sem carrinho: não grava nada", async () => {
    h.token = Cart.newCartToken();
    expect((await actions.adjustCartToStockAction()).error).toBeUndefined();
  });
});
