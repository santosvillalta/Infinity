# R-146, R-147, R-148 e R-107 — cupom e frete

Achados da revisão final (main `714b6ac`, `coordenacao/revisao-final-fable.md`: A-1, M-1, M-2, M-4). Números reservados pela
coordenação: R-146, R-147, R-148; o R-107 já estava aberto. Escrito ANTES de implementar (CLAUDE.md, item 3).

## 1. O que está errado

| Risco | Onde | Entrada | Efeito |
|---|---|---|---|
| **R-146** (ALTA) — limite por cliente ignorado sem conta | `checkout.service.ts` (`validateCoupon(…, cart.customerId ?? customerId)`), `coupons.service.ts` (`maxUsesPerCustomer` só com `customerId`) | visitante aplica o cupom "1 por cliente" e compra N vezes com o mesmo e-mail. Variante: a pessoa entra na conta A (sem usos), sai, e o carrinho guarda `customerId = A`; a validação olha A, mas o uso é gravado no cliente do e-mail digitado — A nunca acumula usos | desconto repetido sem teto |
| **R-147** (MÉDIA) — `maxUses` sem trava | `coupons.service.ts` conta os usos pelo `db` global, fora da transação do pedido; nada trava o cupom | dois checkouts simultâneos no último uso | os dois ganham o desconto (teto estourado) |
| **R-148** (MÉDIA) — `free_shipping` não entrega | `placeOrder` e `getCheckoutReview` só usam `discountCents`; `freeShipping` é lido só no carrinho | cupom "frete grátis" válido no carrinho | revisão e pedido cobram o frete cheio (oferta não cumprida — CDC art. 30/35) |
| **R-107** (BAIXA, aberto) — frete fora do teto da devolução | `refunds.service.ts` (`returnRefundCeiling`), `config/returns.ts` (`refundIncludesShipping: false`) | desistência em 7 dias (CDC art. 49) com estorno pelo sistema | o frete de ida só sai como ajuste manual separado; risco de esquecer |

## 2. O que muda (decisões)

