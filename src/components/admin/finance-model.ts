/**
 * Contas de TELA do Financeiro e de Custos (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md). Nenhuma regra de dinheiro:
 * os valores vêm prontos dos serviços (getKpis, getSeries, estimateMargin…); aqui só participação no faturamento, saldo do
 * frete, dias sem venda como zero e a situação de cada produto em Custos. Funções puras (testadas em __tests__/finance-model).
 */
import { toCivilDate, weekStart } from "@/lib/dates";
import type { CostRow } from "@/modules/costs/cost-overview.service";

// ------------------------------------------------------------------ para onde vai o faturamento
export type BreakdownKey = "cost" | "channelFee" | "gatewayFee" | "shipping" | "tax" | "profit";
export type BreakdownPart = { key: BreakdownKey; label: string; cents: number | null; share: number | null };
export const BREAKDOWN_LABEL: Record<BreakdownKey, string> = {
  cost: "Custo dos produtos", channelFee: "Tarifas do canal", gatewayFee: "Taxa do meio de pagamento",
  shipping: "Frete pago pela loja", tax: "Imposto", profit: "Lucro líquido",
};
type BreakdownInput = { revenueCents: number; costCents: number | null; channelFeeCents: number; gatewayFeeCents: number; shippingCostCents: number; taxCents: number; profitCents: number | null; missingCostLines: number };

/** As seis partes, em ordem fixa, com R$ e % do faturamento. Custo/lucro desconhecidos ficam null (nunca zero). */
export function revenueBreakdown(k: BreakdownInput) {
  const share = (c: number | null) => (c == null || k.revenueCents <= 0 ? null : c / k.revenueCents);
  const values: Record<BreakdownKey, number | null> = {
    cost: k.costCents, channelFee: k.channelFeeCents, gatewayFee: k.gatewayFeeCents, shipping: k.shippingCostCents, tax: k.taxCents, profit: k.profitCents,
  };
  const parts: BreakdownPart[] = (Object.keys(BREAKDOWN_LABEL) as BreakdownKey[]).map((key) => ({ key, label: BREAKDOWN_LABEL[key], cents: values[key], share: share(values[key]) }));
  return { parts, costUnknown: k.costCents === null, loss: k.profitCents != null && k.profitCents < 0 };
}

/**
 * Fatias da barra: só quando as partes SOMAM o faturamento — custo conhecido, sem prejuízo e sem parte negativa (o frete do
 * Mercado Livre pode ser abatimento). Fora disso a barra mentiria; a lista continua mostrando tudo. Parte zero não vira fatia.
 */
export function barParts(b: ReturnType<typeof revenueBreakdown>) {
  if (b.costUnknown || b.loss || b.parts.some((p) => p.cents == null || p.cents < 0)) return null;
  return b.parts.filter((p) => (p.cents ?? 0) > 0);
}

// ------------------------------------------------------------------ frete da loja própria
/** Cobrado do cliente − pago pela loja: "sobra" (cobrou mais do que gastou), "falta" (a loja bancou a diferença) ou "empate". */
export function shippingBalance(chargedCents: number, paidCents: number) {
  const diffCents = chargedCents - paidCents;
  return { diffCents, kind: diffCents > 0 ? "sobra" as const : diffCents < 0 ? "falta" as const : "empate" as const };
}

// ------------------------------------------------------------------ série com os dias sem venda
const addDays = (civil: string, days: number) => { const d = new Date(`${civil}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

/**
 * Completa a série do serviço (`getSeries` só devolve dias/semanas COM venda) com zeros do primeiro ao último dia do período,
 * em dias de Brasília; semana começa na segunda (a mesma regra da view). Um dia sem venda é um dado, não um buraco.
 */
export function fillSeries<T extends { bucket: string }>(points: T[], from: Date, to: Date, granularity: "day" | "week", zero: (bucket: string) => T): T[] {
  const by = new Map(points.map((p) => [p.bucket, p]));
  const last = toCivilDate(to);
  const step = granularity === "week" ? 7 : 1;
  const out: T[] = [];
  let b: string = granularity === "week" ? weekStart(from) : toCivilDate(from);
  for (let guard = 0; b <= last && guard < 400; b = addDays(b, step), guard++) out.push(by.get(b) ?? zero(b));
  return out;
}

// ------------------------------------------------------------------ Custos: situação, filtros e contagens
export type { CostOffer, CostRow } from "@/modules/costs/cost-overview.service";
export type CostSituation = "sem_custo" | "sem_preco" | "prejuizo" | "abaixo_minimo" | "ok";
export const COST_SITUATION: Record<CostSituation, { label: string; tone: "warning" | "danger" | "neutral" | "success"; filter: string }> = {
  sem_custo: { label: "Sem custo", tone: "warning", filter: "sem-custo" },
  prejuizo: { label: "Prejuízo", tone: "danger", filter: "prejuizo" },
  abaixo_minimo: { label: "Abaixo da margem mínima", tone: "warning", filter: "abaixo-do-minimo" },
  sem_preco: { label: "Sem preço no site", tone: "neutral", filter: "sem-preco" },
  ok: { label: "Margem ok", tone: "success", filter: "ok" },
};

/** Uma situação por produto, a mais urgente: sem custo > sem preço no site > prejuízo > abaixo do mínimo > ok. */
export function costSituation(r: CostRow): CostSituation {
  if (r.unitCostCents === null) return "sem_custo";
  const priced = r.offers.filter((o) => o.priceCents !== null);
  if (priced.length === 0) return "sem_preco";
  if (priced.some((o) => o.profitCents !== null && o.profitCents < 0)) return "prejuizo";
  if (priced.some((o) => o.belowMinimum)) return "abaixo_minimo";
  return "ok";
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
/** Aba de situação (valor da URL; fora da lista = todos) e busca por nome ou código, sem diferenciar maiúscula nem acento. */
export function filterCostRows(rows: CostRow[], f: { q?: string; situacao?: string }) {
  const sit = (Object.keys(COST_SITUATION) as CostSituation[]).find((k) => COST_SITUATION[k].filter === f.situacao);
  const q = f.q ? norm(f.q) : "";
  return rows.filter((r) => (!sit || costSituation(r) === sit) && (!q || norm(r.sku).includes(q) || norm(r.name).includes(q)));
}

/** Contagens do resumo (cada produto conta numa situação só). */
export function costCounts(rows: CostRow[]) {
  const s = rows.map(costSituation);
  const n = (x: CostSituation) => s.filter((y) => y === x).length;
  return { total: rows.length, comCusto: rows.length - n("sem_custo"), semCusto: n("sem_custo"), prejuizo: n("prejuizo"), abaixoMinimo: n("abaixo_minimo"), semPreco: n("sem_preco") };
}
