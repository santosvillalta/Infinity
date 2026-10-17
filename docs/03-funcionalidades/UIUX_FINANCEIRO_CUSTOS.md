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
  - o período anterior para comparação vem de `previousRange` (`insights.service`, o mesmo da Visão Geral): mesma duração, imediatamente antes. A **entrada** (De/Até, com Até limitado a agora) também é a mesma da Visão Geral desde a rodada de correção (§6.1);
  - a variação é mostrada pelo componente `Delta`, o mesmo dos cartões da Visão Geral.
- **Custos (`/admin/custos`):**
  - custo vigente por `costAt`/`bundleCostAt` (`costs.service`);
  - preço, custo do pacote, lucro e margem de cada opção de venda por `estimateMargin` (`pricing.service`), a mesma conta da tela de Preços: preço − custo do pacote − taxa do canal − imposto; frete fora, porque é por pedido;
  - "abaixo do mínimo" é o mesmo sinal de `estimateMargin`.
- **Única leitura nova, autorizada pela coordenação:** a **soma do frete cobrado do cliente** no site, `getSiteShippingCharged` (`finance.service`):
  - soma `orders.shipping_cents` dos MESMOS pedidos que o Financeiro já conta (`v_sale_lines`: site; pago, em preparação, enviado ou entregue; pela data do pedido);
  - só soma e conta pedidos; não muda nenhuma regra. Na rodada de correção ganhou uma contagem a mais, `ordersWithoutShippingCost`: pedidos do mesmo conjunto sem custo de expedição informado (§6.2).
  - O "frete pago pela loja" continua vindo de `getKpis` (custo real registrado em "Salvar expedição").
- **A tela de Custos não lê mais o banco direto:** a leitura foi para `listCostOverview` (`src/modules/costs/cost-overview.service.ts`), que só junta as funções acima.

