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

## Correções da revisão independente (PR #47, SHA `e947721`)
- `fix-before.log`: os testes novos (sequências no mesmo navegador e sem cookie, reenvio, teto de envio cheio, clique duplo,
  limite de login por IP+e-mail, limpeza diária e o comprovante da conta confirmada) rodados no código revisado, já com o
  rebase em `59c3dfa`. **7 falham**. A falha da ALTA-1 mostra o oráculo: a conta confirmada dá `[novo, novo, novo, limited]`
  e os outros três casos dão `[mesmo, mesmo, mesmo, mesmo]`.
- `fix-after.log`, com a correção (regra única `awaitingConfirmation`; limite de login zerado só com a sessão; limpeza
  diária):
  - R-99 **13/13**;
  - R-88 26/26 (duas expectativas mudaram de propósito, ver o documento do R-99);
  - conta 17/17;
  - login 5/5 e 12/12;
  - SEC-01 30/30;
  - unitários 342/342;
  - typecheck e lint limpos.
- `fix-e2e.log`: E2E da conta **11/11** no build de produção local (porta 3241).
- `rollback-rehearsal.sh` e `rollback.log`: ensaio num banco descartável.
  - O rollback é atômico e apaga só as duas colunas e o registro da migration; a conta e a senha dela ficam.
  - É idempotente: rodar de novo não falha.
  - Reaplicar devolve as colunas vazias.

## Conferência do delta (SHA `48c1f6e`): ALTA-A e a opção (Y), aprovada pela coordenação
- `y-before.log`: os testes novos rodados contra o **serviço do `48c1f6e`**. Todos levam o comprovante real de cada cadastro:
  - "cadastro com P1, cadastro com P2, login com P1" e "login depois de 60 min", nos quatro casos;
  - controle com e-mail inexistente;
  - "confirmar aplica a senha do último cadastro";
  - limite de login zerado pelo login que abre sessão.
  - **A ALTA-A falha**: o e-mail novo responde "Falta confirmar" (`mesmo`) e os outros três, `invalid`. Também falha a
    expectativa nova da conta (a conta nova nasce sem senha utilizável).
- `y-after.log`, com a correção:
  - R-99 **18/18**;
  - R-88 26/26;
  - conta 17/17;
  - login 5/5 e 12/12;
  - SEC-01 30/30;
  - unitários 342/342;
  - typecheck limpo.
- `y-e2e.log`: E2E da conta **11/11** no build de produção local com a (Y): criar conta, confirmar, entrar, esquecer e
  redefinir.
- **Sem migration de dados**, e nenhuma conta existente perde a senha. O ensaio de rollback (`rollback.log`) continua válido:
  a migration não mudou, e o `.down.sql` só ganhou um comentário (app **e worker** na versão anterior antes do `DROP`).

## 2ª conferência do delta (SHA `a7696a0`: PODE SEGUIR) — BAIXAs G, H e I
- `ghi-after.log`:
  - R-99 **20/20**. O caso `legado` (conta não confirmada antiga, com senha) entrou nas comparações de sequência e, na parte 2a dos baixos, no teste de custo (o teste da MÉDIA-3 compara só e-mail novo × conta). Entraram também o
    teste completo da dona antiga e a corrida de dois cadastros simultâneos do e-mail novo.
  - conta 17/17;
  - R-88 26/26;
  - typecheck limpo.
- O código só mudou num comentário do serviço, então o E2E da conta (`y-e2e.log`, 11/11) continua valendo.
