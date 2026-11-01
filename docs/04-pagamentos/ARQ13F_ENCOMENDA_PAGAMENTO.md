# R-175 (+ R-176, R-177, R-178) — pagamento aprovado de pedido SOB ENCOMENDA era desfeito inteiro

Escrito **antes** da correção (regra "Segurança e dinheiro vêm antes de prazo" do `CLAUDE.md`). Achado do Arquiteto 17 lendo o
código; confirmado pelo Arquiteto 13 com teste no banco `_test` em 31/10/2026. O dono revende quase tudo sob encomenda, sem estoque físico.

## Para o dono, em uma linha

Hoje, quando alguém paga um produto **sob encomenda** que está sem estoque, o Mercado Pago aprova, mas a loja **não consegue confirmar
o pedido**: ele fica "aguardando pagamento" e o pagamento não aparece como recebido. A correção faz o pedido ficar **pago** normalmente,
e o estoque desse produto fica negativo (a quantidade que você deve ao cliente), com registro de quem, quando e de qual pedido.

## Problema (provado)

`tests/db/arq13f-encomenda-pagamento.test.ts`: produto com `allow_backorder = true` e estoque 0 → carrinho → pedido (a reserva é aceita:
o checkout e o trigger da reserva respeitam a encomenda) → `applyPaymentStatus("approved")` — o caminho do aviso do Mercado Pago e da
conciliação. A baixa do estoque (`allocateOrderStock(…, "consume")` → movimento `sale` de −2) bate no trigger
`trg_movement_no_negative` (migration `20260917180002`), que recusa QUALQUER saldo físico negativo sem olhar a encomenda:

`Estoque físico ficaria negativo para o produto … (atual 0, movimento -2)`

A baixa roda na MESMA transação que grava o pagamento, então **tudo** volta atrás: o pagamento continua `pending`, o pedido continua
`awaiting_payment`, nenhuma exceção é aberta. O aviso do Mercado Pago fica sem `processed_at` (o MP reenvia, e falha de novo); a
conciliação e o polling também falham, sempre. No Checkout Pro, a cobrança aprovada fica registrada em `checkout_charge_observations`
(transação anterior) e o pagamento local não.

Variantes do mesmo defeito, encontradas na leitura:

1. **Encomenda paga depois de a reserva vencer** (Pix pago tarde): `allocateOrderStock` só realoca se houver saldo, e para encomenda
   nunca há. O pedido vira `paid_without_stock`, uma exceção falsa (o produto é sob encomenda). O mesmo vale para abrir o Checkout Pro
   com a reserva vencida (`mode = "reserve"`): a loja diz "sem estoque" para um produto que se vende sem estoque.
2. **Produto SEM encomenda cujo estoque reservado foi retirado à mão** (saída ou contagem no painel entre a reserva e o pagamento):
   a baixa também bate no trigger e o pagamento aprovado volta atrás inteiro.

## Achados do Revisor Geral ligados (cobertos neste mesmo PR)

