/**
 * R-227, B1 — a trava: NENHUMA escrita em produto excluído (docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md §3.2; um caso por número).
 * Cada caso reproduz a corrida real: segura a linha do produto como a exclusão (B2) vai segurar, dispara a escrita (que ainda enxerga o
 * produto vivo), marca `deleted_at` e solta. Conferir antes da transação não passa; só a trava dentro dela.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, customer, orderFor, setupStore, ctx } from "./helpers/stage25";
import * as P from "@/modules/products/products.service";
import { setProductCost } from "@/modules/costs/costs.service";
import { setChannelPrice, setPriceTiers } from "@/modules/pricing/pricing.service";
import { recordInventoryCount, recordMovement, reverseMovement } from "@/modules/inventory/inventory.service";
import { createPromotion, savePromotion, updatePromotion } from "@/modules/promotions/promotions.service";
import { addSearchAlias } from "@/modules/search/search-aliases.service";
import * as Q from "@/modules/quotes/quotes.service";
import { askProductQuestion, moveQuestionToPrivate, setProductQuestionsEnabled } from "@/modules/product-feedback/questions.service";
import { createReview, setProductReviewsEnabled } from "@/modules/product-feedback/reviews.service";
import { createSupportCase } from "@/modules/support/support.service";
import * as Cart from "@/modules/cart/cart.service";
import { placeOrder } from "@/modules/checkout/checkout.service";
import { createSharedCart } from "@/modules/shared-cart/shared-cart.service";
import * as Imp from "@/modules/imports/imports.service";
import * as C from "@/modules/imports/catalog-import.service";
import { upsertMirrorListing } from "@/modules/marketplace/ml-mirror.service";
import * as Mk from "@/modules/marketplace/marketplace.service";
import { setPrivateFileStorageForTests } from "@/modules/storage/storage.service";
import type { PrivateFileStorage } from "@/modules/storage/ports/private-file-storage";
import { validateProductVideo } from "@/modules/product-videos/product-video-validate";
import { addVideo, moveVideo, removeVideo, updateVideoAlt } from "@/modules/product-videos/product-videos.service";
import { SUPPORT_CATEGORY_CODES, SUPPORT_INTENT_CODES } from "@config/support";
import { jpeg, phoneVideo } from "../../src/modules/portfolio/__tests__/mp4-fixture";

vi.setConfig({ testTimeout: 60_000 });
const EXCLUIDO = /excluíd/i;
/** O cliente vê a mensagem de sempre ("não está mais disponível" / "Produto não encontrado"), sem falar em exclusão. */
const INDISPONIVEL = /não (está )?(mais )?dispon|não encontrad/i;
type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
const lockRow = (tx: Tx, id: string) => tx.$queryRaw`SELECT id FROM products WHERE id = ${id}::uuid FOR UPDATE`;

/** Exclusão acontecendo enquanto a escrita está a caminho: a escrita começa antes do commit e só pode terminar depois dele. */
async function excluindo<T>(productId: string, write: () => Promise<T>): Promise<{ ok: true; v: T } | { ok: false; e: Error }> {
  let pending!: Promise<{ ok: true; v: T } | { ok: false; e: Error }>;
  await db.$transaction(async (tx) => {
    await lockRow(tx, productId);
    pending = write().then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e: e as Error }));
    await new Promise((r) => setTimeout(r, 400));
    await tx.product.update({ where: { id: productId }, data: { deletedAt: new Date(), isFeatured: false } });
  }, { timeout: 30_000, maxWait: 10_000 });
  return pending;
}

