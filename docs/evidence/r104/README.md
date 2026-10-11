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

## Incorporação da `main` com o #38 e o R-99 (11/10)
Conflito em `customer-auth.service.ts`: a confirmação e a redefinição de senha ficam com as duas regras.
- **R-104:** nome digitado no cadastro; a linha de visitante perde telefone e documento.
- **R-99:** a marca de cadastro pendente (`pendingSignupHash`/`pendingSignupUntil`) é apagada.

No registro de riscos, a contagem parte da `main`:
- MEDIUM 30: sai o R-104, implementado;
- LOW 38: entra o R-106;
- o R-104 vai para a nota "Não entram".

`merge-main-after.log`:
- typecheck sem erros;
- banco, um arquivo por vez, **108/108**: R-104, R-99, login, login 26A, conta, R-88 e R-87;
- unidade 72/72.

## Revisão do merge (SHA `3ef66df`): M-1, o login antes do código perdia o nome
- `merge-m1-before.log`: o teste novo do mesmo navegador falha no `3ef66df`, porque o comprovante do login vinha sem nome.
  Os outros dois testes novos passam, como esperado:
  - o nome inválido já era descartado;
  - o caso de outro navegador documenta o resíduo R-106 (d).
- `merge-m1-after.log`:
  - typecheck sem erros; lint sem erros (1 aviso antigo em `src/lib`);
  - banco, um arquivo por vez, **111/111**: R-104 12/12, R-99, login, login 26A, conta, R-88 e R-87;
  - unidade 72/72.
