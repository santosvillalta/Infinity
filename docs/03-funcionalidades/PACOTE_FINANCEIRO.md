# Pacote financeiro — faturamento e lucro reais (R-129, R-130, R-131, R-132)

> [Índice da documentação](../README.md) › [Funcionalidades](.) › **Pacote financeiro**

Escrito **antes** do código (regra do `CLAUDE.md`: mexe em dinheiro e tem migration). Base: `main` `708181d`. Dono: Arquiteto.
Os riscos vêm da revisão do PR #63 (Financeiro e Custos, [`UIUX_FINANCEIRO_CUSTOS.md`](UIUX_FINANCEIRO_CUSTOS.md) §6.10) e estão
no [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md). Nada aqui cobra, estorna, libera dinheiro ou mexe em estoque:
muda **como o painel conta** o que já aconteceu, e o custo que a venda de kit grava.

## 1. O que muda

| Risco | Hoje | Depois |
|---|---|---|
| **R-130** frete cobrado | o frete que o cliente pagou (`orders.shipping_cents`) não entra no faturamento; o frete que a loja pagou entra inteiro como despesa | o frete cobrado entra no faturamento (e, por consequência, no lucro e na margem) |
| **R-130** cupom e desconto do orçamento | `orders.discount_cents` não é abatido | o desconto do pedido reduz o faturamento |
| **R-130** estorno parcial | não é abatido; e a taxa do meio de pagamento **some** (a view só lia pagamento `approved`, e o estorno parcial muda o pagamento para `partially_refunded`) | o estorno **confirmado** reduz o faturamento; a taxa continua contando (lado conservador, §3) |
| **R-131** custo de frete ausente | conta R$ 0 e o lucro aparece como exato | o lucro e a margem aparecem como **"estimados"**, com a contagem de pedidos sem custo de frete registrado (decisão da coordenação, 16/10) |
| **R-129** kit vendido | a venda de kit grava custo NULL (site, orçamento e importação do Mercado Livre) → lucro "desconhecido" para sempre | a venda grava o custo do kit = soma dos custos dos componentes na data (`bundleCostAt`, a mesma conta de Custos e Preços); componente sem custo → continua desconhecido (nunca zero) |
| **R-132** margem por produto | `getProductPerformance` esconde custo e lucro sem `costs.read`, mas devolve `marginRatio` (dá para deduzir o custo) | sem `costs.read`, a margem também vem nula, e as listas por margem ficam vazias (a ordem já revelaria a margem) |

Fórmula, igual para o site e o Mercado Livre (`PROJECT_CONTEXT.md` §5.4 continua valendo):

```
faturamento = itens − desconto do pedido + frete cobrado − estorno confirmado        (Mercado Livre: itens, como hoje)
lucro       = faturamento − custo dos produtos − tarifa do canal − taxa do meio de pagamento − frete pago pela loja − imposto
margem      = lucro ÷ faturamento        (custo de produto ausente → custo, lucro e margem NULL, nunca zero — sem mudança)
```

### 1.1 Onde (uma fonte só)
- **Migration nova `20261028190000_finance_net_revenue`** (só views; nenhum dado é escrito). Recria `v_sale_lines` e as três views
  que dependem dela (`v_sale_lines_profit`, `v_orders_summary`, `v_weekly_kpis`), com as mesmas colunas na mesma ordem e seis
  colunas novas no fim: `items_revenue_cents`, `discount_cents`, `shipping_charged_cents`, `refunded_cents` (as partes do
  faturamento) e `shipping_cost_known`, `refund_settled` (as marcas do "estimado"). Todos os leitores (Financeiro, Visão Geral,
  Análises, Atenção, Promoções, contexto da IA) já leem `revenue_cents` desta view: a correção vale para todos de uma vez, sem
  conta paralela (ADR "Financeiro em views", `PROJECT_CONTEXT.md` §10).
- **Rateio exato por linha.** Os valores do PEDIDO (desconto, frete cobrado, estorno, taxa, frete pago, imposto) são divididos
  entre as linhas pelo valor de cada linha, com arredondamento **acumulado** (a parte da linha *i* = ⌊A·Σᵢ/W⌋ − ⌊A·Σᵢ₋₁/W⌋, na
  ordem do id da linha): a soma das linhas é **exatamente** o valor do pedido (antes, a divisão inteira perdia até nº de linhas − 1
  centavos por pedido — é a causa do R-133). Pedido com todas as linhas em R$ 0: divide por igual.
