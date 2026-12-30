/**
 * R-227, B2 — o botão Excluir (docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md §3.3): quem pode, o que impede, o que sai, o que fica,
 * as corridas e o passo a passo do suporte para desfazer (§3.4, lido do próprio documento). Só dados inventados.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, customer, estoque, leitor, orderFor, setupStore, ctx } from "./helpers/stage25";
import * as P from "@/modules/products/products.service";
import { deleteArchivedProduct, deletionBlockers } from "@/modules/products/delete-product";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { recordInventoryCount, recordMovement } from "@/modules/inventory/inventory.service";
import { createPromotion } from "@/modules/promotions/promotions.service";
import { addSearchAlias } from "@/modules/search/search-aliases.service";
import { createSharedCart, disableSharedCart } from "@/modules/shared-cart/shared-cart.service";
import { getInsights } from "@/modules/insights/engine.service";
import * as Planilha from "@/modules/imports/catalog-import.service";
import { createSupportCase } from "@/modules/support/support.service";
import { SUPPORT_CATEGORY_CODES, SUPPORT_INTENT_CODES } from "@config/support";

vi.setConfig({ testTimeout: 60_000 });
const nada = () => undefined;

let n = 0;
/** Produto arquivado, sem estoque e sem histórico que impeça: o que o botão deve aceitar. */
async function arquivado(extra: { gtin?: string; kind?: "simple" | "bundle" } = {}) {
  const sku = `EXC-${String(++n).padStart(3, "0")}`;
  const p = await db.product.create({ data: { sku, name: `Peça para excluir ${n}`, slug: sku.toLowerCase(), status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5, ...extra } });
  const offer = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0 } });
  await db.productImage.create({ data: { productId: p.id, url: `/uploads/${sku}.jpg`, isPrimary: true, sortOrder: 0 } });
  await setChannelPrice(admin, { channelCode: "site", offerId: offer.id, regularPriceCents: 1000 });
  return { id: p.id, sku, slug: p.slug, name: p.name, offerId: offer.id };
}
const arquivar = (id: string) => db.product.update({ where: { id }, data: { status: "archived" } });
async function pronto() { const p = await arquivado(); await arquivar(p.id); return p; }
const apagado = async (id: string) => (await db.product.findUniqueOrThrow({ where: { id } })).deletedAt !== null;
const sobrou = async (id: string) => ({
  apelidos: await db.productAlias.count({ where: { productId: id } }), sinonimos: await db.searchAlias.count({ where: { productId: id } }),
  promocoes: await db.promotionItem.count({ where: { productId: id } }), composicao: await db.bundleItem.count({ where: { bundleProductId: id } }),
  carrinho: await db.cartItem.count({ where: { productId: id } }),
});

async function carrinho(p: { id: string; offerId: string }, expiresAt: Date) {
  const c = await db.cart.create({ data: { sessionToken: randomUUID(), expiresAt } });
  await db.cartItem.create({ data: { cartId: c.id, productId: p.id, offerId: p.offerId, quantity: 1 } });
}
const canalMl = async () => (await db.salesChannel.findFirstOrThrow({ where: { code: "mercado_livre" } })).id;

