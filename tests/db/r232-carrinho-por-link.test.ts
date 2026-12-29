/**
 * R-232 — carrinho montado pela loja e enviado por link. Desenho: docs/03-funcionalidades/R-232_CARRINHO_POR_LINK.md.
 * Serviço real, banco `_test`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, ctx, estoque, leitor, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import * as S from "@/modules/shared-cart/shared-cart.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { getStock, recordMovement } from "@/modules/inventory/inventory.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { checkoutConfig } from "@config/checkout";

const NOME = "Nome interno de teste";
let off500 = "";
let outro = { productId: "", offerId: "" };

/** publica outro produto do seed, com preço e estoque, para os casos de excluído e de estoque */
async function publicarOutro() {
  const p = await db.product.findFirstOrThrow({ where: { sku: { not: "PIX-P39-OUT" }, kind: "simple", offers: { some: {} } }, include: { offers: { orderBy: { packQty: "asc" } } } });
  const o = p.offers[0]!;
  await db.product.update({ where: { id: p.id }, data: { needsReview: false } });
  await db.productOffer.update({ where: { id: o.id }, data: { minQty: 1, qtyStep: 1, isActive: true, needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: 1000 });
  await addImage(admin, p.id, { url: "/uploads/outro.jpg", alt: "outro" });
  await updateProduct(admin, p.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: p.id, type: "in_", quantity: 10_000 });
  await setProductStatus(admin, p.id, "active");
  return { productId: p.id, offerId: o.id };
}
const criar = (items: { offerId: string; quantity: number }[], extra: Partial<{ name: string; validityDays: number }> = {}) =>
  S.createSharedCart(admin, { name: NOME, validityDays: 7, items, ...extra });
const linhas = async (token: string) => Object.fromEntries((await db.cartItem.findMany({ where: { cart: { sessionToken: token } } })).map((i) => [i.offerId, i.quantity]));
const carrinhosNoBanco = () => db.cart.count();

beforeAll(async () => {
  await truncateAll(); await setupStore();
  off500 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: ctx.productId, packQty: 500 } } })).id;
  await setChannelPrice(admin, { channelCode: "site", offerId: off500, regularPriceCents: 18000 });
  outro = await publicarOutro();
}, 120_000);
beforeEach(async () => {
  await db.product.update({ where: { id: outro.productId }, data: { deletedAt: null, status: "active" } });
  await db.productOffer.update({ where: { id: outro.offerId }, data: { isActive: true } });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-232 — quem pode", () => {
  it("só o Administrador monta, lista e desliga", async () => {
    for (const quem of [atendimento, leitor, estoque]) {
      await expect(S.createSharedCart(quem, { name: NOME, validityDays: 7, items: [{ offerId: ctx.off100, quantity: 1 }] })).rejects.toThrow(/permiss/i);
      await expect(S.listSharedCarts(quem)).rejects.toThrow(/permiss/i);
    }
    const { id } = await criar([{ offerId: ctx.off100, quantity: 1 }]);
    await expect(S.disableSharedCart(atendimento, id)).rejects.toThrow(/permiss/i);
    await expect(S.getSharedCartForCopy(atendimento, id)).rejects.toThrow(/permiss/i);
    expect((await db.sharedCart.findUniqueOrThrow({ where: { id } })).disabledAt).toBeNull();
  });
});

