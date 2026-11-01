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
import { SHORTAGE_NO_NUMBER } from "@/modules/catalog/offer-availability";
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
  await setChannelPrice(admin, { channelCode: "site", offerId: pcbOffer, regularPriceCents: 500, isActive: true });   // R$ 5: 10.000 un. ficam abaixo do teto de valor por linha (R$ 400 mil, #184) e o motivo da recusa é o ESTOQUE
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
    // sem os UUIDs (aleatórios: poderiam conter "9999" por acaso) — o resto do que vai ao navegador não pode ter o número
    expect(JSON.stringify(await productPageView(slug)).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "")).not.toMatch(/\b9\.?999\b/);
    const t = T(); await Cart.addItem(t, null, pcbOffer, 2);
    const line = (await Cart.getCart(t)).lines[0];
    expect(line).toMatchObject({ maxQuantity: null, plentyInStock: true, purchasable: true });
    // só os campos de estoque da linha (o JSON inteiro tem UUIDs aleatórios)
    expect(JSON.stringify({ q: line.quantity, max: line.maxQuantity, muito: line.plentyInStock, problemas: line.problems })).not.toMatch(/\b9\.?999\b/);
  });
  it("o servidor continua a defesa final: acima do estoque REAL é recusado (adicionar e alterar), no limite entra", async () => {
    await expect(Cart.addItem(T(), null, pcbOffer, 10_000)).rejects.toThrow(/não está disponível|Só temos|Não temos essa quantidade/);
    const t = T(); await Cart.addItem(t, null, pcbOffer, 9_999);
    await expect(Cart.setQuantity(t, pcbOffer, 10_000)).rejects.toThrow(/não está disponível|Só temos|Não temos essa quantidade/);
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

describe("revisão do #196 — nenhum número derivado do estoque grande aparece, nem nas recusas do servidor", () => {
  let pixId = ""; let off100 = ""; let off500 = ""; let off1000 = "";
  beforeAll(async () => {
    await setStockDisplayThreshold(admin, 20);
    const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } }); pixId = pix.id;
    const offer = (packQty: number) => db.productOffer.findUniqueOrThrow({ where: { productId_packQty: { productId: pix.id, packQty } } }).then((o) => o.id);
    off100 = await offer(100); off500 = await offer(500); off1000 = await offer(1000);
    await db.product.update({ where: { id: pix.id }, data: { needsReview: false } });
    for (const [id, c] of [[off100, 4_975], [off500, 18_573], [off1000, 34_935]] as const) await setChannelPrice(admin, { channelCode: "site", offerId: id, regularPriceCents: c, isActive: true });
    await addImage(admin, pix.id, { url: `/uploads/${pix.id}.jpg`, alt: "foto" });
    await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
    await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 9_999 });         // o número alto "fictício" do dono
    await setProductStatus(admin, pix.id, "active");
  }, 60_000);
  const pixOffers = async () => (await productPageView((await db.product.findUniqueOrThrow({ where: { id: pixId } })).slug))!.offers;

  it("A-2: com 9.999 unidades cadastradas NENHUMA oferta mostra número — nem '9 pacotes' (1.000) nem '19 pacotes' (500) — e o JSON não traz nenhum derivado", async () => {
    const offers = await pixOffers();
    expect(offers.map((o) => [o.packQty, o.maxQuantity, o.plentyInStock])).toEqual([[100, null, true], [500, null, true], [1000, null, true]]);
    // só os campos de estoque (os UUIDs aleatórios das ofertas ficam de fora)
    expect(JSON.stringify(offers.map((o) => ({ pacote: o.packQty, max: o.maxQuantity, muito: o.plentyInStock })))).not.toMatch(/"max":(9|19|99)\b|\b9\.?999\b/);
  });
  it("B-1: a recusa ao adicionar/alterar acima do estoque NÃO diz o número (acima do teto); a mensagem é a genérica", async () => {
    const e1 = await Cart.addItem(T(), null, off100, 5_000).then(() => null, (x: Error) => x);     // 5.000 pacotes × R$ 49,75 < teto de valor; acima dos 99 pacotes do estoque
    expect(e1?.message).toBe(SHORTAGE_NO_NUMBER);
    const t = T(); await Cart.addItem(t, null, off100, 2);
    const e2 = await Cart.setQuantity(t, off100, 5_000).then(() => null, (x: Error) => x);
    expect(e2?.message).toBe(SHORTAGE_NO_NUMBER);
    for (const m of [e1?.message, e2?.message]) expect(m).not.toMatch(/\d{2,}/);
  });
  it("A-1: carrinho com quantidade ACIMA do estoque real (estoque ainda grande): o aviso e o 'Ajustar para N' não trazem o número", async () => {
    const t = T(); await Cart.addItem(t, null, off100, 50);                                      // 50 pacotes de 100 = 5.000 un. (cabem em 9.999)
    await recordMovement(admin, { productId: pixId, type: "out", quantity: 5_999, note: "o estoque real caiu para 4.000" });   // 40 pacotes; ainda "muito" (4.000 > 20)
    const line = (await Cart.getCart(t)).lines[0];
    const prob = line.problems.find((x) => x.code === "insufficient_stock")!;
    expect(prob.message).toBe(SHORTAGE_NO_NUMBER);
    expect(prob.suggestedQuantity).toBeUndefined();
    // só os campos de texto/quantidade: o JSON inteiro tem UUIDs aleatórios que podem conter "40" por acaso (N-1 da rerrevisão do #196)
    for (const texto of [prob.message, String(prob.suggestedQuantity), String(line.maxQuantity)]) expect(texto).not.toMatch(/\b(40|4\.?000)\b/);
    expect(line).toMatchObject({ maxQuantity: null, plentyInStock: true });
  });
  it("B-1/A-1 abaixo do teto: a recusa e o aviso do carrinho CONTINUAM com o número (honesto) e a sugestão de ajuste", async () => {
    const e = await Cart.addItem(T(), null, pcbOffer, 6).then(() => null, (x: Error) => x);         // PCB-P39: 5 unidades (≤ teto 20)
    expect(e?.message).toMatch(/Só temos estoque para 5 unidades/);
    const t = T(); await Cart.addItem(t, null, pcbOffer, 4);
    await recordMovement(admin, { productId: pcb, type: "out", quantity: 3, note: "sobram 2" });
    const prob = (await Cart.getCart(t)).lines[0].problems.find((x) => x.code === "insufficient_stock")!;
    expect(prob.message).toMatch(/Só temos estoque para 2 unidades/);
    expect(prob.suggestedQuantity).toBe(2);
    await recordMovement(admin, { productId: pcb, type: "in_", quantity: 3, note: "volta" });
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
