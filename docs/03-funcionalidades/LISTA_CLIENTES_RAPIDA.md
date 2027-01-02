# Lista de Clientes rápida (R-223, PR C)

Painel › Clientes (`/admin/clientes`). Só a consulta muda: **a tela, os números, a ordem, a busca e os filtros ficam iguais**. Sem migration, sem índice novo. Medições de carga ficam na pasta da coordenação (não entram no repositório público).

## O problema

Com muitos pedidos a tela demora e, com uma loja muito grande, não abre (passa do limite de 30 s da transação). A causa, medida com `EXPLAIN ANALYZE` numa base local com muitos compradores diferentes:

1. **O que pesa é a view de vendas do Financeiro** (`v_sale_lines_profit`): ela recalcula, **por pedido pago**, a divisão do desconto/frete/estorno entre as linhas. O custo é proporcional ao número de pedidos pagos da loja inteira.
2. **A tela lê essa view 5 vezes por abertura**: números do topo (1), gráfico de cadastros por mês (1, sem precisar dela), estados (1), contagem da lista (1) e a página da lista (1).
3. **Só 20 clientes aparecem por página**, mas a lista soma a loja inteira para mostrar os 20.
4. A parte dos clientes em si (cliente, endereço, sessão) é barata: não é ela que pesa.

## Opções

| Opção | Resultado | Risco |
|---|---|---|
| A. Só juntar as leituras numa (5 → 1) | Cinco vezes menos, mas continua somando a loja inteira a cada abertura | Baixo |
| B. **Lista: somar só os clientes da página**, pela mesma view, igual à ficha do #293 | Página independente do tamanho da loja | Baixo: mesma view, mesma conta |
| C. Tabela/visão materializada com totais por cliente | Rápida, mas é fonte de verdade nova, exige migration e manter em dia | Alto (dinheiro) |
| D. Reescrever a soma fora da view (só pedidos, sem a view) | Rápida | **Rejeitada:** copia a regra de dinheiro do Financeiro |
| E. **Números do topo guardados por pouco tempo** (memória do servidor, renovados em segundo plano) | Tira a única soma que sobra (a da loja inteira) da abertura da tela | Médio-baixo: números do topo podem ter alguns minutos de atraso |

## Escolhida: B + A + E, sem migration

- **Lista (B):** se a ordenação e os filtros escolhidos não dependem de compra (padrão: cadastro mais novo primeiro; busca, tipo, conta, pessoa, estado, cadastro, parceiro, cupom, carrinho, atendimento), a página é escolhida primeiro e só então se calcula a compra dos clientes dela, com a mesma consulta de `salesOf` que a ficha já usa. Se a escolha depende de compra (`compra=…`, ordenar por pedidos, valor, última compra ou situação), a soma da loja inteira continua necessária: fica numa **única leitura** (contagem e página juntas), em vez de duas.
- **Cidade e "visto por último" só quando precisam (A):** também ficam para depois da escolha da página, salvo se forem a ordenação ou o filtro.
- **Números do topo (A + E):** uma só leitura da view, e não três, para números, estados e totais. O resultado é guardado na memória do servidor por 60 s; depois disso a próxima abertura mostra o valor guardado e **renova em segundo plano** (uma renovação por vez; se falhar, mantém o valor anterior e tenta de novo depois). O prazo **cresce com o custo**: se a soma levou T, o prazo é no mínimo 10×T (a renovação ocupa o banco no máximo ~10% do tempo, mesmo numa loja enorme) e o limite de "velho" é 3× o prazo (no mínimo 10 min). Passado o limite, ou na primeira abertura depois de ligar o servidor, calcula na hora (com limite de transação maior, 3 min, só para essa leitura da loja inteira). Os números são os mesmos de antes, só não refletem uma venda dos últimos instantes. É um tempo curto e único, escrito em uma constante; `CUSTOMERS_OVERVIEW_CACHE_MS=0` desliga (os testes usam isso).

**Volta:** reverter o PR; ou, sem código, definir `CUSTOMERS_OVERVIEW_CACHE_MS=0` (números do topo sempre na hora). Não há dado novo nem migration.

## O que continua pesado (limite conhecido)

Ordenar por pedidos, valor ou última compra, ordenar por situação e filtrar por "compra" dependem da compra de TODOS os clientes: continuam somando a loja inteira (agora numa leitura só, antes eram duas). Abrem, mas crescem com os pedidos. Se isso passar a importar, o passo seguinte é guardar os totais por cliente (tabela ou visão materializada, com migration e plano de volta) — não feito aqui, por ser fonte de dinheiro nova.

## Cidade de quem comprou sem entrar na conta (defeito encontrado)

A ficha (#293, M2) ignora, para conta com cadastro, o endereço de pedido feito **sem entrar** (`placed_without_account`): ele é só um e-mail digitado, não prova de quem fez. A **lista não ignorava**. Uma conta sem endereço salvo que recebeu uma compra de outra pessoa usando o e-mail dela aparecia na lista com a **cidade dessa outra pessoa** (e o filtro por estado também). Corrigido como na ficha: só vale o endereço de pedido feito sem conta para cliente "sem conta" (visitante); conta com cadastro sem endereço fica com a cidade vazia. Os demais casos não mudam.

## Igualdade com a versão anterior

Teste de banco com dados sorteados compara a tela nova com uma cópia congelada da consulta anterior (dentro do teste) em várias combinações de busca, filtro, ordem, direção e página, incluindo compra sem conta, pedido cancelado, estornado, cliente apagado e empate. As únicas diferenças aceitas são as da cidade acima.

## Falhas consideradas

- Atraso nos números do topo: limitado (60 s frescos, 10 min no máximo) e sem efeito no dinheiro: a tela é só leitura.
- Duas pessoas abrindo ao mesmo tempo: uma única renovação; as outras recebem o valor guardado ou esperam a mesma.
- Renovação que falha (banco lento, limite de tempo): mantém o valor anterior e registra; nunca mostra zero.
- Permissão: a verificação e o registro "ficha/lista aberta" acontecem antes de qualquer leitura, como antes; o valor guardado é só de números agregados (sem dado de pessoa).
- Clique duplo ou atualização seguida: lista paginada é só leitura; sem efeito.
- Outras telas: a tela deixa de ocupar o banco com cinco somas da loja inteira por abertura.