**R-146 — quem é o cliente do cupom = quem está NA SESSÃO.** O cupom com limite por cliente só vale para quem entrou na
conta. Sem sessão, a validação recusa com uma frase que não depende do e-mail ("Este cupom é só para clientes com conta.
Entre na sua conta para usar."). A identidade da validação passa a ser sempre a da sessão — no carrinho, na revisão e no
pedido — nunca o `cart.customerId` guardado (que pode ser de uma sessão antiga).

- Por que não "procurar o cliente pelo e-mail digitado": a recusa "você já usou este cupom" diria a qualquer pessoa que
  aquele e-mail já comprou com o cupom (oráculo de e-mail — R-88/R-99). Exigir a conta não revela nada.
- Fecha também o resíduo (a) do R-105 para cupom com limite por cliente: compra sem conta não gasta mais o uso da conta
  dona do e-mail. Cupom só com `maxUses` (sem limite por cliente) continua valendo para visitante.
- Efeito no cliente: o visitante vê a frase ao aplicar; carrinho já com esse cupom (aplicado antes da mudança) mostra o
  aviso no lugar do desconto, e a revisão mostra o total sem o desconto — o pedido nunca é gravado com valor diferente do
  revisado (`compareWithExpected` continua igual).

**R-147 — trava do cupom na transação do pedido.** Dentro do `placeOrder`, depois de travar os produtos, `SELECT … FROM
coupons WHERE code = … FOR NO KEY UPDATE`; os usos (total e por cliente) são contados DEPOIS da trava, pelo cliente da
transação. Em `READ COMMITTED` cada consulta vê o que a transação anterior confirmou: o segundo checkout espera o primeiro e
conta o uso dele. A gravação do uso (`coupon_redemptions`, só o `placeOrder` grava) fica na mesma transação. Ordem das travas:
produtos → cupom (igual em todo pedido; o painel trava só o cupom; a anonimização não trava o cupom e a marca dela não tem
chave estrangeira para `coupons`). `NO KEY UPDATE` basta porque a chave do cupom não muda: exclui outro pedido e não faz
esperar à toa a checagem de chave estrangeira (`KEY SHARE`) de quem grava uma linha apontando para o cupom.
Limitação (B-4 da autorrevisão): todos os pedidos com o MESMO cupom passam um por vez; num pico de um cupom popular, quem
espera segura as travas dos produtos e pode estourar o prazo de 20 s da transação — erro genérico, nada gravado (lado seguro).
O limite "por cliente" é por CONTA: várias contas contornam (inerente a qualquer cupom por cliente).

**R-148 — frete grátis de verdade.** Com cupom `free_shipping` válido e frete COTADO, o pedido grava
`shippingCents = 0`, o total sai sem frete e `shippingSelected` guarda `priceStatus: "free"`, `freeByCoupon: true` e o valor
cotado em `quotedCents` (o custo da loja continua visível para a equipe). A revisão (`getCheckoutReview`) faz a mesma conta,
então o `expected` bate. A sessão do Mercado Pago usa `order.totalCents` (já sem frete) — nada muda no Checkout Pro
(K1/K6 intocados). Frete já grátis ou "a combinar" (`not_quoted`) fica como está e o pedido **não gasta o uso** do cupom
(nada a zerar; autorrevisão B-1/B-2). As telas já mostram "Grátis" para `priceStatus: "free"` (`shippingPriceLabel`).

**R-107 — frete de ida no teto da devolução por arrependimento.** `returnRefundCeiling` soma, quando a solicitação está no
prazo de arrependimento (`withdrawalWindow` — a MESMA regra do selo do painel: devolução, motivo ≠ troca, até 7 dias da
PRIMEIRA entrega conhecida — rastreio ou confirmação da equipe, a regra do R-103; autorrevisão M-2), a parte do frete pago (`order.shippingCents`) proporcional ao valor líquido dos itens RECEBIDOS sobre o valor
líquido do pedido inteiro (arredondado para baixo). Todos os itens voltam → o frete todo. Fora do prazo ou troca → como hoje
(só itens). Continua limitado ao pago − exposição. `config/returns.ts`: `refundIncludesShipping` deixa de ser `false` e passa
a `"withdrawal"`.

- No Checkout Pro o estorno segue no painel do Mercado Pago (A-10); este teto vale para o estorno PELO SISTEMA (cobrança
  direta, hoje desligada) e para o "Disponível para esta devolução" do painel.

## 3. Cenários de falha (e o que acontece)

| Cenário | Resultado esperado | Teste |
|---|---|---|
| Visitante aplica cupom com limite por cliente | recusado, frase sem depender do e-mail; nada gravado | `r146` |
| Visitante com cupom já no carrinho (antes da mudança) finaliza | pedido SEM desconto e sem uso gravado | `r146` |
| Sessão antiga no carrinho (`cart.customerId` = A), finaliza sem sessão | tratado como visitante | `r146` |
| Conta B usa o cupom 1×, tenta de novo | 2º recusado ao aplicar; pedido sem desconto | `r146` |
| Mesma conta, duas abas ao mesmo tempo, 1 por cliente | um uso só | `r147` (guarda: neste cenário a trava dos produtos já põe em fila, então passa também sem a correção) |
| Último uso de `maxUses` disputado (corrida determinística: o outro checkout segura a trava) | o segundo espera, conta o uso e grava sem desconto; usos = teto | `r147` (falha sem a correção) |
| Três visitantes ao mesmo tempo no último uso | um só uso gravado | `r147` (guarda, como acima) |
| Clique duplo / repetição com a mesma chave | o mesmo pedido (idempotência existente, intocada) | `checkout.test.ts` |
| Cupom frete grátis + frete cotado | revisão e pedido com frete 0; total = itens − desconto; MP recebe o total do pedido | `r148` |
| Cupom frete grátis + frete a combinar (ou já grátis) | continua como está, sem cobrança; o uso do cupom não é gasto | `r148` (a combinar); já grátis: pela mesma regra, sem teste |
| Cupom frete grátis perde validade entre revisão e pedido | `expected` diverge → recusa, nada gravado | `r148` |
| Desistência em 7 dias, todos os itens voltam | teto = itens líquidos + frete todo, ≤ pago | `r107` |
| Desistência, parte dos itens volta | teto = parte dos itens + parte proporcional do frete | `r107`, `stage25-returns` |
| Troca, ou devolução fora do prazo | teto = só itens (como hoje) | `r107` |
| Entregue pelo rastreio há 30 dias, sem confirmação da equipe (ou confirmada depois) | prazo conta da 1ª entrega → só itens | `r107` (M-2 da autorrevisão) |
| Várias devoluções do mesmo pedido | soma das partes do frete ≤ frete pago (arredondamento para baixo) | por construção; sem teste |
| Pedido com frete grátis por cupom, desistência | frete pago = 0 → nada a mais | por construção (`shippingCents = 0`); sem teste |
| Frete de ida já estornado como ajuste e depois a devolução | o painel avisa para não lançar o frete como ajuste; tudo ≤ pago | texto do painel (M-1 da autorrevisão); sem teste |
| Resposta perdida / provedor fora no estorno | intocado (R-03/R-38: `unknown` reserva o teto) | `stage25` |

## 4. Impacto

- Sem migration, sem seed, sem mudança de dado existente. `shippingSelected` é JSON: campos novos só em pedido novo.
- Pedidos antigos: nenhum recálculo; o teto do R-107 passa a incluir o frete em devoluções por arrependimento já abertas
  (é o valor que a lei manda devolver; continua decidido e executado por uma pessoa, com reautenticação).
- Revisão independente (head `199d97d`, aprovado com risco residual) — tratado antes do pacote, sem mudar tela:
  - **frete em dobro**: o frete que entra no teto é o pago **menos os ajustes** (`adjustment`) já estornados ou possivelmente
    estornados no pedido; com várias devoluções, cada uma leva a sua parte desse resto (somadas, nunca passam dele);
  - **fonte única da data de entrega**: `knownDeliveryAt` (a mais antiga entre a confirmação da equipe e TODOS os envios, não só
    o mais recente) no teto, no selo, na elegibilidade, na marca "pedida antes da entrega" e no e-mail de pós-venda;
  - **sem data de entrega registrada**: o frete **não** entra no teto (falha fechada); a equipe lança como ajuste se for o caso.
    O SELO continua tratando "sem data" como dentro do prazo (é só destaque para a equipe olhar).
  - testes: frete já grátis + cupom de frete grátis; troca de conta entre revisão e pedido; duas devoluções do mesmo pedido;
    ajuste + devolução; dois envios; sem data. Provas: `docs/evidence/r146-cupom-frete/rev2-before.log` (falham no `199d97d`).
  - resíduo registrado no R-147: o uso do cupom não volta em pedido vencido/cancelado. Mostrar o custo do frete grátis na
    tela da equipe fica para depois do lançamento.
- Relatórios: frete de pedido com cupom de frete grátis passa a ser receita 0 (era cobrado indevidamente).
- Telas: só a frase nova ao aplicar cupom sem conta, "Grátis" no frete da revisão com cupom de frete grátis e, no painel
  (pós-venda → "Reembolsar devolução"), a explicação do teto e o quadro de impacto ("Na operação", `config/admin-actions.ts`):
  "já inclui a parte do frete de ida; não lance de novo como ajuste". Capturas antes/depois: `coordenacao/capturas/r146-cupom-frete/`.
- E-mails: nenhum muda (não mostram o frete).

## 6. Autorrevisão (Opus, `infinity-reviewer` + `infinity-financial-review`, só leitura)

Núcleo aprovado; tratados antes do push: **M-1** texto do painel ainda dizia "frete fora da automação" (risco de frete em
dobro) → texto novo; **M-2** prazo contava só da confirmação da equipe (sem ela, "dentro do prazo") → 1ª entrega conhecida
(`firstDelivery`, regra do R-103), com teste; **B-1/B-2** frete grátis sem frete cotado gastava o uso → não grava o uso, com
teste; **B-3** justificativa da trava e tabela de testes corrigidas (acima); **B-4** fila na trava do cupom → registrada em
§2. Provas: `docs/evidence/r146-cupom-frete/{before,review-before,selo-before,after}.log`.

**Selo de arrependimento do painel** (pedido da coordenação, mesmo PR): `listAfterSales`/`getAfterSales` contavam o prazo só de
`order.deliveredAt` (sem confirmação da equipe = "dentro do prazo" para sempre). Agora contam da 1ª entrega conhecida
(`firstDelivery`, a mesma regra do teto), com teste (`selo-before.log` falha antes, passa depois). Só destaque — nunca estorna.

## 5. Rollback

Reverter o commit (nenhum dado novo precisa ser desfeito). Depois do revert:
- R-146/R-147 voltam abertos → até nova correção, **não publicar** cupom com `maxUsesPerCustomer` nem cupom com `maxUses`
  baixo (desativar no painel, `deactivateCoupon`).
- R-148 volta aberto → desativar cupons `free_shipping`. Pedidos gravados com frete 0 pelo cupom continuam válidos (o
  código antigo só lê `shippingCents`; `freeByCoupon`/`quotedCents` são ignorados).
- R-107 volta a "só itens" → o frete de ida volta a ser ajuste manual (aviso do painel continua dizendo "valor integral").
