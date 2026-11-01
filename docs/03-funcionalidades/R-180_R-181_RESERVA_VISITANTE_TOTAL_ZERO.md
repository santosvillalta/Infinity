# R-180 + R-181 — visitante não segura toda a prateleira; pedido de R$ 0,00 não nasce

Arquiteto 18, 31/10/2026. Achados RG-6 e RG-4 do Revisor Geral (`docs/06-riscos-e-bugs/REVISAO_GERAL_2026-10-31.md`).
Escrito **antes** da implementação (regra "Segurança e dinheiro vêm antes de prazo" do `CLAUDE.md`).

## 1. O problema

- **R-180 (MÉDIA):** um pedido **sem conta** reserva todas as unidades de um produto de prateleira por 30 min
  (`checkoutConfig.reservationTtlMinutes`) e não precisa pagar. Repetindo a cada 30 min, de IPs diferentes e com e-mails inventados, um robô
  ou um concorrente deixa a prateleira "esgotada" sem venda. O limite de 10 pedidos a cada 10 min por IP não ajuda: **um** pedido basta.
- **R-181 (BAIXA, latente):** cupom de valor fixo ≥ subtotal + "Retirar na loja" (frete 0) gera pedido com total **R$ 0,00**. O Checkout Pro
  recusa valor 0 (`checkout-sessions.service.ts`, "não tem valor a pagar online"). O pedido fica "aguardando pagamento" para sempre, o único
  uso do cupom é gasto e a reserva segura o estoque. O mesmo acontece com preço resolvido R$ 0 (R-179, que é do Arq 15) + retirada.

## 2. O que muda

`src/modules/checkout/checkout.service.ts`, `src/modules/checkout/guest-hold.ts` (novo), `config/checkout.ts` e uma linha em cada ponto que
realoca reserva antes de cobrar (`checkout-sessions.service.ts`, `payments.service.ts`). Sem migration, sem mudança de schema, de tela ou de
texto de e-mail.

### 2.1 R-180 — teto de prateleira para pedido sem conta não pago

Dentro da transação do `placeOrder`, **depois** de criar as reservas (os produtos já estão travados com `FOR UPDATE` por `lockProductRows`),
para cada produto físico reservado que **não** vende sem estoque (`allowBackorder = false`):

```
seguradoSemConta = soma das reservas ATIVAS do produto em pedidos do site, sem conta, aguardando pagamento (inclui a deste pedido)
teto             = max( floor(físico × guestShelfHoldShare), menor unidade de venda deste pedido para o produto )
seguradoSemConta > teto  →  CheckoutBlockedError (nada é gravado)
```

- `guestShelfHoldShare = 0.5` em `config/checkout.ts`: pedidos sem conta **juntos** seguram no máximo metade do físico de cada produto de
  prateleira. A outra metade fica para quem compra com conta (e-mail confirmado é exigido para a sessão do cliente — `resolveCustomerSession`).
  `1` desliga o teto.
- A "menor unidade de venda" garante que um visitante sempre consegue comprar **uma** unidade de venda (um pacote, na quantidade mínima da
  oferta) quando nenhum outro visitante segura o produto. Sem isso, um item de prateleira com 1 peça (ou 1 pacote) nunca seria vendido sem conta.
- Só conta pedido `source = 'site'`, `placed_without_account = true` e `status = 'awaiting_payment'`. Pedido de orçamento (aprovado pela
  equipe), pedido com conta e pedido pago ficam fora da conta.
- Pedido **com conta**: nada muda. Produto **sob encomenda**: nada muda (a reserva não bloqueia ninguém).
- **Desvio fechado (autorrevisão):** sem isto, o visitante passaria do teto deixando a reserva vencer e reabrindo o pagamento — a reserva
  vencida é **realocada** por `allocateOrderStock(…, "reserve")` em `openCheckoutSession` (e em `payOrder`, a cobrança direta, desligada por
  padrão) sem passar pelo checkout. Agora, quando há realocação em pedido do site sem conta, a mesma regra é conferida
  (`guestReacquireExceeded`) e, se passar do teto, a abertura do pagamento é recusada com o erro de estoque que já existe
  (`StockUnavailableForPaymentError`, "Nada foi cobrado — fale conosco"); a transação desfaz a realocação. **Nunca na aprovação** do
  pagamento (`"consume"`): ali o dinheiro já está comprovado e a regra de hoje continua (realoca ou abre exceção).
- A regra mora num lugar só: `src/modules/checkout/guest-hold.ts` (`guestShelfHoldExceeded`), usada pelo checkout e pela realocação.
- Mensagem ao visitante (lista de problemas do carrinho, passo 4): "*Produto*: sem entrar na conta, dá para reservar só parte do estoque deste
  item até o pagamento. Diminua a quantidade ou entre na sua conta para comprar esta quantidade."

### 2.2 R-181 — total ≤ 0 é recusado antes de gravar

- `placeOrder`: depois de calcular `totalCents`, se `totalCents <= 0` → `CheckoutBlockedError` **antes** de criar o pedido. A transação é
  desfeita: o uso do cupom **não** é gasto e nada é reservado.