/** Cada caso cria o vínculo por fora dos serviços (o que importa é o que a exclusão encontra). */
const IMPEDIMENTOS: [string, RegExp, (p: { id: string; offerId: string }) => Promise<unknown>][] = [
  ["venda do Mercado Livre", /venda do Mercado Livre/, async (p) => {
    const o = await db.channelOrder.create({ data: { channelId: await canalMl(), externalOrderId: randomUUID(), orderedAt: new Date(), grossCents: 100, importedFrom: "spreadsheet" } });
    await db.channelOrderItem.create({ data: { channelOrderId: o.id, productId: p.id, externalSku: "X", quantity: 1, baseUnits: 1, unitPriceCents: 100 } });
  }],
  ["orçamento (pela opção)", /orçamento/, async (p) => {
    const q = await db.quote.create({ data: { name: "Teste", email: "orc@x.com", phone: "11999990000" } });
    await db.quoteItem.create({ data: { quoteId: q.id, offerId: p.offerId, description: "item", quantity: 1 } });
  }],
  ["avaliação", /avaliação/, (p) => db.productReview.create({ data: { productId: p.id, deliveredAt: new Date(), rating: 5, displayName: "T.", createKey: randomUUID(), createdAt: new Date(), updatedAt: new Date() } })],
  ["pergunta", /pergunta/, (p) => db.productQuestion.create({ data: { productId: p.id, body: "Pergunta de teste", createKey: randomUUID(), createdAt: new Date(), updatedAt: new Date() } })],
  ["atendimento", /atendimento/, async (p) => {
    await db.product.update({ where: { id: p.id }, data: { status: "active" } });
    const { slug } = await db.product.findUniqueOrThrow({ where: { id: p.id } });
    await createSupportCase(await customer(`sup${n}@x.com`), { intent: SUPPORT_INTENT_CODES[0], category: SUPPORT_CATEGORY_CODES[0], message: "Dúvida de teste sobre a peça.", createKey: randomUUID(), productSlug: slug });
    await arquivar(p.id);
  }],
  ["reserva antiga", /reserva/, (p) => db.stockReservation.create({ data: { productId: p.id, quantity: 1, status: "released", expiresAt: new Date() } })],
  ["carrinho de cliente no prazo", /carrinho de um cliente/, (p) => carrinho(p, new Date(Date.now() + 86_400_000))],
  ["carrinho enviado por link que ainda vale", /enviado por link/, async (p) => {
    await db.product.update({ where: { id: p.id }, data: { status: "active" } });
    await recordMovement(admin, { productId: p.id, type: "in_", quantity: 1 });
    await createSharedCart(admin, { name: "Interno", validityDays: 7, items: [{ offerId: p.offerId, quantity: 1 }] });
    await recordInventoryCount(admin, { productId: p.id, counted: 0, note: "teste" });
    await arquivar(p.id);
  }],
  ["peça de um kit", /peça do kit/, async (p) => {
    const kit = await arquivado({ kind: "bundle" });
    await db.bundleItem.create({ data: { bundleProductId: kit.id, componentProductId: p.id, quantity: 2 } });
  }],
  ["anúncio do Mercado Livre", /anúncio do Mercado Livre/, async (p) => db.marketplaceListing.create({ data: { channelId: await canalMl(), externalTitle: "Anúncio", productId: p.id } })],
  ["anúncio do Mercado Livre (variação)", /anúncio do Mercado Livre/, async (p) => {
    const l = await db.marketplaceListing.create({ data: { channelId: await canalMl(), externalTitle: "Anúncio com variação" } });
    await db.marketplaceListingVariant.create({ data: { listingId: l.id, variationKey: "1", productId: p.id } });
  }],
  ["estoque físico", /3 em estoque/, (p) => recordMovement(admin, { productId: p.id, type: "in_", quantity: 3 })],
];

beforeAll(async () => { await truncateAll(); await setupStore(); });
afterAll(async () => { await db.marketplaceOrder.deleteMany({}); await truncateAll(); await db.$disconnect(); });