- `finance.service.ts`: `getKpis` devolve as partes do faturamento (`itemsRevenueCents`, `discountCents`, `shippingChargedCents`,
  `refundedCents`) e o "estimado" (`profitEstimated`, `ordersWithoutShippingCost`, `ordersWithRefundPending`); `getSeries` e
  `getChannelComparison` devolvem `estimatedOrders` por linha; `getProductPerformance` esconde `marginRatio` sem `costs.read`.
- `costs.service.ts`: `saleUnitCostAt(produto, data, tx)` — kit → `bundleCostAt`, simples → `costAt`, lidos **na transação da
  venda**. Usado por `placeOrder`, `placeOrderFromQuote` e pela importação do Mercado Livre (prévia e aplicação).
- Tela do Financeiro: de onde vem o faturamento (itens, frete cobrado, descontos, estornos); "estimado" com a contagem no lucro,
  na margem, na divisão, na tabela por dia/semana e na de canais; textos do bloco de frete e do aviso de venda sem custo
  ajustados à regra nova. **Mudança visual: precisa do "sim" do dono pelas capturas.**

## 2. Regras de dinheiro (lado seguro)

1. **Estorno só abate quando CONFIRMADO.** O valor é `payment_refunded_out(pagamento)` — a mesma função do banco que o R-38 usa
   como "saída confirmada" (estorno concluído pelo sistema + estorno aprovado observado no Mercado Pago por id). Estorno em
   andamento, com resultado desconhecido ou manual pendente **não** é abatido (nunca "estornado por suposição") e marca o pedido:
   o lucro fica "estimado" e a tela diz quantos pedidos têm estorno sem resultado confirmado.
2. **Só o pagamento que liquidou o pedido.** O estorno é o do `orders.settled_payment_id`. Pedido legado sem essa identidade usa o
   candidato único (a mesma regra de `order_refund_fulfillment_block`: aprovado/estornado/contestado, fora cobrança adicional);
   **ambíguo → nada é abatido e o pedido fica marcado** ("estimado"). Assim, devolver uma **cobrança em dobro** (R-89, cobrança
   adicional) não reduz o faturamento: aquele dinheiro nunca foi contado como venda.
3. Estorno total continua como hoje: o pedido vai para "Estornado" e sai do faturamento inteiro (a view só conta pedido pago,
   em preparação, enviado ou entregue). Por segurança, o abatimento nunca passa do total do pedido.
4. **Taxa do meio de pagamento:** passa a contar também o pagamento `partially_refunded`. Não sabemos se o Mercado Pago devolve
   parte da taxa num estorno parcial: contar a taxa inteira deixa o lucro, no máximo, um pouco menor que o real (conservador);
   antes, a taxa sumia e o lucro ficava maior.
5. **Custo de frete ausente** continua somando R$ 0 nas colunas (o número existe), mas **não é mais apresentado como exato**: a
   regra de "registrado" é a mesma do #63 (`getSiteShippingCharged`): o pedido tem pelo menos uma expedição com custo informado;
   custo 0 informado (retirada, frete grátis) conta como registrado.
6. **Kit:** custo do kit = Σ custo vigente de cada componente × quantidade, na data da venda; sem composição ou com componente
   sem custo → NULL (desconhecido). Vendas antigas de kit **não são recalculadas** (a foto da venda é imutável, `PROJECT_CONTEXT.md`
   §5.5): continuam "desconhecidas" — corrigir à mão ou aceitar é decisão do dono (já registrada no R-129).
7. **Mercado Livre não muda:** a planilha (`finance.week-2026-09-07`: 1.613,73 / 437,37 / 27,10 %) tem de continuar batendo.

## 3. Impacto

- **Números do painel mudam** (é o objetivo): o faturamento do site sobe com o frete cobrado e desce com descontos e estornos
  parciais; o ticket médio passa a incluir o frete (é o que o cliente pagou). Lucro e margem do site sobem quando a loja cobra
  frete. Isso vale para todas as telas que leem a view (Financeiro, Visão Geral, Análises, canais, Atenção, desempenho de
  promoção). As telas que já mostram "frete cobrado" e "descontos" à parte (canal Loja própria, Operação, item do pedido) só
  informam; nenhuma soma de novo.
