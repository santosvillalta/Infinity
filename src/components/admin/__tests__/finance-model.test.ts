/**
 * Financeiro e Custos no visual do painel (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md). Só apresentação: os números
 * vêm dos serviços (getKpis, getSeries, estimateMargin…); aqui ficam as contas de TELA — participação no faturamento, saldo
 * do frete, dias sem venda como zero e a situação de cada produto em Custos. Nada disso é regra de dinheiro nova.
 */
import { describe, expect, it } from "vitest";
import { barParts, costCounts, costSituation, estimatedProfitNote, fillSeries, filterCostRows, revenueBreakdown, revenueParts, shippingBalance, type CostRow } from "../finance-model";

const k = (o: Partial<Parameters<typeof revenueBreakdown>[0]> = {}) => ({
  revenueCents: 100_000, costCents: 40_000, channelFeeCents: 10_000, gatewayFeeCents: 2_000, shippingCostCents: 8_000, taxCents: 6_000, profitCents: 34_000, missingCostLines: 0, ...o,
});

describe("para onde vai o faturamento", () => {
  it("as seis partes em ordem fixa, cada uma com R$ e % do faturamento; com custo conhecido elas somam o faturamento", () => {
    const b = revenueBreakdown(k());
    expect(b.parts.map((p) => p.key)).toEqual(["cost", "channelFee", "gatewayFee", "shipping", "tax", "profit"]);
    expect(b.parts.map((p) => p.cents)).toEqual([40_000, 10_000, 2_000, 8_000, 6_000, 34_000]);
    expect(b.parts.map((p) => p.share)).toEqual([0.4, 0.1, 0.02, 0.08, 0.06, 0.34]);
    expect(b.parts.reduce((s, p) => s + (p.cents ?? 0), 0)).toBe(100_000);
    expect(b).toMatchObject({ costUnknown: false, loss: false });
  });
  it("venda sem custo: custo e lucro DESCONHECIDOS (null, nunca zero) e sem %", () => {
    const b = revenueBreakdown(k({ costCents: null, profitCents: null, missingCostLines: 3 }));
    const cost = b.parts.find((p) => p.key === "cost")!; const profit = b.parts.find((p) => p.key === "profit")!;
    expect(cost).toMatchObject({ cents: null, share: null });
    expect(profit).toMatchObject({ cents: null, share: null });
    expect(b.costUnknown).toBe(true);
  });
  it("prejuízo: lucro negativo fica na lista e marca a perda", () => {
    const b = revenueBreakdown(k({ costCents: 90_000, profitCents: -16_000 }));
    expect(b.loss).toBe(true);
    expect(b.parts.find((p) => p.key === "profit")).toMatchObject({ cents: -16_000, share: -0.16 });
  });
  it("faturamento zero: nenhuma % (sem divisão por zero)", () => {
    const b = revenueBreakdown(k({ revenueCents: 0, costCents: 0, channelFeeCents: 0, gatewayFeeCents: 0, shippingCostCents: 0, taxCents: 0, profitCents: 0 }));
    expect(b.parts.every((p) => p.share === null)).toBe(true);
  });
  it("a barra só aparece quando as partes somam o faturamento: custo conhecido, sem prejuízo e sem parte negativa", () => {
    expect(barParts(revenueBreakdown(k()))?.map((p) => p.key)).toEqual(["cost", "channelFee", "gatewayFee", "shipping", "tax", "profit"]);
    expect(barParts(revenueBreakdown(k({ costCents: null, profitCents: null, missingCostLines: 1 })))).toBeNull();
    expect(barParts(revenueBreakdown(k({ costCents: 90_000, profitCents: -16_000 })))).toBeNull();
    // frete negativo do Mercado Livre (abatimento): a barra não consegue mostrar parte negativa
    expect(barParts(revenueBreakdown(k({ shippingCostCents: -500, profitCents: 42_500 })))).toBeNull();
    // parte zero não vira fatia (some da barra), mas continua na lista
    expect(barParts(revenueBreakdown(k({ gatewayFeeCents: 0, profitCents: 36_000 })))?.map((p) => p.key)).toEqual(["cost", "channelFee", "shipping", "tax", "profit"]);
  });
});