- `getCheckoutReview` (tela de revisão): a mesma regra, para o cliente saber antes de clicar em "Finalizar": volta `ready: false` com o aviso.
- `placeOrderFromQuote`: a mesma regra (orçamento com desconto = subtotal e frete 0 também ficaria impagável); `ValidationError` com orientação
  à equipe, nada é gravado.
- Mensagem ao cliente: "O desconto cobre o pedido inteiro e não sobra valor para pagar online. Fale conosco pelo WhatsApp para concluir esta
  compra." Decisão segura: o pedido "sem cobrança" (pago automaticamente) **não** foi implementado — liberar mercadoria sem pagamento é decisão do
  dono, e o projeto nunca libera dinheiro ou mercadoria sem prova.

## 3. Cenários de falha (CLAUDE.md, item 2)

| Cenário | Comportamento |
|---|---|
| Clique duplo / retry do mesmo pedido | idempotência por `idempotencyKey` como antes; a 2ª requisição devolve o pedido da 1ª (o teto vê a reserva da 1ª como do mesmo pedido, porque a 2ª nunca chega a reservar) |
| Dois visitantes ao mesmo tempo no último lote | os produtos ficam travados (`FOR UPDATE`) desde antes da conferência até o fim da transação: o 2º espera, relê a soma (com a reserva do 1º) e é recusado se passar do teto. Teste de concorrência no `tests/db/arq18-reserva-visitante.test.ts` |
| Robô com vários e-mails e IPs | segura no máximo metade do físico; quem tem conta continua comprando o resto. **Resíduo:** visitantes legítimos ficam sem a metade "sem conta" enquanto o robô a ocupa (podem entrar na conta) |
| Produto com 1 unidade | um visitante consegue segurar essa unidade (como antes); o 2º visitante é recusado. **Resíduo** aceito: item único não tem como ser protegido sem impedir a venda sem conta |
| Visitante legítimo demora mais de 30 min para pagar e, nesse meio-tempo, outro visitante ocupa a metade "sem conta" | ao reabrir o pagamento, a realocação é recusada ("Nada foi cobrado — fale conosco"), mesmo havendo unidade livre para quem tem conta. **Mudança de comportamento** (antes realocava). Se o Pix gerado dentro do prazo for aprovado depois, a aprovação (`consume`) segue como hoje, sem teto: o dinheiro comprovado nunca é recusado por esta regra |
| Saída manual derruba o físico abaixo do já segurado | novos pedidos sem conta são recusados até a soma cair; os já feitos não são mexidos |
| Reserva vencida ainda não liberada pelo job / hold do R-37 (cobrança desconhecida) | continua contando como segurada (a mesma regra do `available`): lado seguro |
| Cupom 100% + retirada | recusado na revisão e no pedido; o cupom continua com o uso livre |
| Preço resolvido R$ 0 (R-179) + retirada | recusado do mesmo jeito (a correção do preço é do Arq 15) |
| Provedor de pagamento fora / resposta perdida | não muda nada: esta mudança só atua antes de existir pedido e cobrança |
| Acesso de outra pessoa | não muda nada: nenhuma tela nova, nenhum dado novo exposto; a mensagem não diz quanto os outros seguram |

## 4. Impacto

- **Visitante (sem conta):** só pode reservar até metade do físico de um item de prateleira (ou uma unidade de venda). Se pedir mais, recebe a
  mensagem e pode diminuir ou entrar na conta. Com o catálogo de hoje (quase tudo sob encomenda, poucas peças de prateleira), afeta pouco.
- **Cliente com conta:** nada muda.
- **Equipe:** nada muda no painel. Orçamento com total 0 passa a ser recusado na conversão com mensagem clara (antes virava pedido impagável).
- **Pagamentos, estornos, webhooks, worker:** nada muda.
- **Desempenho:** uma consulta agregada a mais por produto de prateleira do pedido, dentro da transação que já trava esses produtos.

## 5. Rollback

- Sem migration, sem dado novo: reverter o commit (`git revert`) e publicar. Nenhum pedido existente é alterado pela mudança nem pela volta.
- Desligar só o teto sem publicar código novo não é possível (é constante de `config/`); para desligar, `guestShelfHoldShare: 1` e publicar.

## 6. Testes

`tests/db/arq18-reserva-visitante.test.ts` (banco `_test`), escrito antes da correção — falha no código antigo (prova em
`docs/evidence/arq18-reserva-visitante/before.log`) e passa depois (`after.log`):

1. visitante pede todas as unidades → recusado; nada reservado; o produto continua livre;
2. visitante pede metade → aceito; 2º visitante pede mais → recusado; cliente com conta compra o resto;
3. item com uma unidade de venda só → o 1º visitante compra; o 2º é recusado;
4. produto sob encomenda e pedido com conta → sem teto;
5. desvio: reserva vencida + reabrir o Checkout Pro com outro visitante segurando a metade → recusado, nada realocado; sem o outro, abre;
6. dois visitantes em paralelo → no máximo o teto fica segurado;
7. cupom fixo ≥ subtotal + retirada → revisão `ready: false`; pedido recusado; cupom sem uso gasto; nenhuma reserva;
8. orçamento com total 0 → conversão recusada, nada gravado.