- **Por produto** ("Mais vendidos", margem por produto, desempenho do produto, comparação, alerta site × Mercado Livre, promoção,
  sugestões, IA): vale a receita dos **itens** (itens − desconto − estorno), **sem o frete** — o frete é do pedido (revisão do PR
  #77, A2, §9). O Mercado Livre não tem frete na receita, então a comparação site × ML por produto continua justa.
- **Atenção/insights** que comparam margem com o mínimo podem mudar de nível com os números corrigidos.
- **Banco:** só views; leitura um pouco mais pesada (chamadas de `payment_refunded_out` e `payment_refund_exposure` por **linha** do período). Volume da loja
  pequeno; índices existentes (`payments.order_id`, `payment_refunds.order_id`, `shipments.order_id`).
- **Venda de kit:** `placeOrder`/`placeOrderFromQuote` fazem até N leituras a mais (uma por componente), dentro da transação que
  já trava os produtos. Nenhuma regra de estoque ou preço muda.
- **Não muda:** pagamento, estorno, estoque, reserva, pedido, cliente, acesso, e-mail. Nenhuma ação nova no painel.

## 4. Cenários de falha

| Cenário | Comportamento |
|---|---|
| Estorno parcial com resultado desconhecido (`unknown`) ou em andamento | não abate; pedido marcado; lucro "estimado" com a contagem |
| Estorno parcial confirmado só no painel do Mercado Pago (observado por id) | abate (entra em `payment_refunded_out`) |
| Cobrança em dobro devolvida (R-89) | não abate (não é o pagamento que liquidou o pedido) |
| Pedido legado com dois pagamentos aprovados e sem identidade | não abate; marcado ("estimado") |
| Clique duplo / dois estornos | o abatimento é o que o banco confirma (ledger idempotente do R-38); a view não soma pedido duas vezes |
| Pedido de 3 itens de R$ 10,00 com frete R$ 10,00 | as linhas somam exatamente R$ 10,00 de frete (sem "sobra R$ 0,01") |
| Pedido com todas as linhas a R$ 0,00 | divide por igual (sem divisão por zero) |
| Venda de kit sem composição ou com componente sem custo | custo NULL → "desconhecido" (nunca zero) |
| Componente do kit muda de custo depois da venda | a venda guarda a foto da data; nada é recalculado |
| Importação do ML com kit | prévia e aplicação usam a mesma conta do kit; sem custo → aviso na prévia, como hoje |
| Usuário com `finance.read` sem `costs.read` | KPIs do período como hoje; por produto, custo, lucro e margem nulos; listas por margem vazias |
| Banco aplicou a migration e o código antigo ainda roda (deploy em duas etapas) | o código antigo lê as mesmas colunas, com os números novos; nada quebra (só a frase antiga "o frete cobrado não entra no faturamento" fica errada até o código novo subir) |
| Rollback da migration com o código novo no ar | o código novo pediria colunas que não existem → erro na tela do Financeiro: **reverter o código antes** (§5) |

## 5. Rollback

- **Código:** reverter o merge. Volta a conta antiga (sem frete cobrado, sem abater cupom/estorno, lucro "exato" com frete
  ausente). As fotos de custo de kit gravadas nesse meio-tempo **ficam** (estão certas; a view antiga as usa normalmente). Margem
  por produto volta a aparecer sem `costs.read` (nenhum papel padrão é afetado, `config/roles.ts`). Nada de dado pessoal ou
  acesso é reexposto (V-24 conferido no código anterior).
- **Banco:** `docs/rollback/20261028190000_finance_net_revenue.down.sql` recria as quatro views exatamente como na
  `20260917180001_domain_rules` e apaga a linha da migration em `_prisma_migrations`. **Ordem:** primeiro o código, depois o
  script (o código antigo funciona com as views novas; o código novo não funciona com as antigas). Nenhum dado é apagado ou
  reescrito. Ensaio num banco `_test` descartável: `docs/evidence/pacote-financeiro/rollback.log`.
- **Ordem com os rollbacks de dinheiro mais antigos (§12):** as views novas leem a evidência do R-38 (`payment_refunded_out`,
  `payment_refund_exposure`, `orders.settled_payment_id`). Para descer o R-38 até a 20261012 ou antes, este rollback vem
  **primeiro**; o da 20261012 recusa, sem mudar nada, enquanto a 20261028190000 estiver aplicada. Nunca `CASCADE`.

## 6. Testes (escritos antes do código; falham na `main` `708181d`)

`tests/db/finance-net-revenue.test.ts`, log "antes" em `docs/evidence/pacote-financeiro/before.log`:
1. pedido do site com frete cobrado → faturamento = itens + frete; lucro inclui o frete;
2. pedido com cupom → faturamento = itens − desconto;
3. estorno parcial **confirmado** → faturamento abatido; a taxa do meio de pagamento continua contando;
4. estorno parcial **desconhecido** → não abate; `ordersWithRefundPending` = 1; lucro estimado;
5. cobrança adicional devolvida (não é a que liquidou) → não abate;
6. pedido pago sem custo de frete → lucro calculado, mas `profitEstimated` com `ordersWithoutShippingCost`; custo 0 informado →
   não é estimado; a série e os canais trazem `estimatedOrders`;
7. rateio exato: 3 linhas de R$ 10,00 + frete R$ 10,00 → soma das linhas = R$ 10,00 (frete cobrado e pago);
8. kit vendido no site, no orçamento e na importação do ML com componentes com custo → `unit_cost_snapshot_cents` = soma;
   componente sem custo → NULL;
9. `getProductPerformance` sem `costs.read` → `marginRatio` nulo e listas por margem vazias;
10. a regressão da planilha do Mercado Livre continua batendo (suíte `finance.test.ts`);
11. **registro** (passa antes e depois; ver §7): orçamento com kit de estoque pelos componentes é recusado na conversão, sem
    criar pedido.
Mais o ensaio do rollback (§5) e as suítes que leem a view (`finance`, `finance-ui-reads`, `imports`, `insights`, `analytics`,
`promotions`), uma por vez, no banco de teste do Arquiteto.

## 7. Fica para depois (não neste PR)

- **Achado ao escrever os testes (anterior, fora deste pacote) — R-135 (MEDIUM; número pedido à coordenação):** o orçamento com
  kit de estoque **pelos componentes** (o padrão do kit) não vira pedido. `placeOrderFromQuote` reserva o **próprio kit**, que
  não tem estoque próprio, em vez dos componentes (o checkout do site já reserva os componentes); o banco recusa a reserva
  ("Estoque insuficiente") e nada é criado. Falha **fechada** (sem pedido pago sem estoque, sem baixa errada), mas a equipe não
  consegue vender kit por orçamento. Corrigir mexe em reserva e baixa de estoque: PR próprio, com o rito completo. O teste
  `finance-net-revenue` registra o comportamento atual. O teste do custo do kit no orçamento usa um kit de estoque próprio.

- **Caminho no painel para informar o custo de frete de pedido já ENTREGUE** (a outra metade do R-131): `registerShipment` só
  aceita pedido pago, em preparação ou enviado, e salvar a expedição muda a situação do envio. Precisa de uma ação própria
  ("só o custo"), com painel de impacto — e o #69 (2FA) mexe nos mesmos arquivos (`pedidos/actions.ts`, página do pedido,
  `admin-actions.ts`). Fica para um PR pequeno **depois do #69**. Até lá, o "estimado" mostra quantos pedidos faltam.
