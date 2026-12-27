/**
 * Contas de TELA do Financeiro e de Custos (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md). Nenhuma regra de dinheiro:
 * os valores vêm prontos dos serviços (getKpis, getSeries, estimateMargin…); aqui só participação no faturamento, saldo do
 * frete, dias sem venda como zero e a situação de cada produto em Custos. Funções puras (testadas em __tests__/finance-model).
 */
import { civilDayBounds, toCivilDate, weekStart } from "@/lib/dates";
import { plural } from "@/lib/pt-format";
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
  const fatias = b.parts.filter((p) => (p.cents ?? 0) > 0);
  return fatias.length > 0 ? fatias : null;   // período sem venda: nada a desenhar
}

// ------------------------------------------------------------------ frete da loja própria
export type ShippingBalance = { diffCents: number; shownCents: number; kind: "sobra" | "falta" | "empate" | "incompleto"; sentence: string };
/**
 * Cobrado do cliente − pago pela loja: "sobra" (cobrou mais do que gastou), "falta" (a loja bancou a diferença) ou "empate".
 * "Pago pela loja" vem da view, que conta custo de expedição ausente como R$ 0; por isso, com pelo menos um pedido SEM custo de
 * frete registrado (`ordersWithoutCost`), a conta é "incompleta" e NÃO conclui: o custo ausente nunca é negativo, então o
 * resultado real é no máximo cobrado − registrado (ou, se já é negativo, a loja bancou pelo menos isso).
 */
export function shippingBalance(chargedCents: number, paidCents: number, ordersWithoutCost = 0): ShippingBalance {
  const diffCents = chargedCents - paidCents;
  if (ordersWithoutCost > 0) {
    // N-1: o valor mostrado é o próprio resultado, COM sinal (o mesmo fato não pode trocar de sinal conforme a pendência);
    // zero também é "no máximo" (o real é ≤ 0)
    return { diffCents, shownCents: diffCents, kind: "incompleto", sentence: diffCents >= 0
      ? "no máximo isso: o custo de frete de alguns pedidos ainda não foi registrado"
      : "a loja bancou pelo menos isso: o custo de frete de alguns pedidos ainda não foi registrado" };
  }
  if (diffCents > 0) return { diffCents, shownCents: diffCents, kind: "sobra", sentence: "a loja cobrou mais do que pagou" };
  if (diffCents < 0) return { diffCents, shownCents: diffCents, kind: "falta", sentence: "a loja bancou essa parte do frete" };
  return { diffCents, shownCents: 0, kind: "empate", sentence: "cobrado = pago" };
}
/** Nota ao lado do lucro/margem ("pode ser menor") e do frete pago ("pode ser maior"): o custo de frete ausente conta R$ 0 na view. Sem pendência, null. */
export function shippingPendingNote(pending: number, total: number, efeito: "lucro" | "frete"): string | null {
  return pending > 0 ? `pode ser ${efeito === "lucro" ? "menor" : "maior"}: ${pending} de ${plural(total, "pedido", "pedidos")} da loja própria sem custo de frete registrado` : null;
}
/** "9 de 27 pedidos sem custo de frete registrado"; sem pendência, null. */
export function shippingPendingText(pending: number, total: number): string | null {
  return pending > 0 ? `${pending} de ${plural(total, "pedido", "pedidos")} sem custo de frete registrado` : null;
}

/**
 * Pacote financeiro (R-131; docs/03-funcionalidades/PACOTE_FINANCEIRO.md): o lucro calculado é ESTIMADO quando há pedido da loja
 * própria sem custo de frete registrado (conta R$ 0: o real pode ser menor) ou com estorno sem resultado confirmado (nada foi
 * abatido dele) ou venda importada com o custo de hoje (R-229). A nota diz as contagens; sem nenhuma, null (o lucro é exato).
 */
export function estimatedProfitNote(withoutShippingCost: number, siteOrders: number, refundPending: number, estimatedCost = 0): string | null {
  const parts = [
    withoutShippingCost > 0 ? `${withoutShippingCost} de ${plural(siteOrders, "pedido", "pedidos")} da loja própria sem custo de frete registrado (o lucro pode ser menor)` : null,
    refundPending > 0 ? `${plural(refundPending, "pedido", "pedidos")} com estorno sem resultado confirmado (nada foi abatido deles)` : null,
    estimatedCost > 0 ? `${plural(estimatedCost, "venda importada", "vendas importadas")} com o custo de hoje (anterior ao primeiro custo cadastrado)` : null,
  ].filter((x): x is string => !!x);
  return parts.length ? `estimado: ${parts.join(" · ")}` : null;
}

