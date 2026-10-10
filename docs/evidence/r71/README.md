# Evidência do R-71

| Arquivo | Código | Comando |
|---|---|---|
| `before-e8d483a.log` | `main` `e8d483a` (cookie sem assinatura) com o teste novo | `pnpm vitest run tests/db/r71-order-access.test.ts` — 2 falhas esperadas ("UUID puro…") |
| `after.log` | PR #21 (`1fee950`) | `pnpm vitest run tests/db/r71-order-access.test.ts` — 8/8 |
| `followup-type-probe.log` | `main` `afb71df` × acompanhamento | `pnpm typecheck` com uma sonda temporária que passa um UUID cru como `ownedOrderIds` |
| `followup-after.log` | acompanhamento (branch `claude/r71-followup`) | `pnpm vitest run tests/db/r71-order-access.test.ts tests/db/hardening.test.ts` — 24/24 |
| `followup-guard-variants.log` | acompanhamento, revisão de `ac07717` | réplica da lógica do teste estático sobre uma cópia de `src/`, um desvio por vez — antes, 10 dos 15 desvios passavam; com a lógica final, os 15 e mais 4 (X1–X4, achados na conferência de `1f52921`) são pegos e o código atual passa |

Ambiente dos testes de banco: Postgres 16, banco `_test` descartável, `AUTH_SECRET`/`APP_ENCRYPTION_KEY` gerados na hora.
Os caminhos locais foram trocados por `<repo>`. Nos logs do acompanhamento (`followup-*.log`) ficaram só as linhas do
resultado do Vitest e do typecheck: as linhas de console (`stdout |`, `[e-mail:dev]`) foram retiradas.
