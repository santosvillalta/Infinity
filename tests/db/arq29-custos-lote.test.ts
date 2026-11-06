/**
 * Arquiteto 29 — tela Custos (painel), escrito ANTES da mudança, no banco `_test`. `listCostOverview` lia TODOS os produtos e, por opção
 * de venda, rodava `estimateMargin` (~11 consultas: preço, canal, promoções, custo, imposto, taxa do canal, margem mínima…) e, por produto,
 * o custo. Com o catálogo cheio, a tela abria com milhares de idas ao banco. Agora preço, custo, taxa e configurações vêm em lote.
 * Dinheiro: cada número da tela (preço, custo do pacote, lucro, margem, "abaixo do mínimo") tem de ser IDÊNTICO ao de `estimateMargin`
 * opção a opção (a conta da tela de Preços) — e o número de consultas tem de ficar parado quando o catálogo cresce.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { countQueries } from "./helpers/query-counter";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { estimateMargin, estimateMarginMany, PriceUnavailableError, setChannelPrice } from "@/modules/pricing/pricing.service";
import { bundleCostAt, bundleCostAtMany, costAt, costAtMany, saleUnitCostAtMany, setProductCost } from "@/modules/costs/costs.service";
import { setBundleItems } from "@/modules/products/products.service";
import { listCostOverview } from "@/modules/costs/cost-overview.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000029c1", email: "arq29c@x", name: "Admin Arq29 custos", roles: ["admin"], permissions: [...roles.admin] };
const semCusto: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000029c2", permissions: roles.admin.filter((p) => p !== "costs.read") };
const AT = new Date(); const DAY = 86_400_000;
const offer = (sku: string, packQty = 1) => db.productOffer.findFirstOrThrow({ where: { product: { sku }, packQty }, include: { product: true } });
const preco = (offerId: string, regularPriceCents: number, extra: Record<string, unknown> = {}) => setChannelPrice(admin, { channelCode: "site", offerId, regularPriceCents, ...extra });
const ids: Record<string, string> = {};

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  const a = await offer("RCV-MRV412"); ids.a = a.id; await preco(a.id, 30000);                                       // com custo
  const b = await offer("RCV-DH7508"); ids.b = b.id;                                                                   // preço promocional manual vigente
  await preco(b.id, 25000, { promoPriceCents: 20000, promoStartsAt: new Date(AT.getTime() - DAY), promoEndsAt: new Date(AT.getTime() + DAY) });
  const f = await offer("CI-PENDENTE"); ids.f = f.id; await preco(f.id, 34935);                                        // faixa a partir de 1
  const cpF = await db.channelPrice.findFirstOrThrow({ where: { offerId: f.id } });
  await db.priceTier.create({ data: { channelPriceId: cpF.id, minQty: 1, unitPriceCents: 30000 } });
  const g = await offer("KIT-RCV-10"); ids.g = g.id; await preco(g.id, 60000);                                         // kit: custo = soma das peças
  const e100 = await offer("PIX-P39-OUT", 100); const e1000 = await offer("PIX-P39-OUT", 1000);                        // pacotes: custo × quantidade do pacote
  ids.e100 = e100.id; ids.e1000 = e1000.id; await preco(e100.id, 4975); await preco(e1000.id, 34935);
  const d = await offer("PCB-P39"); ids.d = d.id; await preco(d.id, 900);                                              // preço abaixo do custo → prejuízo
  await db.promotion.create({ data: { name: "PCB 10%", type: "percent", value: 10, scope: "products", startsAt: new Date(AT.getTime() - DAY), isActive: true, publishedAt: new Date(AT.getTime() - DAY), items: { create: [{ productId: d.product.id }] } } });
  const semPreco = await offer("PIX-P29", 100); ids.semPreco = semPreco.id;                                            // sem preço no site
  const cat0 = await db.category.findFirstOrThrow({});
  const sc = await db.product.create({ data: { sku: "ARQ29-SEM-CUSTO", name: "Peça sem custo", slug: "peca-sem-custo", categoryId: cat0.id, status: "draft" } });   // com preço, SEM custo cadastrado
  const oSc = await db.productOffer.create({ data: { productId: sc.id, label: "Unidade", packQty: 1, minQty: 1, qtyStep: 1, isDefault: true, isActive: true } });
  ids.semCusto = oSc.id; await preco(oSc.id, 5000);
  await setProductCost(admin, { productId: a.product.id, unitCostCents: 20000, note: "teste" });                       // margem baixa: 30000 − 20000 − imposto − taxa
  await setProductCost(admin, { productId: e100.product.id, unitCostCents: 20, note: "teste" });
  await setProductCost(admin, { productId: d.product.id, unitCostCents: 1500, note: "teste" });
  await setProductCost(admin, { productId: f.product.id, unitCostCents: 5000, note: "teste" });
  await setBundleItems(admin, g.product.id, [{ componentProductId: a.product.id, quantity: 2 }, { componentProductId: e100.product.id, quantity: 100 }]);
  const site = await db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
  await db.channelFeeRule.create({ data: { channelId: site.id, name: "Taxa do site (teste)", feePercent: "4.000", feeFixedCents: 39, validFrom: new Date(AT.getTime() - 30 * DAY) } });
}, 240_000);
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Arq29 — tela Custos: mesmos números, consultas em lote", () => {
  it("cada opção = estimateMargin opção a opção; cada produto = costAt/bundleCostAt (a conta antiga)", async () => {
    const rows = await listCostOverview(admin);
    let conferidas = 0;
    for (const p of rows) {
      const custoRef = p.kind === "bundle" ? await bundleCostAt(p.productId) : await costAt(p.productId);
      expect(p.unitCostCents, p.sku).toEqual(custoRef);
      for (const o of p.offers) {
        const minQty = (await db.productOffer.findUniqueOrThrow({ where: { id: o.offerId } })).minQty;
        let ref: Awaited<ReturnType<typeof estimateMargin>> | null = null;
        try { ref = await estimateMargin(admin, { offerId: o.offerId, quantity: minQty }); } catch (e) { if (!(e instanceof PriceUnavailableError)) throw e; }
        expect([o.priceCents, o.costPerPackCents, o.profitCents, o.marginRatio, o.belowMinimum], `${p.sku} ${o.label}`)
          .toEqual(ref ? [ref.unitPriceCents, ref.costPerPackCents, ref.profitCents, ref.marginRatio, ref.belowMinimum] : [null, null, null, null, false]);
        conferidas++;
      }
    }
    expect(conferidas).toBeGreaterThanOrEqual(8);
  });

  it("valores escritos à mão (taxa do site 4% + R$ 0,39; imposto da configuração)", async () => {
    const rows = await listCostOverview(admin);
    const of = (id: string) => rows.flatMap((p) => p.offers).find((o) => o.offerId === id)!;
    expect(of(ids.semPreco)).toMatchObject({ priceCents: null, profitCents: null, marginRatio: null, belowMinimum: false });          // sem preço: não estima nada
    expect(of(ids.semCusto)).toMatchObject({ priceCents: 5000, costPerPackCents: null, profitCents: null, marginRatio: null });        // sem custo → margem desconhecida (nunca zero)
    expect(of(ids.b)).toMatchObject({ priceCents: 20000, costPerPackCents: 10000, profitCents: 9161, belowMinimum: false });            // preço manual vigente: 20000 − 10000 (custo do seed) − 839 (4% + R$ 0,39 de taxa)             // preço manual vigente; sem custo → margem desconhecida
    expect(of(ids.a)).toMatchObject({ priceCents: 30000, costPerPackCents: 20000 });
    expect(of(ids.e100)).toMatchObject({ priceCents: 4975, costPerPackCents: 2000 });                                                  // 20¢ × 100
    expect(of(ids.e1000)).toMatchObject({ priceCents: 34935, costPerPackCents: 20000 });                                               // mesmo produto: 20¢ × 1000
    expect(of(ids.g).costPerPackCents).toBe(20000 * 2 + 20 * 100);   // 42.000                                                                      // kit: soma das peças
    expect(of(ids.d)).toMatchObject({ priceCents: 810, costPerPackCents: 1500 });                                                       // 900 − 10% da promoção
    expect(of(ids.d).profitCents!).toBeLessThan(0);                                                                                     // prejuízo
    expect(of(ids.d).belowMinimum).toBe(true);
  });

  it("estimateMarginMany = estimateMargin: mesma conta, oferta por oferta (inclusive sem preço)", async () => {
    const todas = (await db.productOffer.findMany({ where: { isActive: true }, select: { id: true, minQty: true } }));
    const many = await estimateMarginMany(admin, todas.map((o) => o.id));
    for (const o of todas) {
      let ref: Awaited<ReturnType<typeof estimateMargin>> | null = null;
      try { ref = await estimateMargin(admin, { offerId: o.id, quantity: o.minQty }); } catch (e) { if (!(e instanceof PriceUnavailableError)) throw e; }
      expect(many.get(o.id) ?? null, o.id).toEqual(ref);
    }
  });

  it("costAtMany / saleUnitCostAtMany = costAt / bundleCostAt produto a produto; sem permissão de custo, nada é lido", async () => {
    const produtos = await db.product.findMany({ select: { id: true, kind: true } });
    const em = new Date(Date.now() + 1000);
    const simples = await costAtMany(produtos.map((p) => p.id), em);
    const venda = await saleUnitCostAtMany(produtos, em);
    for (const p of produtos) {
      expect(simples.get(p.id), `costAt ${p.id}`).toEqual(await costAt(p.id, em));
      expect(venda.get(p.id), `venda ${p.id}`).toEqual(p.kind === "bundle" ? await bundleCostAt(p.id, em) : await costAt(p.id, em));
    }
    expect((await costAtMany([])).size).toBe(0);
    await expect(listCostOverview(semCusto)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(estimateMarginMany(semCusto, [ids.a])).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("bundleCostAtMany = bundleCostAt: kit completo, kit sem composição, kit com peça sem custo, lista vazia", async () => {
    const cat = await db.category.findFirstOrThrow({});
    const semCustoProd = await db.product.findUniqueOrThrow({ where: { sku: "ARQ29-SEM-CUSTO" } });
    const aProd = await db.product.findFirstOrThrow({ where: { id: (await db.productOffer.findUniqueOrThrow({ where: { id: ids.a } })).productId } });
    const mk = (sku: string) => db.product.create({ data: { sku, name: sku, slug: sku.toLowerCase(), categoryId: cat.id, status: "draft", kind: "bundle" } });
    const kitOk = await mk("ARQ29-KIT-OK"); const kitVazio = await mk("ARQ29-KIT-VAZIO"); const kitSemCusto = await mk("ARQ29-KIT-SEMCUSTO");
    await setBundleItems(admin, kitOk.id, [{ componentProductId: aProd.id, quantity: 3 }]);
    await setBundleItems(admin, kitSemCusto.id, [{ componentProductId: aProd.id, quantity: 1 }, { componentProductId: semCustoProd.id, quantity: 1 }]);
    const em = new Date(Date.now() + 1000);
    const lote = await bundleCostAtMany([kitOk.id, kitVazio.id, kitSemCusto.id, kitOk.id], em);
    for (const k of [kitOk, kitVazio, kitSemCusto]) expect(lote.get(k.id), k.sku).toEqual(await bundleCostAt(k.id, em));
    expect(lote.get(kitOk.id)).toBe(3 * 20000);          // 3 peças de R$ 200,00
    expect(lote.get(kitVazio.id)).toBeNull();            // sem composição
    expect(lote.get(kitSemCusto.id)).toBeNull();         // uma peça sem custo: nunca zero
    expect((await bundleCostAtMany([])).size).toBe(0);
  });

  it("CONSULTAS: número fixo — não cresce quando o catálogo ganha produtos (antes: ~11 por opção)", async () => {
    const base = await countQueries(() => listCostOverview(admin));
    expect(base.queries, "o contador precisa estar contando (senão toda comparação abaixo passaria vazia)").toBeGreaterThan(0);
    const opcoes = base.result.reduce((n, p) => n + p.offers.length, 0);
    const cat = await db.category.findFirstOrThrow({});
    for (let n = 0; n < 30; n++) {
      const p = await db.product.create({ data: { sku: `ARQ29C-${n}`, name: `Peça Arq29 custos ${n}`, slug: `peca-arq29c-${n}`, categoryId: cat.id, status: "draft" } });
      const o = await db.productOffer.create({ data: { productId: p.id, label: "Unidade", packQty: 1, minQty: 1, qtyStep: 1, isDefault: true, isActive: true } });
      await preco(o.id, 1000 + n * 10);
      await setProductCost(admin, { productId: p.id, unitCostCents: 300 + n, note: "teste" });
    }
    // + 12 kits de 2 peças cada: o custo do kit também é em lote (nada de uma consulta por kit)
    const pecas = await db.product.findMany({ where: { sku: { startsWith: "ARQ29C-" } }, take: 2, select: { id: true } });
    for (let n = 0; n < 12; n++) {
      const k = await db.product.create({ data: { sku: `ARQ29K-${n}`, name: `Kit Arq29 ${n}`, slug: `kit-arq29-${n}`, categoryId: cat.id, status: "draft", kind: "bundle" } });
      const o = await db.productOffer.create({ data: { productId: k.id, label: "Kit", packQty: 1, minQty: 1, qtyStep: 1, isDefault: true, isActive: true } });
      await preco(o.id, 5000 + n);
      await setBundleItems(admin, k.id, pecas.map((p) => ({ componentProductId: p.id, quantity: 2 })));
    }
    const depois = await countQueries(() => listCostOverview(admin));
    expect(depois.result.reduce((n, p) => n + p.offers.length, 0)).toBe(opcoes + 30 + 12);
    console.log(`[Arq29] tela Custos: ${base.result.length} produtos / ${opcoes} opções → ${base.queries} consultas; ${depois.result.length} produtos / ${opcoes + 30} opções → ${depois.queries} consultas (inclui 12 kits novos)`);
    expect(depois.queries, "o número de consultas não pode depender do tamanho do catálogo").toBeLessThanOrEqual(base.queries + 1);
    expect(depois.queries).toBeLessThanOrEqual(30);
  }, 120_000);
});