- A **Visão Geral** e as Análises recebem os números corrigidos, mas ainda não mostram o "estimado" (só o Financeiro mostra).
- Custo do item devolvido ao estoque depois de um estorno parcial não volta a reduzir o custo (o lucro fica, no máximo, menor que
  o real — conservador).
- Contestação (chargeback) não muda nesta entrega.

## 8. Implementação e evidência

| Commit | O quê |
|---|---|
| `703be03` | este plano e os testes antes (`tests/db/finance-net-revenue.test.ts`: 12 falham na `main` `708181d`; `docs/evidence/pacote-financeiro/before.log`) |
| `101f9b1` | migration `20261028190000_finance_net_revenue` (só views), `saleUnitCostAt` (kit) no checkout, no orçamento e na importação do ML, `finance.service` (partes do faturamento, estimado, margem sem `costs.read`), script de rollback |
| `5f34006` | rollback **ensaiado** (`rollback-rehearsal.sh` + `rollback.log`): as quatro views voltam exatamente à definição da `main`, nenhuma linha de tabela muda, e a migration reaplica (ida e volta) |
| (este commit) | tela do Financeiro (de onde vem o faturamento; lucro e margem "estimados" com as contagens; "estimado" na tabela por dia e na de canais; textos do frete e do kit), testes da tela, RISK_REGISTER e `after.log` |