/** Tudo o que está ligado ao produto (sem `deletedAt`/`updatedAt`, que a própria exclusão muda). */
async function retrato(productId: string) {
  const where = { where: { productId } };
  const produto = { ...(await db.product.findUniqueOrThrow({ where: { id: productId } })), deletedAt: null, updatedAt: null, isFeatured: null };
  return JSON.parse(JSON.stringify({ produto,
    offers: await db.productOffer.findMany({ ...where, orderBy: { id: "asc" } }),
    images: await db.productImage.findMany({ ...where, orderBy: { id: "asc" } }),
    videos: await db.productVideo.findMany({ ...where, orderBy: { id: "asc" } }),
    aliases: await db.productAlias.findMany({ ...where, orderBy: { alias: "asc" } }),
    prices: await db.channelPrice.findMany({ ...where, include: { tiers: true }, orderBy: { id: "asc" } }),
    costs: await db.productCost.findMany({ ...where, orderBy: { id: "asc" } }),
    movements: await db.inventoryMovement.findMany({ ...where, orderBy: { id: "asc" } }),
    bundle: await db.bundleItem.findMany({ where: { OR: [{ bundleProductId: productId }, { componentProductId: productId }] } }),
    promotions: await db.promotionItem.findMany(where), searchAliases: await db.searchAlias.findMany(where),
    quoteItems: await db.quoteItem.findMany({ ...where, orderBy: { id: "asc" } }),
    questions: await db.productQuestion.findMany(where), reviews: await db.productReview.findMany(where),
    cases: await db.supportCase.findMany(where), cart: await db.cartItem.findMany({ ...where, orderBy: [{ cartId: "asc" }, { offerId: "asc" }] }),
    sales: await db.channelOrderItem.findMany(where),
  }, (_k, v) => (typeof v === "bigint" ? String(v) : v)));
}

/** A escrita é recusada e nada muda. */
async function recusa(productId: string, write: () => Promise<unknown>, message: RegExp = EXCLUIDO) {
  const antes = await retrato(productId);
  const r = await excluindo(productId, write);
  expect(r.ok ? "a escrita passou" : r.e.message).toMatch(message);
  expect(await retrato(productId)).toEqual(antes);
}

let n = 0;
/** Produto completo e publicado, um por caso (excluído não volta). */
async function produto() {
  const sku = `TRV-${String(++n).padStart(3, "0")}`;
  const p = await db.product.create({ data: { sku, name: `Peça de teste ${n}`, slug: sku.toLowerCase(), status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 } });
  const o1 = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
  const o2 = await db.productOffer.create({ data: { productId: p.id, label: "Pacote 10", packQty: 10, sortOrder: 1 } });
  const i1 = await db.productImage.create({ data: { productId: p.id, url: `/uploads/${sku}-1.jpg`, isPrimary: true, sortOrder: 0 } });
  const i2 = await db.productImage.create({ data: { productId: p.id, url: `/uploads/${sku}-2.jpg`, sortOrder: 1 } });
  const cp = await setChannelPrice(admin, { channelCode: "site", offerId: o1.id, regularPriceCents: 1000 });
  const mov = await recordMovement(admin, { productId: p.id, type: "in_", quantity: 500 });
  return { id: p.id, sku, slug: p.slug, name: p.name, o1: o1.id, o2: o2.id, i1: i1.id, i2: i2.id, price: cp.id, movement: mov.id };
}
/** Só para os casos que precisam de um endereço de retorno para a oferta: itens ligados ao produto por fora dos serviços. */
const alias = (code: string, productId: string, offerId: string) => db.productAlias.create({ data: { alias: code, productId, offerId, source: "manual", status: "resolved" } });

const files = new Map<string, Buffer>();
const storage: PrivateFileStorage = { put: async (k, b) => { files.set(k, b); }, get: async (k) => files.get(k) ?? null, delete: async (k) => { files.delete(k); } } as PrivateFileStorage;
const video = () => validateProductVideo({ bytes: phoneVideo(), name: "v.mp4", poster: jpeg(640, 360) });

beforeAll(async () => {
  await truncateAll();
  await setupStore();
  setPrivateFileStorageForTests(storage);
  await setProductQuestionsEnabled(admin, true);
  await setProductReviewsEnabled(admin, true);
});
afterAll(async () => { setPrivateFileStorageForTests(null); await db.marketplaceOrder.deleteMany({}); await truncateAll(); await db.$disconnect(); });

