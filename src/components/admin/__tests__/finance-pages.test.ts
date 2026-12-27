/**
 * Telas Financeiro e Custos no visual do painel (docs/03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md): lê o código das telas
 * (como `orders-list-period.test.ts`) — a tela de Custos NÃO lê o banco direto, os números vêm dos serviços que já existem, e
 * o que o #41/#56 travou no Financeiro (a faixa de atalhos compartilhada) continua valendo.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const costs = readFileSync("src/app/(admin)/admin/custos/page.tsx", "utf8");
const finance = readFileSync("src/app/(admin)/admin/financeiro/page.tsx", "utf8");
const actions = readFileSync("src/app/(admin)/admin/custos/actions.ts", "utf8");

describe("Custos — a tela não lê o banco; o formulário de custo não mudou", () => {
  it("sem Prisma nem db na tela: a leitura vem de listCostOverview (que reúne costAt, bundleCostAt e estimateMargin)", () => {
    expect(costs).not.toMatch(/@\/lib\/db|db\.product|from "@\/generated\/prisma/);
    expect(costs).not.toMatch(/costAt|bundleCostAt/);   // a tela não chama as funções de custo: o serviço as junta
    expect(costs).toMatch(/import \{ listCostOverview \} from "@\/modules\/costs\/cost-overview\.service"/);
  });
  it("o formulário \"Novo custo\" usa a MESMA action e os MESMOS campos, só com permissão de escrita e só em produto simples", () => {
    expect(costs).toMatch(/import \{ setCostAction \} from "\.\/actions"/);
    expect(costs).toMatch(/<form action=\{setCostAction\}/);
    for (const campo of ['name="productId"', 'name="cost"', 'name="note"']) expect(costs).toContain(campo);
    expect(costs).toMatch(/canWrite && <TD label="Novo custo"/);
    expect(costs).toMatch(/p\.kind === "simple" \?/);
    expect(actions).toMatch(/setProductCost\(u, \{ productId: String\(fd\.get\("productId"\)\), unitCostCents: fromDecimal\(String\(fd\.get\("cost"\)\)\)/);   // a action não mudou
  });
  it("o painel de impacto da ação cost.set (#59) fica acima da lista, só para quem pode gravar custo", () => {
    expect(costs).toContain('import { ImpactPanel } from "@/components/admin/impact-panel"');
    expect(costs).toContain('{canWrite && <div className="mb-3 mt-4"><ImpactPanel action="cost.set" /></div>}');
    expect(costs.indexOf("<ImpactPanel")).toBeLessThan(costs.indexOf("<form action={setCostAction}"));   // vem antes dos formulários que ele explica
  });
  it("destaque para os SEM custo (o Financeiro mostra a margem deles como desconhecida) e filtros por situação e busca", () => {
    expect(costs).toMatch(/label="Sem custo"[^>]*tone=\{counts\.semCusto \? "warning" : undefined\}/);
    expect(costs).toMatch(/as vendas deles ficam com margem desconhecida em Faturamento e lucro/);
    expect(costs).toContain("<FilterTabs");
    expect(costs).toMatch(/role="search"/);
    expect(costs).toMatch(/requirePermission\(user, "costs\.read"\)/);
  });
});

describe("Financeiro — só lê os serviços existentes; comparação com o período anterior; nada depende de hover", () => {
  it("o período anterior vem de previousRange (o mesmo da Visão Geral) e a variação do componente Delta", () => {
    expect(finance).toMatch(/import \{ previousRange \} from "@\/modules\/insights\/insights\.service"/);
    expect(finance).toMatch(/<Delta cur=\{kpis\.revenueCents\} prev=\{kPrev\.revenueCents\} \/>/);
    expect(finance).toMatch(/getKpis\(user, \{ from: prev\.from, to: prev\.to, channel \}\)/);
  });
  it("frete cobrado × pago: a leitura nova (só soma) e o saldo da parte pura", () => {
    expect(finance).toMatch(/getSiteShippingCharged\(user, period\)/);
    expect(finance).toMatch(/shippingBalance\(freteCobrado\.chargedCents, fretePagoSite, freteCobrado\.ordersWithoutShippingCost\)/);   // M-2: com pedido sem custo registrado, não conclui
  });
  it("gráfico do painel (barras com rótulo e tabela equivalente), não o MiniBars que só mostrava o valor ao passar o mouse", () => {
    expect(finance).toMatch(/import \{ BarChart, RankBars, SplitBar \} from "@\/components\/admin\/charts"/);
    expect(finance).not.toMatch(/MiniBars|title=\{`\$\{p\.label\}/);
    expect(finance).toMatch(/fillSeries\(/);   // dia sem venda é zero
  });
  it("custo e lucro desconhecidos ficam como 'desconhecido' (nunca zero) e o aviso leva a Custos", () => {
    expect(finance).toMatch(/s\.costCents == null \? "desconhecido"/);
    expect(finance).toMatch(/kpis\.profitCents == null \? "Desconhecido"/);
    expect(finance).toMatch(/href="\/admin\/custos\?situacao=sem-custo"/);
  });
  it("a faixa de atalhos do #41/#56 continua a mesma e a permissão do serviço continua exigida", () => {
    expect(finance).toMatch(/<DateShortcutNav path="\/admin\/financeiro" keep=\{\{ channel, g: granularity \}\} from=\{sp\.from\} to=\{sp\.to\} \/>/);
    expect(finance).toMatch(/requirePermission\(user, "finance\.read"\)/);
  });
});

describe("Financeiro — rodada de correção da revisão do #63 (M-1, M-2, P-1, P-2, B-1, B-2, B-5, B-6)", () => {
  it("M-1: o período vem de financePeriod (Até limitado a agora, padrão no início do dia) e a tela avisa quando está em andamento", () => {
    expect(finance).toMatch(/financePeriod\(sp\)/);
    expect(finance).not.toMatch(/new Date\(Date\.now\(\) - 29 \* 86_400_000\)/);   // o padrão com a hora quebrada (repetia um dia nos dois períodos)
    expect(finance).not.toMatch(/const bound = /);                                 // o fim do dia sem limitar a agora
    expect(finance).toMatch(/Período em andamento/);
    expect(finance).toMatch(/mesmo tempo decorrido logo antes/);
  });
  it("M-2: a diferença usa a contagem de pedidos sem custo de frete; a tela NÃO escreve 'cobrou mais do que pagou' por conta própria", () => {
    expect(finance).toMatch(/shippingPendingText\(freteCobrado\.ordersWithoutShippingCost, freteCobrado\.ordersCount\)/);
    expect(finance).not.toMatch(/cobrou mais do que pagou/);   // a frase só existe no modelo, e só sem pendência
    expect(finance).not.toMatch(/saldo\.kind === "sobra" &&/);   // sem cor verde decidida na tela para o caso incompleto
    expect(finance).toMatch(/custo registrado/);
    expect(finance).not.toMatch(/custo real registrado/);       // o rótulo antigo (enganoso com pedido sem custo)
  });
  // pacote financeiro (R-130, docs/03-funcionalidades/PACOTE_FINANCEIRO.md): o frete cobrado ENTRA no faturamento e no lucro
  it("P-1 → R-130: as três linhas do frete e a nota 'Como o lucro é calculado' com o frete cobrado DENTRO do faturamento", () => {
    for (const rotulo of ["Frete cobrado do cliente", "Frete pago pela loja", "Resultado do frete"]) expect(finance).toContain(rotulo);
    expect(finance).not.toContain("Faturamento dos itens");
    expect(finance).toMatch(/Como o lucro é calculado/);
    expect(finance).not.toMatch(/frete cobrado do cliente não entra/);
    expect(finance).toMatch(/faturamento \(vendas dos itens − descontos \+ frete cobrado do cliente − estornos confirmados\) − custo dos produtos − tarifa do canal − taxa do meio de pagamento − frete pago pela loja − imposto/);
    expect(finance).toMatch(/o resultado do frete acima já está dentro do lucro/);
  });
  it("R-130: 'De onde vem o faturamento' lista as partes (revenueParts) e diz que só estorno confirmado é abatido", () => {
    expect(finance).toMatch(/const partes = revenueParts\(kpis\)/);
    expect(finance).toMatch(/De onde vem o faturamento/);
    expect(finance).toMatch(/estorno sem resultado confirmado não é abatido/);
  });
  it("P-2/B-6 → R-129: o aviso de venda sem custo diz que o custo é gravado na hora da venda e que o kit agora grava (as vendas antigas de kit não); sem código de risco", () => {
    expect(finance).not.toMatch(/R-129/);                                  // N-6: jargão fora da tela (o registro fica no RISK_REGISTER)
    expect(finance).not.toMatch(/Kits vendidos ainda não gravam custo/);    // R-129 corrigido (site, orçamento e importação do ML)
    expect(finance).toMatch(/Kit vendido grava a soma do custo das peças; vendas de kit feitas antes disso continuam sem custo/);
    expect(finance).toMatch(/gravado na hora da venda/);
    expect(finance).toMatch(/vale para as próximas vendas/);
    expect(finance).not.toMatch(/até o custo ser informado/);
  });
  it("B-1/B-2: sem venda não há barra vazia nem gráfico sem aviso; período longo avisa quantos dias ficaram de fora", () => {
    expect(finance).toMatch(/seriesBucketCount\(from, to, granularity\)/);
    expect(finance).toMatch(/ficaram de fora/);
    expect(finance).toMatch(/\{bar && /);   // barParts devolve null sem faturamento: nenhuma barra com aria-label vazio
  });
  it("B-5: 'Mais vendidos' conta itens (soma de quantity), não 'un.'", () => {
    expect(finance).toMatch(/plural\(p\.itemsCount, "item", "itens"\)/);           // L4: plural certo (antes "item(ns)"); continua contando itens
    expect(finance).not.toMatch(/\$\{p\.itemsCount\} un\./);
  });
});

describe("Financeiro — 2ª rodada da conferência do #63 (N-1, N-2/P-4(b), N-4, N-6)", () => {
  const entre = (a: string, b: string) => { const i = finance.indexOf(a); const j = finance.indexOf(b, i + 1); expect(i, `não achei: ${a}`).toBeGreaterThanOrEqual(0); expect(j, `não achei: ${b}`).toBeGreaterThan(i); return finance.slice(i, j); };
  it("P-4(b) → R-131: o lucro sai ESTIMADO com as contagens (frete sem custo, da MESMA leitura do bloco de frete, e estorno sem resultado) ao lado do lucro, da margem e, na divisão, do frete pago e do lucro", () => {
    expect(finance).toMatch(/const pendenciaLucro = estimatedProfitNote\(freteCobrado\?\.ordersWithoutShippingCost \?\? 0, freteCobrado\?\.ordersCount \?\? 0, kpis\.ordersWithRefundPending, kpis\.ordersWithEstimatedCost\)/);
    expect(finance).toMatch(/label=\{kpis\.profitEstimated \? "Lucro líquido \(estimado\)" : "Lucro líquido"\}/);
    expect(finance).toMatch(/label=\{kpis\.profitEstimated \? "Margem \(estimada\)" : "Margem"\}/);
    expect(finance).toMatch(/s\.estimatedOrders > 0 && <span className="block text-xs text-ad-warning">estimado<\/span>/);
    expect(finance).toMatch(/c\.estimatedOrders > 0 && <span className="block text-xs text-ad-warning">estimado<\/span>/);
    expect(finance).toMatch(/const pendenciaFrete = freteCobrado \? shippingPendingNote\(freteCobrado\.ordersWithoutShippingCost, freteCobrado\.ordersCount, "frete"\)/);
    expect(entre('"Lucro líquido (estimado)"', '"Margem (estimada)"')).toMatch(/pendenciaLucro/);
    const cartaoMargem = finance.split("\n").find((l) => l.includes('"Margem (estimada)"')) ?? "";
    expect(cartaoMargem).toMatch(/pendenciaLucro/);
    expect(finance).toMatch(/p\.key === "profit" && pendenciaLucro/);
    expect(finance).toMatch(/p\.key === "shipping" && pendenciaFrete/);
  });
  it("N-2: o texto que dizia que 'a conta acima avisa, em vez de contar R$ 0' (só vale para o bloco de frete) saiu; o novo diz que lucro, margem e divisão contam o ausente como R$ 0", () => {
    expect(finance).not.toMatch(/a conta acima avisa, em vez de contar R\$ 0 como se fosse certo/);
    expect(finance).toMatch(/contam esse custo como R\$ 0/);
  });
  it("N-6: as duas notas do bloco de frete ficam DENTRO do ramo da loja própria (com o filtro Mercado Livre não há 'resultado acima')", () => {
    const ramo = finance.indexOf("freteCobrado && saldo ?");
    const ml = finance.indexOf("Com o filtro “Mercado Livre”");
    for (const nota of ["Como o lucro é calculado", "Pedido sem esse registro tem custo desconhecido"]) {
      const i = finance.indexOf(nota);
      expect(i, `não achei: ${nota}`).toBeGreaterThan(ramo);
      expect(i, `a nota "${nota}" está fora do ramo da loja própria`).toBeLessThan(ml);
    }
  });
});
