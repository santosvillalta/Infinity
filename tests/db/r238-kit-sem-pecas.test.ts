/**
 * R-238 parte 2 (docs/03-funcionalidades/R-242_COMPLEMENTOS_DA_COMPRA.md) — kit à venda sem as peças informadas: o cliente recebe o
 * texto aprovado pelo dono (28/12) e o painel diz QUAL kit conferir. A recusa é a mesma de antes: nada é vendido.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, ctx, setupStore } from "./helpers/stage25";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder, type CheckoutBlockedError } from "@/modules/checkout/checkout.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { getOverview } from "@/modules/insights/insights.service";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });
const address = { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" };
const dados = { name: "Cliente Teste", email: "kit.r238@exemplo.com", phone: "11999990000", shippingOptionId: "internal_table:table", address };
const frase = (nome: string) => `${nome}: indisponível no momento. Tire este kit do carrinho para continuar ou fale com a gente no WhatsApp.`;
let n = 0;

async function kit(status: "active" | "draft" = "active") {
  const i = ++n;
  const peca = await db.product.create({ data: { sku: `R238P-${i}`, name: `Peça ${i}`, slug: `r238p-${i}`, status: "active", needsReview: false } });
  const p = await db.product.create({ data: { sku: `R238K-${i}`, name: `Kit de teste ${i}`, slug: `r238k-${i}`, status, needsReview: false, kind: "bundle", bundleStockMode: "from_components", weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
  await db.bundleItem.create({ data: { bundleProductId: p.id, componentProductId: peca.id, quantity: 2 } });
  const oferta = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
  await db.productImage.create({ data: { productId: p.id, url: `/uploads/r238-${i}.jpg`, isPrimary: true, sortOrder: 0 } });
  await setChannelPrice(admin, { channelCode: "site", offerId: oferta.id, regularPriceCents: 3000 });
  await recordMovement(admin, { productId: peca.id, type: "in_", quantity: 100 });
  return { id: p.id, name: p.name, oferta: oferta.id, peca: peca.id };
}
const semPecas = (id: string) => db.bundleItem.deleteMany({ where: { bundleProductId: id } });
const recusa = (t: string) => placeOrder(t, null, dados).then(() => "criou", (e) => String((e as Error).message));
const linhasDoPainel = async () => (await getOverview(admin, {})).attention.filter((a) => a.key.startsWith("kit_sem_pecas:"));

beforeAll(async () => { await truncateAll(); await setupStore(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("R-238 — o que o cliente lê", () => {
  it("peças apagadas com o kit já no carrinho: o texto aprovado, uma vez, e nada gravado", async () => {
    const k = await kit(); const t = Cart.newCartToken(); await Cart.addItem(t, null, k.oferta, 1); await semPecas(k.id);
    expect(await recusa(t)).toBe(frase(k.name));
    expect(await db.orderItem.count({ where: { productId: k.id } })).toBe(0);
    expect(await db.stockReservation.count({ where: { productId: k.peca } })).toBe(0);
  });

  it("peças apagadas no meio da compra: o mesmo texto", async () => {
    const k = await kit(); const t = Cart.newCartToken(); await Cart.addItem(t, null, k.oferta, 1);
    let compra!: Promise<string>;
    await db.$transaction(async (tx) => {                                   // segura o carrinho: a compra para depois de olhar a tela
      await tx.$queryRaw`SELECT id FROM carts WHERE session_token = ${t} FOR UPDATE`;
      compra = recusa(t);
      await new Promise((r) => setTimeout(r, 900));
      await semPecas(k.id);
    }, { timeout: 20_000 });
    expect(await compra).toBe(frase(k.name));
  });

  it("outro problema no mesmo carrinho continua aparecendo", async () => {
    const k = await kit(); const t = Cart.newCartToken();
    await Cart.addItem(t, null, k.oferta, 1); await Cart.addItem(t, null, ctx.off100, 1); await semPecas(k.id);
    await db.productOffer.update({ where: { id: ctx.off100 }, data: { isActive: false } });
    try {
      const lista = await placeOrder(t, null, dados).then(() => [] as string[], (e) => (e as CheckoutBlockedError).issues);
      expect(lista).toContain(frase(k.name));
      expect(lista.some((x) => x.includes("Esta opção de embalagem não está mais disponível."))).toBe(true);
      expect(lista.filter((x) => x.includes(k.name))).toHaveLength(1);
    } finally { await db.productOffer.update({ where: { id: ctx.off100 }, data: { isActive: true } }); }
  });
});

describe("R-238 — o que o dono vê", () => {
  beforeAll(async () => { await db.bundleItem.deleteMany({}); await db.product.updateMany({ where: { kind: "bundle" }, data: { status: "draft" } }); });

  it("só o kit à venda sem peças, com o nome e o caminho do produto", async () => {
    const aVenda = await kit(); const rascunho = await kit("draft"); await kit();
    expect(await linhasDoPainel()).toEqual([]);
    await semPecas(aVenda.id); await semPecas(rascunho.id);
    expect(await linhasDoPainel()).toEqual([expect.objectContaining({ key: `kit_sem_pecas:${aVenda.id}`, count: 1, severity: "acao",
      href: `/admin/produtos/${aVenda.id}`, label: `Kit à venda sem as peças informadas: ${aVenda.name}` })]);
  });

  it("quem não vê produtos não recebe a linha", async () => {
    const ov = await getOverview({ ...admin, permissions: admin.permissions.filter((p) => p !== "products.read") }, {});
    expect(ov.attention.filter((a) => a.key.startsWith("kit_sem_pecas:"))).toEqual([]);
  });
});