Suíte vizinha ajustada: `tests/db/r71-order-access.test.ts` fazia vários pedidos sem conta de 100 un. com 1.000 em estoque e passava da
metade — o comportamento novo. O estoque do teste subiu para 100.000 (o teste é de acesso ao pedido, não de estoque); nenhuma asserção mudou.

O caso 5 foi escrito na autorrevisão, depois da 1ª versão da correção; a prova "antes" dele está no `before-desvio.log` (rodado com o
checkout já corrigido e a realocação ainda sem a regra).

## 7. Acompanhamento (fora deste PR)

- A tela do orçamento deixa **enviar** ao cliente um orçamento de R$ 0,00 (desconto = itens, frete 0): o ideal é avisar já no envio
  (`quotes.service.ts`, área do Arq 15). Hoje a conversão recusa com mensagem clara.
- O e-mail "pedido recebido" vai para o endereço que o visitante digitou (pode ser de outra pessoa): o teto reduz o volume, mas não o elimina.

## 8. Revisão do #189 (`coordenacao/r189-revisao.md`) — acompanhamento

- **M-1:** a revisão do checkout antecipa o teto: para o visitante, `getCheckoutReview` soma o que ESTE carrinho seguraria (`physicalNeeds`,
  kit pelas peças) ao que já está segurado sem conta e, se passar do teto, volta `ready: false` com a mesma mensagem. Só leitura, sem trava:
  a decisão final continua no `placeOrder`.
- **B-1:** a mensagem diz quanto ainda cabe ("dá para reservar até N unidades deste item até o pagamento") ou, quando outros pedidos sem
  conta já ocupam a parte sem conta, que ela está ocupada — sem dizer quanto os outros seguram. `guestShelfHold` devolve `allowedUnits`.
- **B-2:** total ≤ 0 com frete "a combinar" explica o motivo certo (frete ainda sem valor) e manda ao WhatsApp.
- **B-3:** ao reabrir o pagamento, a reserva realocada com a marca de encomenda do R-178 (`stock_reservations.allow_backorder`) fica fora
  do teto — foi vendida sob encomenda, mesmo que a encomenda tenha sido desligada depois.
- **B-4:** cada recusa deixa `checkout.guest_hold.refused` na auditoria (produto, físico, teto, segurado sem conta, fração; sem dado
  pessoal), no máximo uma linha por produto a cada 10 min, fora da transação desfeita. Serve para calibrar `guestShelfHoldShare`.
- **B-5:** orçamento de R$ 0,00 ainda pode ser ENVIADO (área do Arq 15); a conversão recusa, como antes.
- **B-6:** teste de duas ofertas do mesmo produto no mesmo pedido (vale a menor unidade de venda). Kit pelas peças e `payOrder` usam o
  mesmo código já testado (`physicalNeeds`, `guestReacquireExceeded`).
- Provas: `docs/evidence/arq18-reserva-visitante/acompanha-before.log` (5 falhas no código do #189) e `acompanha-after.log` (13/13).
- **Pacote #199:** `tests/db/checkout-ux.test.ts` ("estoque acabou entre a revisão e a finalização") fazia a compra SEM conta de 2 das 3
  peças — passa do teto, e a revisão (M-1) passou a voltar `ready: false`, sem frete, como em qualquer outro problema do carrinho. O código
  está certo; o teste passou a comprar COM conta (o assunto dele é o estoque acabar no meio) e ganhou uma linha que confere o aviso do teto.

## 9. Revisão do #198 (`coordenacao/r198-revisao.md`) — BAIXAS (Arquiteto 21, junto com o R-188)

- **B-1 (corrigido):** a soma do teto ignora também as reservas COM a marca de encomenda dos **outros** pedidos (`allowBackorder: false`
  no `aggregate` de `guestShelfHold`) — vendidas sob encomenda, não ocupam a parte sem conta de ninguém. Teste "B-1 (revisão do #198)".
- **B-2 (não feito):** a mensagem continua em unidades-base para oferta em pacote ("até 1000 unidades"). Muda texto da loja (captura e
  "sim" do dono) e é cosmético; fica para um PR de ajustes do teto.
- **B-3 (documentado):** o limitador da auditoria (1 linha por produto a cada 10 min) vive na memória do processo: cada instância grava a
  sua linha e um reinício zera a janela. Não ler "1 linha = 1 recusa".
- **B-4 (documentado):** a revisão do checkout do visitante faz, por produto físico, `physicalNeeds` (×2), `product.findUnique`, `getStock` e
  um `aggregate` — só leitura, sem trava. Carrinhos de hoje não sentem; rever se a revisão passar a ser chamada a cada mudança de CEP em
  carrinhos grandes.
- **B-5 (corrigido):** o teste da auditoria fixa o relógio (`Date.now`) e prova a janela: a 1ª recusa grava, a 2ª dentro de 10 min não, a
  3ª depois de 10 min grava — sem depender do rastro de outro teste.
- Provas: `docs/evidence/r188/r198-baixas-before.log` (B-1 recusado: "até 2 unidades") e `r198-baixas-after.log`.
