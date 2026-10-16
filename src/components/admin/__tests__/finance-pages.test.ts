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
    expect(costs).toMatch(/as vendas deles ficam com margem desconhecida no Financeiro/);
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
    expect(finance).toMatch(/shippingBalance\(freteCobrado\.chargedCents, fretePagoSite\)/);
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