**Testes que mudaram de expectativa (a regra mudou, não o teste afrouxou):** a Visão Geral (`stage26a-overview`) passou a esperar o frete
cobrado no faturamento; os testes estáticos da tela do Financeiro passaram a exigir o frete DENTRO do faturamento e o kit gravando custo.

**Falta para o merge:** CI verde no SHA, revisão independente (`infinity-reviewer` + `infinity-financial-review`) e o "sim" do dono nas
capturas da tela (computador e celular).

## 9. Revisão do PR #77 (head `75816a3`, comentário 6230339672) — o que muda (desenho ANTES do código)

| Achado | Decisão |
|---|---|
| **A1** (ALTA) o "rateio exato" não era exato: `sum(bigint)` vira `numeric`, a divisão saía decimal e o `::integer` arredondava cada diferença (3 linhas + frete de R$ 25,00 somavam R$ 24,99; 7 linhas iguais + cupom de R$ 10,00 abatiam R$ 10,01) | Os pesos acumulados (`cum_w`, `prev_w`, `tot_w`) passam a ser `bigint` **antes** da divisão: a divisão fica inteira (para baixo, os valores não são negativos) e a parte da linha é ⌊A·Σi/W⌋ − ⌊A·Σi−1/W⌋ de verdade — a soma das linhas é exatamente A nas seis colunas (desconto, frete cobrado, estorno, taxa, frete pago, imposto). Corrigido **na própria migration** (não está na `main` nem em produção; o banco `_test` é recriado e o rollback ensaiado de novo). Testes com 3, 7 e 10 linhas nas seis colunas, além do de 2 linhas. O R-133 só fica "corrigido" depois disso. |
| **A2** a receita com o frete dentro mudava quem RECOMENDA (alerta site × Mercado Livre, "continuar/ajustar" da promoção, produto campeão, a IA) sem dizer "estimado" | **Por produto, vale a receita dos ITENS**: `itens − desconto − estorno` da linha, sem o frete cobrado; e o lucro por produto não desconta o frete pago (o frete é do pedido, não do produto). O frete fica no resultado do pedido e do canal (Visão Geral, Financeiro, séries e canais). Leitores que passam a usar a receita de itens: `moneyByProduct` (página de desempenho do produto, comparação de produtos, motor de insights — inclusive o alerta site × ML —, desempenho e recomendação de promoção, sugestões, contexto da IA) e o "por produto" do Financeiro. |
| **A3** estorno observado com situação `unrecognized` (ou evidência ambígua do R-38) deixava o lucro "exato" | `refund_settled` passa a ser a mesma evidência do teto do R-38: **exposição ≤ saída confirmada** (`payment_refund_exposure(p) <= payment_refunded_out(p)`) e sem ambiguidade. Qualquer estorno possível e não confirmado deixa o pedido "estimado". |
| **A4** junção com o #78 | O #78 entra antes (decisão da coordenação). Este PR incorpora o #78: o teste de registro da conversão de orçamento com kit pelas peças passa a esperar o pedido criado (reservas das peças, custo do kit gravado); uma linha só do R-135 ("corrigido no #78; achado no #77"). |
| B1 | "Estimado" enquanto o pedido não foi despachado é o certo (o custo do frete ainda vai chegar). Separar "aguardando envio" de "enviado sem custo" fica no R-131 (o caminho do custo de frete do pedido entregue vem num PR pequeno depois). |
| B2 | Textos: o estorno entra quando é **confirmado** (pelo Mercado Pago ou pela equipe, no estorno manual); "Estornos confirmados" (não só parciais); seis colunas novas; uma chamada por **linha**; o Mercado Livre não tem frete na receita (por isso, por produto, a comparação usa itens); estorno confirmado depois reduz o faturamento da semana do pedido (retroativo). |
| B3 | O #78 passa a reservar por `baseUnits`, alinhado com o custo do kit desta view. |
| B4 | A taxa de todos os pagamentos aprovados do pedido (inclusive cobrança em dobro ainda não devolvida) conta como despesa: lado conservador; registrado no R-130. |
| B5 | Testes novos: rateio com 3, 7 e 10 linhas; observação `unrecognized`; estorno aprovado só no Mercado Pago no pagamento que liquidou; orçamento com desconto + frete (faturamento = total do pedido). |
| B6 | Texto da migration: em `v_sale_lines_profit`, `profit_cents` fica depois das colunas novas (nenhum leitor lê por posição). |