describe("R-227 B1: cadastro", () => {
  it("1 editar dados", async () => { const p = await produto(); await recusa(p.id, () => P.updateProduct(admin, p.id, { name: "Outro nome" })); });
  it("2 publicar e tirar do ar", async () => {
    const a = await produto(); await db.product.update({ where: { id: a.id }, data: { status: "draft" } });
    await recusa(a.id, () => P.setProductStatus(admin, a.id, "active"));
    const b = await produto(); await recusa(b.id, () => P.setProductStatus(admin, b.id, "inactive"));
    await expect(P.setProductStatus(admin, b.id, "archived")).rejects.toThrow(EXCLUIDO);       // depois de excluído também
  });
  it("3 voltar para a lista não age", async () => {
    const p = await produto(); await db.product.update({ where: { id: p.id }, data: { status: "archived" } });
    const antes = await retrato(p.id);
    const r = await excluindo(p.id, () => P.restoreArchivedProduct(admin, p.id));
    expect(r).toEqual({ ok: true, v: false });
    expect(await retrato(p.id)).toEqual(antes);
  });
  it("4 criar opção", async () => { const p = await produto(); await recusa(p.id, () => P.addOffer(admin, p.id, { label: "Pacote 50", packQty: 50 })); });
  it("5 editar opção", async () => { const p = await produto(); await recusa(p.id, () => P.updateOffer(admin, p.o2, { label: "Outro rótulo" })); });
  it("6 ordem das opções", async () => { const p = await produto(); await recusa(p.id, () => P.moveOffer(admin, p.id, p.o2, "up", p.o1)); });
  it("7 peso e medidas do pacote", async () => { const p = await produto(); await recusa(p.id, () => P.setOfferPackage(admin, p.id, p.o2, { weightGrams: "30", heightCm: "1", widthCm: "2", lengthCm: "3" })); });
  it("8 ligar código", async () => { const p = await produto(); await recusa(p.id, () => P.addAlias(admin, p.id, { alias: `A-${p.sku}` })); });
  it("9 desligar código", async () => { const p = await produto(); await alias(`B-${p.sku}`, p.id, p.o1); await recusa(p.id, () => P.removeAlias(admin, `B-${p.sku}`)); });
  it("10 composição do kit (kit excluído e peça excluída)", async () => {
    const peca = await produto(); const kit = await produto();
    await db.product.update({ where: { id: kit.id }, data: { kind: "bundle" } });
    await recusa(kit.id, () => P.setBundleItems(admin, kit.id, [{ componentProductId: peca.id, quantity: 2 }]));
    const peca2 = await produto(); const kit2 = await produto();
    await db.product.update({ where: { id: kit2.id }, data: { kind: "bundle" } });
    await recusa(peca2.id, () => P.setBundleItems(admin, kit2.id, [{ componentProductId: peca2.id, quantity: 2 }]));
    expect(await db.bundleItem.count({ where: { bundleProductId: kit2.id } })).toBe(0);
  });
  it("11 enviar foto", async () => { const p = await produto(); await recusa(p.id, () => P.addImage(admin, p.id, { url: "/uploads/nova.jpg" })); });
  it("12 remover foto", async () => { const p = await produto(); await recusa(p.id, () => P.removeImage(admin, p.i1)); });
  it("13 foto principal", async () => { const p = await produto(); await recusa(p.id, () => P.setPrimaryImage(admin, p.i2)); });
  it("14 ordem das fotos", async () => { const p = await produto(); await recusa(p.id, () => P.moveImage(admin, p.i2, "up")); });
  it("15 vídeo: enviar, remover, legenda, ordem (já travava)", async () => {
    const msg = /não encontrad/i;
    const a = await produto(); await recusa(a.id, () => addVideo(admin, a.id, { file: video() }), msg);
    const b = await produto(); const v1 = (await addVideo(admin, b.id, { file: video() })).id; await recusa(b.id, () => removeVideo(admin, v1), msg);
    const c = await produto(); const v2 = (await addVideo(admin, c.id, { file: video() })).id; await recusa(c.id, () => updateVideoAlt(admin, v2, { alt: "Legenda" }), msg);
    const d = await produto(); await addVideo(admin, d.id, { file: video() }); const v3 = (await addVideo(admin, d.id, { file: video() })).id;
    await recusa(d.id, () => moveVideo(admin, v3, "up"), msg);
  });
  it("16 criar com o código de um excluído diz de quem é o código", async () => {
    const p = await produto(); await db.product.update({ where: { id: p.id }, data: { deletedAt: new Date() } });
    await expect(P.createProduct(admin, { sku: p.sku, name: "Novo com o mesmo código" })).rejects.toThrow(EXCLUIDO);
  });
});

