# Evidências — NF à mão endurecida (PR #88; `docs/07-lancamento/NF_EMITIDA_A_MAO.md` §7 e §8)

| Arquivo | O que prova |
|---|---|
| `before.log` | 1ª rodada (resíduos do #67): os testes novos **falhando** na main `afc7fb1`, antes do código (commit de desenho `f426549`). |
| `after.log` | 1ª rodada: os mesmos testes passando, as suítes que usam a prontidão, a autorrevisão (aspas/`$` no nome) e a junção com a main `99d3736`. |
| `before-r2.log` | 2ª rodada (revisão do #88, S-1 a S-11): os testes novos **falhando** em `8239df0`, antes do código (commit de desenho `77e28e0`). |
| `after-r2.log` | 2ª rodada: os mesmos testes passando, mais as suítes afetadas, typecheck e lint. |
| `comandos.log` | **Ensaio à mão** do comando num banco `_test` descartável, **sem terminal** (não é teste automático). Mostra que, sem terminal, nada libera a trava: opção errada e responsável sem sentido são recusados, produção é recusada, "SIM" não confirma, e o registro de ensaio não vale na prontidão. O caminho com terminal e o atalho "`APP_ENV=test` com banco que não é `_test`" estão nos testes automáticos (`tests/db/fiscal-declaration.test.ts`). |

`tests/db/ops.test.ts` aparece com 15/17 no PC do dono: as 2 falhas são conhecidas e só do Windows (`zip` ausente no Git Bash e uma
regex num arquivo com CRLF); no CI (Linux) passam. Nenhum log tem caminho local, e-mail real nem segredo.
