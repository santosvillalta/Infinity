/**
 * VISÃO DE CUSTOS (tela /admin/custos) — só leitura; a tela não lê mais o banco direto. Junta funções que JÁ EXISTEM,
 * nenhuma conta nova (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md):
 *  - custo vigente por unidade base: `costAt` / `bundleCostAt` (kit = soma dos componentes; NULL se faltar algum);
 *  - por opção de venda ATIVA, a margem estimada no site: `estimateMargin` — a MESMA da tela de Preços (preço − custo do
 *    pacote − taxa do canal − imposto; frete fora, é por pedido), na quantidade mínima da opção;
 *  - opção sem preço ativo no site → preço e margem NULL (não estima nada).
 * Arquivo próprio (e não em costs.service) porque `pricing.service` já importa `costs.service`.
 */
import { db } from "@/lib/db";
import { requirePermission, type SessionUser } from "@/modules/auth/rbac";
import { bundleCostAt, costAt } from "./costs.service";
import { estimateMargin, PriceUnavailableError } from "@/modules/pricing/pricing.service";

export type CostOffer = { offerId: string; label: string; packQty: number; priceCents: number | null; costPerPackCents: number | null; profitCents: number | null; marginRatio: number | null; belowMinimum: boolean };
export type CostRow = { productId: string; sku: string; name: string; kind: "simple" | "bundle"; baseUnit: string; status: string; unitCostCents: number | null; offers: CostOffer[] };

/** Produtos por lote: cada um faz algumas consultas (custo e margem por opção) — sem abrir conexões demais de uma vez. */
const BATCH = 6;

async function offerMargin(user: SessionUser, o: { id: string; label: string; packQty: number; minQty: number }): Promise<CostOffer> {
  try {
    const m = await estimateMargin(user, { offerId: o.id, quantity: o.minQty });
    return { offerId: o.id, label: o.label, packQty: o.packQty, priceCents: m.unitPriceCents, costPerPackCents: m.costPerPackCents,
      profitCents: m.profitCents, marginRatio: m.marginRatio, belowMinimum: m.belowMinimum };
  } catch (e) {
    if (!(e instanceof PriceUnavailableError)) throw e;
    return { offerId: o.id, label: o.label, packQty: o.packQty, priceCents: null, costPerPackCents: null, profitCents: null, marginRatio: null, belowMinimum: false };
  }
}

export async function listCostOverview(user: SessionUser): Promise<CostRow[]> {
  requirePermission(user, "costs.read");
  const products = await db.product.findMany({
    where: { deletedAt: null }, orderBy: { sku: "asc" },
    select: { id: true, sku: true, name: true, kind: true, baseUnit: true, status: true,
      offers: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { packQty: "asc" }], select: { id: true, label: true, packQty: true, minQty: true } } },
  });
  const rows: CostRow[] = [];
  for (let i = 0; i < products.length; i += BATCH) {
    rows.push(...await Promise.all(products.slice(i, i + BATCH).map(async (p): Promise<CostRow> => ({
      productId: p.id, sku: p.sku, name: p.name, kind: p.kind, baseUnit: p.baseUnit, status: p.status,
      unitCostCents: p.kind === "bundle" ? await bundleCostAt(p.id) : await costAt(p.id),
      offers: await Promise.all(p.offers.map((o) => offerMargin(user, o))),
    }))));
  }
  return rows;
}