describe("R-227 B1: custo, preço e estoque", () => {
  it("17 custo", async () => { const p = await produto(); await recusa(p.id, () => setProductCost(admin, { productId: p.id, unitCostCents: 10 })); });
  it("18 preço", async () => { const p = await produto(); await recusa(p.id, () => setChannelPrice(admin, { channelCode: "site", offerId: p.o1, regularPriceCents: 2000 })); });
  it("19 faixas de preço", async () => { const p = await produto(); await recusa(p.id, () => setPriceTiers(admin, p.price, [{ minQty: 10, unitPriceCents: 900 }])); });
  it("20 entrada e saída de estoque", async () => { const p = await produto(); await recusa(p.id, () => recordMovement(admin, { productId: p.id, type: "in_", quantity: 1 })); });
  it("21 contagem", async () => { const p = await produto(); await recusa(p.id, () => recordInventoryCount(admin, { productId: p.id, counted: 7 })); });
  it("22 estorno de movimento", async () => { const p = await produto(); await recusa(p.id, () => reverseMovement(admin, p.movement, "engano")); });
});

describe("R-227 B1: promoção, busca, orçamento, perguntas e carrinho", () => {
  const promo = (productIds: string[]) => ({ name: "Promo de teste", type: "percent" as const, value: 10, startsAt: new Date(Date.now() + 86_400_000), scope: "products" as const, productIds, isActive: false });
  it("23 promoção: criar, editar e salvar rascunho", async () => {
    const a = await produto(); await recusa(a.id, () => createPromotion(admin, promo([a.id])));
    const b = await produto(); const outro = await produto(); const pb = await createPromotion(admin, promo([outro.id]));
    await recusa(b.id, () => updatePromotion(admin, pb.id, { productIds: [outro.id, b.id] }));
    const c = await produto(); await recusa(c.id, () => savePromotion(admin, { draft: { name: "Rascunho de teste", type: "percent", value: 10, startsAt: new Date(Date.now() + 86_400_000), scope: "products", productIds: [c.id] }, mode: "draft" }));
  });
  it("24 sinônimo de busca", async () => { const p = await produto(); await recusa(p.id, () => addSearchAlias(admin, { term: `apelido ${p.sku}`, kind: "synonym", target: { type: "product", productId: p.id } })); });
  const orcamento = async () => {
    const base = await produto();
    const r = await Q.requestQuote({ name: "Cliente Orc", email: `orc${n}@exemplo.com`, phone: "11999994444", address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, items: [{ offerId: base.o1, quantity: 2 }] });
    await Q.changeQuoteStatus(atendimento, r.quoteId, "in_progress");
    return { ...base, quoteId: r.quoteId, itemId: (await db.quoteItem.findFirstOrThrow({ where: { quoteId: r.quoteId } })).id };
  };
  it("25 item novo em orçamento", async () => { const q = await orcamento(); const p = await produto(); await recusa(p.id, () => Q.addQuoteItem(atendimento, q.quoteId, { offerId: p.o1, quantity: 1, unitPriceCents: 500 })); });
  it("26 mudar item de orçamento", async () => { const q = await orcamento(); await recusa(q.id, () => Q.updateQuoteItem(atendimento, q.itemId, { quantity: 9, unitPriceCents: 500 })); });
  it("27 orçamento pedido pelo cliente", async () => {
    const p = await produto();
    await recusa(p.id, () => Q.requestQuote({ name: "Cliente Orc", email: "novo@exemplo.com", phone: "11999994444", address: { zip: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, items: [{ offerId: p.o1, quantity: 1 }] }), INDISPONIVEL);
  });
  it("28 pergunta pública", async () => { const p = await produto(); const c = await customer(`perg${n}@x.com`); await recusa(p.id, () => askProductQuestion(c, { productSlug: p.slug, body: "Serve no meu painel de teste?", createKey: randomUUID() }), INDISPONIVEL); });
  it("28b responder a pergunta em particular (abre atendimento novo ligado ao produto)", async () => {
    const p = await produto(); const c = await customer(`priv${n}@x.com`);
    const { number } = await askProductQuestion(c, { productSlug: p.slug, body: "Pergunta de teste para o particular.", createKey: randomUUID() });
    const q = await db.productQuestion.findFirstOrThrow({ where: { number: BigInt(number) } });
    await recusa(p.id, () => moveQuestionToPrivate(admin, { id: q.id, version: q.version }));
  });
  it("29 avaliação", async () => {
    const c = await customer("aval@x.com"); await orderFor(c, "aval@x.com", "delivered");
    const pix = await db.product.findUniqueOrThrow({ where: { id: ctx.productId } });
    await recusa(pix.id, () => createReview(c, { productSlug: pix.slug, rating: 5, createKey: randomUUID() }), INDISPONIVEL);
  });
  it("30 dúvida sobre o produto (atendimento)", async () => {
    const p = await produto(); const c = await customer(`duv${n}@x.com`);
    await recusa(p.id, () => createSupportCase(c, { intent: SUPPORT_INTENT_CODES[0], category: SUPPORT_CATEGORY_CODES[0], message: "Dúvida de teste sobre a peça.", createKey: randomUUID(), productSlug: p.slug }), INDISPONIVEL);
  });
  it("31 carrinho: item novo não entra", async () => {
    const a = await produto(); await recusa(a.id, () => Cart.addItem(Cart.newCartToken(), null, a.o1, 1), INDISPONIVEL);
  });
  it("32 juntar o carrinho de visitante não copia o item excluído", async () => {
    const fica = await produto(); const sai = await produto(); const c = await customer(`cart${n}@x.com`);
    const conta = Cart.newCartToken(); await Cart.addItem(conta, c, fica.o1, 1);
    const visitante = Cart.newCartToken(); await Cart.addItem(visitante, null, sai.o1, 1);
    const r = await excluindo(sai.id, () => Cart.mergeGuestCart(visitante, c));
    expect(r.ok).toBe(true);
    expect((await db.cartItem.findMany({ where: { cart: { customerId: c } } })).map((i) => i.productId)).toEqual([fica.id]);
  });
  it("39 carrinho enviado por link (R-232): não nasce link com produto que está sendo excluído", async () => {
    const p = await produto();
    await recusa(p.id, () => createSharedCart(admin, { name: "Interno", validityDays: 7, items: [{ offerId: p.o1, quantity: 1 }] }));
    expect(await db.sharedCartItem.count({ where: { productId: p.id } })).toBe(0);
  });
});

const pedido = { name: "Cliente Teste", email: "compra@exemplo.com", phone: "11999990000",
  address: { zip: "04567-000", street: "Rua Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" }, shippingOptionId: "internal_table:table" };

describe("R-227 B1: o carrinho não segura o produto e a compra confere de novo", () => {
  /** Para a conferência do carrinho no meio (a leitura do preço espera) e pergunta se a linha do produto está livre para a compra. */
  async function linhaDuranteAConferencia(productId: string, write: () => Promise<unknown>) {
    let pending!: Promise<unknown>; let terminou = false; let linha = "";
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE channel_prices IN ACCESS EXCLUSIVE MODE`;
      pending = write().finally(() => { terminou = true; });
      await new Promise((r) => setTimeout(r, 400));
      expect(terminou).toBe(false);
      linha = await db.$transaction((outra) => outra.$queryRaw`SELECT id FROM products WHERE id = ${productId}::uuid FOR UPDATE NOWAIT`).then(() => "livre", () => "presa");
    }, { timeout: 30_000, maxWait: 10_000 });
    await pending;
    return linha;
  }
  it("37 enquanto o carrinho confere, a linha do produto fica livre", async () => {
    const p = await produto(); const t = Cart.newCartToken();
    expect(await linhaDuranteAConferencia(p.id, () => Cart.addItem(t, null, p.o1, 1))).toBe("livre");          // item novo
    expect(await linhaDuranteAConferencia(p.id, () => Cart.setItemForBuyNow(t, null, p.o1, 4))).toBe("livre"); // item que já está
    expect((await db.cartItem.findFirstOrThrow({ where: { productId: p.id } })).quantity).toBe(4);
  });
  it("38 compra que esperava a linha do produto recusa o excluído", async () => {
    const p = await produto(); const t = Cart.newCartToken(); await Cart.addItem(t, null, p.o1, 1);
    const c = await customer(`compra${n}@x.com`);
    const r = await excluindo(p.id, () => placeOrder(t, c, pedido));
    expect(r.ok ? "a compra passou" : r.e.message).toMatch(/: produto não está mais disponível\./);
    expect(await db.orderItem.count({ where: { productId: p.id } })).toBe(0);
    expect(await db.stockReservation.count({ where: { productId: p.id } })).toBe(0);
  });
  it("39 conversão de orçamento aceito que esperava a linha recusa o excluído", async () => {
    const p = await produto(); const email = `conv${n}@exemplo.com`;
    await db.product.update({ where: { id: p.id }, data: { allowBackorder: true } });   // sob encomenda: ninguém consulta o estoque no caminho
    const r0 = await Q.requestQuote({ name: "Cliente Orc", email, phone: "11999994444", items: [{ offerId: p.o1, quantity: 2 }] });
    await Q.changeQuoteStatus(admin, r0.quoteId, "in_progress");
    await Q.updateQuoteTerms(admin, r0.quoteId, { discountCents: 0, shippingCents: 2000, validUntil: new Date(Date.now() + 5 * 86_400_000) });
    await Q.changeQuoteStatus(admin, r0.quoteId, "sent");
    await Q.respondToQuote({ quoteId: r0.quoteId, accept: true, seenValues: (await Q.quoteValuesFingerprintOf(r0.quoteId))! }, { customerEmail: email }, { ip: `r227-${n}` });
    const r = await excluindo(p.id, () => Q.convertQuoteToOrder(admin, r0.quoteId, { name: "Cliente Orc", email, phone: "11999994444", address: pedido.address }));
    expect(r.ok ? "a conversão passou" : r.e.message).toMatch(/: produto não está mais disponível\./);
    expect(await db.orderItem.count({ where: { productId: p.id } })).toBe(0);
  });
  it("40 item de produto excluído que sobrar no carrinho: indisponível, não muda e não vira pedido", async () => {
    const p = await produto(); const t = Cart.newCartToken(); await Cart.addItem(t, null, p.o1, 1);
    await db.product.update({ where: { id: p.id }, data: { deletedAt: new Date() } });
    expect((await Cart.getCart(t)).lines[0]!.problems.map((x) => x.code)).toContain("product_inactive");
    await expect(Cart.setQuantity(t, p.o1, 3)).rejects.toThrow(INDISPONIVEL);
    await expect(Cart.addItem(t, null, p.o1, 1)).rejects.toThrow(INDISPONIVEL);
    await expect(Cart.setItemForBuyNow(t, null, p.o1, 2)).rejects.toThrow(INDISPONIVEL);
    await expect(placeOrder(t, await customer(`sobra${n}@x.com`), pedido)).rejects.toThrow(INDISPONIVEL);
    expect((await db.cartItem.findFirstOrThrow({ where: { productId: p.id } })).quantity).toBe(1);
  });
  // revisão do #267 (B-2): a condição "não excluído" vai na própria gravação da quantidade — sem ela, a exclusão no meio da conferência passaria
  it.each([
    ["41 mudar a quantidade", (t: string, o: string) => Cart.setQuantity(t, o, 7)],
    ["42 somar ao item que já está", (t: string, o: string) => Cart.addItem(t, null, o, 1)],
    ["43 comprar agora com o item no carrinho", (t: string, o: string) => Cart.setItemForBuyNow(t, null, o, 7)],
  ] as const)("%s: excluído no meio da conferência não muda a quantidade", async (_nome, escreve) => {
    const p = await produto(); const t = Cart.newCartToken(); await Cart.addItem(t, null, p.o1, 2);
    let escrita!: Promise<string>;
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE channel_prices IN ACCESS EXCLUSIVE MODE`;   // a conferência para na leitura do preço
      escrita = escreve(t, p.o1).then(() => "gravou", (e) => String((e as Error).message));
      await new Promise((r) => setTimeout(r, 500));
      await db.product.update({ where: { id: p.id }, data: { deletedAt: new Date() } });
    }, { timeout: 20_000, maxWait: 10_000 });
    expect(await escrita).toMatch(INDISPONIVEL);
    expect((await db.cartItem.findFirstOrThrow({ where: { productId: p.id } })).quantity).toBe(2);
  });
});

