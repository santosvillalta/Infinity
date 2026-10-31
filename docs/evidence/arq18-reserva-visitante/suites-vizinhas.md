# Suítes vizinhas — R-180/R-181 (Arquiteto 18, 31/10/2026)

Banco `_test` próprio (`infinity_arq18_test`), PC do dono.

## Rodada 1 — 64 arquivos que chamam `placeOrder`, `getCheckoutReview`, `placeOrderFromQuote`, `openCheckoutSession`, `payOrder` ou `checkoutConfig`

`Test Files 13 failed | 51 passed (64)` · `Tests 30 failed | 897 passed | 56 skipped (983)` · 1.912 s.

Tipos de falha (contados no log):

| Falha | Qtd. | Causa |
|---|---|---|
| `Test timed out in 5000ms` / `60000ms` / `Hook timed out` | 16 | carga do PC: a rodada correu junto com o CI do #188 e do #186 no mesmo PC (a coordenação avisou que o próprio CI perdeu testes por tempo na mesma hora) |
| "Recusado: sem AUTH_SECRET ou APP_ENCRYPTION_KEY …" e as asserções de contagem que vêm dela | 13 | ambiente: o CI gera `AUTH_SECRET`/`APP_ENCRYPTION_KEY` aleatórios (`.github/actions/setup/action.yml`); a rodada local foi sem eles (suítes de LGPD, R-88, R-99, R-149) |
| `CheckoutBlockedError: … sem entrar na conta, dá para reservar só parte do estoque …` em `r71-order-access.test.ts` | 1 | **comportamento novo do R-180**: o teste faz vários pedidos sem conta de 100 un. com 1.000 em estoque. Estoque do teste subiu para 100.000 (nenhuma asserção mudou) |

Nenhuma falha apontou para valor, cobrança, estorno ou estoque diferente do esperado.

## Rodada 2 — depois do ajuste

- `tests/db/r71-order-access.test.ts`, sozinho, com segredos de teste como no CI: **13/13**.
- `tests/db/arq18-reserva-visitante.test.ts`: **8/8** (`after.log`).
- `config/__tests__/risk-register.test.ts` e `evidence-local-paths.test.ts`: verdes.
- A reexecução dos outros 12 arquivos foi **interrompida a pedido da coordenação** (CI do #188/#186 rodando no PC; "rode só os arquivos do seu PR"). Eles ficam para o teste em pacote da coordenação.
