# R-38 — evidências da 5ª e 6ª revisões do PR #8

Logs **sanitizados** (sem caminhos locais, credenciais ou códigos de cor). Gerados localmente com gateway SIMULADO e bancos
descartáveis `*_test`; nenhuma operação financeira real.

## Como foi reproduzido (`repro.sh`)

```bash
# <sha revisado> <tag> <shim.py> <origem dos testes> <arquivos de teste...>
docs/evidence/r38-review6/repro.sh 498880204c2b175d22db680f8ff7392e267215f5 rev5 rev5-4988802/shim.py WORKTREE \
  tests/db/r38-review5.test.ts tests/db/r38-review5-upgrade.test.ts tests/db/r38-review4.test.ts
docs/evidence/r38-review6/repro.sh 75e1dc1f6baf248190bcafbe394423681dfaa2b3 rev6 rev6-75e1dc1/shim.py WORKTREE \
  tests/db/r38-review6.test.ts
```

O script cria um worktree do SHA revisado, um banco `infinity_store_r38<tag>_test` próprio (`prisma migrate deploy` com as
migrations DAQUELE SHA), copia os testes atuais (versão sem shim, *staged*), aplica o shim e salva `shim.diff` = **diff
completo** de tudo que o shim alterou (worktree × index). Depois roda o Vitest, sanitiza o log e remove worktree e banco.

## 5ª revisão — SHA `4988802` (`rev5-4988802/`)

`shim.diff` (63 linhas): (a) o helper antigo ganha SÓ o ponto de pausa de teste, no mesmo lugar do novo (depois de ler a
obrigação); (b) leituras das colunas da 20261014 (versão/retenção), inexistentes nesse SHA, viram constantes `'0'`/`NULL`, e as
escritas nelas são retiradas. Nenhuma asserção removida. As asserções foram ordenadas para que o estado FINANCEIRO seja
conferido antes da forma do retorno e da versão.

**Resultado: 11 de 27 falham.** Classificação pela PRIMEIRA asserção que falha:

| Categoria | Teste | Primeira asserção que falha (no SHA revisado) |
|---|---|---|
| **Financeira** | review4 — correlação externa (escritor direto) | a solicitação NÃO é recusada: reserva criada e POST para o id novo (`r38-review4:160`) |
| **Financeira** | review4 — escritor direto SQL sem prova | pedido ESTORNADO sem prova (`expected status 'paid'`, `:282`) |
| **Financeira** | upgrade — backfill | H2 (pedido estornado com estoque pendente) sem obrigação reaberta (`due false`, `:127`) |
| **Financeira** | upgrade — job | H1 (sem prova) com pedido ESTORNADO (`expected 'paid'`, `:138`) |
| **Financeira** | review5 — refunded → chargeback com trabalhador antigo | a obrigação do chargeback foi APAGADA sem efeitos (`due` = false, `:87`) |
| **Financeira** | review5 — identidade ambígua | pendência DESCARTADA (obrigação encerrada) sem efeito (`due` = false, `:142`) |
| **Financeira** | review5 — quarentena em execução | cancelamento CONCLUÍDO sem prova (`completeApprovedCancellations` = 1, `:166`) |
| **Financeira** | review5 — observador (webhook/consulta) | lista ATRIBUÍDA ao pagamento com id externo trocado (1 observação, `:197`) |
| **Financeira** | review5 — conciliação | lista ATRIBUÍDA ao pagamento com id externo trocado (2 observações, `:212`) |
| Classificação/auditoria | review5 — reabertura durante o trabalho | só a forma do retorno (`outcome` inexistente); o SHA já protegia pelo instante |
| Classificação/auditoria | review5 — descarte da cobrança adicional | só a auditoria `payment.refund_effects_discarded` (inexistente); o SHA já encerrava a obrigação |
| Incompatibilidade de schema | — | **nenhuma** primeira falha depende de coluna ausente ou do shim |

Os 16 que passam no SHA revisado são as reproduções das rodadas anteriores (comportamento já correto nele) e controles.

## 6ª revisão — SHA `75e1dc1` (`rev6-75e1dc1/`)

