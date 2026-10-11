/**
 * Prévia UI/UX, item 1 — foto dos produtos em "Minha conta" e "Meus pedidos" (como já existe no painel, PR #40).
 * Regras: a foto é a ATUAL do produto (principal; senão a de menor ordem) e, sem foto, a ilustração pela categoria; o DTO
 * do cliente continua SEM o id do produto (nada interno sai da área do cliente) e só com pedidos do próprio cliente.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import * as Acc from "@/modules/customers/customer-account.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000000f1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
let productId = ""; let off100 = ""; let categoryName = ""; let dono = ""; let outro = ""; let numero = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  admin.id = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" }, include: { category: true } });
  productId = pix.id; categoryName = pix.category?.name ?? "";
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix.id, packQty: 100 } } })).id;
  await db.product.update({ where: { id: pix.id }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId: off100, regularPriceCents: 4975 });
  // a de menor ordem NÃO é a principal: vale a principal (mesma regra da loja e do painel)
  await db.productImage.create({ data: { productId: pix.id, url: "/uploads/primeira.jpg", alt: "x", sortOrder: 0, isPrimary: false } });
  await db.productImage.create({ data: { productId: pix.id, url: "/uploads/principal.jpg", alt: "x", sortOrder: 5, isPrimary: true } });
  await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 1000 });
  await setProductStatus(admin, pix.id, "active");
  await updateSetting(admin, "store.origin_zip", "01001-000");
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
  dono = (await db.customer.create({ data: { name: "Dona Foto", email: "dona.foto@exemplo.com" } })).id;
  outro = (await db.customer.create({ data: { name: "Outro", email: "outro.foto@exemplo.com" } })).id;
  const t = Cart.newCartToken(); await Cart.addItem(t, dono, off100, 2);
  const r = await placeOrder(t, dono, { name: "Dona Foto", email: "dona.foto@exemplo.com", phone: "11999990000", address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" });
  if (!("orderNumber" in r)) throw new Error(`pedido falhou: ${JSON.stringify(r)}`);
  numero = String(r.orderNumber);
});
afterAll(async () => { await truncateAll(); });

describe("foto dos produtos nos pedidos do cliente", () => {
  it("lista (Meus pedidos e Minha conta) e detalhe: foto principal atual, com a categoria para a ilustração", async () => {
    const lista = await Acc.listCustomerOrderSummaries(dono, 1);
    expect(lista.items[0]!.items[0]!.thumb).toEqual({ url: "/uploads/principal.jpg", categoryName });
    const conta = await Acc.getAccountOverview(dono);
    expect(conta!.lastOrder!.items[0]!.thumb.url).toBe("/uploads/principal.jpg");
    const det = await Acc.getCustomerOrderDetail(dono, numero);
    expect(det!.items[0]!.thumb).toEqual({ url: "/uploads/principal.jpg", categoryName });
  });

  it("nada interno sai: nem o id do produto nem o da imagem", async () => {
    const imgs = await db.productImage.findMany({ where: { productId }, select: { id: true } });
    for (const dto of [await Acc.listCustomerOrderSummaries(dono, 1), await Acc.getCustomerOrderDetail(dono, numero), await Acc.getAccountOverview(dono)]) {
      const json = JSON.stringify(dto);
      expect(json).not.toContain(productId);
      for (const i of imgs) expect(json).not.toContain(i.id);
    }
  });

  it("sem foto: url nula (a tela mostra a ilustração pela categoria); pedido de outra pessoa continua inacessível", async () => {
    await db.productImage.deleteMany({ where: { productId } });
    expect((await Acc.getCustomerOrderDetail(dono, numero))!.items[0]!.thumb).toEqual({ url: null, categoryName });
    expect(await Acc.getCustomerOrderDetail(outro, numero)).toBeNull();
    expect((await Acc.listCustomerOrderSummaries(outro, 1)).total).toBe(0);
  });
});
