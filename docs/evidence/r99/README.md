# R-99 — evidências

- `before.log`: `tests/db/r99-signup-login-enumeration.test.ts`, escrito ANTES, no código do PR #34 (`ffd2ce9`) → **4 de 4
  falham**: o teste diferencial mostra o oráculo (e-mail novo → `unverified`; quem comprou sem conta, cadastro não confirmado
  de outra pessoa e conta confirmada → `invalid`); as colunas novas não existem.
- `after.log`: R-99 **4/4**; R-88 26/26 (com a correção do ajudante `quoteSent`, ver abaixo); conta 17/17; login 5/5 e
  12/12; SEC-01 30/30; E2E da conta **11/11**.
- **Correção junto (teste do #34):** o merge da `main` no #34 trouxe o R-73(e) (frete antes de enviar). O ajudante
  `quoteSent` do teste do R-88 enviava orçamento sem frete — 7 testes quebravam no próprio #34. Este PR leva a mesma linha
  (`shippingCents: 0`); a coordenação foi avisada para corrigir no #34.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.