describe("R-232 — montar", () => {
  it("guarda só oferta e quantidade, com código longo e aleatório, validade e registro de auditoria", async () => {
    const antes = Date.now();
    const a = await criar([{ offerId: ctx.off100, quantity: 2 }, { offerId: outro.offerId, quantity: 3 }], { validityDays: 3 });
    const b = await criar([{ offerId: ctx.off100, quantity: 1 }]);
    expect(a.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(a.code).not.toBe(b.code);
    const c = await db.sharedCart.findUniqueOrThrow({ where: { id: a.id }, include: { items: { orderBy: { position: "asc" } } } });
    expect(c.items.map((i) => [i.offerId, i.quantity])).toEqual([[ctx.off100, 2], [outro.offerId, 3]]);
    expect(c.expiresAt.getTime() - antes).toBeGreaterThan(3 * 86_400_000 - 60_000);
    expect(c.expiresAt.getTime() - antes).toBeLessThan(3 * 86_400_000 + 60_000);
    expect(await db.auditLog.count({ where: { entityType: "shared_cart", entityId: a.id } })).toBe(1);
  });

  it("recusa o que a loja não venderia hoje e não grava nada", async () => {
    const antes = await db.sharedCart.count();
    const casos: [string, unknown][] = [
      ["sem itens", { name: NOME, validityDays: 7, items: [] }],
      ["sem nome", { name: "  ", validityDays: 7, items: [{ offerId: ctx.off100, quantity: 1 }] }],
      ["validade fora da lista", { name: NOME, validityDays: 2, items: [{ offerId: ctx.off100, quantity: 1 }] }],
      ["quantidade zero", { name: NOME, validityDays: 7, items: [{ offerId: ctx.off100, quantity: 0 }] }],
      ["oferta repetida", { name: NOME, validityDays: 7, items: [{ offerId: ctx.off100, quantity: 1 }, { offerId: ctx.off100, quantity: 2 }] }],
      ["acima do estoque", { name: NOME, validityDays: 7, items: [{ offerId: ctx.off100, quantity: 100_000 }] }],
    ];
    for (const [caso, dados] of casos) await expect(S.createSharedCart(admin, dados), caso).rejects.toThrow();
    await db.productOffer.update({ where: { id: outro.offerId }, data: { isActive: false } });
    await expect(criar([{ offerId: outro.offerId, quantity: 1 }])).rejects.toThrow();
    expect(await db.sharedCart.count()).toBe(antes);
  });
});

describe("R-232 — abrir o link", () => {
  it("mostra preço de hoje, sem o nome interno, e não grava nada", async () => {
    const { code } = await criar([{ offerId: ctx.off100, quantity: 2 }]);
    const carrinhos = await carrinhosNoBanco();
    const antes = await S.viewSharedCart(code);
    expect(antes!.totalCents).toBe(2 * ctx.unitPriceCents);
    expect(antes!.items).toEqual([expect.objectContaining({ offerId: ctx.off100, quantity: 2, unavailable: null })]);
    expect(JSON.stringify(antes)).not.toContain(NOME);
    await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: 6000 });
    try { expect((await S.viewSharedCart(code))!.totalCents).toBe(12_000); }
    finally { await setChannelPrice(admin, { channelCode: "site", offerId: ctx.off100, regularPriceCents: ctx.unitPriceCents }); }
    expect(await carrinhosNoBanco()).toBe(carrinhos);
  });

  it("vencido, desligado, inexistente e fora do formato respondem igual", async () => {
    const vencido = await criar([{ offerId: ctx.off100, quantity: 1 }]);
    await db.sharedCart.update({ where: { id: vencido.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const desligado = await criar([{ offerId: ctx.off100, quantity: 1 }]);
    await S.disableSharedCart(admin, desligado.id);
    for (const code of [vencido.code, desligado.code, "A".repeat(22), "x", "../../etc"]) {
      expect(await S.viewSharedCart(code)).toBeNull();
      const token = Cart.newCartToken();
      await expect(S.addSharedCartToCart(code, token, null)).rejects.toThrow(/não está mais disponível/i);
      expect(await db.cart.count({ where: { sessionToken: token } })).toBe(0);
    }
  });

  it("item excluído, desativado ou sem estoque aparece indisponível e fica fora do total", async () => {
    const { code } = await criar([{ offerId: ctx.off100, quantity: 1 }, { offerId: outro.offerId, quantity: 5 }]);
    for (const [estragar, consertar] of [
      [() => db.product.update({ where: { id: outro.productId }, data: { deletedAt: new Date() } }), () => db.product.update({ where: { id: outro.productId }, data: { deletedAt: null } })],
      [() => db.productOffer.update({ where: { id: outro.offerId }, data: { isActive: false } }), () => db.productOffer.update({ where: { id: outro.offerId }, data: { isActive: true } })],
    ] as const) {
      await estragar();
      const v = (await S.viewSharedCart(code))!;
      expect(v.unavailableCount).toBe(1);
      expect(v.totalCents).toBe(ctx.unitPriceCents);
      expect(v.items[1]!.unavailable).toBeTruthy();
      await consertar();
    }
  });
});

describe("R-232 — colocar no meu carrinho", () => {
  it("soma sem apagar; item repetido fica com a MAIOR quantidade; repetir não dobra", async () => {
    const { code } = await criar([{ offerId: ctx.off100, quantity: 3 }, { offerId: outro.offerId, quantity: 2 }]);
    const t = Cart.newCartToken();
    await Cart.addItem(t, null, off500, 1);                  // já tinha, não está no link
    await Cart.addItem(t, null, ctx.off100, 5);              // já tinha MAIS que o link
    await Cart.addItem(t, null, outro.offerId, 1);           // já tinha MENOS que o link
    const esperado = { [off500]: 1, [ctx.off100]: 5, [outro.offerId]: 2 };
    expect(await S.addSharedCartToCart(code, t, null)).toMatchObject({ unavailable: 0, full: 0 });
    expect(await linhas(t)).toEqual(esperado);
    await S.addSharedCartToCart(code, t, null);
    expect(await linhas(t)).toEqual(esperado);
  });

  it("cliques simultâneos no mesmo carrinho não dobram nem falham", async () => {
    const { code } = await criar([{ offerId: ctx.off100, quantity: 2 }, { offerId: outro.offerId, quantity: 1 }]);
    const t = Cart.newCartToken();
    await Promise.all(Array.from({ length: 8 }, () => S.addSharedCartToCart(code, t, null)));
    expect(await linhas(t)).toEqual({ [ctx.off100]: 2, [outro.offerId]: 1 });
    expect(await db.cart.count({ where: { sessionToken: t } })).toBe(1);
  }, 60_000);

  it("muitos clientes ao mesmo tempo: todos terminam (uma conexão por pedido)", async () => {
    const { code } = await criar([{ offerId: ctx.off100, quantity: 1 }, { offerId: outro.offerId, quantity: 1 }]);
    const tokens = Array.from({ length: 30 }, () => Cart.newCartToken());
    const r = await Promise.allSettled(tokens.map((t) => S.addSharedCartToCart(code, t, null)));
    expect(r.filter((x) => x.status === "rejected")).toEqual([]);
    expect(await db.cartItem.count({ where: { cart: { sessionToken: { in: tokens } } } })).toBe(60);
  }, 60_000);

  it("item indisponível fica de fora com aviso e o resto entra; a quantidade nunca muda sozinha", async () => {
    const { code } = await criar([{ offerId: ctx.off100, quantity: 1 }, { offerId: outro.offerId, quantity: 5 }]);
    const saldo = (await getStock(outro.productId)).onHand;
    await recordMovement(admin, { productId: outro.productId, type: "out", quantity: saldo - 3, note: "teste" });   // sobram 3, o link pede 5
    try {
      const t = Cart.newCartToken();
      expect(await S.addSharedCartToCart(code, t, null)).toEqual({ added: 1, unavailable: 1, full: 0 });
      expect(await linhas(t)).toEqual({ [ctx.off100]: 1 });
    } finally { await recordMovement(admin, { productId: outro.productId, type: "in_", quantity: saldo - 3, note: "teste" }); }
  });

  it("carrinho cheio: o que não cabe fica de fora, sem passar do teto", async () => {
    const { code } = await criar([{ offerId: ctx.off100, quantity: 1 }, { offerId: outro.offerId, quantity: 1 }]);
    const antes = checkoutConfig.maxItemsPerCart;
    const t = Cart.newCartToken(); await Cart.addItem(t, null, off500, 1);
    (checkoutConfig as { maxItemsPerCart: number }).maxItemsPerCart = 2;
    try {
      expect(await S.addSharedCartToCart(code, t, null)).toEqual({ added: 1, unavailable: 0, full: 1 });
      expect(Object.keys(await linhas(t))).toHaveLength(2);
    } finally { (checkoutConfig as { maxItemsPerCart: number }).maxItemsPerCart = antes; }
  });

  it("nenhum item disponível: não grava nada e diz isso", async () => {
    const { code } = await criar([{ offerId: outro.offerId, quantity: 1 }]);
    await db.productOffer.update({ where: { id: outro.offerId }, data: { isActive: false } });
    const t = Cart.newCartToken();
    expect(await S.addSharedCartToCart(code, t, null)).toEqual({ added: 0, unavailable: 1, full: 0 });
    expect(await linhas(t)).toEqual({});
  });
});

describe("R-232 — lista do painel", () => {
  it("mostra situação e total de hoje; desligar é definitivo e auditado; duplicar lê os mesmos itens", async () => {
    const a = await criar([{ offerId: ctx.off100, quantity: 2 }], { name: "Lista A" });
    let l = (await S.listSharedCarts(admin)).find((x) => x.id === a.id)!;
    expect(l).toMatchObject({ name: "Lista A", code: a.code, itemCount: 1, totalCents: 2 * ctx.unitPriceCents, status: "active" });
    await S.disableSharedCart(admin, a.id);
    const primeiro = (await db.sharedCart.findUniqueOrThrow({ where: { id: a.id } })).disabledAt;
    await S.disableSharedCart(admin, a.id);
    expect((await db.sharedCart.findUniqueOrThrow({ where: { id: a.id } })).disabledAt).toEqual(primeiro);
    l = (await S.listSharedCarts(admin)).find((x) => x.id === a.id)!;
    expect(l.status).toBe("disabled");
    expect(await db.auditLog.count({ where: { entityType: "shared_cart", entityId: a.id } })).toBe(2);
    expect(await S.getSharedCartForCopy(admin, a.id)).toEqual({ name: "Lista A", items: [{ offerId: ctx.off100, quantity: 2 }] });
  });
});
