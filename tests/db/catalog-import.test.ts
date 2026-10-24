/**
 * PLANILHA DE PRODUTOS (docs/03-funcionalidades/IMPORTAR_PRODUTOS_PLANILHA.md §10) — só dados de TESTE (SKUs `TPL-…`).
 * Prova: prévia não muda nada; aplicação em uma transação com as regras do painel; permissões por coluna; mudança grande pede
 * confirmação; prévia velha/alterada não aplica; clique duplo aplica uma vez; desfazer compensa e não passa por cima do que mudou depois.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import { createProduct, setProductStatus, addImage } from "@/modules/products/products.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { costAt, setProductCost } from "@/modules/costs/costs.service";
import { getStock, recordInventoryCount, recordMovement } from "@/modules/inventory/inventory.service";
import * as C from "@/modules/imports/catalog-import.service";
import { parseCsv } from "@/lib/csv";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000c5a01", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const estoque: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000c5a02", roles: ["estoque"], permissions: [...roles.estoque] };
const atend: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000c5a03", roles: ["atendimento"], permissions: [...roles.atendimento] };

const HEAD = "sku;nome;categoria;marca;qtd_por_pacote;preco_site;custo_por_peca;estoque_contado;peso_g;altura_cm;largura_cm;comprimento_cm;gtin;resumo;garantia;prazo_dias;estoque_minimo;forma_de_venda";
type R = Partial<Record<"sku" | "nome" | "categoria" | "marca" | "qtd_por_pacote" | "preco_site" | "custo_por_peca" | "estoque_contado" | "peso_g" | "altura_cm" | "largura_cm" | "comprimento_cm" | "gtin" | "resumo" | "garantia" | "prazo_dias" | "estoque_minimo" | "forma_de_venda", string>>;
const csv = (rows: R[]) => [HEAD, ...rows.map((r) => HEAD.split(";").map((k) => { const v = r[k as keyof R] ?? ""; return /[;"\n]/.test(v) ? `"${v.replace(/"/g, "\"\"")}"` : v; }).join(";"))].join("\r\n");
const bytes = (s: string) => new TextEncoder().encode(s);
const preview = (rows: R[], user = admin) => C.previewCatalogImport(user, "teste.csv", bytes(csv(rows)));
const report = (id: string) => C.getCatalogImportReport(admin, id);
const rowOf = async (id: string, sku: string) => (await report(id)).rows.find((r) => r.sku === sku)!;
const site = () => db.salesChannel.findUniqueOrThrow({ where: { code: "site" } });
const priceOf = async (sku: string, pack: number) => (await db.channelPrice.findFirst({ where: { channelId: (await site()).id, offer: { packQty: pack, product: { sku } } } }))?.regularPriceCents ?? null;
const domainCounts = async () => ({ products: await db.product.count(), offers: await db.productOffer.count(), prices: await db.channelPrice.count(), history: await db.priceHistory.count(),
  costs: await db.productCost.count(), movements: await db.inventoryMovement.count() });

let catId = ""; let pA = ""; let pB = "";

/** Produtos de teste: TPL-A (rascunho, opção 100, preço 80,00, custo 0,50, estoque 1000) e TPL-B (na loja, Unidade a 10,00, custo 2,00). */
async function fixtures() {
  await db.$executeRawUnsafe(`DELETE FROM settings WHERE key = 'catalog_import.enabled'`);
  const cat = await db.category.create({ data: { name: "Lâmpadas de Teste", slug: `lampadas-teste-${Date.now()}` } });
  catId = cat.id;
  const a = await createProduct(admin, { sku: `TPL-A`, name: "Produto de teste A", kind: "simple" });
  pA = a.id;
  const offA = await db.productOffer.findFirstOrThrow({ where: { productId: a.id } });
  await db.productOffer.update({ where: { id: offA.id }, data: { packQty: 100, label: "100 unidades" } });
  await setChannelPrice(admin, { channelCode: "site", offerId: offA.id, regularPriceCents: 8000 });
  await setProductCost(admin, { productId: a.id, unitCostCents: 50 });
  await recordMovement(admin, { productId: a.id, type: "in_", quantity: 1000, note: "teste" });
  const b = await createProduct(admin, { sku: `TPL-B`, name: "Produto de teste B", kind: "simple", weightGrams: 100, heightMm: 10, widthMm: 10, lengthMm: 10, categoryId: cat.id });
  pB = b.id;
  const offB = await db.productOffer.findFirstOrThrow({ where: { productId: b.id } });
  await setChannelPrice(admin, { channelCode: "site", offerId: offB.id, regularPriceCents: 1000 });
  await setProductCost(admin, { productId: b.id, unitCostCents: 200 });
  await addImage(admin, b.id, { url: "/uploads/teste.png" });
  await setProductStatus(admin, b.id, "active");
}