// ------------------------------------------------------------------ de onde vem o faturamento
export type RevenuePart = { key: "items" | "shipping" | "discount" | "refund"; label: string; cents: number; sign: 1 | -1 };
/**
 * Pacote financeiro (R-130): faturamento = itens − desconto do pedido + frete cobrado − estorno confirmado (a conta é da view; aqui
 * só a lista para a tela). Partes zeradas (fora os itens) não aparecem; a soma com sinal é o faturamento.
 */
export function revenueParts(k: { itemsRevenueCents: number; shippingChargedCents: number; discountCents: number; refundedCents: number }): RevenuePart[] {
  const all: RevenuePart[] = [
    { key: "items", label: "Vendas dos itens", cents: k.itemsRevenueCents, sign: 1 },
    { key: "shipping", label: "Frete cobrado do cliente", cents: k.shippingChargedCents, sign: 1 },
    { key: "discount", label: "Descontos (cupom e orçamento)", cents: k.discountCents, sign: -1 },
    { key: "refund", label: "Estornos confirmados", cents: k.refundedCents, sign: -1 },
  ];
  return all.filter((p) => p.key === "items" || p.cents !== 0);
}

// ------------------------------------------------------------------ período do Financeiro (M-1)
export type FinancePeriod = { from: Date; to: Date; inProgress: boolean };
const dayEdge = (s: string | undefined, edge: "start" | "end"): Date | null => { if (!s) return null; try { return civilDayBounds(s)[edge]; } catch { return null; } };
/**
 * De/Até da tela → o período consultado, no MESMO sentido da Visão Geral: De = início do dia de Brasília (padrão: hoje − 29,
 * como o atalho "30 dias"); Até = fim do dia escolhido, LIMITADO a agora (horas que não aconteceram não entram, senão o
 * período em andamento era comparado, inteiro, com um período anterior completo). Data inválida é ignorada. De depois de
 * Até: a janela vale só o instante De (vazia), nunca de cabeça para baixo. `inProgress` = o período inclui agora.
 */
export function financePeriod(sp: { from?: string; to?: string }, now: Date = new Date()): FinancePeriod {
  const from = dayEdge(sp.from, "start") ?? civilDayBounds(addDays(toCivilDate(now), -29)).start;
  const wanted = dayEdge(sp.to, "end");
  const untilNow = wanted === null || wanted.getTime() > now.getTime();
  const to = untilNow ? now : wanted;
  return { from, to: to.getTime() < from.getTime() ? from : to, inProgress: untilNow && from.getTime() <= now.getTime() };
}

// ------------------------------------------------------------------ série com os dias sem venda
const addDays = (civil: string, days: number) => { const d = new Date(`${civil}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** Quantos dias (ou semanas, de segunda a domingo) o período tem, de ponta a ponta. */
function seriesBounds(from: Date, to: Date, granularity: "day" | "week") {
  const first: string = granularity === "week" ? weekStart(from) : toCivilDate(from);
  const last: string = toCivilDate(to);
  const step = granularity === "week" ? 7 : 1;
  return { first, step, count: last < first ? 0 : Math.floor(dayDiff(first, last) / step) + 1 };
}
export const SERIES_MAX_BUCKETS = 400;
export function seriesBucketCount(from: Date, to: Date, granularity: "day" | "week"): number { return seriesBounds(from, to, granularity).count; }

/**
 * Completa a série do serviço (`getSeries` só devolve dias/semanas COM venda) com zeros do primeiro ao último dia do período,
 * em dias de Brasília; semana começa na segunda (a mesma regra da view). Um dia sem venda é um dado, não um buraco.
 * Período muito longo: vêm os `max` mais RECENTES (a tela diz quantos ficaram de fora, com `seriesBucketCount`).
 */
export function fillSeries<T extends { bucket: string }>(points: T[], from: Date, to: Date, granularity: "day" | "week", zero: (bucket: string) => T, max = SERIES_MAX_BUCKETS): T[] {
  const by = new Map(points.map((p) => [p.bucket, p]));
  const { first, step, count } = seriesBounds(from, to, granularity);
  const out: T[] = [];
  for (let i = Math.max(0, count - max); i < count; i++) { const b = addDays(first, i * step); out.push(by.get(b) ?? zero(b)); }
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
