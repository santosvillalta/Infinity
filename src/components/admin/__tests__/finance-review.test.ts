/**
 * Rodada de correção da revisão independente do PR #63 (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md §6): contas de TELA,
 * funções puras. Nenhuma regra de dinheiro nova — o lucro, a view e o `previousRange` continuam sendo os de sempre.
 *  - M-1: o período do Financeiro compara o MESMO tempo (Até limitado a agora; padrão alinhado ao dia de Brasília);
 *  - M-2: a diferença do frete não conclui nada quando há pedido sem custo de frete registrado;
 *  - B-1/B-2: faturamento zero não vira barra vazia; período longo não some em silêncio.
 */
import { describe, expect, it } from "vitest";
import { barParts, fillSeries, financePeriod, revenueBreakdown, seriesBucketCount, shippingBalance, shippingPendingNote, shippingPendingText } from "../finance-model";

const NOW = new Date("2026-10-15T13:00:00.000Z");   // 10:00 em Brasília (UTC−3)
const SP = (s: string) => new Date(`${s}-03:00`);

describe("M-1 — financePeriod: o período anterior compara o MESMO tempo", () => {
  it("'Hoje' às 10h vai de 00:00 de hoje até AGORA (não até 23:59 de hoje) e está em andamento", () => {
    const p = financePeriod({ from: "2026-10-15", to: "2026-10-15" }, NOW);
    expect(p.from).toEqual(SP("2026-10-15T00:00:00.000"));
    expect(p.to).toEqual(NOW);
    expect(p.inProgress).toBe(true);
  });
  it("'7 dias' e 'Este mês' (o Até do atalho é hoje) também terminam em agora", () => {
    const sete = financePeriod({ from: "2026-10-09", to: "2026-10-15" }, NOW);
    expect(sete.from).toEqual(SP("2026-10-09T00:00:00.000")); expect(sete.to).toEqual(NOW);
    const mes = financePeriod({ from: "2026-10-01", to: "2026-10-15" }, NOW);
    expect(mes.from).toEqual(SP("2026-10-01T00:00:00.000")); expect(mes.to).toEqual(NOW);
  });
  it("sem parâmetros: De = início do dia de hoje − 29 (o dia 16/09 NÃO sai pela metade) e Até = agora", () => {
    const p = financePeriod({}, NOW);
    expect(p.from).toEqual(SP("2026-09-16T00:00:00.000"));
    expect(p.to).toEqual(NOW);
    expect(p.inProgress).toBe(true);
  });
  it("'Aplicar' sem mudar nada devolve o MESMO período (os campos mostram o dia de Brasília de De e de Até)", () => {
    const padrao = financePeriod({}, NOW);
    const volta = financePeriod({ from: "2026-09-16", to: "2026-10-15" }, NOW);
    expect(volta.from).toEqual(padrao.from); expect(volta.to).toEqual(padrao.to);
  });
  it("Até já passado: o fim do dia (23:59:59.999), como antes — período fechado não muda um centavo", () => {
    const p = financePeriod({ from: "2026-09-01", to: "2026-09-30" }, NOW);
    expect(p.from).toEqual(SP("2026-09-01T00:00:00.000"));
    expect(p.to).toEqual(SP("2026-09-30T23:59:59.999"));
    expect(p.inProgress).toBe(false);
  });
  it("Até no futuro é limitado a agora", () => {
    const p = financePeriod({ from: "2026-10-01", to: "2026-12-31" }, NOW);
    expect(p.to).toEqual(NOW); expect(p.inProgress).toBe(true);
  });
  it("só Até (sem De): De = hoje − 29; só De: Até = agora", () => {
    expect(financePeriod({ to: "2026-10-10" }, NOW).from).toEqual(SP("2026-09-16T00:00:00.000"));
    const soDe = financePeriod({ from: "2026-10-05" }, NOW);
    expect(soDe.from).toEqual(SP("2026-10-05T00:00:00.000")); expect(soDe.to).toEqual(NOW);
  });
  it("De no futuro: a janela vale só o instante De (vazia), nunca de cabeça para baixo; nada em andamento", () => {
    const p = financePeriod({ from: "2026-12-01", to: "2026-12-31" }, NOW);
    expect(p.from).toEqual(SP("2026-12-01T00:00:00.000"));
    expect(p.to.getTime()).toBeGreaterThanOrEqual(p.from.getTime());
    expect(p.inProgress).toBe(false);
  });
  it("De depois de Até (os dois no passado): janela vazia, sem inverter", () => {
    const p = financePeriod({ from: "2026-09-20", to: "2026-09-10" }, NOW);
    expect(p.to.getTime()).toBeGreaterThanOrEqual(p.from.getTime());
  });
  it("data inválida ou fora do formato é ignorada (vale o padrão), nunca um período inventado", () => {
    const padrao = financePeriod({}, NOW);
    for (const ruim of ["x", "2026-02-30", "2026-13-01", "15/10/2026", ""]) {
      const p = financePeriod({ from: ruim, to: ruim }, NOW);
      expect(p.from).toEqual(padrao.from); expect(p.to).toEqual(padrao.to);
    }
  });
  it("virada do dia: às 00:30 de Brasília 'Hoje' tem 30 minutos (não o dia inteiro)", () => {
    const agora = new Date("2026-10-15T03:30:00.000Z");   // 00:30 em Brasília
    const p = financePeriod({ from: "2026-10-15", to: "2026-10-15" }, agora);
    expect(p.to.getTime() - p.from.getTime()).toBe(30 * 60_000);
  });
});