- **RG-2 / R-176 — carrinho misto.** Um item de prateleira + um item sob encomenda sem estoque: o checkout recusava o pedido porque exigia que
  TODOS os itens aceitassem encomenda (`allowBackorderAll`). O cliente via "quantidade não disponível" em laço: venda perdida. Agora a
  regra vale **por item**: um produto físico pode passar do livre só se todo item do carrinho que o usa aceita encomenda (o próprio
  produto, ou o kit que o tem como peça) e o próprio produto aceita (a regra da peça, revisão do #78). O item de prateleira continua
  limitado ao seu estoque.
- **RG-1 / R-177 — saída manual invadia o reservado.** Saída, perda, ajuste negativo e estorno de entrada tiravam uma unidade já reservada a um
  pedido aguardando pagamento (só a contagem já recusava). Quando o cliente pagava, o mesmo sintoma do R-175, agora em produto de
  prateleira. Agora essas saídas são **recusadas** com uma mensagem simples ("X reservadas, Y livres — espere o pagamento ou o vencimento
  da reserva, até 1 hora, ou cancele o pedido"), a mesma regra da contagem. E, se o físico sumir por outro caminho (dado anterior, banco),
  o pagamento não volta mais atrás: vira pago + `paid_without_stock` (R-37).
- **RG-7 / R-178 — encomenda paga depois de a reserva vencer, e encomenda desligada depois da venda.** A decisão "é encomenda?" passa a
  valer pelo que estava valendo **quando a reserva nasceu**: a reserva ganha a marca `allow_backorder`, carimbada pelo banco (trigger) com a
  configuração do produto naquele momento, em todas as portas (site, orçamento, realocação). A baixa e a realocação decidem pela marca,
  então desligar "vender sem estoque" depois de vender não derruba nem transforma em "não envie" as vendas já feitas. Coberto: reserva
  ativa e vencida; estoque parcial (físico 1, pedido 3); carrinho misto com as duas reservas vencidas (só a prateleira vira exceção; a
  baixa da encomenda não volta junto). Reservas que já existem recebem a marca pela configuração atual do produto (melhor aproximação).

## Regra nova para o estoque físico negativo

- **Só** a baixa de uma venda (`sale`, referência `stock_reservation`) de uma reserva **vendida sob encomenda** (a marca da reserva, ou o
  produto aceita encomenda agora) pode deixar o estoque físico negativo. O número negativo é o que a loja deve entregar; a próxima entrada de estoque "paga" essa dívida.
- Toda baixa que deixa o estoque negativo grava a auditoria `inventory.backorder.sold` (pedido, produto, quantidade, saldo antes e
  depois), na mesma transação.
- Qualquer outro movimento (saída manual, perda, ajuste, contagem para baixo) continua **recusado** se deixaria o saldo negativo, também
  em produto sob encomenda. O banco (trigger) continua sendo a 2ª barreira com a regra nova; o serviço é a 1ª.
- Produto **sem** encomenda que não tem o físico na hora do pagamento: o pagamento é gravado, o pedido fica **pago** e abre a exceção
  `paid_without_stock` (que já existe e bloqueia preparação/envio até a resolução). A reserva fica ativa; quando o estoque voltar, a
  resolução da exceção dá a baixa. Nunca estoque negativo, nunca pagamento perdido.
- Encomenda com a reserva vencida: realoca sempre (é encomenda), em vez de abrir exceção falsa.
- Encomenda desligada entre o pedido e o pagamento: vale a marca da reserva (R-178) — a venda segue como encomenda.

## Cenários de falha

| Cenário | Antes | Depois |
|---|---|---|
| Encomenda, estoque 0, pago | pagamento e pedido voltam atrás; MP reenvia e falha sempre | pago; estoque −N; auditoria |
| Encomenda, estoque 1, pede 2 | idem | pago; estoque −1 |
| Encomenda, reserva vencida, pago tarde | exceção falsa `paid_without_stock` | pago; realocado; estoque negativo |
| Encomenda, abrir Checkout Pro com reserva vencida | "sem estoque" | realoca e abre |
| Sem encomenda, estoque reservado retirado à mão, pago | pagamento volta atrás | pago + exceção `paid_without_stock`; estoque nunca negativo |
| Encomenda desligada depois da venda (reserva ativa ou vencida) | pagamento desfeito / "não envie" | pago como encomenda (marca da reserva) |
| Misto, as duas reservas vencidas, prateleira vendida por fora | pagamento desfeito | pago; só a prateleira vira exceção |
| Aviso repetido / polling / conciliação (mesmo pagamento) | — | idempotente: uma baixa só (índice único por reserva) |
| Saída manual que deixaria negativo (com ou sem encomenda) | recusada | recusada (igual) |
| Movimento `sale` "na mão" (sem reserva) negativo | recusado | recusado (igual) |
| Concorrência: duas compras pagas ao mesmo tempo | — | produto travado (`FOR UPDATE`) na ordem de sempre; cada baixa lê o saldo sob a trava |
| Carrinho misto: prateleira + encomenda sem estoque (RG-2) | pedido recusado em laço | pedido sai; cada item pela sua regra |
| Carrinho misto com a prateleira acima do estoque | recusado | recusado (igual) |
| Saída/perda/estorno de entrada que invade o reservado (RG-1) | aceita; o pagamento depois voltava inteiro | recusada com mensagem; só o livre sai |
| Contagem menor que o reservado | recusada | recusada (igual) |

## Impacto

Pagamento, pedido e estoque. Muda: o trigger `trg_movement_no_negative` (migration nova); `allocateOrderStock`, `consume`,
`recordMovement` e `reverseMovementTx` em `inventory.service.ts`; a reserva do checkout do site em `checkout.service.ts` (RG-2). Não muda: cálculo de preço, cobrança, estorno, reserva no checkout, regra da reserva no banco.

O estoque negativo aparece no painel (Estoque e Produtos) como número negativo: é a dívida com o cliente. A disponibilidade na loja de
um produto sob encomenda já é "Sob encomenda" sem estoque, então não muda.

## Rollback

**Ordem obrigatória (B-2 da revisão do #188): reverter o DEPLOY antes de qualquer `down.sql`.** O código desta versão lê a coluna
`stock_reservations.allow_backorder` em SQL cru; tirar a coluna com o código novo no ar quebra o pagamento. Se o acompanhamento
(`20261101130000_backorder_sale_exact_reservation`, `docs/04-pagamentos/ARQ18_ACOMPANHA_188.md`) estiver aplicado, o `down.sql` dele vem
antes do daqui. O `DROP COLUMN` apaga a marca das reservas (reconstruível pela configuração atual do produto, menos para reserva vendida
com a encomenda ligada e depois desligada).

1. Reverter o commit (código) e publicar.
2. Voltar os triggers e tirar a marca da reserva: `docs/rollback/20261101120000_backorder_sale_negative.down.sql` (ensaiado num banco `_test`, log em
   `docs/evidence/arq13f-encomenda/`). Linhas já gravadas com saldo negativo continuam válidas (o trigger só olha INSERT); com o trigger
   antigo de volta, o produto negativo só aceita entradas até voltar a zero, e um novo pagamento de encomenda volta a falhar como hoje.

## O que acontece HOJE com um pedido nesse estado (provado com o código da main)

`docs/evidence/arq13f-encomenda/comportamento-hoje.log` (sonda no `_test` com o código e o trigger da main):

1. **Primeira tentativa** (aviso do Mercado Pago, polling ou descoberta do Checkout Pro): o banco recusa a baixa e tudo volta atrás.
   O pedido fica "aguardando pagamento" e o pagamento fica `pending`. O webhook responde 500 sem `processed_at`, e o MP reenvia; a
   descoberta do Checkout Pro tenta de novo. Cada tentativa falha enquanto a reserva estiver ativa.
2. **A reserva vence** em 30 min (`reservationTtlMinutes`), ou em até 60 min se a criação da cobrança ficou em dúvida
   (`reservationHoldMaxMinutes`, R-37). O job a libera. **Nenhum pedido é cancelado sozinho**: não existe cancelamento automático de
   pedido não pago.
3. **A tentativa seguinte passa**: sem reserva ativa não há baixa, então não há negativo nem erro. Como encomenda nunca tem saldo para
   realocar, o pedido vira **pago** com a exceção aberta `paid_without_stock`, que bloqueia preparação e envio. O cliente foi cobrado e
   **não recebe** o e-mail "pagamento aprovado"; o dono **não recebe** o aviso de venda. O pedido só aparece no painel, como exceção.
4. Se o cliente **cancelou** o pedido pelo site antes de a confirmação passar, a aprovação vira a exceção R-37 `paid_on_cancelled_order`
   (dinheiro preservado, visível para devolução).

Ou seja: o dinheiro não se perde e nada é cancelado, mas o cliente fica de 30 a 60 min com o pedido "aguardando pagamento" depois de pagar,
sem e-mail, e a venda fica presa numa exceção que, hoje, só sai com entrada de estoque real (o "Alocar estoque agora" recusa encomenda
sem saldo).

## Mitigação até a correção chegar ao servidor

Sem mexer em dado comercial (nada de estoque fictício):

1. **Recomendada — acompanhar e falar com o cliente.** O pedido se "conserta" sozinho como "pago + exceção" em até 1 hora. O dono olha
   Pagamentos → Exceções (ou o Centro de atenção) algumas vezes por dia, avisa o cliente de que o pagamento foi recebido (o e-mail não
   saiu) e segue a encomenda normalmente. Não precisa fazer nada no sistema; quando a correção entrar, "Alocar estoque agora" passa a
   resolver a exceção de encomenda na hora (testado: realoca e baixa como encomenda).
2. **Mais restritiva — parar de vender sem estoque.** Desligar "Vender sem estoque" nos produtos sob encomenda faz a loja mostrar
   "Indisponível" e recusar a compra. Evita o problema, mas para as vendas desses produtos. Só se o dono preferir não vender até a correção.
3. Um interruptor novo no código também precisaria de deploy, e é mais seguro levar a própria correção (PR pequeno, com teste).

## Depois do deploy da correção

- Pedidos ainda "aguardando pagamento" com cobrança aprovada (consulta 1) se confirmam na próxima tentativa do MP ou da descoberta.
- Pedidos já "pago + `paid_without_stock`" de encomenda (consulta 2): o dono clica **"Alocar estoque agora"**. O pedido sai da exceção,
  o estoque fica negativo (a dívida da encomenda) e o e-mail de pagamento aprovado é enviado ao cliente nesse momento.

## Produção: algum pedido já falhou? (só leitura — precisa de autorização do dono)

`docs/evidence/arq13f-encomenda/consulta-producao.sql`: só `SELECT`, numa transação `READ ONLY`, desde 26/10; sem dado pessoal.
Consulta 1 = travados agora; 2 = já afetados (pago + exceção, ou pago em pedido cancelado); 3 = avisos do MP que falharam; 4 =
candidatos aguardando pagamento; 5 = quantos produtos vendem sob encomenda.
