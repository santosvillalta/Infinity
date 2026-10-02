# Checkout Pro (Mercado Pago, checkout hospedado) — 1ª entrega: modelo de sessões

> **Base exata:** branch `claude/checkout-pro-sessions` criada a partir de `f83fc48c4b2cfa88b5cb0a2eab91eef5e640685b`, a head
> revisada do PR #8 (`claude/affectionate-tesla-k1omga`). O PR #8 **não** foi alterado nem mergeado; toda a proteção financeira
> dele (ledger e obrigação de efeitos de estorno, prova, barreira de expedição, aprovação tardia) segue intacta e sem mudança.
> **Estado:** Checkout Pro **DESLIGADO** por padrão e **sem adapter real**. O checkout ativo (cobrança direta, R-37) não muda.
> Nenhuma infraestrutura configurada, nenhuma operação financeira, migration aplicada só em bancos `_test` descartáveis.

## 1. Decisões fixadas (não reabrir sem decisão do dono)

- Preferences API, `binary_mode=false`.
- Meios: **cartão e Pix**. **Boleto excluído**: o banco recusa (`methods <@ {credit_card,pix}`).
- Reserva de estoque de **30 minutos**, igual ao prazo da preferência, **sem extensão automática** (nem para cartão em
  análise). O banco recusa mudar `term_ends_at`; o job de expiração de reservas não conhece sessões, então nada as segura.
- Aprovação tardia pelo tratamento seguro que já existe: realoca o estoque ou abre `paid_without_stock`; pedido cancelado
  abre `paid_on_cancelled_order`. A ligação dos pagamentos às sessões fica para a 2ª entrega (depende de K1/K3).
- Prazo vencido **não** prova que a sessão deixou de ser pagável. Enquanto K2 não for comprovado, não há encerramento
  comprovado nem substituição automática de sessão.

## 2. O que esta entrega contém

| Arquivo | Conteúdo |
|---|---|
| `prisma/migrations/20261016120000_checkout_pro_sessions/migration.sql` | tabela `checkout_sessions`, índice parcial (uma sessão que bloqueia por pedido), máquina de estados e imutabilidade em trigger, proibição de DELETE, exclusão mútua com `payments` (os dois sentidos) |
| `docs/rollback/20261016120000_checkout_pro_sessions.down.sql` | rollback fail-closed (§7) |
| `config/checkout-pro.ts` | estados (fonte única), meios, prazo, Pix, valores observados por ambiente (K6 = `null`), registro dos contratos K1–K6 |
| `config/env.ts` | `CHECKOUT_PRO_ENABLED` (padrão `false`), `MP_EXPECTED_ENVIRONMENT`, `MP_EXPECTED_ACCOUNT_ID` |
| `src/modules/payments/ports/checkout-pro-gateway.ts` | porta: `getAccount`, `createPreference` (requisição ÚNICA), `findPreferencesByReference` |
| `src/modules/payments/checkout-sessions.service.ts` | abertura/reaproveitamento, conferência de conta e ambiente, descoberta de sessão `unknown`, prazo, bloqueio por K2 |
| `tests/db/checkout-pro-sessions.test.ts`, `tests/db/checkout-pro-rollback.test.ts`, `tests/db/helpers/fake-checkout-pro.ts` | testes de falha e concorrência com gateway **simulado**; rollback em banco descartável |

**Fora desta entrega:**
- adapter real (bloqueado por K1);
- botão, página de retorno e UI;
- webhooks e ligação de pagamentos à sessão;
- jobs registrados no `runner`;
- indicadores no readiness/painel;
- conciliação por relatório.

O serviço exporta `reconcilePendingCheckoutSessions`, `markElapsedCheckoutSessions` e `checkoutSessionAttentionCounts`, mas
nenhum deles é chamado pela aplicação ainda.

## 3. Estados da sessão

| Estado | Significado | Bloqueia outra sessão e a cobrança direta? | Link entregue? |
|---|---|---|---|
| `creating` | gravada antes do POST (POST único, sem reenvio) | sim | não |
| `open` | preferência criada; conta e ambiente conferidos (`env_check = match`) | sim | só antes de `term_ends_at` |
| `term_elapsed` | o prazo passou. É só um **fato de relógio** e continua pagável até K2 | sim | não |
| `unknown` | resultado da criação desconhecido (timeout, queda, 5xx) | sim | não |
| `env_mismatch` | preferência **criada**, mas conta ou ambiente divergem ou não podem ser verificados. **Não é falha definitiva**: a preferência pode ser usável | sim | nunca |
| `failed` | **prova** de que nada foi criado: a requisição não saiu, ou a conta foi conferida antes do POST e o POST não foi enviado | não | não |
| `closed_proven` | encerramento comprovado. Exige K2 e `closed_evidence`; hoje é inalcançável (`closeCheckoutSessionProven` lança K2) | não | não |

O banco aceita só estas transições (trigger `checkout_session_guard`):
- `creating` → `open` | `unknown` | `failed` | `env_mismatch`
- `unknown` → `open` | `env_mismatch`
- `open` → `term_elapsed` | `closed_proven`
- `term_elapsed` → `closed_proven`
- `env_mismatch` → `closed_proven`