describe("M-2 — a diferença do frete não conclui nada com custo de frete desconhecido", () => {
  it("sem pendência: exato, como antes — sobra, falta ou empate", () => {
    expect(shippingBalance(67_500, 41_400)).toMatchObject({ diffCents: 26_100, kind: "sobra" });
    expect(shippingBalance(67_500, 41_400, 0).sentence).toBe("a loja cobrou mais do que pagou");
    expect(shippingBalance(0, 2_500)).toMatchObject({ diffCents: -2_500, kind: "falta", sentence: "a loja bancou essa parte do frete" });
    expect(shippingBalance(1_000, 1_000)).toMatchObject({ diffCents: 0, kind: "empate", sentence: "cobrado = pago" });
  });
  it("com pelo menos um pedido sem custo registrado: 'incompleto', NUNCA 'sobra' (nem a frase 'cobrou mais do que pagou')", () => {
    const b = shippingBalance(67_500, 41_400, 9);   // os números da captura: 27 pedidos, 18 com custo
    expect(b.kind).toBe("incompleto");
    expect(b.diffCents).toBe(26_100);   // cobrado − registrado: o MÁXIMO que o resultado real pode ser
    expect(b.sentence).toMatch(/no máximo/);
    expect(b.sentence).not.toMatch(/cobrou mais/);
  });
  it("com pendência e resultado já negativo: a loja bancou PELO MENOS isso (custo ausente nunca é negativo)", () => {
    const b = shippingBalance(1_000, 2_500, 1);
    expect(b.kind).toBe("incompleto");
    expect(b.sentence).toMatch(/pelo menos/);
    expect(b.sentence).not.toMatch(/cobrou mais/);
  });
  it("com pendência e empate aparente: continua incompleto (não afirma 'cobrado = pago')", () => {
    const b = shippingBalance(1_000, 1_000, 3);
    expect(b.kind).toBe("incompleto"); expect(b.sentence).not.toMatch(/cobrado = pago/);
  });
  it("o texto da pendência diz quantos pedidos faltam; sem pendência não aparece", () => {
    expect(shippingPendingText(9, 27)).toBe("9 de 27 pedido(s) sem custo de frete registrado");
    expect(shippingPendingText(0, 27)).toBeNull();
    expect(shippingPendingText(1, 1)).toBe("1 de 1 pedido(s) sem custo de frete registrado");
  });
});

describe("B-1 — período sem venda não desenha barra vazia", () => {
  it("faturamento zero (e tudo zero): barParts devolve null (nunca [] — que é 'verdadeiro' no JSX)", () => {
    const b = revenueBreakdown({ revenueCents: 0, costCents: 0, channelFeeCents: 0, gatewayFeeCents: 0, shippingCostCents: 0, taxCents: 0, profitCents: 0, missingCostLines: 0 });
    expect(barParts(b)).toBeNull();
  });
  it("com faturamento e custo conhecido, a barra continua como antes", () => {
    const b = revenueBreakdown({ revenueCents: 100_000, costCents: 40_000, channelFeeCents: 10_000, gatewayFeeCents: 2_000, shippingCostCents: 8_000, taxCents: 6_000, profitCents: 34_000, missingCostLines: 0 });
    expect(barParts(b)?.map((p) => p.key)).toEqual(["cost", "channelFee", "gatewayFee", "shipping", "tax", "profit"]);
  });
});