**Cenários de falha.** Pedido com uma linha: a parte é o valor inteiro. Pedido com todas as linhas a R$ 0: peso igual (contagem),
divisão inteira também. Estorno em andamento, desconhecido ou não reconhecido: não abate e marca "estimado". Por produto, nunca
somar frete na receita nem no custo.

**Impacto.** Os números por produto (faturamento, preço por unidade, margem) passam a ser **dos itens**, sem o frete: o frete
continua no total da loja, do canal e da série. **Rollback:** como no §5 (reverter o código primeiro e depois a migration).

## 10. 2ª revisão do PR #77 (head `c9c7438`, comentário 6232418854) — o que muda (desenho ANTES do código)

| Achado | Decisão |
|---|---|
| **M1** com filtro de **produto** ou **categoria**, os indicadores (cards e detalhe: `totals`/`getMetricDrill`) ainda somavam o frete — o card do produto (itens) e o indicador para onde ele leva davam dois números | **Um fragmento SQL só** para "receita do produto" (`itens − desconto − estorno` da linha, sem o frete cobrado; lucro sem o frete pago), usado por `moneyByProduct`, o "por produto" do Financeiro, o resumo do produto **e** pelos indicadores quando vier filtro de produto ou categoria. Sem filtro, os indicadores seguem com o frete (resultado da loja). Teste: card do produto = indicador filtrado = detalhe = `moneyByProduct`, para o mesmo pedido. |
| **B-n1** o lucro por produto do **Mercado Livre** deixou de descontar o frete real por linha | **Decisão escrita:** por produto, nos dois canais, vale a **margem dos itens, antes do frete** (o frete é do pedido/canal, que o mostra à parte). Efeito no ML: a margem por produto sobe (ex.: receita 6000, custo 3000, tarifa 600, frete ML 800 → 40,0 % em vez de 26,7 %), e a soma dos lucros por produto deixa de bater com o lucro do canal — como já era no site. O alerta site × ML, o `dMargem` e o contexto da IA comparam margem **dos itens** nos dois canais (comparação justa, sem o frete de um lado só). Registrado no R-130. |
| **B-n3** associação legada (observação aprovada cujo id está em `legacy_provider_refund_id`) deixa o pedido "estimado" para sempre | Lado conservador e correto (a exposição do R-38 conta a observação; a saída não). Registrado no R-131 (item do "estimado"). |
| B-n2 | Imposto 0 em todos os testes e o ramo "todas as linhas a R$ 0" sem teste: risco baixo (mesma fórmula e mesmos pesos); registrado no R-133. |
| B-n4 | `pay_id` nulo com pagamentos aprovados todos excluídos por exceção: a view diz "exato, estorno 0" e a barreira do R-38 diz `ambiguous_payment`. Anterior ao pacote; registrado no R-130 (mexer na migration de novo pediria outro ensaio de rollback). |
| B-n6 | O `rollback.log` passa a citar o commit da migration ensaiada (`b4bfc1d`) e o hash do blob git dela (`e54a26c…`, o mesmo texto no head do PR: a migration não mudou depois do ensaio). |

**Evidência.** O teste do M1 (`finance-net-revenue`, "M1 (2ª revisão)") falha em `0fb95b2` (`revisao2-before.log`: o indicador
filtrado dava 7475 = itens + frete; o card do produto, 4975) e passa depois (`revisao2-after.log`, com as suítes de Financeiro,
Análises, Insights, IA e kit). Fragmento único: `src/modules/finance/product-revenue.ts` (`productRevenueSql`).

## 11. Conferência final do PR #77 (head `e7de363`, comentário 6232892140) — o que muda (desenho ANTES do código)

| Achado | Decisão |
|---|---|
| **N-1** com filtro de produto ou categoria, o **gráfico** por dia/semana da Visão Geral (`series()` em `business-overview.service.ts`) ainda somava a receita com o frete cobrado e o lucro com o frete pago descontado: na mesma tela, o card dava 4975 e o gráfico 7475 | As colunas de dinheiro "com ou sem filtro" passam a morar junto do fragmento (`saleMoneyCols` em `product-revenue.ts`): com filtro, receita = `productRevenueSql()`, frete pago = 0 e lucro = receita do produto − custo − tarifas − imposto (como o `moneyByProduct`); sem filtro, as colunas da view (resultado da loja, com o frete), como antes. Usadas por `totals()`, `getMetricDrill()` **e** `series()` (receita, lucro e a divisão site × Mercado Livre do gráfico). Teste: com filtro de produto, a soma do gráfico (receita, lucro e divisão por canal) = o card; sem filtro, segue o `stage26a-overview`. |

