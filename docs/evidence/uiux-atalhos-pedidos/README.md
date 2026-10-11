# Evidência — atalhos de período na lista de pedidos do painel (item 2 da prévia de UI/UX)

> [Índice da documentação](../../README.md) · Doc: [`UIUX_ATALHOS_DATA_PEDIDOS.md`](../../03-funcionalidades/UIUX_ATALHOS_DATA_PEDIDOS.md)

Ordem: doc (impacto, falhas, rollback) → testes novos → **antes** (falham) → código → **depois** (passam) → banco, E2E e
capturas. Banco `_test` local e banco fictício de capturas; nada de produção.

| Arquivo | O que mostra |
|---|---|
| [`before.log`](before.log) | `main` `e7e4698` + testes novos: `date-shortcuts.test.ts` 5 falhas (`periodHref` não existe; os testes antigos e o do "hoje" pelo dia da loja passam); `date-shortcut-nav.test.ts` 5 pulados (componente não existe); `orders-list-period.test.ts` 3 falhas (lista sem atalhos, paginação sem período, Financeiro com marcação própria). |
| [`after.log`](after.log) | os mesmos testes: 9 + 5 + 3 passam; `tests/db/orders.test.ts` 12/12 (filtro de datas pelo serviço, sem mudança); typecheck e lint; E2E `fluxos-criticos` + `stage26c3` 33/33; o que o navegador mostrou (atalho marcado, De/Até preenchidos, link da página 2 com o período); Financeiro idêntico antes/depois. |

Capturas antes/depois (computador 1280 px e celular 390 px, só a área visível) com a coordenação: lista de pedidos
(padrão e "Este mês") e Financeiro.