## 2. O que muda na tela
**Financeiro**
- Período: os atalhos de sempre (#41) e os campos De/Até/Canal/Agrupar, no estilo do painel.
- **Resumo** (faturamento, pedidos, ticket médio, lucro e margem), cada um com a variação contra o período anterior, que aparece com as datas. No celular, o faturamento ocupa a largura toda e os outros ficam em pares.
- **Para onde vai o faturamento:** custo dos produtos, tarifas do canal, taxa do gateway, frete pago pela loja, imposto e lucro, em R$ e em % do faturamento.
  - Com venda sem custo, custo e lucro aparecem como **desconhecidos**, nunca zero. Há aviso e um link para Custos.
  - Com prejuízo, o valor aparece em destaque.
- **Faturamento por dia/semana:** o gráfico de barras do painel (as mesmas da Visão Geral), com o valor de cada barra em `<title>` e a tabela equivalente logo abaixo; nada depende do mouse. O eixo e os rótulos do gráfico usam reais inteiros ("R$ 1.000"); os centavos estão na tabela logo abaixo.
  - Dias sem venda aparecem como zero, porque são dado e não buraco.
  - A tabela completa (pedidos, custo, taxas, frete, lucro e margem) fica logo abaixo.
- **Frete da loja própria:** as linhas faturamento dos itens, frete cobrado do cliente, frete pago pela loja e resultado do frete, com a nota "como o lucro é calculado" (§6.3).
  - Pedido sem custo de frete registrado entra na conta como desconhecido: "N de M pedido(s) sem custo de frete registrado" e o resultado vira "no máximo R$ X", neutro (§6.2).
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
| Período em andamento, pedido sem custo de frete, kit vendido, período vazio ou longo | Ver §6.7 |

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

## 6. Rodada de correção da revisão independente (`308ae18`: M-1, M-2, P-1, P-2)
> A revisão (comentário no #63) deu **CORREÇÃO OBRIGATÓRIA**, sem BLOQUEANTE nem ALTA: dois números enganosos na tela de
> dinheiro do dono (M-1, M-2) e duas definições que a tela só deixava invisíveis (P-1, P-2). Esta seção foi escrita
> **antes** do código, com o impacto, as falhas e o rollback. Nenhuma regra do `finance.service` muda.

### 6.1 M-1 — o período anterior compara o MESMO tempo
**O problema.** Os atalhos mandam `to` = hoje, e a tela o virava no fim do dia (23:59:59.999), com horas que ainda não
aconteceram, comparado com um período anterior **completo**: "Hoje" às 10h (vendas uniformes) aparecia como −58% e "7 dias"
como −9%, sempre para baixo; a Visão Geral, com `to` = agora, mostrava "igual". Sem parâmetros, a tela usava "agora − 29 dias"
com a hora quebrada: o dia 16/09 ficava nos DOIS períodos, e clicar "Aplicar" sem mudar nada mudava todos os números.

**A correção.** Função pura `financePeriod(sp, now)` (`finance-model.ts`), com teste antes:
- **De** = início do dia de Brasília; sem De, o padrão é o início do dia de hoje − 29 (o mesmo do atalho "30 dias");
- **Até** = fim do dia escolhido, **limitado a agora**; sem Até, agora;
- De depois de Até (por exemplo, De no futuro): a janela vale só o instante De (vazia), nunca "de cabeça para baixo";
- `inProgress` = o período inclui agora. A tela diz: "Período em andamento (até agora): comparado com o mesmo tempo
  decorrido logo antes".
- O período anterior continua vindo de `previousRange` (a mesma função da Visão Geral); o que mudou foi a **entrada**, que
  agora é a mesma. Um teste de banco compara os dois: "Hoje" no Financeiro = período anterior da Visão Geral.

**Impacto.** Só mudam os números de **período em andamento** e o padrão (para o certo). Períodos que já terminaram ficam
iguais, centavo por centavo. Sem dado, migration nem configuração novos.

### 6.2 M-2 — a diferença do frete não conclui com custo desconhecido
**O problema.** "Pago pela loja" vem da view, que trata custo de expedição ausente como R$ 0 (a expedição é opcional e
pedido pago ainda não expedido nem tem expedição). A tela comparava isso com o frete cobrado exato e pintava de verde "a loja
cobrou mais do que pagou". Na captura: 27 pedidos, R$ 675,00 cobrados, R$ 414,00 "pagos" (só 18 pedidos com custo), e a
frase afirmava R$ 261,00 de sobra. Custo desconhecido virou conclusão.

**A correção.**
- `getSiteShippingCharged` passa a devolver também `ordersWithoutShippingCost`: pedidos do MESMO conjunto (site; pago,
  em preparação, enviado ou entregue; pela data do pedido) sem **nenhuma** expedição com custo informado. Custo `0` informado
  conta como informado (retirada, frete grátis); `NULL` não. É a mesma leitura, só leitura, com uma contagem a mais
  (`finance.read`, como antes). A ampliação da "única leitura nova" decorre da instrução da coordenação para esta rodada
  ("mostre desconhecido/parcial"): sem a contagem a tela não saberia quando há pendência.
- A tela mostra as linhas **faturamento dos itens · frete cobrado · frete pago · resultado do frete** (§6.3). "Frete pago" diz
  "só com o custo registrado" e, com pendência, "N de M pedido(s) sem custo de frete registrado".
- **Com pendência, o resultado é "no máximo R$ X", em tom neutro** (sem verde, sem "cobrou mais do que pagou"): custo ausente
  nunca é negativo, então o custo real é igual ou maior que o registrado e o resultado real é igual ou menor que cobrado −
  registrado. **Sem pendência**, o resultado é exato, como antes: sobra (verde), falta (vermelho) ou empate.

**Impacto.** Só a tela e a contagem. A conta do lucro, a view e o "Operação de hoje" não mudam (a Operação já dizia "não
informado"; agora o **bloco de frete** do Financeiro diz o mesmo em vez de R$ 0; o lucro, a margem e a divisão ainda contam o ausente como
R$ 0 — R-131, com aviso ao lado na 2ª rodada, §6.10).

### 6.3 P-1 — como o lucro é calculado (só explicação; a regra NÃO muda)
Pela view `v_sale_lines_profit` e por `getKpis`: **lucro = faturamento dos itens − custo dos produtos − tarifa do canal − taxa
do meio de pagamento − frete PAGO pela loja − imposto**. O faturamento é só dos itens: o **frete cobrado do cliente não
entra** (nem na receita nem no lucro), mas o frete pago entra inteiro como despesa. Isso deixa o lucro do site menor que o
"real" quando a loja cobra frete, e a mesma página dizia, no bloco de frete, "a loja cobrou mais do que pagou": duas histórias.
- **Na tela:** o bloco de frete mostra as quatro linhas e uma nota "Como o lucro é calculado" com a regra acima, dizendo que o
  resultado do frete **não** está somado ao lucro.
- **Decisão do dono, fora deste PR:** se o frete cobrado deve entrar na receita (e o desconto de cupom e o estorno parcial,
  que a revisão aponta como não abatidos do faturamento). Fica registrado para a coordenação numerar o risco.

### 6.4 P-2 — kit vendido não grava custo (R-129)
`checkout.service` grava a foto do custo só para produto simples (`unitCostSnapshotCents: p.kind === "simple" ? … : null`),
no site e no orçamento. Todo período com venda de **kit** fica com custo, lucro e margem "desconhecidos" **para sempre**
(a foto nunca é recalculada). Registrado como **R-129** no `RISK_REGISTER` (dono: Arquiteto; fechamento: o custo do kit =
soma dos custos dos componentes, gravado na venda). **Na tela:** o aviso de venda sem custo explica que o custo é gravado na hora
da venda (informar o custo agora vale para as próximas vendas) e que kit ainda não grava custo (R-129). Corrige também o B-6,
porque o texto antigo ("desconhecidos até o custo ser informado") prometia o que não acontece.

### 6.5 Baratos que entram junto
- **B-1:** período sem venda não desenha mais uma barra vazia com `role="img"` e `aria-label=""` (`barParts` devolve `null`).
- **B-2:** período longo não some mais em silêncio: o gráfico mostra os **últimos** 400 dias/semanas e avisa quantos ficaram
  de fora (a tabela abaixo continua completa).
- **B-4:** este documento (barras: `<title>` e tabela equivalente; "o mesmo da Visão Geral" agora vale para a entrada; cenários
  novos abaixo). **B-5:** "un." em "Mais vendidos" vira "item(ns)" (é a soma de `quantity`, não unidades). **B-6:** §6.4.

### 6.6 Registrado para acompanhamento (não neste PR)
B-3 (rateio por divisão inteira na view: até nº de linhas − 1 centavos por pedido, agora ao lado de um valor exato); B-7 (Custos
estima a margem na quantidade mínima, Preços na quantidade 1; `pct` com ponto × `Delta` com vírgula); B-8 (`listCostOverview`
faz cerca de 10 consultas por opção ativa, antes do filtro: irrelevante hoje, pressão em escala); B-9 (campo "Novo custo"
espremido no computador, pede o "sim" visual do dono); B-10 (eixo do gráfico ≈ 5 px no celular: componente compartilhado
com a Visão Geral); B-13 (frete cobrado em dois lugares; abas de Custos ignoram a busca; `setCostAction` perde `q`/`situacao`);
P-3 (margem por produto sem `costs.read`; sem papel padrão afetado).

### 6.7 Falhas e cenários desta rodada
| Cenário | Como fica |
|---|---|
| "Hoje" às 10h, vendas uniformes | Atual = 00:00–10:00; anterior = ontem 14:00–23:59:59.999 (a mesma da Visão Geral): "igual", não −58% |
| "Este mês" no dia 15 às 10h; "7 dias" | Comparam o mesmo tempo decorrido (não 14,4 × 15 dias nem 6,4 × 7) |
| Sem parâmetros | De = início do dia de hoje − 29; o dia 16/09 não fica nos dois períodos; "Aplicar" sem mudar nada não muda os números |
| Até no futuro | Limitado a agora |
| De no futuro | Janela vazia; sem venda; sem comparação inventada |
| Período já terminado | Idêntico ao de antes |
| Pedido pago sem expedição ou com custo `NULL` | Entra na contagem de "sem custo de frete registrado" |
| Expedição com custo `0` informado | Conta como informada (retirada, frete grátis) |
| Pedido com duas expedições, uma com custo | Conta como registrado (a parcela que falta não se sabe) |
| Todos com custo de frete | Resultado exato: sobra (verde), falta (vermelho) ou empate |
| Alguns sem custo | "No máximo R$ X", neutro; nunca verde nem "cobrou mais" |
| Filtro só Mercado Livre | Sem frete da loja própria (como antes) |
| Período sem venda | Sem barra de divisão e sem gráfico vazio com nome em branco |
| Mais de 400 dias/semanas | Últimos 400 no gráfico, com aviso; tabela e totais completos |
| Venda de kit no período | Lucro "Desconhecido" com o aviso do R-129 (não promete corrigir ao informar o custo) |

### 6.8 Rollback desta rodada
Reverter os commits da rodada (ou o PR inteiro). Não há migration, escrita, transação, lock, configuração nem rota nova. A
contagem nova do `getSiteShippingCharged` é consulta; voltar atrás devolve o número antigo da tela (e os dois problemas).

### 6.9 Testes desta rodada (escritos antes; `docs/evidence/financeiro-custos/revisao-*.log`)
- **Unidade** (`finance-review.test.ts`; em `finance-model.test.ts` o saldo só passou de `toEqual` para `toMatchObject`, pelos campos novos `shownCents` e `sentence`): `financePeriod` (hoje às 10h, este mês, padrão alinhado ao dia, Até no futuro, De no
  futuro, datas inválidas, período já terminado igual ao de antes); `shippingBalance` com pendência (incompleto, nunca "sobra")
  e sem pendência (como antes); `barParts` com faturamento zero; `fillSeries(max)` com `seriesBucketCount`.
- **Telas** (`finance-pages.test.ts`, leitura do código): a página usa `financePeriod` e a contagem, mostra as quatro linhas,
  a nota do lucro e o aviso do R-129; sem "un." e sem a frase antiga do aviso.
- **Banco** (`finance-ui-reads.test.ts`): a contagem de pedidos sem custo de frete (sem expedição, `NULL`, `0`, duas
  expedições); o período "Hoje" do Financeiro = a Visão Geral (`resolveRange` + `previousRange`).

### 6.10 Segunda rodada (conferência do delta `308ae18..e411d80`: **APROVADO COM RISCO RESIDUAL**, head `0b8aa51`)
> Escrito **antes** do código. A revisão fechou o M-1 e o M-2 e pediu uma rodada curta, porque a tela muda: N-1, N-2 com P-4(b),
> N-6, N-4 e N-9, mais o registro dos riscos que a página só deixa à vista. A regra de dinheiro **continua a mesma**: a view, o
> `finance.service` e as server actions não mudam; só a tela, os textos, a documentação e o `RISK_REGISTER`.

- **N-1 — o resultado incompleto mantém o SINAL.** O "Resultado do frete" com pendência mostrava o valor sem sinal
  (`Math.abs`): "−R$ 60,00" aparecia como "R$ 60,00" e, no dia seguinte, com os custos registrados, como "−R$ 150,00" em vermelho. Agora
  o valor mostrado é o próprio resultado, com sinal ("−R$ 60,00 · a loja bancou pelo menos isso"). Com resultado `0` e pendência,
  a frase é "no máximo isso" (verdade: o real é ≤ 0), não "a loja bancou pelo menos isso". Teste do número exibido (`shownCents`).
- **N-2 + P-4(b) — a pendência aparece onde o número ainda conta R$ 0.** O lucro, a margem e a divisão do faturamento continuam
  contando o custo de frete ausente como R$ 0 (é a view; fica registrado como **R-131**). Na tela, a mesma contagem de pedidos da
  loja própria sem custo de frete registrado passa a aparecer **ao lado** desses números: "pode ser menor: N de M pedido(s) da loja
  própria sem custo de frete registrado" nos cartões **Lucro líquido** e **Margem** e na linha **Lucro líquido** da divisão, e "pode
  ser maior: …" na linha **Frete pago pela loja**. O texto "a conta acima avisa, em vez de contar R$ 0 como se fosse certo" (e o §6.2)
  valia só para o bloco de frete: agora diz que o lucro, a margem e a divisão contam esse custo como R$ 0 e a tela avisa quantos faltam.
- **N-6 — as notas ficam no ramo da loja própria, e o jargão sai da tela.** Com o filtro "Mercado Livre", a tela dizia "o resultado
  do frete **acima** não está somado ao lucro" (não há resultado acima) e que "Frete pago" vem de "Salvar expedição" (no Mercado
  Livre vem da planilha importada). As duas notas passam para dentro do ramo da loja própria; o ramo do Mercado Livre fica só com a
  sua frase. O aviso de venda sem custo não mostra mais o código de risco ("R-129"): diz "isso está registrado para correção".
- **N-4 — o R-129 inclui a importação do Mercado Livre**, que também grava o custo NULL para kit (`imports.service.ts` usa
  `costAt`, não `bundleCostAt`; `setProductCost` recusa custo de kit). A frase da tela vira "Kits vendidos ainda não gravam custo"
  (sem "no site").
- **N-9 — documentação e evidência.** O §6.9 citava `limitSeries` (não existe; é `fillSeries(max)` com `seriesBucketCount`) e os
  testes de unidade em `finance-model.test.ts` (estão em `finance-review.test.ts`); o README da evidência dizia "nenhum teste
  afrouxado" mas `1287a2f` trocou 3 `toEqual` por `toMatchObject` em `finance-model.test.ts` (justificado: o saldo ganhou os campos
  `shownCents` e `sentence`); o LEIA-ME das capturas dizia "unidades" onde a tela diz "item(ns)"; typecheck e lint ficaram só como
  frase (agora há um log de saída bruta).
