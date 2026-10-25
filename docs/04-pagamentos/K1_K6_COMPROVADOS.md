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

## 2. O que muda no código
- `EXTERNAL_CONTRACTS.K1.proven` e `K6.proven` passam a `true`, com a evidência citada no texto.
- `checkoutProConfig.observedByEnvironment.production = { liveMode: true, isTest: false }`.
- Efeito: `productionBlockers("production")` fica vazio. Com `MP_EXPECTED_ENVIRONMENT=production` e `CHECKOUT_PRO_ENABLED=true`,
  o Checkout Pro **pode** abrir sessão. Toda cobrança passa a exigir `live_mode=true` e `is_test=false`; outro valor vira
  `held_environment` (mismatch) e o valor ausente vira `unverified`, que em produção também é retido.
- **Nada liga sozinho:** no servidor o pagamento continua DESLIGADO (`infinity-pagamento desligar`). Não existe comando
  `producao` (`pagamento.sh` §16): ligar o modo produção é um passo próprio, depois deste PR, com autorização escrita do dono.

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

## 5. Rollback
Reverter este PR (só `config/checkout-pro.ts`, testes e docs; sem migration) volta `productionBlockers` a `K1, K6, K6_values`.
O Checkout Pro em produção para de abrir sessões novas. Sessões e cobranças existentes continuam sendo observadas: a observação
não passa pelo bloqueio, mas o gateway real exige K1 permitido no ambiente da sessão. Por isso, **antes** de reverter com o modo
produção ligado, rode `infinity-pagamento desligar`. Sessões de produção já abertas ficam sem consulta automática até religar,
e o dono confere no painel do MP.

## 6. Testes (escritos antes da mudança)
- `tests/db/checkout-pro-sessions.test.ts`:
  - configuração padrão: K1/K6 comprovados e os outros não; valores de produção `true`/`false`; homologação `null`;
  - `productionBlockers("production")` vazio;
  - a cobrança com `live_mode=true` e `is_test=false` vira `match`; com `live_mode=false` ou `is_test=true` vira `mismatch`.
- Os testes que provam o BLOQUEIO sem K1/K6 passam a injetar contratos não comprovados (a regra continua testada).
