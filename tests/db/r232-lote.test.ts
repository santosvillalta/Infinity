/**
 * R-232 — a leitura em lote do carrinho por link (`checkAddableMany`) responde IGUAL à regra de um item (`assertAddable` e
 * `resolveUnitPrice`), item por item: mesma recusa, mesma frase, mesmo preço. Serviço real, banco `_test`.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, setupStore } from "./helpers/stage25";
import { assertAddable, checkAddableMany } from "@/modules/cart/cart.service";
import { resolveUnitPrice } from "@/modules/pricing/pricing.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { DomainError } from "@/lib/errors";

const casos: { nome: string; offerId: string; quantity: number }[] = [];
type P = { nome: string; estoque?: number; preco?: number | null; q?: number[]; produto?: object; oferta?: object; precoExtra?: object; faixas?: [number, number][] };

let n = 0;
async function cria(p: P) {
  const sku = `LOTE-${n++}`;
  const prod = await db.product.create({ data: { sku, name: `Peça ${p.nome}`, slug: sku.toLowerCase(), status: "active", needsReview: false, weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5, ...p.produto } });
  const o = await db.productOffer.create({ data: { productId: prod.id, label: "Unidade", packQty: 1, isDefault: true, sortOrder: 0, ...p.oferta } });
  if (p.preco !== null) {
    const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
    await db.channelPrice.create({ data: { channelId: site.id, productId: prod.id, offerId: o.id, regularPriceCents: p.preco ?? 1000, ...p.precoExtra,
      tiers: p.faixas ? { create: p.faixas.map(([minQty, unitPriceCents]) => ({ minQty, unitPriceCents })) } : undefined } });
  }
  if (p.estoque !== 0) await recordMovement(admin, { productId: prod.id, type: "in_", quantity: p.estoque ?? 1000 });
  for (const quantity of p.q ?? [1]) casos.push({ nome: `${p.nome} × ${quantity}`, offerId: o.id, quantity });
  return prod;
}

const promo = (name: string, value: number, extra: object) => db.promotion.create({ data: { name, type: "percent", value, isActive: true, publishedAt: new Date(), startsAt: new Date(Date.now() - 3_600_000), ...extra } });

beforeAll(async () => {
  await truncateAll(); await setupStore();
  const cat = await db.category.findFirstOrThrow();
  await cria({ nome: "preço regular", q: [1, 7] });
  await cria({ nome: "faixas", faixas: [[5, 900], [10, 800]], q: [4, 5, 10] });
  await cria({ nome: "preço promocional na janela", precoExtra: { promoPriceCents: 700, promoStartsAt: new Date(Date.now() - 1000), promoEndsAt: new Date(Date.now() + 3_600_000) } });
  await cria({ nome: "preço promocional vencido", precoExtra: { promoPriceCents: 700, promoEndsAt: new Date(Date.now() - 1000) } });
  await cria({ nome: "atacado", precoExtra: { wholesalePriceCents: 600, wholesaleMinQty: 20 }, q: [19, 20] });
  const porProduto = await cria({ nome: "promoção por produto" });
  await promo("por produto", 10, { scope: "products", items: { create: [{ productId: porProduto.id }] } });
  await cria({ nome: "promoção da categoria", produto: { categoryId: cat.id } });
  await promo("da categoria", 15, { scope: "category", categoryId: cat.id });
  const zerado = await cria({ nome: "preço zerado pela promoção" });
  await promo("zera", 100_000, { type: "fixed", scope: "products", items: { create: [{ productId: zerado.id }] } });
  await cria({ nome: "sem preço", preco: null });
  await cria({ nome: "preço zero", preco: 0 });
  await cria({ nome: "rascunho", produto: { status: "draft" } });
  const excluido = await cria({ nome: "excluído" });
  await db.product.update({ where: { id: excluido.id }, data: { deletedAt: new Date() } });
  await cria({ nome: "opção desligada", oferta: { isActive: false } });
  await cria({ nome: "mínimo e passo", oferta: { minQty: 3, qtyStep: 2 }, q: [1, 3, 4, 5] });
  await cria({ nome: "pouco estoque", estoque: 4, q: [4, 5] });
  await cria({ nome: "muito estoque", estoque: 500, q: [501] });
  await cria({ nome: "sem estoque", estoque: 0 });
  await cria({ nome: "pacote", oferta: { packQty: 100 }, estoque: 250, q: [2, 3] });
  await cria({ nome: "pacote maior que o estoque", oferta: { packQty: 100 }, estoque: 50 });
  await cria({ nome: "sob encomenda", produto: { allowBackorder: true }, estoque: 0, q: [50] });
  await cria({ nome: "linha acima do teto de unidades", produto: { allowBackorder: true }, oferta: { packQty: 1000 }, q: [100_000] });
  await cria({ nome: "linha acima do teto de valor", produto: { allowBackorder: true }, preco: 100_000_000, q: [100] });
  const peca = await db.product.create({ data: { sku: "LOTE-PECA", name: "Peça de kit", slug: "lote-peca", status: "active" } });
  await recordMovement(admin, { productId: peca.id, type: "in_", quantity: 10 });
  const kit = { kind: "bundle", bundleStockMode: "from_components", bundleItems: { create: [{ componentProductId: peca.id, quantity: 2 }] } };
  await cria({ nome: "kit pelas peças", produto: kit, estoque: 0, q: [5, 6] });
  await cria({ nome: "kit sob encomenda com peça limitada", produto: { ...kit, allowBackorder: true }, estoque: 0, q: [6] });
  await cria({ nome: "kit sem peças", produto: { kind: "bundle", bundleStockMode: "from_components" }, estoque: 0 });
  casos.push({ nome: "opção que não existe", offerId: "00000000-0000-4000-8000-00000000ffff", quantity: 1 });
}, 300_000);

const recusa = (e: unknown) => { if (!(e instanceof DomainError)) throw e; return { erro: e.name, campo: e.field ?? null, frase: e.message }; };
async function umPorUm(c: { offerId: string; quantity: number }) {
  try {
    const offer = await assertAddable(c.offerId, c.quantity);
    return { produto: offer.product.id, preco: (await resolveUnitPrice({ offerId: c.offerId, channelCode: "site", quantity: c.quantity })).unitPriceCents };
  } catch (e) { return recusa(e); }
}

describe("R-232 — leitura em lote igual à regra de um item", () => {
  it("mesma resposta, item por item", async () => {
    const lote = await checkAddableMany(casos);
    const emLote = lote.map((r) => (r.ok ? { produto: r.productId, preco: r.unitPriceCents } : recusa(r.error)));
    const unitario = [];
    for (const c of casos) unitario.push(await umPorUm(c));
    expect(emLote.map((r, i) => ({ caso: casos[i]!.nome, ...r }))).toEqual(unitario.map((r, i) => ({ caso: casos[i]!.nome, ...r })));
    // os cenários exercitam de fato os dois lados: há quem passe e várias recusas diferentes
    expect(emLote.filter((r) => "preco" in r).length).toBeGreaterThan(10);
    expect(new Set(emLote.flatMap((r) => ("frase" in r ? [r.frase] : []))).size).toBeGreaterThan(7);
  }, 120_000);
});
