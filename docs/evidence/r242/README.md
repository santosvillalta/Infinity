# R-242 e complementos da compra — evidência (30/12/2026)

Dados inventados, ambiente local com provedores de teste. Plano: [`R-242_COMPLEMENTOS_DA_COMPRA.md`](../../03-funcionalidades/R-242_COMPLEMENTOS_DA_COMPRA.md).

## Antes e depois (computador 1280×900 e celular 390×844)

| Par | O que mostra |
|---|---|
| `*-1-resumo-da-compra-*` | com 1 pacote, o total não repete o rótulo; com 2, continua aparecendo |
| `*-2-lista-de-carrinhos-*` | aviso no cartão do link que tem produto indisponível (texto novo, espera o "sim") |
| `*-3-recusa-do-kit-*` | peças do kit apagadas com o cliente no checkout: a recusa continua, agora com o texto aprovado |
| `*-4-painel-atencao-*` | "Outros pontos de atenção" diz qual kit está sem as peças (texto novo, espera o "sim") |

## Testes que falhavam antes

| Cenário | Antes | Depois |
|---|---|---|
| Compra sem conta ao mesmo tempo da exclusão de uma conta com o mesmo e-mail (4 vezes) | 4 de 4 desfeitas pelo banco | 0 |
| Kit sem as peças: texto da recusa e linha do painel | 4 falhavam | 5 passam |
| Marca escrita no código do carrinho por link | 8 lugares | nenhum |
| Aviso de produto indisponível no cartão | não existia | passa |

A proteção da compra com conta feita ao mesmo tempo foi conferida ao contrário: com a trava mais forte no lugar da leve, o teste dela falha.
Os dois testes novos da comparação do envio repetido falham quando a comparação correspondente é retirada.

A imagem do carrinho por link saiu com a mesma impressão digital antes e depois da mudança de configuração (quatro versões).