- **Riscos registrados no `RISK_REGISTER`** (numeração reservada pela coordenação; a revisão exige o registro):
  **R-130** (MEDIUM, P-1: o lucro do site não inclui o frete cobrado nem abate cupom e estorno parcial), **R-131** (MEDIUM, P-4:
  custo de frete ausente conta R$ 0 no lucro, na margem e na divisão; mitigado nesta rodada pelo aviso), **R-132** (LOW, P-3: a
  margem por produto sem `costs.read`), **R-133** (LOW, B-3: "sobra R$ 0,01" do rateio por linha). R-130, R-131 e R-132 ficam com o
  Arquiteto e **fecham num PR do pacote financeiro** (junto com o R-129, revisão financeira com Opus): o frete cobrado entra no
  faturamento e no lucro; cupom e estorno parcial reduzem o faturamento; com pedido sem custo de frete, o lucro aparece como
  "estimado" com a contagem. O R-133 fica com a UI/UX.
- **Ainda abertos, sem código nesta rodada:** N-5 (pedido entregue com custo de frete em branco não aceita mais o custo pelo painel:
  a pendência nunca some; entra no R-131), N-7 ("mesma duração" não é "mesmo mês"), N-8 (duas expedições, só uma com custo; hoje
  inalcançável), N-10 (cobertura do texto "Período em andamento" e do aviso do gráfico, hoje só por leitura do código).

