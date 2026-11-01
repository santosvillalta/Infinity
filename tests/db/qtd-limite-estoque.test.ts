/**
 * Seletor de quantidade limitado ao estoque (pedido do dono, 30/10): "se eu só coloco 3 unidades e o cliente tenta 7, só depois fala
 * que não pode". O teto que a página e o carrinho recebem (`maxQuantity`) tem de ser EXATAMENTE o que o servidor aceita: o limite
 * entra, limite + 1 é recusado; reservas descontadas; kit pelas peças; encomenda sem teto. A validação do servidor segue a defesa final.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setBundleItems, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { getStock, recordMovement, reserve } from "@/modules/inventory/inventory.service";
import { productPageView } from "@/modules/catalog/catalog.service";
import * as Cart from "@/modules/cart/cart.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-000000000015", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const T = () => Cart.newCartToken();
let pix = ""; let pcb = ""; let kit = ""; let off100 = ""; let off1000 = ""; let pcbOffer = ""; let kitOffer = "";

async function publish(productId: string, offerId: string, priceCents: number, stock?: number) {
  await db.product.update({ where: { id: productId }, data: { needsReview: false } });
  await setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents: priceCents });
  await addImage(admin, productId, { url: `/uploads/${productId}.jpg`, alt: "foto" });
  await updateProduct(admin, productId, { weightGrams: 200, heightMm: 50, widthMm: 100, lengthMm: 150 });
  if (stock) await recordMovement(admin, { productId, type: "in_", quantity: stock });
  await setProductStatus(admin, productId, "active");
}
const slugOf = async (id: string) => (await db.product.findUniqueOrThrow({ where: { id } })).slug;
const pageMax = async (id: string, offerId: string) => (await productPageView(await slugOf(id)))!.offers.find((o) => o.id === offerId)!.maxQuantity;
/** O limite entra no carrinho; limite + 1 é recusado pelo servidor — nos dois caminhos (adicionar e alterar). */
async function serverAccepts(offerId: string, max: number) {
  const ok = T(); await Cart.addItem(ok, null, offerId, max);
  expect((await Cart.getCart(ok)).lines[0]).toMatchObject({ quantity: max, purchasable: true });
  await expect(Cart.addItem(T(), null, offerId, max + 1)).rejects.toThrow(/não está disponível|Só temos/);
  await expect(Cart.setQuantity(ok, offerId, max + 1)).rejects.toThrow(/não está disponível|Só temos/);
}

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  // estes testes cobrem o TETO do seletor (a conta do servidor), não o "só em estoque": o teto de exibição vai alto para o número aparecer
  await db.setting.upsert({ where: { key: "store.stock_display_threshold" }, update: { value: 1_000_000 }, create: { key: "store.stock_display_threshold", value: 1_000_000, type: "number", group: "store", label: "teste" } });

  pix = (await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } })).id;
  pcb = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id;
  kit = (await db.product.findUniqueOrThrow({ where: { sku: "KIT-MANUT-P39" } })).id;
  off100 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 100 } } })).id;
  off1000 = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix, packQty: 1000 } } })).id;
  pcbOffer = (await db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pcb, packQty: 1 } } })).id;
  kitOffer = (await db.productOffer.findFirstOrThrow({ where: { productId: kit } })).id;
  await publish(pix, off100, 4975, 700);
  await setChannelPrice(admin, { channelCode: "site", offerId: off1000, regularPriceCents: 34935 });
  await publish(pcb, pcbOffer, 35000, 5);
}, 120_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

