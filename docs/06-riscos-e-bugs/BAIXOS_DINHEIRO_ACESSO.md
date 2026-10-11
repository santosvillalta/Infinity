# Riscos baixos de dinheiro e acesso — R-91, R-92, R-96, R-98

> [Índice da documentação](../README.md) › **Riscos e bugs**

> PR dos baixos, parte 1, da fila da coordenação (11/10/2026), com prioridade para dinheiro e acesso. Base: `main` (`bee0e2e`).
> Escrito ANTES da implementação (regra do `CLAUDE.md`: pagamento, pedido e acesso). Os textos de tela e o resto da lista
> (R-101, R-105, R-107, R-108, B7 e as BAIXAs das revisões) ficam para a parte 2.

## R-91 — corrida entre cancelar o pedido e abrir o Checkout Pro
**Problema.** `cancelOrderPayment` lê as sessões do Checkout Pro FORA da trava do pedido. A transação final (com
`FOR UPDATE`) só confere os pagamentos. Se o cliente abre o pagamento entre essa leitura e a transação, o pedido é cancelado e
fica com uma sessão aberta, com link pagável. Se ele pagar, cai em `paid_on_cancelled_order`.

**Regra nova.** Sob o `FOR UPDATE` do pedido, o cancelamento relê as sessões que bloqueiam e **recusa** ("O pagamento deste
pedido mudou enquanto você cancelava. Recarregue a página.") quando:
- há sessão em criação ou com resultado desconhecido; ou
- há sessão que não estava na leitura anterior, ou seja, aberta no meio.

A abertura de sessão já trava o pedido e exige "aguardando pagamento". Depois do cancelamento, ela já recusa.

**Teste antes.** Um ponto de pausa só para testes (`setCancelOrderBarrierForTests`, recusado em produção) abre uma sessão
exatamente na janela. Hoje o pedido é cancelado com a sessão aberta; depois da correção, o cancelamento é recusado, e o pedido
e a sessão ficam como estavam.

## R-92 — notificação do Mercado Pago consumida sem efeito
**Problema.**
- (a) Para uma cobrança JÁ ligada a uma sessão, com o gateway do Checkout Pro indisponível (token ausente ou trocado, contrato
  não provado), `observeChargeById` devolve `not_configured`. O webhook grava `processedAt` e responde 200, e o Mercado Pago
  não reenvia.
- (b) A notificação de merchant order com falha parcial na consulta das cobranças também é marcada como processada.

Isso contradiz o `CHECKOUT_PRO.md` §7.

**Regra nova.**
- Recurso que a loja já conhece (cobrança local ou observação) com `not_configured` → **sem `processedAt`, resposta 500**. O
  Mercado Pago reenvia, e a consulta periódica continua cobrindo.
- Merchant order com consulta incompleta (alguma cobrança não consultada) → **sem `processedAt`, resposta 500**.
- Recurso desconhecido continua como hoje: a regra do A-8 (404) não muda.

**Teste antes.**
- (a) Cobrança ligada; o gateway passa a ficar indisponível; o webhook da cobrança chega. Hoje: 200 e `processedAt`. Depois:
  erro (500) e a inbox sem `processedAt`. Quando o gateway volta, o reenvio processa.
- (b) Merchant order com uma das cobranças fora do ar na consulta. Hoje: processada. Depois: 500 sem `processedAt`.

## R-96 — "Sair" não apaga as permissões de pedido
**Problema.** No computador compartilhado, depois de "Sair", `/pedido/<id>` do histórico do navegador ainda mostra nome,
endereço e pagamento por até 90 dias, pela permissão do pedido (cookie `infinity_orders`). A sessão de consulta de orçamentos,
de 24 h, também fica. O checkout feito COM a conta também emite essa permissão, que não é necessária, porque a conta já dá o
acesso.

**Regra nova.**
- "Sair" apaga a permissão de pedidos (`infinity_orders`) e o cookie da sessão de consulta de orçamentos.
  - O cookie de consulta só vai para as páginas de `/orcamento`. Por isso, o "Sair" do cabeçalho ou de "Minha conta" normalmente
    não o recebe e não revoga a sessão no banco.
  - Apagar o cookie, com o `path` certo, é o que fecha o caso do computador compartilhado: sem o cookie, a sessão no servidor não
    é usável e vence em 24 h. A revogação no banco só acontece quando o cookie chega (revisão do PR #51, achado 1).
- O checkout feito com a conta não emite mais a permissão. O pedido abre pela sessão da conta.
  - **Exceção:** o pedido **repetido** (mesma chave da tela) que foi feito **sem conta** recebe a permissão, porque a sessão não
    o abre (R-87). Ver o achado 6 em [Revisão independente](#revisão-independente-pr-51-sha-c6ef173-pode-seguir) e a
    [conferência do delta](#conferência-do-delta-4cf38e4aa4e83e-pode-seguir--baixas-corrigidas-aqui).
  - Pedido repetido feito **com** a conta nunca recebe a permissão portadora, com ou sem sessão ativa no clique repetido.
- **Efeito aceito:** quem comprou sem conta neste navegador, entrou e depois saiu, precisa do "Meus pedidos" (número + código
  por e-mail) para abrir o pedido de novo. É o lado seguro do computador compartilhado.

**Teste antes.** A ação de sair, com cookies simulados, apaga a permissão de pedidos e o cookie da consulta de orçamentos.
Quando o cookie chega, também revoga a sessão de consulta no banco. Os cookies simulados não filtram por `path`, então o teste
representa o "Sair" feito a partir de `/orcamento`. O checkout com a conta não grava a permissão. O E2E da conta cobre a compra
com a conta.

## R-98 — ordem de subida no `docker-compose.prod.yml`
**Problema.** `app` e `worker` não esperam o `migrate` terminar.

**Regra nova.** `depends_on: { migrate: { condition: service_completed_successfully } }` em `app` e `worker`, além do banco
saudável.

**Teste.** Um teste de configuração lê o arquivo e confere a condição nos dois serviços.

## Revisão independente (PR #51, SHA `c6ef173`): PODE SEGUIR
- **Corrigidos neste PR:**
  - achado 1: o texto do R-96 sobre a revogação da consulta de orçamentos;
  - achado 3: o `CHECKOUT_PRO.md` §7;
  - achado 4: as mensagens conferidas nas asserções do R-92.
- **Resíduos para a parte 2 dos baixos:**
  - achado 2: merchant order sem gateway da sessão conta como "completa", raro: só com ambiente da sessão diferente do
    configurado;
  - achado 4: testes do R-92 para cobrança só observada, merchant order conhecida e recurso desconhecido com o gateway fora;
  - achado 5: o teste do R-91 com espera real na trava (`raceOnOrderLock`) e a lista de estados vinda de
    `BLOCKING_SESSION_STATES`;
  - achado 7: a mesma corrida na cobrança direta (desligada);
  - achado 8: o comentário do compose, `restart: "no"` no teste e a janela do R-98 no documento do R-99.
- **Achado 6 (R-96 × R-87), corrigido aqui depois que o #38 entrou na `main`:**
  - **Cenário:**
    1. O visitante clica em "Finalizar", e a resposta se perde com o pedido já criado sem conta.
    2. Ele entra na conta e clica de novo na mesma tela, com a mesma chave.
    3. O `placeOrder` devolve o pedido existente, que a sessão não abre (R-87).
    4. Nenhuma permissão é emitida, porque `loggedIn` passou a ser verdadeiro (R-96).
    5. Ele cai em "Meus pedidos" pedindo código.
  - **Regra:** a chave aleatória da tela prova quem criou o pedido. Com o pedido **repetido** e feito **sem conta**, a
    permissão deste navegador é emitida.
    - A decisão fica numa função pura, `grantsOrderCookie` (`order-access.ts`).
    - Na repetição idempotente, `placeOrder` passa a dizer se o pedido foi feito sem conta (`withoutAccount`).
    - Pedido novo com a conta, ou pedido repetido da própria conta, continua sem permissão portadora (R-96).
    - Sem a informação, vale o lado do R-96.
  - **Impacto:** só a emissão do cookie de permissão nesse caso raro. O pedido não muda de dono, e nenhuma regra de dinheiro,
    estoque ou acesso da conta muda.
  - **Rollback:** reverter o commit; volta o caminho mais longo, com o código por e-mail.
  - **Falha:**
    - **Clique duplo:** a mesma chave devolve o mesmo pedido, e a permissão é idempotente.
    - **Outro navegador:** não tem a chave e não recebe nada.
    - **Acesso de outra pessoa:** a chave é aleatória e fica só na tela de quem comprou.
  - **Testes** (`tests/db/r96-reused-guest-order.test.ts`, falham antes): a função pura, as duas repetições do
    `placeOrder` e o uso da função na ação.

## Conferência do delta (`4cf38e4..aa4e83e`): PODE SEGUIR — BAIXAs corrigidas aqui
Escrito antes do código (11/10, depois da incorporação da `main` `e7e4698`). A conferência não achou BLOQUEANTE, ALTA nem MÉDIA.
As três BAIXAs entram neste PR.

**BAIXA-1 — a repetição pela corrida não dizia se o pedido foi feito sem conta.**
- **Problema:** a repetição idempotente tem dois caminhos no `placeOrder`. A busca antecipada pela chave já diz
  `withoutAccount`. O segundo, o da corrida (a 2ª requisição passou pela busca antes de a 1ª gravar e esbarrou no índice único
  ou no carrinho já consumido), devolvia o pedido sem essa informação.
- **Cenário:** o visitante clica em "Finalizar"; a conexão cai enquanto o servidor ainda grava; ele entra na conta em outra aba
  e clica de novo antes de a 1ª requisição terminar. A 2ª sai pela corrida, sem `withoutAccount`, e ele cai em "Meus pedidos"
  pedindo código (o sintoma do achado 6).
- **Regra:** os dois caminhos da repetição devolvem `withoutAccount` lido do pedido gravado (`placedWithoutAccount`).
- **Teste antes** (`tests/db/r96-reused-guest-order.test.ts`): o visitante e a conta disputam a mesma chave, com a trava do
  produto segurada pelo teste para forçar a ordem: a 1ª (sem conta) grava; a 2ª (com a conta) passou pela busca antecipada
  antes da gravação e sai pela corrida. Ela tem de voltar com `reused: true` e `withoutAccount: true`. Falha antes
  (`withoutAccount` ausente).

**BAIXA-2 — pedido da conta repetido depois de a sessão acabar ganhava a permissão portadora (preexistente).**
- **Problema:** `grantsOrderCookie` decidia por `!loggedIn` antes de olhar a repetição. Compra feita com a conta, resposta
  perdida, sessão vencida ou "Sair" em outra aba, clique repetido na mesma tela: o navegador recebia a permissão do pedido da
  conta por 90 dias, que sobrevive ao próximo "Sair" (classe do R-96, computador compartilhado).
- **Regra:** na repetição, decide o pedido gravado: só emite se ele foi feito sem conta. Pedido novo: emite só sem sessão
  (como antes). Em código: `reused ? withoutAccount === true : !loggedIn`.
- **Pré-requisito:** a BAIXA-1, para o clique repetido do visitante que sai pela corrida não perder a permissão.
- **Efeito:** quem comprou com a conta e repete o clique já sem sessão cai na página do pedido pedindo para entrar; entrando,
  a conta abre o pedido. Nada muda para quem comprou sem conta.
- **Teste antes:** o caso puro `loggedIn: false, reused: true, withoutAccount: false` → não emite. Falha antes.

**BAIXA-3 — texto do R-96 sem a exceção do achado 6.** O registro e a seção do R-96 acima passam a citar a exceção.

**Impacto e rollback.**
- Só a decisão do cookie de permissão na repetição idempotente e o campo `withoutAccount` no retorno da corrida. Nenhuma regra
  de dinheiro, estoque, reserva ou dono do pedido muda; o pedido devolvido é o mesmo.
- Sem migration e sem tela nova.
- Rollback: reverter o commit. Volta a corrida sem `withoutAccount` (lado seguro: código por e-mail) e a permissão portadora
  no pedido da conta repetido sem sessão (preexistente).

**Cenários de falha.**
- **Resposta perdida + login** (pedido já gravado ou ainda gravando): o mesmo pedido, com a permissão deste navegador.
- **Clique duplo do visitante:** o mesmo pedido, uma reserva, permissão idempotente.
- **Clique duplo com a conta:** o mesmo pedido, sem permissão portadora, com ou sem sessão no 2º clique.
- **Concorrência:** a trava do produto e o índice único da chave continuam decidindo quem grava; a repetição só lê o pedido.
- **Acesso de outra pessoa:** a chave é aleatória e fica só na tela de quem comprou; a regra nova só emite menos que antes
  (o pedido da conta deixa de ganhar permissão).
- **Provedor fora / atraso:** não se aplica (nada externo nesse caminho).

## Impacto e rollback
- **Sem migration e sem mudança de tela.** As mensagens são as que já existiam.
- **Cobrança e estorno:** nenhum efeito novo. O R-92 só deixa de marcar como processado o que não foi processado.
- **Rollback:** reverter o PR.
  - R-91: a janela da corrida volta.
  - R-92: notificações voltam a ser marcadas como processadas sem efeito.
  - R-96: as permissões voltam a sobreviver ao "Sair".
  - R-98: volta a ordem antiga.

## Cenários de falha (regra do dono)
- **Concorrência (R-91):** a releitura acontece sob a trava do pedido. Cancelar e abrir ao mesmo tempo resulta em um dos dois:
  ou a sessão abriu antes (o cancelamento recusa e pede para recarregar), ou o cancelamento venceu (a abertura recusa).
- **Provedor fora (R-92):** a resposta 500 faz o Mercado Pago reenviar. O efeito só acontece com a consulta real, e o reenvio é
  idempotente pela inbox.
- **Resposta perdida ou clique duplo:** sem mudança nos caminhos de idempotência.
- **Acesso de outra pessoa (R-96):** o caso que o R-96 fecha.
