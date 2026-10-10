# Evidência do R-33 / R-57

| Arquivo | Código | Comando |
|---|---|---|
| `before.log` | `48c378f` (head do PR #13) + só o teste novo | `pnpm vitest run tests/db/r33-r57-trusted-ip.test.ts` — 5 falhas esperadas |
| `after.log` | correção (branch `claude/r33-r57-trusted-ip`) | mesmo comando — 6/6 |

Ambiente: Windows, Postgres 16 em Docker, banco `_test` descartável, `AUTH_SECRET`/`APP_ENCRYPTION_KEY` gerados na hora.
Os caminhos locais foram trocados por `<repo>`.
