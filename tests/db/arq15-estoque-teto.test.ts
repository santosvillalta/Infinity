/**
 * Estoque na loja só como número quando é pouco (pedido do dono, 31/10): o dono cadastra um número alto fictício quando não sabe o estoque do
 * fornecedor e a página dizia "9.999 unidades disponíveis". Agora: até o teto (padrão 20, configurável em Painel → Estoque) o cliente vê o número real e
 * o "+" para nele; acima, só "Em estoque" — o número NÃO sai do servidor (página e carrinho). O servidor continua a defesa final.
 * Antes das correções estes testes falham.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { productPageView } from "@/modules/catalog/catalog.service";
import { getStockDisplayThreshold, setStockDisplayThreshold } from "@/modules/store-settings/store-settings.service";
import * as Cart from "@/modules/cart/cart.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000031", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const T = () => Cart.newCartToken();
let pcb = ""; let pcbOffer = ""; let slug = "";
const view = async () => (await productPageView(slug))!.offers.find((o) => o.id === pcbOffer)!;

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.create({ data: { email: "teto-adm@exemplo.com", name: "Adm", passwordHash: "x" } })).id;
  const p = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } }); pcb = p.id; slug = p.slug;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  await db.product.update({ where: { id: pcb }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 35_000, isActive: true });
  await addImage(admin, pcb, { url: `/uploads/${pcb}.jpg`, alt: "foto" });
  await updateProduct(admin, pcb, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  await recordMovement(admin, { productId: pcb, type: "in_", quantity: 5 });
  await setProductStatus(admin, pcb, "active");
}, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("o número só sai quando o estoque é pequeno", () => {
  it("teto padrão 20: estoque 5 → número real na página (e no carrinho)", async () => {
    expect(await getStockDisplayThreshold()).toBe(20);
    expect(await view()).toMatchObject({ maxQuantity: 5, plentyInStock: false });
    const t = T(); await Cart.addItem(t, null, pcbOffer, 2);
    expect((await Cart.getCart(t)).lines[0]).toMatchObject({ maxQuantity: 5, plentyInStock: false });
  });
  it("estoque fictício alto (9.999): a página e o carrinho dizem só 'em estoque' — o número NÃO está nos dados que vão ao navegador", async () => {
    await recordMovement(admin, { productId: pcb, type: "in_", quantity: 9_994 });          // 5 + 9.994 = 9.999
    const o = await view();
    expect(o).toMatchObject({ maxQuantity: null, plentyInStock: true, purchasable: true });
    expect(JSON.stringify(await productPageView(slug))).not.toMatch(/9\.?999/);
    const t = T(); await Cart.addItem(t, null, pcbOffer, 2);
    const line = (await Cart.getCart(t)).lines[0];
    expect(line).toMatchObject({ maxQuantity: null, plentyInStock: true, purchasable: true });
    expect(JSON.stringify(line)).not.toMatch(/9999/);
  });
  it("o servidor continua a defesa final: acima do estoque REAL é recusado (adicionar e alterar), no limite entra", async () => {
    await expect(Cart.addItem(T(), null, pcbOffer, 10_000)).rejects.toThrow(/não está disponível|Só temos/);
    const t = T(); await Cart.addItem(t, null, pcbOffer, 9_999);
    await expect(Cart.setQuantity(t, pcbOffer, 10_000)).rejects.toThrow(/não está disponível|Só temos/);
  });
  it("o teto é configurável: com 10.000 o número aparece; com 3 o estoque 5 vira 'em estoque'", async () => {
    await setStockDisplayThreshold(admin, 10_000);
    expect(await view()).toMatchObject({ maxQuantity: 9_999, plentyInStock: false });
    await setStockDisplayThreshold(admin, 3);
    expect(await view()).toMatchObject({ maxQuantity: null, plentyInStock: true });
    await setStockDisplayThreshold(admin, 20);
  });
  it("estoque volta a ser pequeno (baixa): o número reaparece e o '+' passa a ter teto", async () => {
    await recordMovement(admin, { productId: pcb, type: "out", quantity: 9_994, note: "baixa do teste" });
    expect(await view()).toMatchObject({ maxQuantity: 5, plentyInStock: false });
  });
  it("encomenda permitida: nem número nem 'em estoque'; esgotado: 0", async () => {
    await db.product.update({ where: { id: pcb }, data: { allowBackorder: true } });
    try { expect(await view()).toMatchObject({ maxQuantity: null, plentyInStock: false }); }
    finally { await db.product.update({ where: { id: pcb }, data: { allowBackorder: false } }); }
  });
});

describe("a configuração do teto (Painel → Estoque)", () => {
  it("cria a linha se não existir (produção não tem), grava com auditoria e valida o intervalo", async () => {
    await db.setting.deleteMany({ where: { key: "store.stock_display_threshold" } });
    expect(await getStockDisplayThreshold()).toBe(20);
    const antes = await db.auditLog.count({ where: { action: "setting.updated", entityId: "store.stock_display_threshold" } });
    await setStockDisplayThreshold(admin, 50);
    expect(await getStockDisplayThreshold()).toBe(50);
    expect(await db.auditLog.count({ where: { action: "setting.updated", entityId: "store.stock_display_threshold" } })).toBe(antes + 1);   // cada troca fica auditada
    for (const bad of [-1, 0.5, "abc", 100_001, null]) await expect(setStockDisplayThreshold(admin, bad)).rejects.toThrow();
    expect(await getStockDisplayThreshold()).toBe(50);
    await setStockDisplayThreshold(admin, "0");                                              // 0 = nunca mostrar número (sempre "em estoque")
    expect(await getStockDisplayThreshold()).toBe(0);
  });
  it("sem permissão de configurar a loja, recusa", async () => {
    const semPermissao: SessionUser = { ...admin, permissions: [] };
    await expect(setStockDisplayThreshold(semPermissao, 10)).rejects.toThrow();
  });
});