Proibido, de propósito:
- **`unknown` → `failed`**: ausência na busca não prova que nada foi criado;
- voltar de `term_elapsed` para `open`;
- mudar identidade, valor, chave, referência, ambiente esperado ou prazo;
- trocar a preferência já gravada;
- apagar sessão.

## 4. Ambiente ESPERADO × `live_mode` × `is_test`

São três coisas diferentes, e nenhuma é deduzida de outra:

- **Ambiente esperado** (`MP_EXPECTED_ENVIRONMENT`: `homologation` | `production`) e **conta esperada**
  (`MP_EXPECTED_ACCOUNT_ID`, o id numérico da conta vendedora; não é segredo) são **configuração do dono**, definida antes da
  operação. O site esperado é `MLB` (constante de negócio). Sem os dois valores o Checkout Pro fica desligado, mesmo com a
  flag ligada.
- **`live_mode`** (preferência e pagamento): valor **observado** que o Mercado Pago devolve. A documentação o descreve como
  "criada com token de produção". O valor esperado por ambiente fica em `checkoutProConfig.observedByEnvironment` e hoje é
  `null` nos dois ambientes (K6). Com `null` a conferência dá `unverified` e o link **não** é entregue. O teste 4 mostra que,
  se a homologação observar `live_mode = true` com a conta de teste, é esse valor homologado que vale; não existe regra
  "homologação ⇒ false".
- **`is_test`** (merchant order): outro campo observado, também guardado por ambiente (K6). Só passa a ser usado na 2ª
  entrega, quando pagamentos e merchant orders forem ligados à sessão.
- **Conferências feitas:**
  - `GET /users/me` **antes de cada POST**: `id` = conta esperada e `site_id` = `MLB`. Divergente, ausente ou consulta fora
    do ar → sessão `failed`, nenhum POST;
  - na preferência criada: `collector_id` = conta esperada e `live_mode` = valor homologado. Divergente ou não verificável →
    `env_mismatch`.
  - Observação **nunca** ajusta configuração: divergência para a operação e exige decisão humana.

## 5. Contratos externos ainda NÃO comprovados

Estão registrados em `EXTERNAL_CONTRACTS` com `proven: false`. Mudar esse valor exige mudança de código revisada, com a
evidência citada aqui.

| # | Contrato a comprovar | O que fica bloqueado até lá | Comportamento atual (fechado por padrão) |
|---|---|---|---|
| K1 | O pagamento herda exatamente o `external_reference` da preferência; a busca por referência (pagamentos e preferências) é consistente | **conectar o adapter real**; descoberta e adoção de `unknown` fora do simulado | sem gateway de teste, `openCheckoutSession` lança `ExternalContractNotProvenError("K1")` |
| K2 | Prazo vencido ou `PUT` de expiração impedem pagamento novo, inclusive de Pix já gerado; validade do `date_of_expiration` do Pix no Checkout Pro | `closed_proven` e **qualquer** substituição de sessão | `term_elapsed` continua bloqueando; `closeCheckoutSessionProven` lança K2 |
| K3 | Manifesto de assinatura quando falta `x-request-id`; se notificações de merchant order e de contestação vêm assinadas | aceitar esses webhooks | ainda não implementado; a 2ª entrega recusa e consulta |
| K4 | Semântica de `charged_back` × `status_detail`/`coverage_applied` | efeitos de contestação vindos do Checkout Pro | a máquina do PR #8 continua retendo sem prova |
| K5 | Campos dos relatórios "Dinheiro em conta" e "Liberações" (id do pagamento, `external_reference`) | conciliação diária automática por relatório | não implementada |
| K6 | `live_mode` e `is_test` observados com a conta esperada em cada ambiente | `env_check = match` | `observedByEnvironment = null` → `unverified` → sem link |

**Outras incógnitas a fechar junto com o adapter:**
1. Se o Mercado Pago respeita `X-Idempotency-Key` em `POST /checkout/preferences`. Até ser comprovado, a garantia é **não
   reenviar** (POST único) e descobrir pela referência.
2. Qual link entregar em homologação (`init_point` ou `sandbox_init_point`): faz parte de K6.
3. Se a preferência sempre devolve `collector_id`. Se faltar, a conferência dá `unverified` e o link não é entregue.
4. Parâmetros e paginação de `GET /checkout/preferences/search` (janela de 90 dias): faz parte de K1.

## 6. Análise de consumidores da migration

