# Financeiro e Custos no visual do painel

> [Índice da documentação](../README.md) › **Funcionalidades**

> Pedido do dono (12/10/2026): `/admin/custos` e o Financeiro "ficaram bem distantes do design e visual do site". Ele quer
> as duas telas no padrão do resto do painel e "com mais coisa". Branch `claude/uiux-finance-pages`, base `main` `def5eab`.
> Escrito ANTES do código. Precisa do "sim" do dono (capturas antes/depois com a coordenação) e de revisão independente
> com `infinity-financial-review`.

## 1. Regra de ouro: nenhuma regra de dinheiro nova
Os números saem só dos serviços que já existem. As telas só montam e explicam:
- **Financeiro (`/admin/financeiro`):**
  - `getKpis`, `getSeries`, `getChannelComparison`, `getProductPerformance` e `getProductsWithoutSales` (`finance.service`), todos sobre a view `v_sale_lines_profit`;
  - o período anterior para comparação vem de `previousRange` (`insights.service`, o mesmo da Visão Geral): mesma duração, imediatamente antes;
  - a variação é mostrada pelo componente `Delta`, o mesmo dos cartões da Visão Geral.
- **Custos (`/admin/custos`):**
  - custo vigente por `costAt`/`bundleCostAt` (`costs.service`);
  - preço, custo do pacote, lucro e margem de cada opção de venda por `estimateMargin` (`pricing.service`), a mesma conta da tela de Preços: preço − custo do pacote − taxa do canal − imposto; frete fora, porque é por pedido;
  - "abaixo do mínimo" é o mesmo sinal de `estimateMargin`.
- **Única leitura nova, autorizada pela coordenação:** a **soma do frete cobrado do cliente** no site, `getSiteShippingCharged` (`finance.service`):
  - soma `orders.shipping_cents` dos MESMOS pedidos que o Financeiro já conta (`v_sale_lines`: site; pago, em preparação, enviado ou entregue; pela data do pedido);
  - só soma e conta pedidos; não muda nenhuma regra.
  - O "frete pago pela loja" continua vindo de `getKpis` (custo real registrado em "Salvar expedição").
- **A tela de Custos não lê mais o banco direto:** a leitura foi para `listCostOverview` (`src/modules/costs/cost-overview.service.ts`), que só junta as funções acima.