describe("frete da loja própria: cobrado do cliente × pago pela loja", () => {
  it("diferença = cobrado − pago, com o sentido em palavras", () => {
    expect(shippingBalance(15_000, 12_000)).toMatchObject({ diffCents: 3_000, kind: "sobra" });
    expect(shippingBalance(5_000, 9_000)).toMatchObject({ diffCents: -4_000, kind: "falta" });
    expect(shippingBalance(7_000, 7_000)).toMatchObject({ diffCents: 0, kind: "empate" });
  });
});

describe("pacote financeiro: de onde vem o faturamento e o lucro estimado", () => {
  it("as partes somam o faturamento; parte zerada (fora os itens) não aparece", () => {
    const k = { itemsRevenueCents: 9_950, shippingChargedCents: 2_500, discountCents: 1_000, refundedCents: 500 };
    const p = revenueParts(k);
    expect(p.map((x) => x.key)).toEqual(["items", "shipping", "discount", "refund"]);
    expect(p.reduce((t, x) => t + x.sign * x.cents, 0)).toBe(9_950 + 2_500 - 1_000 - 500);
    expect(revenueParts({ itemsRevenueCents: 4_975, shippingChargedCents: 0, discountCents: 0, refundedCents: 0 }).map((x) => x.key)).toEqual(["items"]);
  });
  it("lucro estimado: diz as duas contagens; sem nenhuma, nada (o lucro é exato)", () => {
    expect(estimatedProfitNote(0, 27, 0)).toBeNull();
    expect(estimatedProfitNote(9, 27, 0)).toBe("estimado: 9 de 27 pedido(s) da loja própria sem custo de frete registrado (o lucro pode ser menor)");
    expect(estimatedProfitNote(0, 27, 1)).toBe("estimado: 1 pedido(s) com estorno sem resultado confirmado (nada foi abatido deles)");
    expect(estimatedProfitNote(2, 5, 1)).toMatch(/^estimado: 2 de 5 .* · 1 pedido\(s\) com estorno/);
  });
});

describe("série por dia/semana: dia sem venda é zero, não buraco", () => {
  const zero = (bucket: string) => ({ bucket, revenueCents: 0 });
  const SP = (s: string) => new Date(`${s}-03:00`);
  it("por dia: preenche os dias sem venda entre De e Até (dias de Brasília) e mantém os que existem", () => {
    const out = fillSeries([{ bucket: "2026-10-02", revenueCents: 500 }, { bucket: "2026-10-04", revenueCents: 700 }], SP("2026-10-01T00:00:00"), SP("2026-10-05T23:59:59"), "day", zero);
    expect(out.map((p) => [p.bucket, p.revenueCents])).toEqual([["2026-10-01", 0], ["2026-10-02", 500], ["2026-10-03", 0], ["2026-10-04", 700], ["2026-10-05", 0]]);
  });
  it("por semana: começa na segunda-feira e anda de 7 em 7", () => {
    // 01/10/2026 é quinta-feira → semana de 28/09
    const out = fillSeries([{ bucket: "2026-10-05", revenueCents: 900 }], SP("2026-10-01T00:00:00"), SP("2026-10-20T23:59:59"), "week", zero);
    expect(out.map((p) => p.bucket)).toEqual(["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19"]);
    expect(out[1].revenueCents).toBe(900);
  });
  it("o fim do período é o dia de Brasília (23h de São Paulo já é o dia seguinte em UTC)", () => {
    const out = fillSeries([], SP("2026-10-01T00:00:00"), SP("2026-10-01T23:30:00"), "day", zero);
    expect(out.map((p) => p.bucket)).toEqual(["2026-10-01"]);
  });
});