// Os `it` abaixo se encadeiam (a reserva e o kit de um valem para o seguinte): rode o arquivo inteiro, não um `it` isolado.
describe("teto do seletor = o que o servidor aceita", () => {
  it("oferta unitária: 5 em estoque → teto 5 na página e no carrinho; 5 entra, 6 é recusado", async () => {
    expect(await pageMax(pcb, pcbOffer)).toBe(5);
    await serverAccepts(pcbOffer, 5);
    const t = T(); await Cart.addItem(t, null, pcbOffer, 2);
    expect((await Cart.getCart(t)).lines[0].maxQuantity).toBe(5);
  });
  it("pack: 700 unidades → 7 pacotes de 100 e nenhum de 1.000; o limite entra, o seguinte é recusado", async () => {
    expect(await pageMax(pix, off100)).toBe(7);
    expect(await pageMax(pix, off1000)).toBe(0);
    await serverAccepts(off100, 7);
  });
  it("o que está RESERVADO por outro pedido sai do teto (mesma fonte do servidor)", async () => {
    await reserve({ productId: pcb, quantity: 2 });
    expect((await getStock(pcb)).available).toBe(3);
    expect(await pageMax(pcb, pcbOffer)).toBe(3);
    await serverAccepts(pcbOffer, 3);
  });
  it("kit montado pelas peças: o teto é o do menor componente", async () => {
    await setBundleItems(admin, kit, [{ componentProductId: pcb, quantity: 1 }, { componentProductId: pix, quantity: 100 }]);
    await publish(kit, kitOffer, 62783);
    const avail = (await getStock(kit)).available;                      // min(PCB disponível, ⌊PIX ÷ 100⌋) = min(3, 7)
    expect(avail).toBe(3);
    expect(await pageMax(kit, kitOffer)).toBe(avail);
    await serverAccepts(kitOffer, avail);
  });
  it("aceita encomenda: sem teto (null) na página e no carrinho", async () => {
    await db.product.update({ where: { id: pcb }, data: { allowBackorder: true } });
    try {
      expect(await pageMax(pcb, pcbOffer)).toBeNull();
      const t = T(); await Cart.addItem(t, null, pcbOffer, 9);
      expect((await Cart.getCart(t)).lines[0].maxQuantity).toBeNull();
    } finally { await db.product.update({ where: { id: pcb }, data: { allowBackorder: false } }); }
  });
});

describe("o número só sai onde há compra (M-2 da revisão do #173)", () => {
  it("oferta só sob consulta: maxQuantity null na página; produto fora da loja: null na linha do carrinho", async () => {
    await db.product.update({ where: { id: pcb }, data: { saleMode: "quote" } });
    try { expect(await pageMax(pcb, pcbOffer)).toBeNull(); } finally { await db.product.update({ where: { id: pcb }, data: { saleMode: "direct" } }); }
    expect(await pageMax(pcb, pcbOffer)).not.toBeNull();                      // controle: vendável volta a ter número
    const t = T(); await Cart.addItem(t, null, pcbOffer, 1);
    expect((await Cart.getCart(t)).lines[0].maxQuantity).not.toBeNull();
    await db.product.update({ where: { id: pcb }, data: { status: "draft" } });
    try { expect((await Cart.getCart(t)).lines[0]).toMatchObject({ maxQuantity: null, purchasable: false }); }
    finally { await db.product.update({ where: { id: pcb }, data: { status: "active" } }); }
  });
});

describe("estoque cai com o item já no carrinho", () => {
  it("a linha traz o teto novo e a sugestão; ajustar para o teto funciona e some o aviso", async () => {
    const t = T(); await Cart.addItem(t, null, pcbOffer, 3);                       // 3 disponíveis agora (2 reservados)
    await recordMovement(admin, { productId: pcb, type: "out", quantity: 1, note: "baixa do teste" });   // disponível: 2
    const l = (await Cart.getCart(t)).lines[0];
    expect(l).toMatchObject({ quantity: 3, maxQuantity: 2, purchasable: false });
    expect(l.problems.find((p) => p.code === "insufficient_stock")).toMatchObject({ suggestedQuantity: 2 });
    await Cart.setQuantity(t, pcbOffer, l.maxQuantity!);
    expect((await Cart.getCart(t)).lines[0]).toMatchObject({ quantity: 2, maxQuantity: 2, purchasable: true, problems: [] });
  });
});
