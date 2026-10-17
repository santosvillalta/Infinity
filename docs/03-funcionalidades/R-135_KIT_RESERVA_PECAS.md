# R-135 — kit de estoque pelas peças: o orçamento converte e a reserva trava as peças

> [Índice da documentação](../README.md) › [Funcionalidades](.) › **R-135**

Escrito **antes** do código (mexe em reserva de estoque e pedido). Base: `main` `257a31a`. Dono: Arquiteto. Número R-135 pedido à
coordenação (achado ao escrever os testes do pacote financeiro, PR #77).

## 1. O problema
1. **Orçamento com kit não vira pedido.** O kit padrão tem estoque **pelas peças** (`bundle_stock_mode = from_components`): não tem
   estoque próprio. `placeOrderFromQuote` reserva o **próprio kit**, e o banco recusa a reserva ("Estoque insuficiente", trigger
   `stock_reservations_within_available`). Nada é criado (falha fechada), mas a equipe não consegue vender kit por orçamento.
2. **A reserva das peças não trava as peças** (site e orçamento). O checkout do site já reserva as peças do kit, mas só trava a linha
   do **kit**. O comentário do trigger diz que ele é a 2ª barreira e que a 1ª é o `FOR UPDATE` do serviço (R5). Sem a trava nas
   peças, duas compras ao mesmo tempo podem ler a mesma última peça como livre. O trigger de uma não vê a reserva ainda não gravada
   da outra (READ COMMITTED), e as duas terminam: **reserva acima do estoque**. Hoje é teórico (os kits do catálogo ainda não têm
   composição confirmada e não estão à venda), mas vale para o 1º kit publicado.

## 2. O que muda
- Uma função só no estoque, `physicalNeeds(tx, linhas)`: o que reservar **fisicamente** para as linhas de um pedido. Kit de estoque
  pelas peças → cada peça × a quantidade da peça × o nº de kits (em unidade base); o resto → o próprio produto. Soma por produto. Kit
  sem composição → recusado ("composição do kit não confirmada"), como no site.
- O checkout do site e a conversão do orçamento **travam todas as linhas que vão reservar** (os produtos do pedido **e** as peças),
  numa instrução só e em ordem de id (a ordem única de travas do estoque: pedido → pagamento → produtos → reservas). Só depois conferem
  a disponibilidade e reservam.
- A conversão do orçamento passa a reservar as **peças** (a mesma conta do site). A conferência de disponibilidade é por produto
  físico, com o "vender sem estoque" da própria peça (a mesma regra do trigger).
- O pagamento não muda: ele já consome as reservas do pedido, quaisquer que sejam os produtos (o site já faz assim com kit).

## 3. Impacto
- Orçamento com kit de estoque pelas peças passa a converter; o estoque baixado no pagamento é o das peças.
- Compras de kit ao mesmo tempo esperam uma pela outra nas peças (milissegundos); a segunda vê a primeira e recusa se faltar peça.
- Kit com estoque **próprio** (`own`) e produto simples: nada muda.
- Diferença de conta no site: o nº de kits passa a ser a **unidade base** da linha (antes era a quantidade da oferta). É igual para as
  ofertas de kit de hoje (pacote de 1); se um dia houver "pacote com 2 kits", a reserva passa a contar as peças dos 2.
- Sem migration. Nenhum dado existente muda.

## 4. Cenários de falha
| Cenário | Comportamento |
|---|---|
| Dois pedidos (site × site, site × orçamento, orçamento × orçamento) pela última peça ao mesmo tempo | o 2º espera a trava da peça, vê a reserva do 1º e é recusado ("estoque insuficiente"); nunca reserva acima do estoque |
| Clique duplo na conversão | a trava do orçamento e o índice único do pedido do orçamento continuam devolvendo o mesmo pedido |
| Kit sem composição | recusado antes de criar o pedido |
| Peça que vende sem estoque (`allow_backorder`) | reserva mesmo sem saldo (a mesma regra do trigger) |
| Composição do kit muda no meio da conversão | a conversão usa a composição lida antes das travas; o que reserva é conferido sob a trava das peças |
| Banco lento / prazo da transação | pedido e reserva nascem juntos ou nenhum (uma transação) |

## 5. Rollback
Só código: reverter o PR. Pedidos de orçamento com kit criados nesse meio-tempo continuam com as reservas/baixas das peças (corretas);
o código anterior volta a recusar orçamento com kit e a reservar sem travar as peças. Nada a desfazer no banco.

## 6. Testes (escritos antes; `tests/db/r135-kit-reservation.test.ts`)
1. orçamento com kit de estoque pelas peças vira pedido, reserva as **peças** (não o kit) e o pagamento baixa as peças;
2. orçamento com kit sem peça suficiente: recusado com "estoque insuficiente", sem pedido;
3. **corrida determinística (site):** uma transação reserva a última peça e segura sem confirmar; a compra do kit no site começa no
   meio. Depois de as duas terminarem, a peça nunca fica reservada acima do estoque e a compra do kit é recusada;
4. a mesma corrida na conversão do orçamento;
5. kit sem composição no orçamento: recusado com a mensagem do site.
