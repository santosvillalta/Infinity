# Evidência — Financeiro e Custos no visual do painel

> [Índice da documentação](../../README.md) · Doc: [`UIUX_FINANCEIRO_CUSTOS.md`](../../03-funcionalidades/UIUX_FINANCEIRO_CUSTOS.md)

Ordem do rito: doc (o que muda, falhas, rollback) e testes novos → **antes** (falham) → serviços e telas → **depois**. Banco
`_test` local e banco fictício de capturas; nada de produção; e-mails só `@exemplo.com`. Nenhuma regra de dinheiro nova: a
única leitura nova é uma soma (`getSiteShippingCharged`).

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `def5eab` com os testes novos e sem o código: a suíte de unidade e a de banco **não carregam** (os módulos não existem), e as 7 verificações de tela falham todas nas telas antigas (Custos lia o banco direto; o Financeiro não tinha comparação, frete cobrado, gráfico do painel nem "desconhecido"). |
| [`after.log`](after.log) | Com o código: unidade 12/12 (contas de tela) e 8/8 (telas) e 3/3 (atalhos do #56); banco 7/7 (soma do frete sobre os mesmos pedidos do Financeiro, visão dos custos com a margem de `estimateMargin`, permissões); regressão do Financeiro 10/10 e de Preços 12/12; E2E de fluxos críticos e stage26a, 34/34. Typecheck, lint e build ok. |
| [`merge-main.log`](merge-main.log) | Depois de o #59 entrar na `main` (`2f7b49b`): a incorporação da `main` (merge `be3e6c4`) teve **um** conflito, em `custos/page.tsx` (o #59 pôs o painel de impacto de `cost.set` na tela antiga; esta branch reescreveu a tela). Resolvido mantendo a tela nova e o painel, acima da lista e só com `costs.write`; um teste novo fixa isso. Resultados (c3624e1): unidade `finance-pages` 9/9 e registro do #59 (`admin-action-impact`) 36/36, mais as outras seis suítes afetadas; banco `finance-ui-reads` 7, `finance` 10, `pricing` 12 e `r117-refund-emails` 4; typecheck, lint (0 erros) e build; E2E `fluxos-criticos` + `stage26a` **34/34**. |
| [`revisao-antes.log`](revisao-antes.log) | Rodada de correção da revisão independente de `308ae18` (M-1, M-2, P-1, P-2, B-1, B-2, B-5, B-6). **Antes:** o doc (impacto, falhas, rollback) e os testes novos, no commit `f466d48`, sem o código: unidade 21 de 22 falham em `finance-review` (as funções não existem ou devolvem o resultado antigo) e 7 de 15 em `finance-pages`; banco `finance-ui-reads` 8 de 15 falham (a contagem de pedidos sem custo de frete e o período não existem). Saída bruta do runner, filtrada só para as linhas de resultado. |
| [`revisao-depois.log`](revisao-depois.log) | **Depois** (código em `1287a2f`, sobre os mesmos testes; `finance-model.test.ts` trocou 3 `toEqual` do saldo por `toMatchObject`, por causa dos campos novos `shownCents` e `sentence`, sem remover nenhuma asserção, `skip` ou `only`): unidade `finance-review` 22, `finance-pages` 15, `finance-model` 12, atalhos 3 + 5 + 9 e registro do #59 36; banco `finance-ui-reads` 15, `finance` 10, `pricing` 12, `r117-refund-emails` 4; typecheck, lint (0 erros) e build. **Não rodado aqui:** E2E (o CI roda; a fila local estava carregada). |
| [`revisao2-antes.log`](revisao2-antes.log) | **2ª rodada** (conferência do delta, head `0b8aa51`: N-1, N-2 com P-4(b), N-4, N-6, N-9 e o registro dos riscos). **Antes:** doc, `RISK_REGISTER` (R-129 ampliado, R-130 a R-133) e testes novos no commit `79f1555`, sem o código: `finance-review` 6 de 29 falham e `finance-pages` 4 de 18; `finance-model` 12/12. |
| [`revisao2-depois.log`](revisao2-depois.log) | **Depois** (código em `ba190d7`): unidade `finance-review` 29, `finance-pages` 18, `finance-model` 12, atalhos 3 + 5 + 9 e registro do #59 36; banco `finance-ui-reads` 15 e `finance` 10. |
| [`revisao2-checks.log`](revisao2-checks.log) | typecheck e lint, **saída bruta** (antes só havia a frase-resumo). Build e E2E não rodados aqui; o CI roda. |

## O que os testes garantem daqui para frente
- **Custo ou lucro desconhecidos nunca viram zero:** a divisão do faturamento mostra "desconhecido" e a barra some.
- **A barra só aparece quando as partes somam o faturamento** (custo conhecido, sem prejuízo e sem parte negativa).
- **Dia sem venda é um dado:** a série é completada com zeros em dias de Brasília; a semana começa na segunda.
- **O frete cobrado usa os mesmos pedidos do Financeiro:** pedido aguardando pagamento não entra; com o filtro só do Mercado Livre, o resultado é "não se aplica".
- **A tela de Custos não lê o banco**, usa a mesma action e os mesmos campos de antes, e a margem é a de Preços.

## Capturas
Na pasta da coordenação `capturas/financeiro/`, fora do repositório: antes e depois, computador (1280 px) e celular (390 px),
com um `LEIA-ME.md`. Os dados são fictícios; o que foi acrescentado só para as situações aparecerem (custos de três produtos
e custo de frete nas expedições) está descrito no LEIA-ME.
