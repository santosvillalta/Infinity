# K1 e K6 comprovados com o Mercado Pago real (25/10/2026)

> Escrito ANTES da mudança de código (regra de mudança sensível do `CLAUDE.md`). Base: `main` e9720dc. Autor: Arquiteto 9.
> Evidência: [`docs/evidence/k1-k6/buscas.log`](../evidence/k1-k6/buscas.log) (só leitura, sem token, sem dado de comprador).

## 1. O que foi provado
As compras-teste reais em produção foram feitas com a loja fechada pela senha da porta, no modo homologação (Trilha B, R-145),
com a conta e a credencial de PRODUÇÃO da loja. São os pedidos nº 2, 3 e 4 de 25/10/2026, com 4 cobranças:
- cartão recusado;
- saldo aprovado e retido pela regra antiga, depois estornado;
- saldo aprovado e ligado, depois estornado;
- cartão de crédito aprovado e ligado, depois estornado.

**K1: o pagamento herda exatamente o `external_reference` da preferência, e as buscas por referência são consistentes.**
- `GET /v1/payments/search?external_reference=<INFS-…>`: HTTP 200. Devolve TODAS as cobranças de cada pedido, cada uma com o
  `external_reference` exato da sessão (pedido nº 2: 2 de 2; nº 3: 1 de 1; nº 4: 1 de 1).
- `GET /checkout/preferences/search?external_reference=<INFS-…>`: HTTP 200, total 1. É a preferência da sessão, com a mesma
  referência.
- `GET /merchant_orders/search?preference_id=<…>`: HTTP 200, total 1. A merchant order traz a mesma preferência, a mesma
  referência e a lista de pagamentos igual à da busca de pagamentos.
- O `collector_id` é a conta esperada (`MP_EXPECTED_ACCOUNT_ID`) em todos os recursos.
- O caminho da loja já usava isso: as 4 cobranças passaram pela conferência de identidade (`external_reference` EXATA) e foram
  reconsultadas pela descoberta periódica (busca por referência + merchant orders da preferência) dezenas de vezes, sem
  `payments_incomplete` nem erro de consulta.

**K6: valores observados com a conta esperada.**

| Recurso | Campo | Valor observado (3 de 3 preferências, 4 de 4 cobranças, 3 de 3 merchant orders) |
|---|---|---|
| Busca de preferências | `live_mode` | `true` |
| Cobrança (`/v1/payments`) | `live_mode` | `true` |
| Merchant order | `is_test` | `false` |

Esses valores são da conta e da credencial de **produção**, que são as únicas da loja (o modo homologação da Trilha B só muda
`CHECKOUT_PRO_ENABLED`/`APP_ENV`, não a credencial). Por isso eles vão para `observedByEnvironment.production`.
`observedByEnvironment.homologation` fica `null`: o ambiente `homologation` com contas de TESTE do MP nunca foi observado, e
`null` mantém o que ele faz hoje (observa e registra, `ok_homologation_…`).

