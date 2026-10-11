# R-104 — evidências

- `before.log`: `tests/db/r104-account-guest-data.test.ts`, escrito ANTES, sobre o código do PR #38 (`397fd90`) → **5 de 6
  falham** pelos motivos certos: a conta herdava nome, telefone e CPF de quem comprou sem conta; a redefinição de senha
  mantinha telefone e CPF; o cadastro não confirmado de outra pessoa deixava o nome dela; o cookie não levava o nome. O 6º
  (cadastro novo, sem linha anterior) já passava — é o comportamento que não muda.
- `after.log`: R-104 **6/6**; conta 17/17; R-87 19/19 e 4/4; `hardening` 11/11; SEC-01 30/30; login 5/5 e 12/12; E2E da conta
  **11/11** (cadastro e confirmação de verdade, com o cookie novo). `typecheck` e `lint` sem erros; `build` compila (só o
  `EPERM` de link simbólico do Windows na etapa `standalone`).

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.

## Revisão independente do PR #46 (B-1 a B-6)
- `review-before.log`: os testes novos no `964ea9a` → o do B-4 falha (nome com caractere de controle aceito no cadastro e no
  cookie); os do B-3 (cobertura: redefinição em conta confirmada, código errado, clique duplo) já passavam.
- `review-after.log`: R-104 **9/9**, conta 17/17, R-87 19/19, login 5/5 (uma suíte por vez).