**Cenários de falha.** Linha sem custo: o lucro do dia fica "desconhecido" (nunca zero), como antes. Sem filtro: nada muda.
**Impacto.** Só leitura (Visão Geral filtrada por produto ou categoria). **Rollback:** reverter o commit (sem migration).

## 12. CI do `e7de363`: os rollbacks antigos do R-37/R-38 deixaram de rodar (desenho ANTES do código)

**O que quebrou.** Os testes `r37-rollback`, `r38-legacy-rollback` e `r38-concurrency` ("SEM a 20261012") aplicam todas as
migrations num banco descartável e rodam os rollbacks de dinheiro de `docs/rollback/` (15 → 14 → 13 → 12 → 11 → 10…). Com a
20261028190000 aplicada, o rollback da 20261012 falha em `DROP FUNCTION payment_refunded_out`: as views novas usam essa função e
`payment_refund_exposure` (A3: a mesma evidência do teto do R-38). Cada script roda numa transação só (`BEGIN … COMMIT`): a falha
**não muda nada** no banco (fail-closed), mas a sequência documentada deixou de funcionar e a mensagem é a crua do Postgres.

**Por que não copiar a conta para dentro das views (a opção preferida da coordenação).** Copiar as duas funções não tira a
dependência: as views já leem direto `orders.settled_payment_id` (o pagamento que liquidou o pedido), que o rollback da 20261010
derruba; e a conta copiada passaria a ler direto `payment_refunds.legacy_provider_refund_id` (derrubada pelo rollback da 20261011),
`payment_refunds.provider_amount_cents` e a tabela `provider_refund_observations` (derrubadas pelo da 20261012) — o Postgres
recusaria esses rollbacks do mesmo jeito. Sem essas colunas não há "estorno confirmado do pagamento que liquidou" — a regra que a
revisão A3 exigiu. E a cópia criaria uma segunda fonte da "saída confirmada" (a regra do
R-38 mudou em três migrations seguidas), que poderia divergir sem ninguém notar. Nenhuma das duas coisas é aceitável num cálculo
de dinheiro.

**Decisão: ordem de rollback, com recusa clara (sem CASCADE).** A regra que os scripts já seguem é "cada um recusa enquanto a
migration seguinte que depende dele está aplicada". Vale também aqui:
1. o rollback da 20261012 (o primeiro da sequência que derruba algo que as views leem) passa a **recusar**, sem mudar nada, enquanto
   a 20261028190000 estiver aplicada: "reverta antes a migration 20261028190000_finance_net_revenue
   (docs/rollback/20261028190000_finance_net_revenue.down.sql)". Os da 20261011 e 20261010 já exigem a 20261012 revertida antes;
2. o cabeçalho dos rollbacks 15 e 12 e o §5 deste documento dizem a ordem: para descer o R-38 até a 20261012 ou antes, o rollback
   do pacote financeiro vem **primeiro** (ele só troca as views pelas antigas; não apaga dado);
3. os três testes passam a rodar o rollback da 20261028190000 antes da 20261012, como um operador faria, e o `r37-rollback` prova
   antes a recusa nova: com a 20261028190000 aplicada, o rollback da 20261012 recusa com a mensagem clara e o banco fica igual.
   **Nenhum `CASCADE`:** nenhuma view é apagada em silêncio.

**Cenários de falha.** Operador roda a 20261012 com o pacote aplicado: recusa clara, nada muda (antes: recusa com a mensagem crua,
nada mudava). Roda o pacote primeiro: as views voltam às da `main` e a sequência do R-38 segue como antes. Reaplicar tudo
(`migrate deploy`): volta a 20261028190000 (provado no `r37-rollback`, que reaplica no fim).
**Impacto.** Só scripts de rollback (`docs/rollback/`), comentários e testes; nenhuma migration muda, nenhuma view muda, nenhum
dado muda. **Rollback deste item:** reverter o commit.