**Não exercitado (revisão do #151, B-5), para a compra com Pix cobrir:**
- as buscas foram feitas horas depois das cobranças, sobre merchant orders já `closed`: a consistência "logo após o pagamento"
  não foi demonstrada (o código tolera: `not_found_yet` e descoberta repetível);
- a adoção real de uma sessão `unknown` pela busca de preferências (`attachPreference`, `source: "reconcile"`) nunca aconteceu
  no MP real; só a busca foi provada consistente;
- `K6.proven` é global, mas só há valor para `production`; o código só usa `K6.proven` em `productionBlockers`, então é inócuo.
- Pré-existente (B-3): quando a cobrança não traz `order.id`, `is_test` não entra na conferência e sobra `live_mode`, que não
  separa teste de produção (`HOMOLOGACAO_R06.md`). Quem cobre é a conferência do `collector_id` (conta esperada).

## 2. O que muda no código
- `EXTERNAL_CONTRACTS.K1.proven` e `K6.proven` passam a `true`, com a evidência citada no texto.
- `checkoutProConfig.observedByEnvironment.production = { liveMode: true, isTest: false }`.
- Efeito: `productionBlockers("production")` fica vazio. Com `MP_EXPECTED_ENVIRONMENT=production` e `CHECKOUT_PRO_ENABLED=true`,
  o Checkout Pro **pode** abrir sessão. Toda cobrança passa a exigir `live_mode=true` e `is_test=false`; outro valor vira
  `held_environment` (mismatch) e o valor ausente vira `unverified`, que em produção também é retido.
- **Nada liga sozinho:** no servidor o pagamento continua DESLIGADO (`infinity-pagamento desligar`). Não existe comando
  `producao` (`pagamento.sh` §16): ligar o modo produção é um passo próprio, depois deste PR, com autorização escrita do dono.
- **Prontidão com a produção ligada (revisão do #151, M-2):**
  - `CHECKOUT_PRO` fica READY.
  - `pnpm ops:readiness` **continua** `BLOCKED FOR PRODUCTION` por `PAYMENT_HOMOLOGATION`, até o dono declarar
    `MP_HOMOLOGATED_AT` (R-06: Pix e conciliação ainda não provados).
  - O app não consulta a prontidão para vender. Quem segura é o comando `producao`: imprime a prontidão, exige a senha de porta
    e uma confirmação explícita de compra-teste enquanto a data faltar.

## 3. O que NÃO muda
- K2, K3, K4, K5, K7 e K8 seguem não comprovados, com as mesmas travas:
  - K2: encerramento comprovado bloqueado;
  - K3: webhook sem assinatura recusado;
  - K4: contestação retida;
  - K5: sem conciliação por relatório;
  - K7: valor diferente retido;
  - K8: meio fora da lista retido.
- Estorno só pelo painel do MP (A-10). R-06 (`MP_HOMOLOGATED_AT`) continua sendo a declaração do dono e da coordenação, à parte.
- Conferência de conta (`/users/me` antes de cada POST, `collector_id` da preferência e da cobrança) inalterada.

## 4. Cenários de falha
- **Credencial trocada por uma de outra conta:** `account_mismatch` antes do POST, sem preferência e sem link (inalterado).
- **Credencial de conta de TESTE colada com `MP_EXPECTED_ENVIRONMENT=production`:** a conta difere da esperada, então
  `account_mismatch`. Se for a mesma conta mas o MP marcar `live_mode=false` ou `is_test=true`, vira `held_environment`.
- **MP passa a omitir `live_mode`/`is_test`:** `unverified`, e em produção fica retido (lado seguro).
- **Resposta perdida, duplicidade, concorrência, provedor fora:** caminhos inalterados (uma linha por id, lock do pedido,
  descoberta repetível).

## 5. Rollback (revisão do #151, M-1)
- **Padrão: reverter SÓ `observedByEnvironment.production` para `null`** e manter `K1.proven = true`.
  - Sessão nova em produção fica bloqueada (`K6_values`).
  - Cobranças de produção continuam sendo OBSERVADAS: viram `held_environment`, registradas e visíveis no painel, sem efeito.
  - O gateway real segue construído, porque K1 continua permitido. Descoberta, webhook e consulta por id continuam vendo o
    dinheiro.
- Antes de reverter, com o modo produção ligado: `infinity-pagamento desligar`.
- **Nunca reverter o PR inteiro com sessões de produção abertas.** Com `K1.proven = false`, `checkoutProGatewayFor("production")`
  lança erro: a descoberta devolve `gateway_unavailable`, a observação por id devolve `not_configured` e o webhook cai no fluxo
  da cobrança direta. Um Pix pago nesse intervalo não aparece na loja até religar.
- Reverter K1 só se a busca por referência se mostrar inconsistente no MP real, e com o dono conferindo o painel do MP.
- Sem migration.

## 6. Testes (escritos antes da mudança)
- `tests/db/checkout-pro-sessions.test.ts`:
  - configuração padrão: K1/K6 comprovados e os outros não; valores de produção `true`/`false`; homologação `null`;
  - `productionBlockers("production")` vazio;
  - a cobrança com `live_mode=true` e `is_test=false` vira `match`; com `live_mode=false` ou `is_test=true` vira `mismatch`.
- Os testes que provam o BLOQUEIO sem K1/K6 passam a injetar contratos não comprovados (a regra continua testada).
