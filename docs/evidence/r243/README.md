# R-243 — cliques no + do carrinho — evidência (30/12/2026)

Dados inventados, ambiente local com provedores de teste. Plano: [`R-243_CLIQUES_NO_CARRINHO.md`](../../03-funcionalidades/R-243_CLIQUES_NO_CARRINHO.md).

| Arquivo | O que mostra |
|---|---|
| `antes-*-depois-de-5-cliques.png` | cinco toques no + viraram 3 unidades |
| `depois-*-depois-de-5-cliques.png` | os mesmos cinco toques viram 6 unidades, com o total do servidor |
| `depois-*-atualizando-linha.png` e `-resumo.png` | o momento da espera: valores antigos e botão mostram "Atualizando…" sem a tela pular |
| `depois-*-relendo.png` | voltar e avançar com a gravação no caminho: a linha e o resumo mostram "Atualizando…" até o carrinho ser relido |

## Testes que falhavam antes

| Cenário | Antes | Depois |
|---|---|---|
| Navegador (computador e celular): 5 cliques, checkout em seguida, sem resposta, remover, duas linhas acima do estoque, recusa | 9 falhavam, 3 passavam | 12 passam |
| Ajuste ao estoque de uma vez (banco) | 3 falhavam | 3 passam |
| Regra da fila (unidade) | o módulo não existia | 7 passam |

## Acertos da revisão (30/12), também com teste que falhava antes

| Cenário | Antes do acerto | Depois |
|---|---|---|
| Fila (unidade): prazo por gravação, linha travada, teto, remover, o que falta gravar, fechamento da tela | 8 falhavam, 6 passavam | 14 passam |
| Navegador (computador e celular): voltar e avançar, tela guardada, economia do parceiro, resposta perdida, linha travada, remover sem resposta, busca do topo | 15 falhavam | passam (32 de 32 no arquivo, computador e celular) |
| Kit com cliques seguidos (só cobertura: não havia defeito) | passava | passa |

A loja não tem brinde no carrinho, então não há o que testar com brinde.

## Falhas de rede (depois da r296)

| Cenário (computador e celular) | Antes | Depois |
|---|---|---|
| Gravação feita ao sair se perde: a linha avisa | falhava | passa |
| Avançar sem internet: o carrinho fica na tela e se acerta quando a rede volta | falhava (página de erro) | passa |
| Resposta perdida com o servidor lento: o número antigo não fica descoberto | falhava | passa |
| Gravação que vale com a resposta perdida: sem aviso falso (guarda) | passava | passa |
| Código de barras de produto ativo, na criação e na edição, inclusive dois ao mesmo tempo (banco) | erro cru do banco | diz de quem é |
