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
| Peça que vende sem estoque (`allow_backorder`) | orçamento: reserva mesmo sem saldo (a mesma regra do trigger, pela peça); site: só se a peça **e** todos os itens do carrinho permitem (mais restritivo; §7, B-2) |
| Composição do kit muda no meio da compra ou da conversão | a composição é lida de novo **sob a trava**; se apareceu peça que não foi travada, o pedido é recusado ("tente de novo") sem gravar nada (revisão do PR #78, M-1, §7). Antes da correção, a peça nova era reservada sem trava |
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

## 7. Revisão do PR #78 (head `7c17925`, comentário 6230371706) — o que muda (desenho ANTES do código)

| Achado | Decisão |
|---|---|
| **M-1** a composição que decide **o que travar** era lida antes da trava e relida depois: uma peça acrescentada ao kit (ou um kit que passou a "estoque pelas peças") no meio da compra era reservada **sem trava** | Depois de travar o kit e as peças, a composição é **lida de novo, sob a trava**. Se aparecer peça fora do conjunto travado (ou kit que ficou sem composição), a compra e a conversão são **recusadas** sem gravar nada: "A composição de um kit mudou enquanto o pedido era feito. Tente de novo." Com o kit travado, a composição não muda mais até o fim da transação (a gravação da composição espera a trava do kit). Teste determinístico: uma transação acrescenta a peça e segura sem confirmar; a compra começa, espera a trava do kit (conferida pelo `pid` da transação); a transação confirma; a compra é recusada. |
| **B-1** o teste da corrida esperava qualquer trava do banco inteiro e só afirmava "falhou" | Espera a trava **da transação de apoio** (`pg_blocking_pids` no banco atual) e **falha** se a compra não esperar; afirma o tipo e a mensagem da recusa. Testes novos: kit + a mesma peça avulsa (cada item cabe, a soma não) e "vender sem estoque" kit sim × peça não. |
| **B-2** "vender sem estoque" com duas regras (site pela do kit, orçamento e gatilho pela da peça) | O site passa a exigir **também** a da peça (as duas): nunca vende sem estoque o que a peça não permite e o cliente recebe "estoque insuficiente" em vez do erro cru do gatilho. A diferença que fica — o site exige que **todos** os itens do carrinho permitam vender sem estoque — é registrada (mais restritiva, lado seguro). O orçamento segue a regra do gatilho (a da peça). |
| **B-3** `after.log` com suítes em `exit 1` | Rodada nova, limpa, das suítes de estoque, pedido, pagamento, orçamento, devolução, carrinho e gatilhos, uma por vez; a prova final é o CI do SHA. |
| **B-4** a skill citava documentos que só existem no #69/#72 | Saem as duas linhas que não são deste PR; fica a do R-135, com a lição nova ("a lista do que travar não pode vir de uma leitura anterior à trava"). |
| **B-6** no orçamento, faltar peça não dizia qual | A recusa diz o nome e o SKU da peça. |
| B-5 (junção com o #77) | O #78 entra antes (decisão da coordenação); o #77 ajusta o teste e a linha do R-135 ao incorporar. |
| I-2 | Já existia para o kit (impasse carrinho × produto aborta uma das duas, sem pedido nem reserva): registrado aqui, sem mudança. |

**Cenários de falha.** Composição muda antes da trava: a releitura vê e recusa. Composição muda depois da trava: espera o fim do pedido
— **toda** gravação, inclusive esvaziar a composição, porque `setBundleItems` trava o kit antes de gravar (2ª revisão do #78, B-1n; antes,
remover a última peça não inseria nada e não esperava). Se ainda assim faltar composição na reserva, a mensagem ao cliente é
"composição do kit não confirmada", sem caminho de documento interno.
Kit vira "pelas peças" no meio: mesma releitura. Impasse com a edição do kit: o Postgres desfaz uma das duas inteira.

**Impacto.** Uma leitura a mais da composição dentro da transação do pedido. Nada muda no pagamento, no estorno, na expiração nem no
banco. **Rollback:** reverter o código (nenhum dado muda).

**2ª revisão do PR #78 (6232283878) — o que fica registrado (BAIXAS, falha fechada):**
- **B-2n** testes que faltam: a mensagem agregada do orçamento ("Peça SKU (nome): estoque insuficiente…"), as outras 3 células da
  matriz "vender sem estoque" kit × peça, a ordem inversa do M-1 e o fluxo real orçamento × orçamento pela última peça (o teste usa
  uma transação de apoio, equivalente na trava). O B-1n (esvaziar) passou a ter teste.
- **B-3n** o `revisao-after.log` não nomeia o SHA do #78 que rodou: a prova por SHA é o CI.
- **B-4n** a recusa agregada do orçamento chama de "Peça" qualquer produto (inclusive um simples em duas linhas com embalagens
  diferentes); só a equipe vê. Ajuste de texto num PR de baixos.
