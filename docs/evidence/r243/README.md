# R-243 — cliques no + do carrinho — evidência (30/12/2026)

Dados inventados, ambiente local com provedores de teste. Plano: [`R-243_CLIQUES_NO_CARRINHO.md`](../../03-funcionalidades/R-243_CLIQUES_NO_CARRINHO.md).

| Arquivo | O que mostra |
|---|---|
| `antes-*-depois-de-5-cliques.png` | cinco toques no + viraram 3 unidades |
| `depois-*-depois-de-5-cliques.png` | os mesmos cinco toques viram 6 unidades, com o total do servidor |
| `depois-*-atualizando-linha.png` e `-resumo.png` | o momento da espera: valores antigos e botão mostram "Atualizando…" sem a tela pular |

## Testes que falhavam antes

| Cenário | Antes | Depois |
|---|---|---|
| Navegador (computador e celular): 5 cliques, checkout em seguida, sem resposta, remover, duas linhas acima do estoque, recusa | 9 falhavam, 3 passavam | 12 passam |
| Ajuste ao estoque de uma vez (banco) | 3 falhavam | 3 passam |
| Regra da fila (unidade) | o módulo não existia | 7 passam |
