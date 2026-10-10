import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";
import { ForbiddenError } from "@/modules/auth/rbac";
import { setProductCost } from "@/modules/costs/costs.service";
import { addAlias } from "@/modules/products/products.service";
import * as Imp from "@/modules/imports/imports.service";
import * as Fin from "@/modules/finance/finance.service";
import { fromDecimal } from "@/lib/money";
import fixture from "../fixtures/vendas-2026-09.json";

const admin: SessionUser = { id: "00000000-0000-4000-8000-00000000000c", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const atend: SessionUser = { ...admin, roles: ["atendimento"], permissions: [...roles.atendimento] };
const financeiro: SessionUser = { ...admin, roles: ["financeiro"], permissions: [...roles.financeiro] };
const SP = (s: string) => new Date(`${s}-03:00`);

/** As 11 linhas da planilha, com os identificadores externos exatamente como estão na origem. */
const planilha = fixture.rows.map((r) => ({ date: r.date, line: r.line, sku: r.sku, qty: r.qty, unitPrice: r.unitPrice, fee: r.fee, shipping: r.shipping }));

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  // aliases do pixel vêm do seed como `pending_confirmation` (docs/01-negocio-e-dados/05-DADOS-PENDENTES.md B15): confirmamos aqui, como faria o administrador
  await db.productAlias.updateMany({ where: { status: "pending_confirmation" }, data: { status: "resolved" } });
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("Etapa 18 — importação de vendas do Mercado Livre", () => {
  it("RBAC: só quem tem integrations.write faz prévia, aplica, reverte ou lê relatório", async () => {
    await expect(Imp.previewMercadoLivreSales(atend, "v.csv", planilha)).rejects.toThrow(ForbiddenError);
    await expect(Imp.applyMercadoLivreSales(financeiro, crypto.randomUUID())).rejects.toThrow(ForbiddenError);
    await expect(Imp.listImports(atend)).rejects.toThrow(ForbiddenError);
    await expect(Imp.getImportReport(atend, crypto.randomUUID())).rejects.toThrow(ForbiddenError);
  });

  it("prévia não persiste nada do domínio: só a execução e as linhas ficam registradas", async () => {
    const pedidosAntes = await db.channelOrder.count();
    const p = await Imp.previewMercadoLivreSales(admin, "vendas.csv", planilha);
    expect(p.status).toBe("validated");
    expect(await db.channelOrder.count()).toBe(pedidosAntes);   // nada aplicado
    expect(await db.channelOrderItem.count()).toBe(0);
    expect(await db.importRow.count({ where: { importId: p.importId } })).toBe(planilha.length);
    expect((await db.import.findUniqueOrThrow({ where: { id: p.importId } })).status).toBe("validated");
    expect(await db.auditLog.count({ where: { action: "import.previewed", entityId: p.importId } })).toBe(1);
    // aplicar exige prévia válida
    await expect(Imp.applyMercadoLivreSales(admin, crypto.randomUUID())).rejects.toThrow(/não encontrad/i);
  });

  it("agrupa -A/-B no mesmo pedido e preserva a referência da linha; 11 linhas viram 9 pedidos", async () => {
    expect(Imp.baseOrderId("2000014989927267-A")).toBe("2000014989927267");
    expect(Imp.baseOrderId("2000014989927267")).toBe("2000014989927267");
    const p = await Imp.previewMercadoLivreSales(admin, "vendas.csv", planilha);
    expect(p.counts.rows).toBe(11);
    expect(p.orders).toHaveLength(9);                 // 11 linhas → 9 pedidos distintos
    expect(p.counts.errors).toBe(0);
    const multi = p.orders.find((o) => o.externalOrderId === "2000014989927267")!;
    expect(multi.lines).toBe(2);
    const r = await Imp.applyMercadoLivreSales(admin, p.importId);
    expect(r.created.channelOrders).toHaveLength(9);
    expect(r.created.items).toBe(11);
    const pedido = await db.channelOrder.findFirstOrThrow({ where: { externalOrderId: "2000014989927267" }, include: { items: true } });
    expect(pedido.items).toHaveLength(2);
    expect(pedido.items.map((i) => i.externalLineRef).sort()).toEqual(["-A", "-B"]);
  });

  it("reimportação do mesmo arquivo não duplica pedidos e é relatada como duplicidade", async () => {
    const pedidosAntes = await db.channelOrder.count();
    const itensAntes = await db.channelOrderItem.count();
    const p = await Imp.previewMercadoLivreSales(admin, "vendas.csv", planilha);
    expect(p.counts.ordersDuplicated).toBe(9);
    expect(p.counts.ordersNew).toBe(0);
    const r = await Imp.applyMercadoLivreSales(admin, p.importId);
    expect(r.created.channelOrders).toHaveLength(0);
    expect(r.skipped.duplicated).toHaveLength(9);
    expect(await db.channelOrder.count()).toBe(pedidosAntes);
    expect(await db.channelOrderItem.count()).toBe(itensAntes);
    // a mesma execução não pode ser aplicada duas vezes
    await expect(Imp.applyMercadoLivreSales(admin, p.importId)).rejects.toThrow(/já foi aplicada/);
  });

  it("valores financeiros históricos são preservados, incluindo frete negativo do ML", async () => {
    const negativa = fixture.rows.find((r) => r.shipping < 0)!;
    const item = await db.channelOrderItem.findFirstOrThrow({ where: { channelOrder: { externalOrderId: Imp.baseOrderId(negativa.line) }, externalSku: negativa.sku } });
    expect(item.shippingCostCents).toBe(fromDecimal(negativa.shipping));
    expect(item.shippingCostCents).toBeLessThan(0);
    expect(item.unitPriceCents).toBe(fromDecimal(negativa.unitPrice));
    expect(item.marketplaceFeeCents).toBe(fromDecimal(negativa.fee));
    expect(item.taxCents).toBe(0);
  });

  it("custo é o vigente na data da venda e NULL quando não existe — nunca recalculado nem zerado", async () => {
    const dh = await db.channelOrderItem.findFirstOrThrow({ where: { externalSku: "DH" } });
    expect(dh.unitCostSnapshotCents).toBe(10000); // custo da planilha, vigente desde 30/08
    const semCusto = await db.product.findUniqueOrThrow({ where: { sku: "PCB-P29" } });
    await addAlias(admin, semCusto.id, { alias: "EXTERNO-P29", source: "mercado_livre" });
    const linhas = [{ date: "2026-10-05", line: "3000000000001", sku: "EXTERNO-P29", qty: 1, unitPrice: 350, fee: 50, shipping: 20 }];
    const p = await Imp.previewMercadoLivreSales(admin, "sem-custo.csv", linhas);
    expect(p.counts.warnings).toBe(1);
    expect(p.issues[0]).toMatchObject({ status: "warning", field: "cost" });
    expect(p.issues[0].problem).toContain("NEEDS_REVIEW");
    await Imp.applyMercadoLivreSales(admin, p.importId);
    const item = await db.channelOrderItem.findFirstOrThrow({ where: { externalSku: "EXTERNO-P29" } });
    expect(item.unitCostSnapshotCents).toBeNull();   // nunca zero
    // custo cadastrado depois NÃO altera a venda já importada (histórico preservado)
    await setProductCost(admin, { productId: semCusto.id, unitCostCents: 18000, validFrom: SP("2026-10-01T00:00:00") });
    expect((await db.channelOrderItem.findFirstOrThrow({ where: { externalSku: "EXTERNO-P29" } })).unitCostSnapshotCents).toBeNull();
  });

  it("SKU sem alias ou com alias pendente vira NEEDS_REVIEW e bloqueia só o pedido afetado", async () => {
    const desconhecido = await db.product.findUniqueOrThrow({ where: { sku: "RCV-MRV412" } });
    await addAlias(admin, desconhecido.id, { alias: "AMBIGUO-1", source: "mercado_livre", status: "pending_confirmation" });
    const linhas = [
      { date: "2026-10-06", line: "4000000000001", sku: "DH", qty: 1, unitPrice: 197.5, fee: 35.55, shipping: 12 },        // ok
      { date: "2026-10-06", line: "4000000000002", sku: "NAO-EXISTE-NO-SISTEMA", qty: 1, unitPrice: 100, fee: 10, shipping: 5 },
      { date: "2026-10-06", line: "4000000000003", sku: "AMBIGUO-1", qty: 1, unitPrice: 270, fee: 40, shipping: 8 },
      { date: "2026-10-06", line: "4000000000004-A", sku: "DH", qty: 1, unitPrice: 197.5, fee: 35, shipping: 10 },          // pedido misto
      { date: "2026-10-06", line: "4000000000004-B", sku: "NAO-EXISTE-NO-SISTEMA", qty: 2, unitPrice: 50, fee: 5, shipping: 3 },
    ];
    const p = await Imp.previewMercadoLivreSales(admin, "misto.csv", linhas);
    expect(p.counts.errors).toBe(3);
    expect(p.issues.find((i) => i.payload.sku === "NAO-EXISTE-NO-SISTEMA")!.problem).toContain("NEEDS_REVIEW");
    expect(p.issues.find((i) => i.payload.sku === "AMBIGUO-1")!.problem).toMatch(/pending_confirmation|confirmação/);
    expect(p.issues.find((i) => i.payload.sku === "AMBIGUO-1")!.aliasUsed).toBe("AMBIGUO-1");

    const r = await Imp.applyMercadoLivreSales(admin, p.importId);
    expect(r.created.channelOrders).toEqual(["4000000000001"]);            // só o pedido válido entrou
    expect(r.skipped.withErrors.sort()).toEqual(["4000000000002", "4000000000003", "4000000000004"]);
    expect(await db.channelOrder.findFirst({ where: { externalOrderId: "4000000000004" } })).toBeNull(); // nada de meio pedido
    expect(await db.channelOrderItem.count({ where: { externalSku: "NAO-EXISTE-NO-SISTEMA" } })).toBe(0);
    // nenhum produto ou alias foi inventado
    expect(await db.productAlias.findUnique({ where: { alias: "NAO-EXISTE-NO-SISTEMA" } })).toBeNull();
    expect(await db.product.findFirst({ where: { sku: "NAO-EXISTE-NO-SISTEMA" } })).toBeNull();
  });

  it("linhas malformadas são rejeitadas sem corromper o restante da importação", async () => {
    const linhas = [
      { date: "10/10/2026", line: "5000000000001", sku: "DH", qty: 1, unitPrice: 197.5, fee: 1, shipping: 1 }, // data errada
      { date: "2026-10-07", line: "", sku: "DH", qty: 1, unitPrice: 197.5, fee: 1, shipping: 1 },              // sem pedido
      { date: "2026-10-07", line: "5000000000003", sku: "DH", qty: 0, unitPrice: 197.5, fee: 1, shipping: 1 }, // quantidade inválida
      { date: "2026-10-07", line: "5000000000004", sku: "DH", qty: 2, unitPrice: 197.5, fee: 1, shipping: -1 },// válida, frete negativo
    ];
    const p = await Imp.previewMercadoLivreSales(admin, "ruim.csv", linhas);
    expect(p.counts.errors).toBe(3);
    expect(p.counts.ok).toBe(1);
    const r = await Imp.applyMercadoLivreSales(admin, p.importId);
    expect(r.created.channelOrders).toEqual(["5000000000004"]);
    const item = await db.channelOrderItem.findFirstOrThrow({ where: { channelOrder: { externalOrderId: "5000000000004" } } });
    expect(item.shippingCostCents).toBe(-100);
    expect(item.quantity).toBe(2);
  });

  it("relatório traz contagens, pedidos criados, duplicados e linhas com problema", async () => {
    const p = await Imp.previewMercadoLivreSales(admin, "relatorio.csv", [
      { date: "2026-10-08", line: "6000000000001", sku: "DH", qty: 1, unitPrice: 197.5, fee: 30, shipping: 10 },
      { date: "2026-10-08", line: "6000000000002", sku: "INEXISTENTE", qty: 1, unitPrice: 10, fee: 1, shipping: 1 },
    ]);
    await Imp.applyMercadoLivreSales(admin, p.importId);
    const rel = await Imp.getImportReport(admin, p.importId);
    expect(rel.status).toBe("applied");
    expect(rel.fileName).toBe("relatorio.csv");
    expect(rel.counts).toMatchObject({ rows: 2, ok: 1, errors: 1 });
    expect(rel.created).toMatchObject({ items: 1 });
    expect(rel.orders.map((o) => o.externalOrderId)).toEqual(["6000000000001"]);
    expect(rel.rows.find((r) => r.status === "error")!.suggestion).toMatch(/Cadastre o produto/);
    expect(rel.appliedAt).not.toBeNull();
    const lista = await Imp.listImports(admin);
    expect(lista[0].kind).toBe("ml_sales");
    expect(lista.some((i) => i.status === "applied")).toBe(true);
  });

  it("rollback remove os pedidos daquela execução e é auditado", async () => {
    const p = await Imp.previewMercadoLivreSales(admin, "rollback.csv", [{ date: "2026-10-09", line: "7000000000001", sku: "DH", qty: 1, unitPrice: 197.5, fee: 30, shipping: 10 }]);
    await Imp.applyMercadoLivreSales(admin, p.importId);
    expect(await db.channelOrder.count({ where: { externalOrderId: "7000000000001" } })).toBe(1);
    const r = await Imp.rollbackImport(admin, p.importId);
    expect(r.removedOrders).toBe(1);
    expect(await db.channelOrder.count({ where: { externalOrderId: "7000000000001" } })).toBe(0);
    expect((await db.import.findUniqueOrThrow({ where: { id: p.importId } })).status).toBe("rolled_back");
    expect(await db.auditLog.count({ where: { action: "import.rolled_back", entityId: p.importId } })).toBe(1);
    await expect(Imp.rollbackImport(admin, p.importId)).rejects.toThrow(/aplicadas/);
  });

  it("financeiro continua vindo das views: a semana de 07/09/2026 bate após a importação", async () => {
    const { channels } = await Fin.getWeekKpis(financeiro, SP("2026-09-10T12:00:00"), "mercado_livre");
    const ml = channels[0];
    expect(ml.revenueCents).toBe(161373);
    expect(ml.costCents).toBe(77000);
    expect(ml.channelFeeCents).toBe(26591);
    expect(ml.shippingCostCents).toBe(14045);
    expect(ml.profitCents).toBe(43737);
    expect(ml.marginRatio).toBeCloseTo(0.2710, 4);
    expect(ml.ordersCount).toBe(6);
    expect(ml.itemsCount).toBe(8);
  });

  it("importar vendas não cria estoque físico nem toca em anúncios/listagens", async () => {
    expect(await db.inventoryMovement.count()).toBe(0);           // nenhum movimento gerado pela importação
    expect(await db.stockReservation.count()).toBe(0);
    const listagens = await db.marketplaceListing.findMany({ select: { externalStock: true, updatedAt: true } });
    expect(listagens.some((l) => (l.externalStock ?? 0) >= 9995)).toBe(true); // estoques históricos continuam só como dado externo
    const produtos = await db.product.findMany({ select: { stockOnHandCached: true } });
    expect(produtos.every((p) => p.stockOnHandCached === 0)).toBe(true);
  });

  it("CSV: cabeçalho obrigatório e conversão de decimais com vírgula", async () => {
    expect(() => Imp.parseSalesCsv("date,line,sku\n2026-09-01,1,DH")).toThrow(/Colunas ausentes/);
    expect(() => Imp.parseSalesCsv("")).toThrow(/vazio/);
    const rows = Imp.parseSalesCsv("date,line,sku,qty,unitPrice,fee,shipping\n2026-10-10,8000000000001,DH,1,\"197,50\",\"35,55\",\"-0,99\"");
    expect(rows[0]).toMatchObject({ sku: "DH", qty: 1, unitPrice: 197.5, fee: 35.55, shipping: -0.99 });
    const p = await Imp.previewMercadoLivreSales(admin, "csv.csv", rows);
    expect(p.counts.errors).toBe(0);
  });
});