describe("B-2 — período longo: o gráfico mostra os ÚLTIMOS 400 e a tela sabe quantos ficaram de fora", () => {
  const zero = (bucket: string) => ({ bucket, revenueCents: 0 });
  it("de 01/01/2025 até hoje, por dia: 653 dias; o gráfico traz os 400 mais recentes (o último é hoje) e 253 ficam de fora", () => {
    const from = SP("2025-01-01T00:00:00"); const to = NOW;
    expect(seriesBucketCount(from, to, "day")).toBe(653);
    const out = fillSeries([{ bucket: "2026-10-14", revenueCents: 900 }], from, to, "day", zero);
    expect(out).toHaveLength(400);
    expect(out.at(-1)).toEqual({ bucket: "2026-10-15", revenueCents: 0 });
    expect(out.at(-2)).toEqual({ bucket: "2026-10-14", revenueCents: 900 });
    expect(out[0].bucket).toBe("2025-09-11");
    expect(seriesBucketCount(from, to, "day") - out.length).toBe(253);
  });
  it("período curto não muda: todos os dias, nada de fora", () => {
    const from = SP("2026-10-01T00:00:00"); const to = SP("2026-10-05T23:59:59");
    expect(seriesBucketCount(from, to, "day")).toBe(5);
    expect(fillSeries([], from, to, "day", zero)).toHaveLength(5);
  });
  it("por semana: a contagem acompanha a segunda-feira de cada semana", () => {
    const from = SP("2026-10-01T00:00:00"); const to = SP("2026-10-20T23:59:59");   // quinta … terça: semanas de 28/09, 05/10, 12/10, 19/10
    expect(seriesBucketCount(from, to, "week")).toBe(4);
    expect(fillSeries([], from, to, "week", zero).map((p) => p.bucket)).toEqual(["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19"]);
  });
  it("o limite pode ser dado (aqui, 3 dias): vêm os 3 mais recentes", () => {
    const out = fillSeries([], SP("2026-10-01T00:00:00"), SP("2026-10-05T23:59:59"), "day", zero, 3);
    expect(out.map((p) => p.bucket)).toEqual(["2026-10-03", "2026-10-04", "2026-10-05"]);
  });
});

describe("2ª rodada — N-1: o resultado incompleto mantém o SINAL (o número exibido é testado)", () => {
  it("o valor mostrado é o próprio resultado, com sinal: positivo, negativo e zero", () => {
    expect(shippingBalance(67_500, 41_400, 9).shownCents).toBe(26_100);
    expect(shippingBalance(1_000, 2_500, 1).shownCents).toBe(-1_500);
    expect(shippingBalance(0, 6_000, 3).shownCents).toBe(-6_000);   // 5 pedidos de frete grátis, 2 expedidos a R$ 30,00 e 3 sem custo
    expect(shippingBalance(1_000, 1_000, 3).shownCents).toBe(0);
  });
  it("o mesmo fato mantém o sinal em todos os estados: falta exata e falta incompleta são ambas negativas", () => {
    expect(Math.sign(shippingBalance(0, 6_000, 0).shownCents)).toBe(-1);
    expect(Math.sign(shippingBalance(0, 6_000, 3).shownCents)).toBe(-1);
    expect(shippingBalance(0, 6_000, 0).shownCents).toBe(-6_000);
  });
  it("sem pendência o número exibido é o de sempre (sobra, falta e empate)", () => {
    expect(shippingBalance(15_000, 12_000).shownCents).toBe(3_000);
    expect(shippingBalance(5_000, 9_000).shownCents).toBe(-4_000);
    expect(shippingBalance(7_000, 7_000).shownCents).toBe(0);
  });
  it("resultado zero com pendência: 'no máximo isso' (o real é ≤ 0), não 'a loja bancou pelo menos isso'", () => {
    const b = shippingBalance(1_000, 1_000, 3);
    expect(b.kind).toBe("incompleto");
    expect(b.sentence).toMatch(/no máximo/);
    expect(b.sentence).not.toMatch(/pelo menos/);
  });
});

describe("2ª rodada — N-2 / P-4(b): a pendência ao lado do lucro e do frete pago", () => {
  it("lucro e margem: 'pode ser menor' — o custo de frete ausente conta R$ 0 e o lucro real é igual ou menor", () => {
    expect(shippingPendingNote(9, 27, "lucro")).toBe("pode ser menor: 9 de 27 pedido(s) da loja própria sem custo de frete registrado");
  });
  it("frete pago: 'pode ser maior' — o custo real é igual ou maior que o registrado", () => {
    expect(shippingPendingNote(9, 27, "frete")).toBe("pode ser maior: 9 de 27 pedido(s) da loja própria sem custo de frete registrado");
  });
  it("sem pendência, nenhuma nota", () => {
    expect(shippingPendingNote(0, 27, "lucro")).toBeNull();
    expect(shippingPendingNote(0, 27, "frete")).toBeNull();
  });
});
