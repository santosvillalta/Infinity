/** R-229 — importar vendas do Mercado Livre: opção de venda no vínculo, SKU contraditório, prévia recalculada, custo estimado, R-163. Dados inventados. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { setProductCost } from "@/modules/costs/costs.service";
import * as Imp from "@/modules/imports/imports.service";
import * as Fin from "@/modules/finance/finance.service";
import * as An from "@/modules/analytics/analytics.service";
import { getMetricDrill, getProductSummary } from "@/modules/insights/insights.service";
import { getBusinessOverview } from "@/modules/insights/business-overview.service";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000c", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const semProdutos: SessionUser = { ...admin, permissions: ["integrations.write"] };

let pixel: { id: string }; let un: string; let kit1000: string;
let placa: { id: string }; let placaUn: string;
let semCusto: { id: string }; let semCustoUn: string;
let canal: string;

async function produto(sku: string, name: string, offers: [string, number][]) {
  const p = await db.product.create({ data: { sku, name, slug: sku.toLowerCase() } });
  const ids: string[] = [];
  for (const [label, packQty] of offers) ids.push((await db.productOffer.create({ data: { productId: p.id, label, packQty } })).id);
  return { p, ids };
}
const linha = (o: Partial<Imp.SalesRow> & { line: string }): Imp.SalesRow => ({ date: "2026-10-10", sku: "PIX-KIT", title: "Kit 1000 pixel P3.9 outdoor", qty: 1, unitPrice: 300, fee: 45, shipping: 20, ...o });
const periodo = { from: new Date("2026-09-01T00:00:00-03:00"), to: new Date("2026-10-31T23:59:59-03:00"), channel: "mercado_livre" };

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  canal = (await db.salesChannel.findUniqueOrThrow({ where: { code: "mercado_livre" } })).id;
  const a = await produto("R229-PIX", "Pixel de teste P3.9", [["Unidade", 1], ["Kit com 1.000", 1000]]); pixel = a.p; [un, kit1000] = a.ids;
  const b = await produto("R229-PLACA", "Placa de teste", [["Unidade", 1]]); placa = b.p; [placaUn] = b.ids;
  const c = await produto("R229-SEMCUSTO", "Peça sem custo de teste", [["Unidade", 1]]); semCusto = c.p; [semCustoUn] = c.ids;
  await setProductCost(admin, { productId: pixel.id, unitCostCents: 10, validFrom: new Date("2026-10-01T00:00:00-03:00") });
  await setProductCost(admin, { productId: placa.id, unitCostCents: 5000, validFrom: new Date("2026-10-01T00:00:00-03:00") });
});
beforeEach(async () => {
  await db.marketplaceOrder.deleteMany({});
  await db.channelOrderItem.deleteMany({}); await db.channelOrder.deleteMany({});
  await db.importRow.deleteMany({}); await db.import.deleteMany({});
  await db.productAlias.deleteMany({});
});
afterAll(async () => { await db.marketplaceOrder.deleteMany({}); await truncateAll(); await db.$disconnect(); });

const previa = async (rows: Imp.SalesRow[]) => (await Imp.previewMercadoLivreSales(admin, "vendas.csv", rows)).importId;
const ligar = (importId: string, code: string, productId: string, offerId: string | null) => Imp.linkSalesCode(admin, importId, { code, productId, offerId });

describe("R-229 — ligar o identificador com a opção de venda", () => {
  it("kit de 1.000 ligado na prévia grava 1.000 unidades e o custo das 1.000 (não de 1)", async () => {
    const id = await previa([linha({ line: "2000000000000001" })]);
    expect((await Imp.getSalesPreview(admin, id)).counts).toMatchObject({ ready: 0, needsLink: 1 });
    await ligar(id, "PIX-KIT", pixel.id, kit1000);
    expect((await Imp.getSalesPreview(admin, id)).counts).toMatchObject({ ready: 1, needsLink: 0 });
    await Imp.applyMercadoLivreSales(admin, id);
    const item = await db.channelOrderItem.findFirstOrThrow();
    expect(item).toMatchObject({ offerId: kit1000, baseUnits: 1000, unitCostSnapshotCents: 10, costEstimated: false });
    expect((await Fin.getKpis(admin, periodo)).costCents).toBe(10_000);
  });

  it("vínculo antigo SEM opção, em produto vendido em pacote, pede a opção em vez de assumir 1 unidade", async () => {
    await db.productAlias.create({ data: { alias: "PIX-KIT", productId: pixel.id, source: "manual", status: "resolved" } });
    const id = await previa([linha({ line: "2000000000000002" })]);
    const v = await Imp.getSalesPreview(admin, id);
    expect(v.counts).toMatchObject({ ready: 0, needsLink: 1 });
    expect(v.groups[0]).toMatchObject({ code: "PIX-KIT", state: "needs-offer", productId: pixel.id });
    await ligar(id, "PIX-KIT", pixel.id, kit1000);
    expect((await Imp.getSalesPreview(admin, id)).counts.ready).toBe(1);
  });

  it("SKU que contradiz o título não usa nem muda o vínculo do SKU; o vínculo fica no título", async () => {
    await db.productAlias.create({ data: { alias: "P3.9", productId: placa.id, offerId: placaUn, source: "manual", status: "resolved" } });
    const id = await previa([linha({ line: "2000000000000003", sku: "P3.9", title: "PCB de teste P2.9" }), linha({ line: "2000000000000004", sku: "P3.9", title: "PCB de teste P3.9" })]);
    const v = await Imp.getSalesPreview(admin, id);
    expect(v.counts).toMatchObject({ ready: 1, needsLink: 1 });
    expect(v.groups.find((g) => g.reason === "nao-combina")).toMatchObject({ code: "PCB de teste P2.9", sku: "P3.9" });
    await ligar(id, "PCB de teste P2.9", semCusto.id, semCustoUn);
    expect((await db.productAlias.findUniqueOrThrow({ where: { alias: "P3.9" } })).productId).toBe(placa.id);
    expect((await Imp.getSalesPreview(admin, id)).counts.ready).toBe(2);
  });

  it("permissão no servidor: ligar exige products.write; só código desta prévia; opção tem de ser do produto", async () => {
    const id = await previa([linha({ line: "2000000000000005" })]);
    await expect(Imp.linkSalesCode(semProdutos, id, { code: "PIX-KIT", productId: pixel.id, offerId: kit1000 })).rejects.toThrow(ForbiddenError);
    await expect(ligar(id, "OUTRO-CODIGO", pixel.id, kit1000)).rejects.toThrow(/desta prévia/);
    await expect(ligar(id, "PIX-KIT", pixel.id, placaUn)).rejects.toThrow(/opção de venda/i);
    await expect(ligar(id, "PIX-KIT", pixel.id, null)).rejects.toThrow(/opção de venda/i);
    expect(await db.productAlias.count()).toBe(0);
  });

  it("ligar não muda preço, custo nem estoque", async () => {
    const antes = [await db.productCost.count(), await db.inventoryMovement.count(), await db.priceHistory.count()];
    const id = await previa([linha({ line: "2000000000000006" })]);
    await ligar(id, "PIX-KIT", pixel.id, kit1000);
    await Imp.applyMercadoLivreSales(admin, id);
    expect([await db.productCost.count(), await db.inventoryMovement.count(), await db.priceHistory.count()]).toEqual(antes);
  });
});

describe("R-229 — a prévia é recalculada no servidor", () => {
  it("vínculo trocado depois que o dono viu a prévia: recusa e nada é gravado", async () => {
    const id = await previa([linha({ line: "2000000000000007", title: "Pixel P3.9 outdoor" })]);   // sem tamanho no anúncio: a troca não muda o identificador
    await ligar(id, "PIX-KIT", pixel.id, kit1000);
    const vista = (await Imp.getSalesPreview(admin, id)).fingerprint;
    await db.productAlias.update({ where: { alias: "PIX-KIT" }, data: { offerId: un } });
    await expect(Imp.applyMercadoLivreSales(admin, id, { seen: vista })).rejects.toThrow(/mudou/);
    expect(await db.channelOrder.count()).toBe(0);
    await Imp.applyMercadoLivreSales(admin, id, { seen: (await Imp.getSalesPreview(admin, id)).fingerprint });
    expect(await db.channelOrderItem.findFirstOrThrow()).toMatchObject({ offerId: un, baseUnits: 1 });
  });

  it("duas prévias do mesmo arquivo aplicadas juntas: uma entra, a outra é recusada; nada em dobro", async () => {
    await db.productAlias.create({ data: { alias: "PIX-KIT", productId: pixel.id, offerId: kit1000, source: "manual", status: "resolved" } });
    const rows = [linha({ line: "2000000000000008" })];
    const [x, y] = [await previa(rows), await previa(rows)];
    const r = await Promise.allSettled([Imp.applyMercadoLivreSales(admin, x), Imp.applyMercadoLivreSales(admin, y)]);
    expect(r.filter((i) => i.status === "fulfilled")).toHaveLength(1);
    expect((r.find((i) => i.status === "rejected") as PromiseRejectedResult).reason.message).toMatch(/mudou/);
    expect(await db.channelOrder.count()).toBe(1);
    expect(await db.channelOrderItem.count()).toBe(1);
  });

  it("arquivo reenviado não duplica", async () => {
    await db.productAlias.create({ data: { alias: "PIX-KIT", productId: pixel.id, offerId: kit1000, source: "manual", status: "resolved" } });
    const rows = [linha({ line: "2000000000000009" })];
    await Imp.applyMercadoLivreSales(admin, await previa(rows));
    const de_novo = await previa(rows);
    expect((await Imp.getSalesPreview(admin, de_novo)).counts).toMatchObject({ ready: 0, duplicated: 1 });
    await Imp.applyMercadoLivreSales(admin, de_novo);
    expect(await db.channelOrder.count()).toBe(1);
  });
});

describe("R-229 — custo de vendas anteriores ao primeiro custo", () => {
  const antigas = () => [linha({ line: "2000000000000010", date: "2026-09-10" })];
  beforeEach(async () => { await db.productAlias.create({ data: { alias: "PIX-KIT", productId: pixel.id, offerId: kit1000, source: "manual", status: "resolved" } }); });

  it("'usar o custo de hoje' grava marcado como estimado, sem criar vigência; o Financeiro diz 'estimado'; desfazer remove tudo", async () => {
    const vigencias = await db.productCost.count();
    const id = await previa(antigas());
    expect((await Imp.getSalesPreview(admin, id)).counts.oldCostItems).toBe(1);
    await Imp.applyMercadoLivreSales(admin, id, { oldCost: "today" });
    expect(await db.channelOrderItem.findFirstOrThrow()).toMatchObject({ unitCostSnapshotCents: 10, costEstimated: true });
    expect(await db.productCost.count()).toBe(vigencias);
    const k = await Fin.getKpis(admin, periodo);
    expect(k).toMatchObject({ costCents: 10_000, profitEstimated: true, ordersWithEstimatedCost: 1 });
    expect((await Fin.getSeries(admin, periodo))[0].estimatedOrders).toBe(1);
    expect((await Fin.getProductPerformance(admin, periodo)).topByRevenue[0].costEstimated).toBe(true);
    await Imp.rollbackImport(admin, id);
    expect(await db.channelOrderItem.count()).toBe(0);
    expect((await Fin.getKpis(admin, periodo)).ordersWithEstimatedCost).toBe(0);
  });

  it("'deixar sem custo' (e o padrão do serviço) grava NULL, sem marca", async () => {
    await Imp.applyMercadoLivreSales(admin, await previa(antigas()));
    expect(await db.channelOrderItem.findFirstOrThrow()).toMatchObject({ unitCostSnapshotCents: null, costEstimated: false });
    expect((await Fin.getKpis(admin, periodo)).costCents).toBeNull();
  });

  it("produto sem custo nenhum continua desconhecido e a prévia diz qual é", async () => {
    await db.productAlias.create({ data: { alias: "SEM", productId: semCusto.id, offerId: semCustoUn, source: "manual", status: "resolved" } });
    const id = await previa([linha({ line: "2000000000000011", sku: "SEM", title: "Peça" })]);
    const v = await Imp.getSalesPreview(admin, id);
    expect(v.noCostProducts).toEqual(["Peça sem custo de teste"]);
    expect(v.counts.oldCostItems).toBe(0);
    await Imp.applyMercadoLivreSales(admin, id, { oldCost: "today" });
    expect(await db.channelOrderItem.findFirstOrThrow()).toMatchObject({ unitCostSnapshotCents: null, costEstimated: false });
  });
});

describe("R-229 — a mesma venda pelo número do pacote e pelo do pedido (R-163)", () => {
  const PACOTE = "2000000000009000"; const PEDIDO = "2000000000009001";
  const jaNoFinanceiro = (externalOrderId: string) => db.channelOrder.create({ data: { channelId: canal, externalOrderId, orderedAt: new Date("2026-10-10T12:00:00-03:00"), grossCents: 30_000, importedFrom: "spreadsheet" } });
  const espelho = () => db.marketplaceOrder.create({ data: { channelId: canal, externalOrderId: PEDIDO, packId: PACOTE, status: "paid", orderedAt: new Date(), externalUpdatedAt: new Date(), lastFetchedAt: new Date() } });
  beforeEach(async () => { await db.productAlias.create({ data: { alias: "PIX-KIT", productId: pixel.id, offerId: kit1000, source: "manual", status: "resolved" } }); });
  const contagem = async (rows: Imp.SalesRow[]) => (await Imp.getSalesPreview(admin, await previa(rows))).counts;

  it("planilha do pacote traz o número do pedido: reconhece o pedido já registrado", async () => {
    await jaNoFinanceiro(PEDIDO);
    expect(await contagem([linha({ line: `${PACOTE}-A`, ref: PEDIDO })])).toMatchObject({ ready: 0, duplicated: 1 });
  });
  it("pelo espelho da API, nos dois sentidos", async () => {
    await espelho(); await jaNoFinanceiro(PEDIDO);
    expect(await contagem([linha({ line: PACOTE })])).toMatchObject({ ready: 0, duplicated: 1 });
    await db.channelOrder.deleteMany({}); await jaNoFinanceiro(PACOTE);
    expect(await contagem([linha({ line: PEDIDO })])).toMatchObject({ ready: 0, duplicated: 1 });
  });
  it("leitura da API que informa o pacote: reconhece o que veio da planilha", async () => {
    await jaNoFinanceiro(PACOTE);
    expect(await contagem([linha({ line: PEDIDO, ref: PACOTE })])).toMatchObject({ ready: 0, duplicated: 1 });
  });
  it("dois pedidos no mesmo pacote, lidos pela API: o segundo não some por causa do primeiro", async () => {
    await espelho(); await db.marketplaceOrder.create({ data: { channelId: canal, externalOrderId: "2000000000009777", packId: PACOTE, status: "paid", orderedAt: new Date(), externalUpdatedAt: new Date(), lastFetchedAt: new Date() } });
    await jaNoFinanceiro(PEDIDO);
    expect(await contagem([linha({ line: "2000000000009777", ref: PACOTE })])).toMatchObject({ ready: 1, duplicated: 0 });
  });
  it("sem ligação conhecida entre os números, entra normalmente", async () => {
    await jaNoFinanceiro(PEDIDO);
    expect(await contagem([linha({ line: "2000000000009555" })])).toMatchObject({ ready: 1, duplicated: 0 });
  });
});

describe("r263 A-1 — o mesmo código em anúncios de tamanhos diferentes", () => {
  const de = (n: string, title: string, extra: Partial<Imp.SalesRow> = {}) => linha({ line: n, sku: "7890000000001", title, ...extra });
  const c100 = "7890000000001 · 100 un", c1000 = "7890000000001 · 1000 un";

  it("uma ligação por tamanho; cada venda entra com as suas unidades", async () => {
    const id = await previa([de("2000000000007001", "Kit 100 pixel P3.9"), de("2000000000007002", "Kit 1000 pixel P3.9")]);
    const v = await Imp.getSalesPreview(admin, id);
    expect(v.counts).toMatchObject({ ready: 0, needsLink: 2 });
    expect(v.groups.map((g) => g.code).sort()).toEqual([c100, c1000]);
    await ligar(id, c100, pixel.id, un);
    await ligar(id, c1000, pixel.id, kit1000);
    await Imp.applyMercadoLivreSales(admin, id);
    expect((await db.channelOrderItem.findMany({ orderBy: { baseUnits: "asc" } })).map((i) => i.baseUnits)).toEqual([1, 1000]);
  });

  it("vínculo do código feito para um tamanho não vale para outro, mesmo em outro arquivo", async () => {
    await ligar(await previa([de("2000000000007003", "Kit 1000 pixel P3.9")]), "7890000000001", pixel.id, kit1000);
    const outra = await previa([de("2000000000007004", "Kit 100 pixel P3.9")]);
    const v = await Imp.getSalesPreview(admin, outra);
    expect(v.counts).toMatchObject({ ready: 0, needsLink: 1 });
    expect(v.groups[0].code).toBe(c100);
    // e o tamanho já ligado continua reconhecido
    expect((await Imp.getSalesPreview(admin, await previa([de("2000000000007005", "Kit 1000 pixel P3.9")]))).counts.ready).toBe(1);
  });

  it("os títulos diferentes do mesmo código aparecem todos; sufixo de composição de kit não vira tamanho", async () => {
    const id = await previa([de("2000000000007006", "Pcb P3.9 Indoor"), de("2000000000007007", "Pcb  P3.9 Indoor (Kit Pcb P3.9: 1 Pcb + 100 Pixels)"), de("2000000000007008", "Pcb P3.9 Indoor 5v", { variation: "Voltagem : 5V" })]);
    const v = await Imp.getSalesPreview(admin, id);
    expect(v.groups).toHaveLength(1);
    expect(v.groups[0]).toMatchObject({ code: "7890000000001", orders: 3, sizeWarning: null });
    expect(v.groups[0].titles).toHaveLength(3);
  });

  it("tamanho que não dá para decidir exige a escolha; ligação com outro tamanho é avisada", async () => {
    await db.productAlias.create({ data: { alias: "7890000000001", productId: pixel.id, offerId: kit1000, source: "manual", status: "resolved" } });
    const id = await previa([de("2000000000007009", "Kit 100 ou 1000 pixel")]);
    expect((await Imp.getSalesPreview(admin, id)).counts).toMatchObject({ ready: 0, needsLink: 1 });
    const outro = await previa([de("2000000000007010", "Kit 100 pixel")]);
    await ligar(outro, c100, pixel.id, kit1000);
    expect((await Imp.getSalesPreview(admin, outro)).groups[0].sizeWarning).toMatch(/100.*1\.000/);
  });
});

describe("r263 M-2 — devolvida depois de importada", () => {
  const fora = (sale: string, extra: Partial<Imp.ExcludedSale> = {}): Imp.ExcludedSale => ({ sale, date: "2026-10-10", reason: "Devolução", group: "cancelada", title: "Peça", ...extra });

  it("a prévia diz quais canceladas ou devolvidas já estão no Financeiro, e não apaga nada", async () => {
    await db.channelOrder.create({ data: { channelId: canal, externalOrderId: "2000000000008001", orderedAt: new Date(), importedFrom: "spreadsheet", grossCents: 100 } });
    await db.channelOrder.create({ data: { channelId: canal, externalOrderId: "2000000000008002", orderedAt: new Date(), importedFrom: "spreadsheet", grossCents: 100 } });
    const id = (await Imp.previewMercadoLivreSales(admin, "relatorio.xlsx", [], { excluded: [
      fora("2000000000008001"), fora("2000000000008009", { refs: ["2000000000008002"] }),   // pacote: registrado pelo nº do pedido
      fora("2000000000008003"), fora("2000000000008001x", { group: "pendente" })] })).importId;
    expect((await Imp.getSalesPreview(admin, id)).returnedInBooks).toEqual(["2000000000008001", "2000000000008009"]);
    expect(await db.channelOrder.count()).toBe(2);
  });
});

describe("r263 M-3 — 'estimado' em toda tela que mostra esse lucro", () => {
  const filtro = { periodo: "personalizado", de: "2026-09-01", ate: "2026-10-31", canal: "all" };

  it("canais, canal, desempenho de produtos, produto, indicadores e gráfico levam a marca; custo de verdade não", async () => {
    const real = await previa([linha({ line: "2000000000009001", sku: "R229-PIX", title: "Peça 1 un" })]);
    await ligar(real, "R229-PIX", pixel.id, un);
    await Imp.applyMercadoLivreSales(admin, real);
    const vazio = await An.getChannelsOverview(admin, filtro);
    expect(vazio.current.total.orders).toBe(1);
    expect([vazio.current.total.costEstimated, vazio.current.mercado_livre.costEstimated]).toEqual([false, false]);

    await db.channelOrderItem.updateMany({ data: { costEstimated: true } });
    const canais = await An.getChannelsOverview(admin, filtro);
    expect([canais.current.total.costEstimated, canais.current.mercado_livre.costEstimated, canais.current.site.costEstimated]).toEqual([true, true, false]);
    const um = await An.getChannelDetail(admin, "mercado_livre", filtro);
    expect(um.money.costEstimated).toBe(true);
    expect(um.topProducts[0].costEstimated).toBe(true);
    expect((await An.compareProducts(admin, filtro)).rows.find((p) => p.productId === pixel.id)!.costEstimated).toBe(true);
    expect((await An.compareProducts(admin, filtro)).rows.find((p) => p.productId === placa.id)?.costEstimated ?? false).toBe(false);
    expect((await An.getProductAnalytics(admin, pixel.id, filtro)).current.sales.costEstimated).toBe(true);
    expect((await getProductSummary(admin, pixel.id))!.sales!.costEstimated).toBe(true);
    expect((await getProductSummary(admin, placa.id))!.sales!.costEstimated).toBe(false);
    const lucro = await getMetricDrill(admin, "lucro", filtro);
    expect(lucro.current.estimatedCostLines).toBe(1);
    expect(lucro.rows[0].costEstimated).toBe(true);
    const graficos = (await getBusinessOverview(admin, filtro)).charts!;
    expect(graficos.current.filter((p) => p.costEstimated).map((p) => p.orders)).toEqual([1]);
  });
});

describe("r263 — ligar em outra aba e aviso de sem custo", () => {
  it("B-4: ligar enquanto a importação está sendo aplicada não apaga o resultado dela", async () => {
    const id = await previa([linha({ line: "2000000000009101" })]);
    let ligacao!: Promise<unknown>;
    await db.$transaction(async (tx) => {                                             // a outra aba: segura a linha, como a aplicação
      await tx.$queryRaw`SELECT id FROM imports WHERE id = ${id}::uuid FOR UPDATE`;
      ligacao = ligar(id, "PIX-KIT", pixel.id, kit1000).then(() => "ligou", (e: Error) => e.message);
      await new Promise((ok) => setTimeout(ok, 700));
      await tx.import.update({ where: { id }, data: { status: "applied", summary: { created: { channelOrders: ["x"], items: 1 } } } });
    }, { timeout: 15_000 });
    expect(await ligacao).toMatch(/já foi aplicada/);
    expect((await db.import.findUniqueOrThrow({ where: { id } })).summary).toEqual({ created: { channelOrders: ["x"], items: 1 } });
    expect(await db.productAlias.count()).toBe(0);
  });

  it("N-4: 'sem custo cadastrado' só conta o que vai entrar", async () => {
    await db.productAlias.create({ data: { alias: "SEM", productId: semCusto.id, offerId: semCustoUn, source: "manual", status: "resolved" } });
    await db.channelOrder.create({ data: { channelId: canal, externalOrderId: "2000000000009102", orderedAt: new Date(), importedFrom: "spreadsheet", grossCents: 100 } });
    const sem = { sku: "SEM", title: "Peça" };
    const id = await previa([linha({ line: "2000000000009102", ...sem }),            // já importada
      linha({ line: "2000000000009103-A", ...sem }), linha({ line: "2000000000009103-B", sku: "NOVO", title: "Outra" })]);   // falta ligar
    expect((await Imp.getSalesPreview(admin, id)).noCostProducts).toEqual([]);
    const entra = await previa([linha({ line: "2000000000009104", ...sem })]);
    expect((await Imp.getSalesPreview(admin, entra)).noCostProducts).toEqual(["Peça sem custo de teste"]);
  });
});

describe("r263b M-5 — a ligação confirmada para 'tamanho não informado' vale no arquivo seguinte", () => {
  let p: string; let um: string; let cem: string;
  beforeAll(async () => { const x = await produto("R229-M5", "Pixel avulso ou kit de teste", [["Unidade", 1], ["Kit com 100", 100]]); p = x.p.id; [um, cem] = x.ids; });
  const de = (n: string, title: string) => linha({ line: n, sku: "X1", title });
  const semTamanho = "X1 · tamanho não informado";

  it.each([["com X1 já ligado ao kit de 100", true], ["sem ligação do X1 puro", false]])("%s", async (_, ligado) => {
    if (ligado) await db.productAlias.create({ data: { alias: "X1", productId: p, offerId: cem, source: "manual", status: "resolved" } });
    const primeiro = await previa([de("2000000000009501", "Kit 100 pixel"), de("2000000000009502", "Pixel avulso")]);
    await ligar(primeiro, semTamanho, p, um);
    const segundo = await previa([de("2000000000009503", "Pixel avulso")]);
    const v = await Imp.getSalesPreview(admin, segundo);
    expect(v.counts).toMatchObject({ ready: 1, needsLink: 0 });
    expect(v.groups[0]).toMatchObject({ code: semTamanho, packQty: 1 });
    await Imp.applyMercadoLivreSales(admin, segundo);
    expect(await db.channelOrderItem.findFirstOrThrow()).toMatchObject({ offerId: um, baseUnits: 1 });
  });
});