## 2. O que muda na tela
**Financeiro**
- Período: os atalhos de sempre (#41) e os campos De/Até/Canal/Agrupar, no estilo do painel.
- **Resumo** (faturamento, pedidos, ticket médio, lucro e margem), cada um com a variação contra o período anterior, que aparece com as datas. No celular, o faturamento ocupa a largura toda e os outros ficam em pares.
- **Para onde vai o faturamento:** custo dos produtos, tarifas do canal, taxa do gateway, frete pago pela loja, imposto e lucro, em R$ e em % do faturamento.
  - Com venda sem custo, custo e lucro aparecem como **desconhecidos**, nunca zero. Há aviso e um link para Custos.
  - Com prejuízo, o valor aparece em destaque.
- **Faturamento por dia/semana:** o gráfico de barras do painel (as mesmas da Visão Geral), cada barra com rótulo acessível e a tabela equivalente; nada depende do mouse. O eixo e os rótulos do gráfico usam reais inteiros ("R$ 1.000"); os centavos estão na tabela logo abaixo.
  - Dias sem venda aparecem como zero, porque são dado e não buraco.
  - A tabela completa (pedidos, custo, taxas, frete, lucro e margem) fica logo abaixo.
- **Frete da loja própria:** cobrado do cliente × pago pela loja, e a diferença.
  - Pedido sem custo de frete registrado conta R$ 0 no "pago", e a tela diz isso.
  - No Mercado Livre o frete vem nas vendas importadas, e a tela também diz isso.
- **Taxas e canais:** a divisão do faturamento por canal e a tabela por canal (pedidos, faturamento, taxas, lucro, margem e ticket). Os blocos lado a lado (frete × canais; mais vendidos × margem) só ficam em duas colunas em tela bem larga (a partir de 1536 px); abaixo disso, um por linha, para as tabelas não ficarem cortadas.
- **Produtos:**
  - mais vendidos por faturamento (unidades e pedidos);
  - margem por produto: com menos de 10 produtos com margem, uma lista só, do maior para o menor (duas listas repetiriam os mesmos produtos); com 10 ou mais, "Maiores" e "Menores". Margem negativa em vermelho, com a palavra "prejuízo";
  - produtos ativos sem venda.

  Todos com link para o produto.

**Custos**
- **Resumo:** quantos produtos têm custo, quantos estão **sem custo** (destaque: as vendas deles ficam com margem desconhecida no Financeiro), quantos estão com prejuízo, abaixo da margem mínima ou sem preço no site.
- **Filtros:** busca por nome ou código e abas por situação (todos, sem custo, prejuízo, abaixo do mínimo, sem preço).
- **Lista:** produto, custo atual por unidade base e, para cada opção de venda, o preço no site, o custo do pacote, a margem em R$ e em %, com selo de situação. O formulário "Novo custo" fica igual: mesma action, mesma regra de vigência.
- **Painel de impacto (#59):** a ação `cost.set` continua com o painel de impacto do #59, `<ImpactPanel action="cost.set" />`, logo acima da lista e só para quem tem `costs.write` (a mesma regra do formulário). Foi mantido ao incorporar a `main` `2f7b49b`; o texto do painel vem de `config/admin-action-impact.ts`, não desta tela.
- No celular, cada produto vira um cartão: título, situação, custo e opções empilhadas.

## 3. Falhas e cenários
| Cenário | Como fica |
|---|---|
| Venda sem custo no período | Custo, lucro e margem "desconhecidos" (nunca zero); aviso com link para Custos |
| Período anterior sem venda | Variação "sem base anterior" (não inventa %) |
| Faturamento zero | % do faturamento não aparece (sem divisão por zero) |
| Prejuízo no período | Lucro negativo em vermelho, com texto; fora da barra de divisão (que só soma partes positivas) |
| Opção sem preço no site | "Sem preço no site" (a margem não é estimada) |
| Produto sem custo | Selo "sem custo"; a margem das opções aparece como desconhecida |
| Kit | Custo = soma dos componentes; sem formulário de custo próprio (regra de sempre) |
| Pessoa sem `costs.read` | Não abre Custos (como hoje). No Financeiro, a margem por produto continua a regra do serviço (custo por produto exige `costs.read`) |
| Muitos produtos | `listCostOverview` processa em lotes; a tela continua sendo só leitura |
| Filtro de canal = Mercado Livre | O bloco de frete da loja própria explica que não se aplica |

## 4. Rollback
Reverter o PR. Não há migration, dado nem configuração. A única leitura nova (`getSiteShippingCharged`) é só consulta.

## 5. Testes (escritos antes)
- Unidade: `src/components/admin/__tests__/finance-model.test.ts`. Cobre a divisão do faturamento (custo desconhecido, prejuízo e faturamento zero), o saldo do frete, os dias sem venda como zero e a situação, os filtros e as contagens de Custos.
- Telas (lê o código, como o teste do #56): `src/components/admin/__tests__/finance-pages.test.ts` — a tela de Custos não lê o banco, o formulário "Novo custo" tem a mesma action e os mesmos campos, o Financeiro usa `previousRange`, `Delta`, `BarChart` e a leitura do frete, e a faixa de atalhos do #41/#56 não mudou. Também fixa que o painel de impacto de `cost.set` fica antes dos formulários e só com permissão de escrita.
- Banco: `tests/db/finance-ui-reads.test.ts`.
  - A soma do frete cobrado usa os mesmos pedidos do Financeiro: pedido não pago não entra; o filtro de Mercado Livre não tem frete da loja própria.
  - `listCostOverview` lê o custo e a margem das funções existentes.
  - Testa permissões.
- Evidência: `docs/evidence/financeiro-custos/`. Capturas antes/depois (computador e celular) em `coordenacao\capturas\financeiro\`.