`shim.diff` (13 linhas): a contagem de confirmações gravadas (tabela da 20261015, inexistente nesse SHA) vira a constante `0`.
Nenhum código de produção alterado; nenhuma asserção removida.

**Resultado: 6 de 7 falham.**

| Categoria | Teste | Primeira asserção que falha (no SHA revisado) |
|---|---|---|
| **Financeira** | 1 — histórico `refunded` sem prova + webhook (consulta real confirma o mesmo status) | pedido continua PAGO (`expected status 'refunded'`, `:86`): a confirmação não deixava rastro |
| **Financeira** | 2 — exceção aberta, lista aprovada suficiente (pagamento liquidante) | exceção NÃO resolvida (`resolved: false`, `:112`) |
| **Financeira** | 2 — cobrança adicional | exceção da cobrança adicional NÃO resolvida (`resolved: false`, `:134`) |
| **Financeira (evidência)** | 3 — consulta que falha + prova insuficiente | a lista parcial REAL era descartada (0 observações gravadas, `:178`) |
| **Financeira** | 4 — trabalhador antigo × confirmação real × chargeback | a confirmação real não converge a obrigação retida (`due true`, `:201`) |
| Classificação/API | 3 — resposta divergente | só o campo `confirmation` do retorno (inexistente); a quarentena já se mantinha |
| Incompatibilidade de schema | — | **nenhuma** primeira falha depende da tabela ausente (a contagem shimada só é lida depois do estado financeiro) |

O controle "status só local / origem nominal" passa no SHA revisado: lá a origem nominal com MUDANÇA de status já gerava
transação aceita como prova — o teste da 6ª revisão a aplica sobre pagamento já `refunded` (sem mudança), onde nada era gravado.

## #418 — erro de hidratação no atendimento do painel (`e2e-418/`)

- **Ocorrência única:** 1ª execução completa da 5ª revisão (`original-full-run.log`): `stage26a.spec.ts:100` ("ADMIN vê a conversa
  voltar para 'Precisa responder'"), `pageerror` "Minified React error #418 (HTML)" em `/admin/atendimento?status=waiting_staff`,
  logo após o login do admin. O `trace.zip` e o screenshot citados no log **não existem mais**: o `outputDir` do Playwright é
  limpo a cada execução e as execuções seguintes os sobrescreveram.
- **Tentativas de reprodução (todas sem a falha):** spec isolado (5/5, `repro-isolated-stage26a.log`), suíte completa seguinte
  (107 + 3 pulados, `full-run-after.log`) e 3 execuções na ordem em que ocorreu, `stage26` → `stage26a` no mesmo servidor
  (13/13 cada, `repro-<n>-stage26+26a.log`, artefatos em diretório próprio por execução).
- **Examinado:** a fila (`src/app/(admin)/admin/atendimento/page.tsx`) é server component (datas e "há X min" calculados no
  servidor, uma única renderização — não hidratam); badges/contagens do layout idem; componentes cliente da página — `AdminShell`
  (estado inicial fixo; `localStorage` só em efeito), `SuccessToast` (estado inicial fixo; URL só em efeito), `AutoRefresh`
  (render inicial vazio; `router.refresh()` só por intervalo/visibilidade) — sem divergência possível no 1º render; fixtures
  e ordem da suíte reproduzidas sem falha.
- **Conclusão: causa INDETERMINADA.** Não há evidência de relação com este PR, mas a independência também não está provada
  (nenhum arquivo do atendimento foi alterado; a página não lê pagamentos).
- **Coleta na próxima ocorrência:** rodar com `E2E_ARTIFACTS_DIR` exclusivo por execução (`E2E_ARTIFACTS_DIR=<dir>/run-$(date +%s)
  pnpm test:e2e`), copiar `results/<teste>/trace.zip` + screenshot + `report/` ANTES de qualquer nova execução, e abrir o trace
  (`pnpm exec playwright show-trace <trace.zip>`) para ver a navegação/requisições RSC no instante do erro. Nada foi suprimido,
  nenhum retry foi adicionado e nenhuma asserção foi alterada.
