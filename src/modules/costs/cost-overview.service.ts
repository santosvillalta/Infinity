/**
 * VISÃO DE CUSTOS (tela /admin/custos) — só leitura; a tela não lê mais o banco direto. Junta funções que JÁ EXISTEM,
 * nenhuma conta nova (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md):
 *  - custo vigente por unidade base: `costAt` / `bundleCostAt`, em lote por `saleUnitCostAtMany` (kit = soma dos componentes; NULL se faltar algum);
 *  - por opção de venda ATIVA, a margem estimada no site: `estimateMargin` — a MESMA da tela de Preços (preço − custo do
 *    pacote − taxa do canal − imposto; frete fora, é por pedido), na quantidade mínima da opção — em lote (`estimateMarginMany`, Arq. 29);
 *  - opção sem preço ativo no site → preço e margem NULL (não estima nada).
 * Arquivo próprio (e não em costs.service) porque `pricing.service` já importa `costs.service`.
 */
import { db } from "@/lib/db";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { saleUnitCostAtMany } from "./costs.service";
import { estimateMarginMany } from "@/modules/pricing/pricing.service";

export type CostOffer = { offerId: string; label: string; packQty: number; priceCents: number | null; costPerPackCents: number | null; profitCents: number | null; marginRatio: number | null; belowMinimum: boolean };
export type CostRow = { productId: string; sku: string; name: string; kind: "simple" | "bundle"; baseUnit: string; status: string; unitCostCents: number | null; offers: CostOffer[] };

export async function listCostOverview(user: SessionUser): Promise<CostRow[]> {
  requirePermission(user, "costs.read");
  const products = await db.product.findMany({
    where: { deletedAt: null }, orderBy: { sku: "asc" },
    select: { id: true, sku: true, name: true, kind: true, baseUnit: true, status: true,
      offers: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { packQty: "asc" }], select: { id: true, label: true, packQty: true } } },
  });
  // Arq. 29: custo e margem de TODAS as opções em lote (antes: ~11 consultas por opção — milhares com o catálogo cheio). A conta é a de `estimateMargin`.
  const at = new Date();
  const [costOf, marginOf] = await Promise.all([
    saleUnitCostAtMany(products, at),
    estimateMarginMany(user, products.flatMap((p) => p.offers.map((o) => o.id)), at),
  ]);
  return products.map((p): CostRow => ({
    productId: p.id, sku: p.sku, name: p.name, kind: p.kind, baseUnit: p.baseUnit, status: p.status,
    unitCostCents: costOf.get(p.id) ?? null,
    offers: p.offers.map((o): CostOffer => {
      const m = marginOf.get(o.id);
      return m ? { offerId: o.id, label: o.label, packQty: o.packQty, priceCents: m.unitPriceCents, costPerPackCents: m.costPerPackCents, profitCents: m.profitCents, marginRatio: m.marginRatio, belowMinimum: m.belowMinimum }
        : { offerId: o.id, label: o.label, packQty: o.packQty, priceCents: null, costPerPackCents: null, profitCents: null, marginRatio: null, belowMinimum: false };
    }),
  }));
}