describe("Custos: situação, filtros e contagens", () => {
  const offer = (o: Partial<CostRow["offers"][number]> = {}) => ({ offerId: "o1", label: "100 un.", packQty: 100, priceCents: 4_975, costPerPackCents: 1_000, profitCents: 3_000, marginRatio: 0.6, belowMinimum: false, ...o });
  const row = (o: Partial<CostRow> = {}): CostRow => ({ productId: "p1", sku: "PIX-P39-OUT", name: "Pixel P3.9 Outdoor", kind: "simple", baseUnit: "un", status: "active", unitCostCents: 10, offers: [offer()], ...o });
  it("situação: sem custo > sem preço no site > prejuízo > abaixo do mínimo > ok", () => {
    expect(costSituation(row({ unitCostCents: null, offers: [offer({ costPerPackCents: null, profitCents: null, marginRatio: null })] }))).toBe("sem_custo");
    expect(costSituation(row({ unitCostCents: null, offers: [] }))).toBe("sem_custo");
    expect(costSituation(row({ offers: [] }))).toBe("sem_preco");
    expect(costSituation(row({ offers: [offer({ priceCents: null, profitCents: null, marginRatio: null })] }))).toBe("sem_preco");
    expect(costSituation(row({ offers: [offer(), offer({ offerId: "o2", profitCents: -200, marginRatio: -0.04, belowMinimum: true })] }))).toBe("prejuizo");
    expect(costSituation(row({ offers: [offer({ belowMinimum: true, marginRatio: 0.05 })] }))).toBe("abaixo_minimo");
    expect(costSituation(row())).toBe("ok");
  });
  const rows = [
    row({ productId: "a", sku: "PIX-P39-OUT", name: "Pixel P3.9 Outdoor" }),
    row({ productId: "b", sku: "PCB-P29", name: "Placa receptora P2.9", unitCostCents: null, offers: [offer({ costPerPackCents: null, profitCents: null, marginRatio: null })] }),
    row({ productId: "c", sku: "MOD-500", name: "Módulo 500 mm", offers: [offer({ profitCents: -1, marginRatio: -0.01, belowMinimum: true })] }),
    row({ productId: "d", sku: "FON-5V", name: "Fonte 5 V", offers: [offer({ belowMinimum: true, marginRatio: 0.08 })] }),
    row({ productId: "e", sku: "CAB-1", name: "Cabo de sinal", offers: [] }),
  ];
  it("filtros: aba de situação e busca por nome ou código (sem diferenciar maiúscula nem acento)", () => {
    expect(filterCostRows(rows, {}).map((r) => r.productId)).toEqual(["a", "b", "c", "d", "e"]);
    expect(filterCostRows(rows, { situacao: "sem-custo" }).map((r) => r.productId)).toEqual(["b"]);
    expect(filterCostRows(rows, { situacao: "prejuizo" }).map((r) => r.productId)).toEqual(["c"]);
    expect(filterCostRows(rows, { situacao: "abaixo-do-minimo" }).map((r) => r.productId)).toEqual(["d"]);
    expect(filterCostRows(rows, { situacao: "sem-preco" }).map((r) => r.productId)).toEqual(["e"]);
    expect(filterCostRows(rows, { q: "modulo" }).map((r) => r.productId)).toEqual(["c"]);
    expect(filterCostRows(rows, { q: "pcb-p29" }).map((r) => r.productId)).toEqual(["b"]);
    expect(filterCostRows(rows, { situacao: "inventada" }).map((r) => r.productId)).toEqual(["a", "b", "c", "d", "e"]);   // valor fora da lista = todos
  });
  it("contagens do resumo: cada produto conta numa situação só", () => {
    expect(costCounts(rows)).toEqual({ total: 5, comCusto: 4, semCusto: 1, prejuizo: 1, abaixoMinimo: 1, semPreco: 1 });
  });
});