beforeAll(() => { process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me"; });
// cada teste parte do mesmo estado (movimento de estoque e histórico de preço são imutáveis: limpa-se só por TRUNCATE, no banco _test)
beforeEach(async () => { await truncateAll(); await runSeed(); await fixtures(); });
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("planilha de produtos — prévia", () => {
  it("permissão: sem products.write não faz prévia; o papel Estoque não muda custo (linha com erro); sem costs.read o download não leva custo", async () => {
    await expect(preview([{ sku: "TPL-A", preco_site: "90,00" }], atend)).rejects.toThrow(ForbiddenError);
    const p = await preview([{ sku: "TPL-A", custo_por_peca: "0,60" }], estoque);
    expect((await rowOf(p.importId, "TPL-A")).errors.join(" ")).toMatch(/permissão para alterar custo/);
    const semCusto = await C.exportCatalogCsv({ ...estoque, permissions: ["products.read"] });
    expect(parseCsv(semCusto.content).header).not.toContain("custo_por_peca");
    expect(parseCsv((await C.exportCatalogCsv(admin)).content).header).toContain("custo_por_peca");
  });

  it("a prévia não muda produto, opção, preço, histórico, custo nem estoque — grava só a prévia e a auditoria", async () => {
    const antes = await domainCounts();
    const p = await preview([{ sku: "TPL-A", preco_site: "90,00", custo_por_peca: "0,55", estoque_contado: "900", nome: "Produto de teste A2" },
      { sku: "TPL-NOVO", nome: "Produto novo de teste", qtd_por_pacote: "100", preco_site: "50,00" }]);
    expect(await domainCounts()).toEqual(antes);
    expect(p.counts).toMatchObject({ rows: 2, newProducts: 1, changedProducts: 1, prices: 2, costs: 1, stock: 1, errorRows: 0 });
    const a = await rowOf(p.importId, "TPL-A");
    expect(a.kind).toBe("muda");
    expect(a.changes.map((c) => `${c.label}: ${c.before} → ${c.after}`)).toEqual(expect.arrayContaining([
      "Nome: Produto de teste A → Produto de teste A2", expect.stringMatching(/^Custo por peça: R\$\s0,50 → R\$\s0,55 \(\+10%\)$/),
      "Estoque (contagem): 1000 → 900 (-100)", expect.stringMatching(/^Preço \(100 unidades\): R\$\s80,00 → R\$\s90,00 \(\+13%\)$/)]));
    expect((await rowOf(p.importId, "TPL-NOVO")).kind).toBe("novo");
    expect(await db.auditLog.count({ where: { action: "import.previewed", entityId: p.importId } })).toBe(1);
  });

  it("erros por linha: preço zero, valor ambíguo (R-144), custo zero, categoria inexistente, código de barras do Excel, fórmula, linha de exemplo, nome diferente no mesmo produto", async () => {
    const p = await preview([
      { sku: "TPL-A", preco_site: "0" },
      { sku: "TPL-B", preco_site: "1.234" },
      { sku: "TPL-C", nome: "Produto C de teste", custo_por_peca: "0,00" },
      { sku: "TPL-D", nome: "Produto D de teste", categoria: "Não existe" },
      { sku: "TPL-E", nome: "Produto E de teste", gtin: "7,89123E+12" },
      { sku: "TPL-F", nome: "=HYPERLINK(\"http://x\";\"clique\")" },
      { sku: "EXEMPLO-APAGUE", nome: "Linha de exemplo" },
      { sku: "TPL-G", nome: "Nome um", qtd_por_pacote: "1" }, { sku: "TPL-G", nome: "Nome dois", qtd_por_pacote: "10" },
    ]);
    const err = async (sku: string) => (await rowOf(p.importId, sku)).errors.join(" ");
    expect(await err("TPL-A")).toMatch(/maior que zero/);
    expect(await err("TPL-B")).toMatch(/vírgula para os centavos/);
    expect(await err("TPL-C")).toMatch(/maior que zero/);
    expect(await err("TPL-D")).toMatch(/não existe/);
    expect(await err("TPL-E")).toMatch(/Excel converteu/);
    expect(await err("TPL-F")).toMatch(/fórmula/);
    expect(await err("EXEMPLO-APAGUE")).toMatch(/linha de exemplo/);
    expect(await err("TPL-G")).toMatch(/valores diferentes/);
    expect(p.counts.errorRows).toBe(9);
    await expect(C.applyCatalogImport(admin, p.importId)).rejects.toThrow(/Nada a aplicar/);
  });

  it("qtd_por_pacote vazia: produto com UMA opção = essa opção; com várias, erro pedindo a quantidade (nunca cria opção por engano)", async () => {
    const p = await preview([{ sku: "TPL-A", preco_site: "82,00" }]);
    expect((await rowOf(p.importId, "TPL-A")).changes.map((c) => c.label)).toEqual(["Preço (100 unidades)"]);
    await db.productOffer.create({ data: { productId: pA, label: "500 unidades", packQty: 500 } });
    const p2 = await preview([{ sku: "TPL-A", preco_site: "82,00" }]);
    expect((await rowOf(p2.importId, "TPL-A")).errors.join(" ")).toMatch(/tem 2 opções de venda/);
  });

  it("texto provisório não entra em produto NA LOJA; arquivo com coluna desconhecida é recusado inteiro", async () => {
    const p = await preview([{ sku: "TPL-B", nome: "Produto [CONFIRMAR_NOME]" }]);
    expect((await rowOf(p.importId, "TPL-B")).errors.join(" ")).toMatch(/texto provisório/);
    await expect(C.previewCatalogImport(admin, "x.csv", bytes("sku;preco\nTPL-A;10,00"))).rejects.toThrow(/desconhecida.*preco/);
  });

  it("kit: custo e estoque são das peças (erro); contagem menor que o reservado é erro", async () => {
    const kit = await createProduct(admin, { sku: "TPL-KIT", name: "Kit de teste", kind: "bundle" });
    await db.bundleItem.create({ data: { bundleProductId: kit.id, componentProductId: pA, quantity: 2 } });
    await db.stockReservation.create({ data: { productId: pA, quantity: 300, expiresAt: new Date(Date.now() + 3600_000) } });
    const p = await preview([{ sku: "TPL-KIT", custo_por_peca: "1,00" }, { sku: "TPL-A", estoque_contado: "200" }]);
    expect((await rowOf(p.importId, "TPL-KIT")).errors.join(" ")).toMatch(/kit é a soma das peças/);
    expect((await rowOf(p.importId, "TPL-A")).errors.join(" ")).toMatch(/menor que o reservado/);
    const p2 = await preview([{ sku: "TPL-KIT", estoque_contado: "5" }]);
    expect((await rowOf(p2.importId, "TPL-KIT")).errors.join(" ")).toMatch(/conte as peças/);
    await db.stockReservation.deleteMany({ where: { productId: pA } });
    await db.bundleItem.deleteMany({ where: { bundleProductId: kit.id } });
  });
});

describe("planilha de produtos — aplicar", () => {
  it("aplica tudo numa transação pelas regras do painel: produto novo em RASCUNHO, preço com histórico 'import', custo em vigência nova, estoque por contagem", async () => {
    const p = await preview([
      { sku: "TPL-A", preco_site: "90,00", custo_por_peca: "0,55", estoque_contado: "900", nome: "Produto de teste A2", altura_cm: "3,5" },
      { sku: "TPL-NOVO", nome: "Produto novo de teste", categoria: "lâmpadas de teste", qtd_por_pacote: "100", preco_site: "50,00", custo_por_peca: "0,20", estoque_contado: "5000" },
      { sku: "TPL-NOVO", qtd_por_pacote: "500", preco_site: "200,00" },
    ]);
    const r = await C.applyCatalogImport(admin, p.importId);
    expect(r).toMatchObject({ products: 2, created: 1, prices: 3, costs: 2, stock: 2 });
    const a = await db.product.findUniqueOrThrow({ where: { id: pA } });
    expect(a).toMatchObject({ name: "Produto de teste A2", heightMm: 35 });
    expect(await priceOf("TPL-A", 100)).toBe(9000);
    const hist = await db.priceHistory.findFirstOrThrow({ where: { productId: pA }, orderBy: { changedAt: "desc" } });
    expect(hist).toMatchObject({ reason: "import", newCents: 9000, oldCents: 8000 });
    const custos = await db.productCost.findMany({ where: { productId: pA }, orderBy: { validFrom: "asc" } });
    expect(custos.map((c) => [c.unitCostCents, c.validTo === null, c.source, c.importId])).toEqual([[50, false, "manual", null], [55, true, "spreadsheet", p.importId]]);
    expect((await getStock(pA)).onHand).toBe(900);
    expect(await db.inventoryMovement.findFirstOrThrow({ where: { productId: pA, importId: p.importId } })).toMatchObject({ type: "inventory_count", quantity: -100 });
    const novo = await db.product.findUniqueOrThrow({ where: { sku: "TPL-NOVO" }, include: { offers: { orderBy: { packQty: "asc" } } } });
    expect(novo).toMatchObject({ status: "draft", categoryId: catId });
    expect(novo.offers.map((o) => [o.packQty, o.label, o.isDefault, o.isActive])).toEqual([[100, "100 unidades", true, true], [500, "500 unidades", false, true]]);
    expect(await priceOf("TPL-NOVO", 500)).toBe(20000);
    expect(await costAt(novo.id)).toBe(20);
    expect((await getStock(novo.id)).onHand).toBe(5000);
    expect((await db.import.findUniqueOrThrow({ where: { id: p.importId } })).status).toBe("applied");
    for (const action of ["import.applied", "product.created", "price.updated", "product.cost.set", "inventory.count.recorded", "product.updated"])
      expect(await db.auditLog.count({ where: { action, createdAt: { gte: new Date(Date.now() - 60_000) } } }), action).toBeGreaterThan(0);
  });

  it("mudança grande (> 30%) e preço abaixo do custo pedem a confirmação extra", async () => {
    const p = await preview([{ sku: "TPL-A", preco_site: "40,00" }, { sku: "TPL-B", custo_por_peca: "12,00" }]);
    expect(p.counts.big).toBeGreaterThanOrEqual(2);
    expect((await rowOf(p.importId, "TPL-B")).warnings.join(" ")).toMatch(/ABAIXO do custo/);
    await expect(C.applyCatalogImport(admin, p.importId)).rejects.toThrow(/Conferi/);
    expect(await priceOf("TPL-A", 100)).toBe(8000);
    await C.applyCatalogImport(admin, p.importId, { confirmBig: true });
    expect(await priceOf("TPL-A", 100)).toBe(4000);
  });

  it("produto publicado entre a prévia e o 'Aplicar': a opção nova entra DESATIVADA mesmo assim (A5)", async () => {
    const p = await preview([{ sku: "TPL-A", qtd_por_pacote: "10", preco_site: "9,00" }]);
    await db.product.update({ where: { id: pA }, data: { status: "active" } });
    await C.applyCatalogImport(admin, p.importId);
    expect(await db.productOffer.findFirstOrThrow({ where: { productId: pA, packQty: 10 } })).toMatchObject({ isActive: false });
  });

  it("papel Estoque: baixa (com custo, que ele vê) e reenvia sem mexer = sem erro; só MUDAR o custo é recusado (A3)", async () => {
    const out = await C.exportCatalogCsv(estoque);
    const p = await C.previewCatalogImport(estoque, out.fileName, bytes(out.content));
    expect(p.counts.errorRows).toBe(0);
    const p2 = await preview([{ sku: "TPL-A", custo_por_peca: "0,50", estoque_contado: "1000" }], estoque);
    expect((await rowOf(p2.importId, "TPL-A")).errors).toEqual([]);
  });

  it("quem não vê custo não lê o custo nos avisos da prévia (A6)", async () => {
    const semCusto: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000c5a04", roles: [], permissions: ["products.read", "products.write"] };
    const p = await preview([{ sku: "TPL-B", preco_site: "1,00" }], semCusto);
    const r = (await C.getCatalogImportReport(semCusto, p.importId)).rows.find((x) => x.sku === "TPL-B")!;
    expect(r.warnings.join(" ")).not.toMatch(/custo|margem/i);
    expect((await rowOf(p.importId, "TPL-B")).warnings.join(" ")).toMatch(/ABAIXO do custo/);   // admin vê
  });

  it("opção nova num produto NA LOJA entra desativada", async () => {
    const p = await preview([{ sku: "TPL-B", qtd_por_pacote: "10", preco_site: "95,00" }]);
    expect((await rowOf(p.importId, "TPL-B")).warnings.join(" ")).toMatch(/DESATIVADA/);
    await C.applyCatalogImport(admin, p.importId);
    expect(await db.productOffer.findFirstOrThrow({ where: { productId: pB, packQty: 10 } })).toMatchObject({ isActive: false, label: "10 unidades" });
  });

  it("clique duplo / duas abas: dois 'Aplicar' ao mesmo tempo aplicam UMA vez", async () => {
    const p = await preview([{ sku: "TPL-A", preco_site: "85,00", estoque_contado: "1100" }]);
    const r = await Promise.allSettled([C.applyCatalogImport(admin, p.importId), C.applyCatalogImport(admin, p.importId)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(String((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason?.message)).toMatch(/já foi aplicada/);
    expect(await db.inventoryMovement.count({ where: { importId: p.importId } })).toBe(1);
    expect((await getStock(pA)).onHand).toBe(1100);
  });

  it("prévia velha não aplica: preço mudado no painel depois da prévia → NADA é aplicado (nem as outras linhas)", async () => {
    const p = await preview([{ sku: "TPL-A", nome: "Não deve mudar" }, { sku: "TPL-B", preco_site: "11,00" }]);
    const offB = await db.productOffer.findFirstOrThrow({ where: { productId: pB } });
    await setChannelPrice(admin, { channelCode: "site", offerId: offB.id, regularPriceCents: 1050 });
    await expect(C.applyCatalogImport(admin, p.importId)).rejects.toThrow(/mudou desde a prévia/);
    expect((await db.product.findUniqueOrThrow({ where: { id: pA } })).name).toBe("Produto de teste A");
    expect(await priceOf("TPL-B", 1)).toBe(1050);
    expect((await db.import.findUniqueOrThrow({ where: { id: p.importId } })).status).toBe("validated");
  });

  it("estoque mexido por pedido entre a prévia e o 'Aplicar' → para tudo; prévia com mais de 24 h → recusada", async () => {
    const p = await preview([{ sku: "TPL-A", estoque_contado: "1200" }]);
    await recordMovement(admin, { productId: pA, type: "out", quantity: 1, note: "venda de teste" });
    await expect(C.applyCatalogImport(admin, p.importId)).rejects.toThrow(/estoque.*mudou desde a prévia/i);
    const p2 = await preview([{ sku: "TPL-A", preco_site: "81,00" }]);
    await db.import.update({ where: { id: p2.importId }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    await expect(C.applyCatalogImport(admin, p2.importId)).rejects.toThrow(/24 horas/);
  });

  it("B3: custo mudado no painel entre a prévia e o 'Aplicar' (só o preço estava na planilha) → nada aplica; a prévia nova mostra o aviso certo", async () => {
    const p = await preview([{ sku: "TPL-B", preco_site: "10,50" }]);
    await setProductCost(admin, { productId: pB, unitCostCents: 1200 });   // agora o novo preço fica ABAIXO do custo
    await expect(C.applyCatalogImport(admin, p.importId)).rejects.toThrow(/custo.*mudou desde a prévia/i);
    expect(await priceOf("TPL-B", 1)).toBe(1000);
  });

  it("B4: valores absurdos (preço acima de R$ 1 milhão, contagem acima de 1 bilhão) são ERRO na prévia, não erro de banco", async () => {
    const p = await preview([{ sku: "TPL-A", preco_site: "30.000.000,00" }, { sku: "TPL-B", estoque_contado: "3000000000" }]);
    expect((await rowOf(p.importId, "TPL-A")).errors.join(" ")).toMatch(/acima de R\$/);
    expect((await rowOf(p.importId, "TPL-B")).errors.join(" ")).toMatch(/até 1000000000/);
  });

  it("B7: queda grande de estoque na contagem (> 30%) também pede a confirmação extra", async () => {
    const p = await preview([{ sku: "TPL-A", estoque_contado: "10" }]);
    expect(p.counts.big).toBe(1);
    expect((await rowOf(p.importId, "TPL-A")).big).toBe(true);
  });

  it("B2: quem não vê custo não vê o item de margem na lista de mudanças grandes", async () => {
    const semCusto: SessionUser = { ...admin, id: "00000000-0000-4000-8000-0000000c5a05", roles: [], permissions: ["products.read", "products.write"] };
    await setProductCost(admin, { productId: pB, unitCostCents: 900 });
    const p = await preview([{ sku: "TPL-B", preco_site: "9,50" }], semCusto);   // custo 9,00 → margem 5% < mínimo 10%
    expect((await C.getCatalogImportReport(admin, p.importId)).bigItems.join(" ")).toMatch(/margem/);
    const rep = await C.getCatalogImportReport(semCusto, p.importId);
    expect(rep.bigItems.join(" ")).not.toMatch(/custo|margem/);
    expect(rep.hiddenBig).toBe(1);
  });

  it("chave de desligar: catalog_import.enabled = false recusa a prévia", async () => {
    await db.setting.create({ data: { key: "catalog_import.enabled", value: false, type: "boolean", group: "catalog", label: "Importação por planilha" } });
    await expect(preview([{ sku: "TPL-A", preco_site: "90,00" }])).rejects.toThrow(/desligada/);
  });
});

describe("planilha de produtos — desfazer e ida e volta", () => {
  it("desfazer compensa: preço anterior, custo em vigência nova, estoque com movimento inverso, campo de volta, produto novo arquivado", async () => {
    const p = await preview([{ sku: "TPL-A", preco_site: "90,00", custo_por_peca: "0,55", estoque_contado: "900", nome: "Produto de teste A2" },
      { sku: "TPL-NOVO", nome: "Produto novo de teste", preco_site: "50,00", custo_por_peca: "0,20", estoque_contado: "10" }]);
    await C.applyCatalogImport(admin, p.importId);
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped).toEqual([]);
    expect(await priceOf("TPL-A", 100)).toBe(8000);
    expect(await costAt(pA)).toBe(50);
    expect(await db.productCost.count({ where: { productId: pA } })).toBe(3);   // o passado não é reescrito
    expect((await getStock(pA)).onHand).toBe(1000);
    expect((await db.product.findUniqueOrThrow({ where: { id: pA } })).name).toBe("Produto de teste A");
    const novo = await db.product.findUniqueOrThrow({ where: { sku: "TPL-NOVO" } });
    expect(novo.status).toBe("archived");
    expect(await costAt(novo.id)).toBeNull();
    expect((await getStock(novo.id)).onHand).toBe(0);
    expect((await db.import.findUniqueOrThrow({ where: { id: p.importId } })).status).toBe("rolled_back");
    await expect(C.rollbackCatalogImport(admin, p.importId)).rejects.toThrow(/aplicada/);
  });

  it("desfazer NÃO passa por cima do que mudou depois da planilha", async () => {
    const p = await preview([{ sku: "TPL-A", preco_site: "90,00" }, { sku: "TPL-B", preco_site: "12,00" }]);
    await C.applyCatalogImport(admin, p.importId);
    const offB = await db.productOffer.findFirstOrThrow({ where: { productId: pB } });
    await setChannelPrice(admin, { channelCode: "site", offerId: offB.id, regularPriceCents: 1300 });
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-B: preço mudou depois/);
    expect(await priceOf("TPL-B", 1)).toBe(1300);
    expect(await priceOf("TPL-A", 100)).toBe(8000);
  });

  // autorrevisão Opus (A1): uma contagem do painel DEPOIS da planilha é a verdade da prateleira — o desfazer não pode somar a diferença antiga
  it("desfazer NÃO desfaz a contagem de estoque se houve outra contagem depois (A1)", async () => {
    const p = await preview([{ sku: "TPL-A", estoque_contado: "700" }]);
    await C.applyCatalogImport(admin, p.importId);
    await recordInventoryCount(admin, { productId: pA, counted: 550, note: "contagem do painel" });
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-A: estoque.*contado de novo/);
    expect((await getStock(pA)).onHand).toBe(550);
  });

  it("desfazer NÃO devolve texto provisório a produto que está na loja (A4)", async () => {
    await db.product.update({ where: { id: pB }, data: { name: "Produto [CONFIRMAR_NOME] B" } });   // legado: publicado antes da regra
    const p = await preview([{ sku: "TPL-B", nome: "Produto B definitivo" }]);
    await C.applyCatalogImport(admin, p.importId);
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-B: nome.*na loja/);
    expect((await db.product.findUniqueOrThrow({ where: { id: pB } })).name).toBe("Produto B definitivo");
  });

  // ---------------- revisão independente do #115 (M1, M2, B1–B8)
  it("M1: produto criado pela planilha e PUBLICADO depois — o desfazer não mexe em nada dele (preço, estoque, custo) e avisa", async () => {
    const p = await preview([{ sku: "TPL-NOVO", nome: "Produto novo de teste", preco_site: "39,90", custo_por_peca: "0,18", estoque_contado: "5000" }]);
    await C.applyCatalogImport(admin, p.importId);
    const novo = await db.product.findUniqueOrThrow({ where: { sku: "TPL-NOVO" } });
    await db.product.update({ where: { id: novo.id }, data: { status: "active" } });
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-NOVO: .*publicado.*nada foi desfeito/);
    expect(r.done.filter((d) => d.startsWith("TPL-NOVO"))).toEqual([]);
    expect(await db.channelPrice.findFirstOrThrow({ where: { productId: novo.id } })).toMatchObject({ regularPriceCents: 3990, isActive: true });
    expect((await getStock(novo.id)).onHand).toBe(5000);
    expect(await costAt(novo.id)).toBe(18);
    expect((await db.product.findUniqueOrThrow({ where: { id: novo.id } })).status).toBe("active");
  });

  it("M1: opção criada pela planilha (desativada) e ATIVADA depois pelo dono — o desfazer não a desativa nem tira o preço dela", async () => {
    const p = await preview([{ sku: "TPL-B", qtd_por_pacote: "10", preco_site: "95,00" }]);
    await C.applyCatalogImport(admin, p.importId);
    const off = await db.productOffer.findFirstOrThrow({ where: { productId: pB, packQty: 10 } });
    await db.productOffer.update({ where: { id: off.id }, data: { isActive: true } });
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-B: .*opção de 10.*ativada/);
    expect((await db.productOffer.findUniqueOrThrow({ where: { id: off.id } })).isActive).toBe(true);
    expect(await db.channelPrice.findFirstOrThrow({ where: { offerId: off.id } })).toMatchObject({ regularPriceCents: 9500, isActive: true });
  });

  it("B1: contagem do painel cuja transação começou ANTES do 'Aplicar' (gravada com hora anterior) também impede o desfazer do estoque", async () => {
    const p = await preview([{ sku: "TPL-A", estoque_contado: "700" }]);
    await C.applyCatalogImport(admin, p.importId);
    const mv = await db.inventoryMovement.findFirstOrThrow({ where: { importId: p.importId } });
    // created_at do Postgres = início da transação: a contagem que esperou a trava fica com hora ANTERIOR ao movimento da planilha
    const prev = (await db.import.findUniqueOrThrow({ where: { id: p.importId } })).createdAt;
    const between = new Date((prev.getTime() + mv.createdAt.getTime()) / 2);   // depois da prévia, ANTES do movimento da planilha
    expect(between.getTime()).toBeLessThan(mv.createdAt.getTime());
    await db.inventoryMovement.create({ data: { productId: pA, type: "inventory_count", quantity: -50, note: "contagem concorrente", createdAt: between } });
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-A: estoque.*contado de novo/);
    expect((await getStock(pA)).onHand).toBe(650);
  });

  it("B8: contagem do painel EM PARALELO ao 'Aplicar' — o estoque final é sempre a contagem do painel, com ou sem desfazer", async () => {
    const p = await preview([{ sku: "TPL-A", estoque_contado: "700" }]);
    const [ap] = await Promise.allSettled([C.applyCatalogImport(admin, p.importId), recordInventoryCount(admin, { productId: pA, counted: 550, note: "painel" })]);
    if (ap.status === "fulfilled") await C.rollbackCatalogImport(admin, p.importId);
    else expect(String(ap.reason?.message)).toMatch(/mudou desde a prévia/);
    expect((await getStock(pA)).onHand).toBe(550);
  });

  it("B8: desfazer depois de VENDA que levou o estoque abaixo da diferença — estoque não é desfeito (nunca negativo)", async () => {
    const p = await preview([{ sku: "TPL-A", estoque_contado: "1500" }]);
    await C.applyCatalogImport(admin, p.importId);
    await recordMovement(admin, { productId: pA, type: "out", quantity: 1200, note: "venda de teste" });
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-A: estoque já usado por pedidos/);
    expect((await getStock(pA)).onHand).toBe(300);
  });

  it("B8: desfazer a 1ª planilha depois de uma 2ª que mexeu no mesmo produto — nada da 2ª é desfeito", async () => {
    const p1 = await preview([{ sku: "TPL-A", preco_site: "90,00", estoque_contado: "900" }]);
    await C.applyCatalogImport(admin, p1.importId);
    const p2 = await preview([{ sku: "TPL-A", preco_site: "95,00", estoque_contado: "950" }]);
    await C.applyCatalogImport(admin, p2.importId);
    const r = await C.rollbackCatalogImport(admin, p1.importId);
    expect(r.skipped.join(" ")).toMatch(/preço mudou depois/);
    expect(r.skipped.join(" ")).toMatch(/contado de novo/);
    expect(await priceOf("TPL-A", 100)).toBe(9500);
    expect((await getStock(pA)).onHand).toBe(950);
  });

  it("B6: desfazer que devolveria um código de barras hoje de OUTRO produto pula o campo (não trava o desfazer inteiro)", async () => {
    await db.product.update({ where: { id: pA }, data: { gtin: "7891234567895" } });
    const p = await preview([{ sku: "TPL-A", gtin: "7891234567888", preco_site: "90,00" }]);
    await C.applyCatalogImport(admin, p.importId);
    await db.product.update({ where: { id: pB }, data: { gtin: "7891234567895" } });
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-A: código de barras.*TPL-B/);
    expect(await priceOf("TPL-A", 100)).toBe(8000);
  });

  it("ida e volta: baixar e reenviar sem mexer = tudo igual, nada a aplicar; nome que começa com '=' sai neutralizado e volta igual", async () => {
    await db.product.update({ where: { id: pA }, data: { name: "=SOMA(1;2) teste" } });
    const out = await C.exportCatalogCsv(admin);
    expect(out.content).toContain("\"'=SOMA(1;2) teste\"");
    const p = await C.previewCatalogImport(admin, out.fileName, bytes(out.content));
    expect(p.counts).toMatchObject({ errorRows: 0, newProducts: 0, changedProducts: 0, prices: 0, costs: 0, stock: 0 });
    expect(p.counts.unchanged).toBeGreaterThanOrEqual(2);
    const modelo = await C.exportCatalogCsv(admin, { blank: true });
    const pm = await C.previewCatalogImport(admin, modelo.fileName, bytes(modelo.content));
    expect(pm.counts.errorRows).toBe(1);   // a linha de exemplo volta como erro
  });

  it("M2: código de barras que o Excel virou '7,89123E+12' — se bate com o atual, não mexe (aviso); se não bate ou é produto novo, ERRO explicando", async () => {
    await db.product.update({ where: { id: pA }, data: { gtin: "7891234567895" } });
    await db.product.update({ where: { id: pB }, data: { gtin: "7891234560002" } });
    const p = await preview([{ sku: "TPL-A", gtin: "7,89123E+12", preco_site: "90,00" }, { sku: "TPL-B", gtin: "7,89124E+12" },
      { sku: "TPL-NOVO", nome: "Produto novo de teste", gtin: "7,8E+12" }]);
    const a = await rowOf(p.importId, "TPL-A");
    expect(a.errors).toEqual([]);
    expect(a.warnings.join(" ")).toMatch(/Excel.*não mexe/);
    expect(a.changes.map((c) => c.label)).toEqual(["Preço (100 unidades)"]);
    expect((await rowOf(p.importId, "TPL-B")).errors.join(" ")).toMatch(/Excel converteu/);
    expect((await rowOf(p.importId, "TPL-NOVO")).errors.join(" ")).toMatch(/Excel converteu/);
  });

  it("N1: GTIN que o Excel salvou SEM o zero do começo (012345678905 → 12345678905) não muda o código; tamanho fora de 8/12/13/14 é erro", async () => {
    await db.product.update({ where: { id: pA }, data: { gtin: "012345678905" } });
    const p = await preview([{ sku: "TPL-A", gtin: "12345678905", preco_site: "90,00" }, { sku: "TPL-NOVO", nome: "Produto novo de teste", gtin: "1234567890" }]);
    const a = await rowOf(p.importId, "TPL-A");
    expect(a.errors).toEqual([]);
    expect(a.warnings.join(" ")).toMatch(/zero.*não mexe/);
    expect(a.changes.map((c) => c.label)).toEqual(["Preço (100 unidades)"]);
    expect((await rowOf(p.importId, "TPL-NOVO")).errors.join(" ")).toMatch(/8, 12, 13 ou 14 dígitos/);
  });

  it("N3: o mesmo produto com o GTIN do Excel numa linha e um GTIN digitado em outra é ERRO (nunca 'não mexe' e troca ao mesmo tempo)", async () => {
    await db.product.update({ where: { id: pA }, data: { gtin: "7891234567895" } });
    await db.productOffer.create({ data: { productId: pA, label: "500 unidades", packQty: 500 } });
    const p = await preview([{ sku: "TPL-A", qtd_por_pacote: "100", gtin: "7,89123E+12" }, { sku: "TPL-A", qtd_por_pacote: "500", gtin: "7891234567888" }]);
    expect((await rowOf(p.importId, "TPL-A")).errors.join(" ")).toMatch(/gtin: valores diferentes/);
  });

  // ---------------- re-revisão do #115 (R1–R4)
  it("R1: a mesma planilha muda o custo de uma PEÇA e o preço de um KIT com essa peça — aplica (não trava)", async () => {
    const kit = await createProduct(admin, { sku: "TPL-KIT", name: "Kit de teste", kind: "bundle" });
    await db.bundleItem.create({ data: { bundleProductId: kit.id, componentProductId: pA, quantity: 2 } });
    const off = await db.productOffer.create({ data: { productId: kit.id, label: "Unidade", packQty: 1, isDefault: true } });
    await setChannelPrice(admin, { channelCode: "site", offerId: off.id, regularPriceCents: 500 });
    const p = await preview([{ sku: "TPL-A", custo_por_peca: "0,60" }, { sku: "TPL-KIT", preco_site: "5,50" }]);
    const r = await C.applyCatalogImport(admin, p.importId);
    expect(r).toMatchObject({ prices: 1, costs: 1 });
    expect(await costAt(pA)).toBe(60);
    expect(await priceOf("TPL-KIT", 1)).toBe(550);
  });

  it("R2: SKU '123' com mais de um candidato ('0123' e '00123') — erro lista TODOS, sem sugerir um só", async () => {
    await createProduct(admin, { sku: "0123", name: "Produto zero um", kind: "simple" });
    await createProduct(admin, { sku: "00123", name: "Produto zero dois", kind: "simple" });
    const p = await preview([{ sku: "123", preco_site: "10,00" }]);
    const e = (await rowOf(p.importId, "123")).errors.join(" ");
    expect(e).toMatch(/0123/);
    expect(e).toMatch(/00123/);
    expect(e).not.toMatch(/Corrija para/);
  });

  it("R3: GTIN-8 que o Excel salvou sem o zero (01234565 → 1234565) não muda; 7 dígitos sem par é erro citando o Excel", async () => {
    await db.product.update({ where: { id: pA }, data: { gtin: "01234565" } });
    const p = await preview([{ sku: "TPL-A", gtin: "1234565", preco_site: "90,00" }, { sku: "TPL-NOVO", nome: "Produto novo de teste", gtin: "7654321" }]);
    const a = await rowOf(p.importId, "TPL-A");
    expect(a.errors).toEqual([]);
    expect(a.warnings.join(" ")).toMatch(/zero.*não mexe/);
    expect((await rowOf(p.importId, "TPL-NOVO")).errors.join(" ")).toMatch(/Excel/);
  });

  it("R4: preço CRIADO pela planilha num rascunho que o dono publicou depois — o desfazer não o desativa e avisa", async () => {
    const off500 = await db.productOffer.create({ data: { productId: pA, label: "500 unidades", packQty: 500 } });
    const p = await preview([{ sku: "TPL-A", qtd_por_pacote: "500", preco_site: "350,00" }]);
    await C.applyCatalogImport(admin, p.importId);
    await db.product.update({ where: { id: pA }, data: { status: "active" } });
    const r = await C.rollbackCatalogImport(admin, p.importId);
    expect(r.skipped.join(" ")).toMatch(/TPL-A: .*preço.*publicado/);
    expect(await db.channelPrice.findFirstOrThrow({ where: { offerId: off500.id } })).toMatchObject({ regularPriceCents: 35000, isActive: true });
  });

  it("M2: código (sku) só com números que perdeu os zeros no Excel ('123' para '00123') é ERRO, nunca produto novo por engano", async () => {
    await createProduct(admin, { sku: "00123", name: "Produto de teste com zeros", kind: "simple" });
    const p = await preview([{ sku: "123", preco_site: "10,00" }]);
    const r = await rowOf(p.importId, "123");
    expect(r.errors.join(" ")).toMatch(/zeros.*00123/);
    expect(p.counts.newProducts).toBe(0);
  });

  it("CSV salvo pelo Excel em português (Windows-1252, ';', vírgula decimal) é lido com acento", async () => {
    const text = `sku;nome;preco_site\r\nTPL-ACENTO;Lâmpada de teste ção;12,50\r\n`;
    const cp1252 = Uint8Array.from([...text].map((ch) => ({ "â": 0xe2, "ç": 0xe7, "ã": 0xe3 } as Record<string, number>)[ch] ?? ch.charCodeAt(0)));
    const p = await C.previewCatalogImport(admin, "excel.csv", cp1252);
    await C.applyCatalogImport(admin, p.importId);
    expect((await db.product.findUniqueOrThrow({ where: { sku: "TPL-ACENTO" } })).name).toBe("Lâmpada de teste ção");
    expect(await priceOf("TPL-ACENTO", 1)).toBe(1250);
  });
});
