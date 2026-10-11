/**
 * Prévia UI/UX, item 1 — foto dos produtos em "Minha conta" e "Meus pedidos" (como já existe no painel, PR #40).
 * Regras: a foto é a ATUAL do produto (principal; senão a de menor ordem) e, sem foto, a ilustração pela categoria; o DTO
 * do cliente continua SEM campo de id (do produto ou da imagem) e só com pedidos do próprio cliente. A URL é a pública da
 * vitrine, na forma real (`/uploads/products/<produto>/<arquivo>`, como grava o painel) — revisão do PR #54, BAIXA-1.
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
let principal = "";   // URL na forma real: /uploads/products/<id do produto>/<uuid>.jpg (produtos/actions.ts + local-storage)
const ADDR = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
/** Todas as chaves de um DTO (em qualquer nível). */
const keysOf = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keysOf) : v && typeof v === "object" && !(v instanceof Date)
  ? Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]) : []);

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
  principal = `/uploads/products/${pix.id}/6b1f0c2e-1d4b-4a8e-9a51-3c0d9e7f2a10.jpg`;
  await db.productImage.create({ data: { productId: pix.id, url: `/uploads/products/${pix.id}/0a9e3b7c-55d2-4f0e-8c61-2b4d7e9f1c30.jpg`, alt: "x", sortOrder: 0, isPrimary: false } });
  await db.productImage.create({ data: { productId: pix.id, url: principal, alt: "x", sortOrder: 5, isPrimary: true } });
  await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 1000 });
  await setProductStatus(admin, pix.id, "active");
  await updateSetting(admin, "store.origin_zip", "01001-000");
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
  dono = (await db.customer.create({ data: { name: "Dona Foto", email: "dona.foto@exemplo.com" } })).id;
  outro = (await db.customer.create({ data: { name: "Outro", email: "outro.foto@exemplo.com" } })).id;
  const t = Cart.newCartToken(); await Cart.addItem(t, dono, off100, 2);
  const r = await placeOrder(t, dono, { name: "Dona Foto", email: "dona.foto@exemplo.com", phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
  if (!("orderNumber" in r)) throw new Error(`pedido falhou: ${JSON.stringify(r)}`);
  numero = String(r.orderNumber);
});
afterAll(async () => { await truncateAll(); });

describe("foto dos produtos nos pedidos do cliente", () => {
  it("lista (Meus pedidos e Minha conta) e detalhe: foto principal atual, com a categoria para a ilustração", async () => {
    const lista = await Acc.listCustomerOrderSummaries(dono, 1);
    expect(lista.items[0]!.items[0]!.thumb).toEqual({ url: principal, categoryName });
    const conta = await Acc.getAccountOverview(dono);
    expect(conta!.lastOrder!.items[0]!.thumb.url).toBe(principal);
    const det = await Acc.getCustomerOrderDetail(dono, numero);
    expect(det!.items[0]!.thumb).toEqual({ url: principal, categoryName });
  });

  it("nenhum CAMPO de id sai (do produto ou da imagem); a URL é a pública da vitrine, que já contém o caminho da foto", async () => {
    const imgs = await db.productImage.findMany({ where: { productId }, select: { id: true } });
    for (const dto of [await Acc.listCustomerOrderSummaries(dono, 1), await Acc.getCustomerOrderDetail(dono, numero), await Acc.getAccountOverview(dono)]) {
      const keys = keysOf(dto);
      for (const k of ["productId", "imageId", "product", "images"]) expect(keys).not.toContain(k);
      const json = JSON.stringify(dto);
      for (const i of imgs) expect(json).not.toContain(i.id);
    }
    const det = await Acc.getCustomerOrderDetail(dono, numero);
    expect(Object.keys(det!.items[0]!.thumb).sort()).toEqual(["categoryName", "url"]);
    expect(det!.items[0]!.thumb.url).toBe(principal);                                       // a mesma URL que a vitrine entrega
  });

  it("pedido feito SEM entrar na conta (R-87): mostra a foto na conta; endereço e afins continuam escondidos", async () => {
    const t = Cart.newCartToken(); await Cart.addItem(t, null, off100, 1);
    const r = await placeOrder(t, null, { name: "Dona Foto", email: "dona.foto@exemplo.com", phone: "11999990000", address: ADDR, shippingOptionId: "internal_table:table" });
    if (!("orderNumber" in r)) throw new Error(`pedido falhou: ${JSON.stringify(r)}`);
    const det = await Acc.getCustomerOrderDetail(dono, String(r.orderNumber));
    expect(det).toMatchObject({ placedWithoutAccount: true, address: null, notes: null, documents: [] });
    expect(det!.items[0]!.thumb).toEqual({ url: principal, categoryName });
    const lista = await Acc.listCustomerOrderSummaries(dono, 1);
    expect(lista.items.find((x) => x.number === String(r.orderNumber))!.items[0]!.thumb).toEqual({ url: principal, categoryName });
  });

  it("sem foto: url nula (a tela mostra a ilustração pela categoria); pedido de outra pessoa continua inacessível", async () => {
    await db.productImage.deleteMany({ where: { productId } });
    expect((await Acc.getCustomerOrderDetail(dono, numero))!.items[0]!.thumb).toEqual({ url: null, categoryName });
    expect(await Acc.getCustomerOrderDetail(outro, numero)).toBeNull();
    expect((await Acc.listCustomerOrderSummaries(outro, 1)).total).toBe(0);
  });
});