**Falhas e cenários desta rodada**
| Cenário | Como fica |
|---|---|
| Resultado do frete incompleto e negativo (−R$ 60,00) | Mostra "−R$ 60,00", neutro, "a loja bancou pelo menos isso…" |
| Resultado do frete incompleto e zero | "R$ 0,00 · no máximo isso: o custo de frete de alguns pedidos ainda não foi registrado" |
| Pendência = 0 | Nenhuma nota nova aparece; o resultado é exato |
| Pendência > 0 e filtro "todos" | A nota fica ao lado do lucro, da margem, do "Frete pago" e do "Lucro líquido" da divisão |
| Filtro só "Mercado Livre" | Sem frete da loja própria: nenhuma nota de pendência; só a frase do Mercado Livre |
| Lucro desconhecido (venda sem custo) | A nota de pendência não aparece no cartão (o lucro já é "Desconhecido") |

**Rollback:** reverter os commits desta rodada. Só tela, texto, documentação e registro de risco; sem migration, dado, regra nem rota.

**Testes desta rodada** (escritos antes): `finance-review.test.ts` (sinal de `shownCents`, resultado zero com pendência, a nota
"pode ser menor/maior") e `finance-pages.test.ts` (a nota ao lado do lucro, da margem e da divisão; as notas dentro do ramo da loja
própria; nada de "R-129" na tela; "Kits vendidos ainda não gravam custo" sem "no site"; a frase antiga que exagerava saiu).