describe("R-227 B2: quem pode e o quê", () => {
  it("só o Administrador: os outros papéis são recusados e nada muda", async () => {
    const p = await pronto();
    for (const u of [estoque, leitor, atendimento]) await expect(deleteArchivedProduct(u, p.id), u.name).rejects.toThrow(/permiss/i);
    expect(await apagado(p.id)).toBe(false);
    await expect(deleteArchivedProduct(admin, p.id)).resolves.toMatchObject({ sku: p.sku });
  });
  it("só arquivado: publicado, rascunho e fora do ar são recusados", async () => {
    for (const status of ["active", "draft", "inactive"] as const) {
      const p = await arquivado(); await db.product.update({ where: { id: p.id }, data: { status } });
      await expect(deleteArchivedProduct(admin, p.id)).rejects.toThrow(/arquivad/i);
      expect(await apagado(p.id)).toBe(false);
    }
  });
  it.each(IMPEDIMENTOS)("recusa e diz o motivo: %s", async (_nome, motivo, ligar) => {
    const p = await pronto(); await ligar(p);
    const antes = await sobrou(p.id);
    expect((await deletionBlockers(admin, [p.id])).get(p.id)).toMatch(motivo);
    await expect(deleteArchivedProduct(admin, p.id)).rejects.toThrow(motivo);
    expect(await apagado(p.id)).toBe(false);
    expect(await sobrou(p.id)).toEqual(antes);
  });
  it("pedido: o produto vendido nunca é excluído", async () => {
    await orderFor(await customer("comprou@x.com"), "comprou@x.com");
    await arquivar(ctx.productId);
    await expect(deleteArchivedProduct(admin, ctx.productId)).rejects.toThrow(/já foi vendido/);
    expect(await apagado(ctx.productId)).toBe(false);
  });
  it("carrinho vencido, link desligado e link vencido não impedem", async () => {
    const p = await arquivado();
    await recordMovement(admin, { productId: p.id, type: "in_", quantity: 2 });
    const a = await createSharedCart(admin, { name: "Desligado", validityDays: 7, items: [{ offerId: p.offerId, quantity: 1 }] });
    const b = await createSharedCart(admin, { name: "Vencido", validityDays: 7, items: [{ offerId: p.offerId, quantity: 1 }] });
    await disableSharedCart(admin, a.id);
    await db.sharedCart.update({ where: { id: b.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await carrinho(p, new Date(Date.now() - 1000));
    await recordInventoryCount(admin, { productId: p.id, counted: 0, note: "teste" });
    await arquivar(p.id);
    expect((await deletionBlockers(admin, [p.id])).has(p.id)).toBe(false);
    await deleteArchivedProduct(admin, p.id);
    expect(await apagado(p.id)).toBe(true);
    expect(await sobrou(p.id)).toMatchObject({ carrinho: 0 });
  });
});

/** Arquivado com tudo o que a exclusão tem de tirar ou guardar. */
async function cheio() {
  const p = await arquivado({ gtin: `7890000${String(n + 1).padStart(6, "0")}` });
  const peca = await arquivado();
  await db.product.update({ where: { id: p.id }, data: { kind: "bundle", isFeatured: true } });
  await db.bundleItem.create({ data: { bundleProductId: p.id, componentProductId: peca.id, quantity: 2 } });
  await db.productAlias.create({ data: { alias: `COD-${p.sku}`, productId: p.id, offerId: p.offerId, source: "manual", status: "resolved" } });
  const sugestao = await db.productAlias.create({ data: { alias: `SUG-${p.sku}`, candidateProductIds: [p.id, peca.id], source: "manual", status: "pending_confirmation" } });
  await addSearchAlias(admin, { term: `apelido ${p.sku}`, kind: "synonym", target: { type: "product", productId: p.id } });
  const promo = await createPromotion(admin, { name: `Promoção ${p.sku}`, type: "percent", value: 10, scope: "products", productIds: [p.id], startsAt: new Date(), endsAt: new Date(Date.now() + 86_400_000) });
  await db.attentionItem.create({ data: { attentionId: `estoque|${p.id}`, family: "estoque", productId: p.id, firstDetectedAt: new Date(), lastDetectedAt: new Date(), lastObservedDay: new Date(), signalTypes: ["risco_estoque"], lastPriority: "media" } });
  await arquivar(p.id);
  return { ...p, peca, sugestao: sugestao.alias, promoId: promo.id };
}
const historico = async (id: string) => ({
  precos: await db.priceHistory.count({ where: { productId: id } }), canais: await db.channelPrice.count({ where: { productId: id } }),
  movimentos: await db.inventoryMovement.count({ where: { productId: id } }), fotos: await db.productImage.count({ where: { productId: id } }),
  opcoes: await db.productOffer.count({ where: { productId: id } }),
});

describe("R-227 B2: o que acontece ao excluir", () => {
  it("some do painel, libera códigos, tira de promoção e de kit próprio, guarda a cópia e o histórico", async () => {
    const p = await cheio();
    const antes = await historico(p.id);
    await deleteArchivedProduct(admin, p.id);
    const depois = await db.product.findUniqueOrThrow({ where: { id: p.id } });
    expect([depois.deletedAt !== null, depois.isFeatured, depois.sku, depois.status]).toEqual([true, false, p.sku, "archived"]);
    expect((await P.listProducts(admin, { status: "archived", q: p.sku })).total).toBe(0);
    await expect(P.getProduct(admin, p.id)).rejects.toThrow(/não encontrad/i);
    expect(await sobrou(p.id)).toEqual({ apelidos: 0, sinonimos: 0, promocoes: 0, composicao: 0, carrinho: 0 });
    expect((await db.productAlias.findUniqueOrThrow({ where: { alias: p.sugestao } })).candidateProductIds).toEqual([p.peca.id]);
    expect((await db.attentionItem.findUniqueOrThrow({ where: { attentionId: `estoque|${p.id}` } })).state).toBe("resolvido");
    expect(await historico(p.id)).toEqual(antes);
    const log = await db.auditLog.findMany({ where: { action: "product.deleted", entityId: p.id } });
    expect(log).toHaveLength(1);
    expect(log[0]!.actorId).toBe(admin.id);
    const copia = log[0]!.before as Record<string, { [k: string]: unknown }[]>;
    expect(copia.products![0]).toMatchObject({ sku: p.sku, name: p.name, gtin: expect.stringMatching(/^789/) });
    for (const t of ["product_offers", "channel_prices", "product_images", "product_aliases", "search_aliases", "promotion_items", "bundle_items"]) expect(copia[t]?.length, t).toBeGreaterThan(0);
  });
  it("kit arquivado sai mesmo com peça em estoque; a peça continua", async () => {
    const kit = await arquivado({ kind: "bundle" }); const peca = await arquivado();
    await recordMovement(admin, { productId: peca.id, type: "in_", quantity: 50 });
    await db.bundleItem.create({ data: { bundleProductId: kit.id, componentProductId: peca.id, quantity: 2 } });
    await arquivar(kit.id);
    await deleteArchivedProduct(admin, kit.id);
    expect([await apagado(kit.id), await apagado(peca.id)]).toEqual([true, false]);
  });
  it("código, endereço e código de barras continuam ocupados, e a recusa diz que são de um excluído", async () => {
    const p = await arquivado({ gtin: "7891111111111" }); await arquivar(p.id);
    await deleteArchivedProduct(admin, p.id);
    const novo = { kind: "simple", saleMode: "direct", baseUnit: "un" };
    await expect(P.createProduct(admin, { ...novo, sku: p.sku, name: "Outro nome" })).rejects.toThrow(/excluído/);
    await expect(P.createProduct(admin, { ...novo, sku: "NOVO-1", name: p.name, slug: p.slug })).rejects.toThrow(/excluído/);
    await expect(P.createProduct(admin, { ...novo, sku: "NOVO-2", name: "Mais um", gtin: "7891111111111" })).rejects.toThrow(/excluído/);
    await expect(P.setProductStatus(admin, p.id, "active")).rejects.toThrow(/excluíd|não encontrad|não pode/i);
  });
  it("código de barras de um excluído: a edição e a planilha dizem o mesmo que a criação", async () => {
    const gtin = "7892222222222"; const frase = `O código de barras ${gtin} é de um produto excluído.`;
    const p = await arquivado({ gtin }); await arquivar(p.id);
    await deleteArchivedProduct(admin, p.id);
    const outro = await arquivado();
    await expect(P.updateProduct(admin, outro.id, { gtin })).rejects.toThrow(frase);
    expect((await db.product.findUniqueOrThrow({ where: { id: outro.id } })).gtin).toBeNull();

    const previa = await Planilha.previewCatalogImport(admin, "teste.csv", new TextEncoder().encode(`sku;nome;gtin\r\nBARRAS-NOVO;Peça nova de teste;${gtin}\r\n${outro.sku};${outro.name};${gtin}`));
    const linhas = (await Planilha.getCatalogImportReport(admin, previa.importId)).rows;
    for (const sku of ["BARRAS-NOVO", outro.sku]) expect(linhas.find((r) => r.sku === sku)!.errors.join(" ")).toContain(frase);
  });
  it("código de barras de um produto ativo: criar e editar dizem de quem é, mesmo com dois ao mesmo tempo", async () => {
    const dono = await arquivado({ gtin: "7893333333333" });
    const outro = await arquivado();
    const frase = `Este código de barras já é do produto ${dono.sku}.`;
    const novo = { kind: "simple", saleMode: "direct", baseUnit: "un" };
    await expect(P.createProduct(admin, { ...novo, sku: "BAR-1", name: "Peça com o mesmo código", gtin: "7893333333333" })).rejects.toThrow(frase);
    await expect(P.updateProduct(admin, outro.id, { gtin: "7893333333333" })).rejects.toThrow(frase);
    await P.updateProduct(admin, dono.id, { gtin: "7893333333333" });   // o próprio código continua valendo

    const corrida = await Promise.allSettled(["BAR-2", "BAR-3", "BAR-4"].map((sku) => P.createProduct(admin, { ...novo, sku, name: `Peça da corrida ${sku}`, gtin: "7894444444444" })));
    expect(corrida.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of corrida) if (r.status === "rejected") expect(String(r.reason.message)).toMatch(/^Este código de barras já é do produto BAR-[234]\.$/);
  });
  it("os avisos calculados deixam de citar o produto excluído", async () => {
    const p = await arquivado(); const outro = await arquivado();
    const at = new Date(Date.now() - 3_600_000);
    const funil = async (productId: string, views: number, buys: number) => {
      const s = Array.from({ length: views }, () => randomUUID());
      await db.analyticsEvent.createMany({ data: [...s.map((id) => ["product_view", id]), ...s.slice(0, buys).flatMap((id) => ["add_to_cart", "checkout_started", "payment_started", "purchase_completed"].map((type) => [type, id]))]
        .map(([type, sessionId]) => ({ eventId: randomUUID(), type: type!, origin: "server", sessionId, productId, quantity: 1, occurredAt: at })) });
    };
    await funil(p.id, 80, 0); await funil(outro.id, 80, 40);
    const cita = async () => (await getInsights(admin, { periodo: "7d" })).insights.some((i) => i.product?.id === p.id);
    expect(await cita(), "controle: o aviso existe com o produto à venda").toBe(true);
    await arquivar(p.id);
    await deleteArchivedProduct(admin, p.id);
    expect(await cita()).toBe(false);
  });
});

describe("R-227 B2: corridas", () => {
  it("dois cliques: exclui uma vez, o segundo diz que já foi excluído", async () => {
    const p = await pronto();
    const r = await Promise.allSettled([deleteArchivedProduct(admin, p.id), deleteArchivedProduct(admin, p.id)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message)).toMatch(/já foi excluído/);
    expect(await db.auditLog.count({ where: { action: "product.deleted", entityId: p.id } })).toBe(1);
  });
  it("Voltar para a lista junto com Excluir: só uma das duas acontece", async () => {
    for (let i = 0; i < 5; i++) {
      const p = await pronto();
      const [volta, exclui] = await Promise.allSettled([P.restoreArchivedProduct(admin, p.id), deleteArchivedProduct(admin, p.id)]);
      const linha = await db.product.findUniqueOrThrow({ where: { id: p.id } });
      const voltou = volta.status === "fulfilled" && volta.value === true;
      expect([voltou, exclui.status === "fulfilled"].filter(Boolean)).toHaveLength(1);
      expect([linha.status, linha.deletedAt !== null]).toEqual(voltou ? ["draft", false] : ["archived", true]);
    }
  });
  it("vínculo que chega enquanto a exclusão espera é visto depois da trava", async () => {
    const p = await pronto();
    let pedido!: Promise<unknown>;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${p.id}::uuid FOR UPDATE`;
      pedido = deleteArchivedProduct(admin, p.id).then(nada, (e: Error) => e);
      await new Promise((r) => setTimeout(r, 400));
      await tx.productQuestion.create({ data: { productId: p.id, body: "Chegou antes", createKey: randomUUID(), createdAt: new Date(), updatedAt: new Date() } });
    }, { timeout: 30_000, maxWait: 10_000 });
    expect(String(((await pedido) as Error | undefined)?.message)).toMatch(/pergunta/);
    expect(await apagado(p.id)).toBe(false);
  });
  it("produto preso por outra operação: desiste com mensagem clara, sem mudar nada", async () => {
    const p = await pronto();
    let erro: Error | undefined;
    const t0 = Date.now();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${p.id}::uuid FOR UPDATE`;
      erro = await deleteArchivedProduct(admin, p.id).then(nada, (e: Error) => e) as Error | undefined;
    }, { timeout: 30_000, maxWait: 10_000 });
    expect(erro?.message).toMatch(/em uso agora/);
    expect(Date.now() - t0).toBeLessThan(15_000);
    expect(await apagado(p.id)).toBe(false);
  });
});

describe("R-227 B2: o suporte desfaz", () => {
  it("o passo a passo do documento traz o produto de volta aos Arquivados, com códigos, busca, promoção e kit", async () => {
    const p = await cheio();
    const antes = await sobrou(p.id);
    await deleteArchivedProduct(admin, p.id);
    const doc = readFileSync(path.resolve(__dirname, "../../docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md"), "utf8").replace(/\r/g, "");
    const sql = /### 3\.4[\s\S]*?```sql\n([\s\S]*?)```/.exec(doc)?.[1];
    expect(sql, "bloco SQL do §3.4").toBeTruthy();
    const passos = sql!.replaceAll("O-CODIGO-DO-PRODUTO", p.sku).split(";").map((s) => s.replace(/^\s*--.*$/gm, "").trim()).filter((s) => s && !/^(BEGIN|COMMIT)$/i.test(s));
    await db.$transaction(async (tx) => { for (const s of passos) await tx.$executeRawUnsafe(s); });
    expect(await apagado(p.id)).toBe(false);
    expect(await sobrou(p.id)).toEqual(antes);
    expect((await P.listProducts(admin, { status: "archived", q: p.sku })).total).toBe(1);
    await expect(deleteArchivedProduct(admin, p.id)).resolves.toMatchObject({ sku: p.sku });
  });
});