describe("R-227 B1: Mercado Livre e planilha", () => {
  const venda = (line: string, sku: string): Imp.SalesRow => ({ date: "2026-10-10", sku, title: `Venda de teste ${sku}`, qty: 1, unitPrice: 30, fee: 4, shipping: 2, line });
  const previa = async (rows: Imp.SalesRow[]) => (await Imp.previewMercadoLivreSales(admin, "vendas.csv", rows)).importId;
  const limpar = async () => { await db.channelOrderItem.deleteMany({}); await db.channelOrder.deleteMany({}); await db.importRow.deleteMany({}); await db.import.deleteMany({}); };

  it("33 ligar um código a um produto", async () => {
    await limpar(); const p = await produto(); const id = await previa([venda("3000000000000001", "COD-33")]);
    await recusa(p.id, () => Imp.linkSalesCode(admin, id, { code: "COD-33", productId: p.id, offerId: p.o1 }));
    expect(await db.productAlias.count({ where: { alias: "COD-33" } })).toBe(0);
  });
  it("34 aplicar: a venda do excluído fica sem ligação; o arquivo não se perde e as outras entram", async () => {
    await limpar(); const sai = await produto(); const fica = await produto();
    await alias("COD-SAI", sai.id, sai.o1); await alias("COD-FICA", fica.id, fica.o1);
    const id = await previa([venda("3000000000000002", "COD-SAI"), venda("3000000000000003", "COD-FICA")]);
    const r = await excluindo(sai.id, () => Imp.applyMercadoLivreSales(admin, id));
    expect(r.ok ? "" : r.e.message).toMatch(/A prévia mudou/);                                  // a proteção de sempre: confira de novo
    expect(await db.channelOrderItem.count()).toBe(0);
    const v = await Imp.getSalesPreview(admin, id);
    expect(v.counts).toMatchObject({ ready: 1, needsLink: 1 });
    expect(JSON.stringify(v.groups)).toMatch(/era de um produto excluído/);
    const applied = await Imp.applyMercadoLivreSales(admin, id, { seen: v.fingerprint });
    expect(applied.created.items).toBe(1);
    expect((await db.channelOrderItem.findMany()).map((i) => i.productId)).toEqual([fica.id]);
  });
  it("34b código igual ao de um excluído, sem ligação guardada, também avisa", async () => {
    await limpar(); const p = await produto(); await db.product.update({ where: { id: p.id }, data: { deletedAt: new Date() } });
    const v = await Imp.getSalesPreview(admin, await previa([venda("3000000000000004", p.sku)]));
    expect(JSON.stringify(v.groups)).toMatch(/era de um produto excluído/);
    expect(v.counts).toMatchObject({ ready: 0, needsLink: 1 });
  });
  const HEAD = "sku;nome;categoria;marca;qtd_por_pacote;preco_site;custo_por_peca;estoque_contado;peso_g;altura_cm;largura_cm;comprimento_cm;gtin;resumo;garantia;prazo_dias;estoque_minimo;forma_de_venda";
  const planilha = (rows: Record<string, string>[]) => new TextEncoder().encode([HEAD, ...rows.map((r) => HEAD.split(";").map((k) => r[k] ?? "").join(";"))].join("\r\n"));
  it("35 desfazer a planilha pula o excluído, avisa e desfaz o resto", async () => {
    const sai = await produto(); const fica = await produto();
    const prev = await C.previewCatalogImport(admin, "t.csv", planilha([sai, fica].map((p) => ({ sku: p.sku, qtd_por_pacote: "1", preco_site: "15,00" }))));
    await C.applyCatalogImport(admin, prev.importId, { confirmBig: true });
    const antes = await retrato(sai.id);
    const r = await excluindo(sai.id, () => C.rollbackCatalogImport(admin, prev.importId));
    expect(r.ok ? r.v.skipped.join(" | ") : r.e.message).toMatch(EXCLUIDO);
    expect(await retrato(sai.id)).toEqual(antes);
    expect((await db.channelPrice.findFirstOrThrow({ where: { offerId: fica.o1 } })).regularPriceCents).toBe(1000);
  });
  const canalMl = async () => (await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } })).id;
  const anuncio = (externalId: string, sellerSku: string | null, variations: unknown[] = []) => ({ externalId, title: "Anúncio de teste", sellerSku, sellerCustomField: null,
    userProductId: null, variations, priceCents: 100, promoPriceCents: null, availableQuantity: 1, status: "active", logisticType: null, listingType: null, familyId: null, permalink: null, subStatus: [] }) as never;
  it("35b prévia de planilha feita antes da exclusão não se aplica", async () => {
    const p = await produto();
    const prev = await C.previewCatalogImport(admin, "t.csv", planilha([{ sku: p.sku, qtd_por_pacote: "1", preco_site: "17,00" }]));
    await recusa(p.id, () => C.applyCatalogImport(admin, prev.importId, { confirmBig: true }), /produto/i);
  });
  it("36 anúncio novo (simples e com variações) não é ligado a produto excluído", async () => {
    const p = await produto(); await alias("COD-ANUNCIO", p.id, p.o1);
    const r = await excluindo(p.id, async () => upsertMirrorListing(await canalMl(), anuncio("MLB-TRAVA-1", "COD-ANUNCIO")));
    expect(r.ok).toBe(true);
    expect((await db.marketplaceListing.findFirstOrThrow({ where: { externalId: "MLB-TRAVA-1" } })).productId).toBeNull();
    const v = await produto(); await alias("COD-VARIACAO", v.id, v.o1);
    const variacao = (id: string, sku: string | null) => ({ externalVariationId: id, userProductId: null, sellerSku: sku, sellerCustomField: null, attributesLabel: id, priceCents: 100, availableQuantity: 1 });
    const canal = await canalMl();
    const r2 = await excluindo(v.id, () => upsertMirrorListing(canal, anuncio("MLB-TRAVA-2", null, [variacao("1", "COD-VARIACAO"), variacao("2", null)])));
    expect(r2.ok ? r2.v.unlinked : r2.e.message).toBe(2);
    expect((await db.marketplaceListingVariant.findMany({ where: { listing: { externalId: "MLB-TRAVA-2" } } })).map((x) => x.productId)).toEqual([null, null]);
  });
  it("36b leitura antiga de anúncios: mesma regra", async () => {
    const p = await produto(); await alias("COD-ANTIGO", p.id, p.o1);
    Mk.setChannelReaderForTests({ id: "mercado_livre", isConfigured: () => true, listListings: async (offset: number) => ({ items: offset ? [] : [{ externalId: "MLB-TRAVA-3", title: "Anúncio antigo", sku: "COD-ANTIGO", priceCents: 100, promoPriceCents: null, availableQuantity: 1, status: "active", permalink: null }], nextOffset: null }) } as never);
    Mk.setMlLegacyReadForTests(true);
    try {
      const r = await excluindo(p.id, () => Mk.syncListings(admin, { maxPages: 1 }));
      expect(r.ok ? "" : r.e.message).toBe("");
      expect((await db.marketplaceListing.findFirstOrThrow({ where: { externalId: "MLB-TRAVA-3" } })).productId).toBeNull();
    } finally { Mk.setChannelReaderForTests(null); Mk.setMlLegacyReadForTests(null); }
  });
});
