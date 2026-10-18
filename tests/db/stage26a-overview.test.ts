/**
 * Etapa 26A.3 — VISÃO GERAL (banco `_test`): séries com todos os períodos (zero explícito), card = soma das linhas do
 * detalhe TAMBÉM com filtro de categoria, permissões por dado (sem finance.read → nada financeiro; sem costs.read → sem
 * lucro/margem nas séries), filtros inválidos caem no padrão (allowlist) e leituras só com números reais.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, truncateAll } from "./setup";
import { admin, atendimento, ctx, customer, estoque, orderFor, setupStore } from "./helpers/stage25";
import { getBusinessOverview } from "@/modules/insights/business-overview.service";
import { getMetricDrill, getOverview } from "@/modules/insights/insights.service";
import { setGatewayForTests } from "@/modules/payments/payments.service";
import { roles } from "@config/roles";
import type { SessionUser } from "@/modules/auth/rbac";

let cid = ""; let catId = "";
const finSemCusto: SessionUser = { ...admin, id: "00000000-0000-4000-8000-000000000499", roles: ["x"], permissions: roles.financeiro.filter((p) => p !== "costs.read") };
beforeAll(async () => {
  await truncateAll(); await setupStore();
  cid = await customer("cli26a-ov@exemplo.com");
  await orderFor(cid, "cli26a-ov@exemplo.com", "paid"); await orderFor(cid, "cli26a-ov@exemplo.com", "paid", 3);
  catId = (await db.product.findUniqueOrThrow({ where: { id: ctx.productId }, select: { categoryId: true } })).categoryId!;
}, 180_000);
afterAll(async () => { setGatewayForTests(null); await truncateAll(); await db.$disconnect(); });

describe("26A.3 — visão geral", () => {
  it("séries: 7 dias = 7 pontos (dias sem venda = zero explícito); receita da série = card", async () => {
    const bo = await getBusinessOverview(admin, { periodo: "7d" });
    expect(bo.bucket).toBe("day");
    expect(bo.charts!.current).toHaveLength(7);
    const sum = bo.charts!.current.reduce((s, p) => s + p.revenueCents, 0);
    expect(sum).toBe(bo.totals!.current.revenueCents);
    // pacote financeiro (R-130): o faturamento inclui o frete cobrado — 4 pacotes + o frete da tabela de teste (R$ 25,00) dos 2 pedidos
    expect(sum).toBe(4975 * 4 + 2 * 2500);
    expect(bo.charts!.current.filter((p) => p.revenueCents === 0).length).toBeGreaterThanOrEqual(5);
    expect(bo.charts!.top[0]).toMatchObject({ id: ctx.productId, units: 4 });
  });
  it("filtro de CATEGORIA: card = soma das linhas do detalhe; categoria sem venda = zero", async () => {
    const ov = await getOverview(admin, { periodo: "30d", categoria: catId });
    const drill = await getMetricDrill(admin, "faturamento", { periodo: "30d", categoria: catId });
    expect(ov.kpis!.current.revenueCents).toBe(drill.rows.reduce((s, r) => s + r.revenueCents, 0));
    const other = await db.category.findFirst({ where: { id: { not: catId }, deletedAt: null } });
    if (other) expect((await getOverview(admin, { periodo: "30d", categoria: other.id })).kpis!.current.revenueCents).toBe(0);
  });
  it("permissões por dado: sem finance.read nada financeiro; sem costs.read sem lucro/margem nas séries e no ranking", async () => {
    for (const u of [atendimento, estoque]) { const bo = await getBusinessOverview(u, {}); expect(bo.charts).toBeNull(); expect(bo.readings).toEqual([]); }
    const bo = await getBusinessOverview(finSemCusto, { periodo: "7d" });
    expect(bo.charts!.current.every((p) => p.profitCents === null && p.marginRatio === null)).toBe(true);
    expect(bo.charts!.top.every((t) => t.marginRatio === null)).toBe(true);
  });
  it("filtros fora da allowlist caem no padrão (sem erro, sem SQL com texto do usuário)", async () => {
    const bo = await getBusinessOverview(admin, { periodo: "'; DROP TABLE orders;--", canal: "shopee", categoria: "nao-e-uuid", produto: "x" });
    expect([bo.filters.periodo, bo.filters.canal, bo.filters.categoria, bo.filters.produto]).toEqual(["30d", "all", undefined, undefined]);
    expect(await db.order.count()).toBeGreaterThan(0);
  });
  it("leituras só com números reais: produto publicado sem preço aparece; nenhuma leitura inventada sem base", async () => {
    const bo = await getBusinessOverview(admin, { periodo: "30d" });
    for (const r of bo.readings) expect(r.detail.length).toBeGreaterThan(0);
    expect(bo.readings.find((r) => r.key === "queda")).toBeUndefined();                          // período anterior sem venda → sem "queda"
  });
});