| Consumidor | Efeito | Com o Checkout Pro desligado |
|---|---|---|
| `payOrder` (único INSERT de produção em `payments`) | o novo trigger `payment_blocked_by_checkout_session` trava o pedido (`FOR UPDATE`, que `payOrder` já detém, então é no-op) e recusa se houver sessão que bloqueia | nenhuma sessão existe → comportamento idêntico (Vitest completo verde) |
| Fixtures (`tests/db/helpers/stage25.ts`, `scripts/e2e/prepare-*.ts`) inserem `payments` direto | a mesma trava de linha do pedido, em INSERT de autocommit | idêntico |
| `orders` (FK `ON DELETE RESTRICT`) | pedido com sessão não pode ser apagado (nenhum código apaga pedidos) | — |
| `expireReservations` | não lê sessões, portanto **não estende** reservas (decisão fixada) | — |
| `truncateAll` (testes) e `reset.sh` (E2E) | `TRUNCATE … CASCADE` alcança `checkout_sessions`. O trigger de DELETE não dispara em TRUNCATE | — |
| Rollbacks 15…06 do PR #8 | não dependem desta migration. O único objeto daqui que lê colunas da 07 é o guarda de INSERT de sessão; sem a 07 ele falha **fechado** | `r37-rollback` e `r38-legacy-rollback` passam com a 16 aplicada |
| Refund ledger, obrigação de efeitos, exceções, readiness e painel | não leem nem escrevem sessões | inalterados |
| Prisma (`Order.checkoutSessions`, `CheckoutSession`) | só tipos novos | — |

## 7. Rollback

1. Desligue a flag (`CHECKOUT_PRO_ENABLED=false`), reverta o código e drene a aplicação, os webhooks e os jobs.
2. Faça backup e rode `docs/rollback/20261016120000_checkout_pro_sessions.down.sql`. Ele é o **primeiro** da sequência:
   16 → 15 → … → 06.
3. O script **recusa** e não altera nada se houver outras conexões ou qualquer sessão em estado diferente de `failed`, ou
   com preferência registrada. Essas sessões chegaram, ou podem ter chegado, ao Mercado Pago e precisam ser resolvidas antes.
4. Só com sessões `failed` ele remove trigger, funções e tabela, e apaga o registro da migration. A cobrança direta continua
   funcionando e `prisma migrate deploy` reaplica a migration. Isso está provado em `tests/db/checkout-pro-rollback.test.ts`,
   num banco descartável.

## 8. Testes desta entrega

`tests/db/checkout-pro-sessions.test.ts`, com 25 testes e gateway simulado:

1. **Desligado e configuração:** desligado por padrão; ligar exige ambiente e conta; sem gateway conectado a abertura recusa
   por K1; todos os contratos continuam não comprovados.
2. **Abertura e reaproveitamento:**
   - um POST, com a chave e a referência da sessão;
   - prazo de 30 minutos, reserva não estendida, boleto fora;
   - cliques repetidos reaproveitam a sessão;
   - concorrência com POST lento;
   - corrida determinística no lock do pedido.
3. **Falhas da criação:**
   - `not_sent` vira `failed`, e uma nova sessão recebe chave nova;
   - preferência criada com resposta perdida vira `unknown`, reabrir não faz POST e a descoberta adota;
   - busca que nunca encontra mantém `unknown` para sempre (nunca `failed`) e bloqueia também `payOrder`;
   - mais de uma preferência com a referência, ou busca fora do ar, não mudam nada;
   - `creating` antigo e resposta tardia.
4. **Conta e ambiente:** conta divergente, site ausente ou `/users/me` fora do ar → nenhum POST; `collector_id` divergente →
   `env_mismatch` sem link; K6 real (`null`) → `unverified`; testes puros de `evaluatePreference` e `evaluateAccount`.
5. **Prazo:** `term_elapsed` continua bloqueando, sem sessão nova e sem link; o encerramento comprovado é recusado por K2.
6. **Exclusão mútua e estoque:**
   - cobrança direta viva recusa a sessão (serviço e trigger);
   - corrida entre `payOrder` e a sessão: exatamente um caminho vence;
   - sem estoque, nenhuma sessão é criada.
7. **Barreiras do banco:** transições inválidas, boleto, link sem conferência, identidade e prazo imutáveis, DELETE proibido,
   INSERT direto em `payments` barrado.
8. **Fonte única:** o índice parcial e o trigger usam exatamente `BLOCKING_SESSION_STATES`.

**Mutações verificadas:**
- tratar qualquer erro como "não enviado" derruba 3 testes;
- tirar `term_elapsed` dos estados que bloqueiam derruba o teste de prazo.

## 9. Próximas entregas (cada uma pequena e revisável)

1. **Comprovar K1** (homologação, roteiro CP do R-06) e só então escrever o adapter real (`getAccount`, `createPreference`
   sem retry, `findPreferencesByReference`). O adapter recusa rodar em produção sem o valor de K6.
2. Ligar pagamentos à sessão (N cobranças por sessão, liquidação única, segunda aprovação vira exceção visível) e os
   webhooks. Os webhooks dependem de K3; contestações reaproveitam a máquina do PR #8 (K4).
3. Jobs no `runner` (`markElapsedCheckoutSessions`, `reconcilePendingCheckoutSessions`) e indicadores no readiness.
4. UI: botão "Pagar com Mercado Pago", ajuste do CSP (`form-action`) e página de retorno neutra, que só dispara consulta.
5. Encerramento comprovado e substituição de sessão: só depois de K2 e de uma política aprovada para pagamentos tardios e
   cobranças adicionais.
6. Conciliação diária por relatório (K5).
