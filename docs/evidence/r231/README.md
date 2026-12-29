# R-231 — provas

Banco de teste descartável, só com dados inventados.

| Arquivo | O que mostra |
|---|---|
| `before.log` | `tests/db/r231-pedido-repetido.test.ts` no código anterior (só com o campo do cupom aceito no esquema): falha |
| `after.log` | o mesmo arquivo com a correção: passa |
| `resgate.log` | numa falha que não é recusa da loja, o pedido não é procurado |
| `b1-kit.log` | kit com peça excluída: virava pedido; agora é recusado |
| `b2-quantidade.log` | os três testes da quantidade falham sem a condição "não excluído" na gravação |
| `volta.log` | a migration desfeita e reaplicada |

## Peça por peça
Cada parte da correção foi retirada uma vez (trava do carrinho, trava do cadastro, dono, tela e entrega, serviço de frete, cupom, reserva
vencida, prazo, cancelado, resgate do reenvio): em todos os casos pelo menos um teste falhou.

## Suíte completa (`7a8c4a24`)
490 arquivos, em lotes. Falhas que sobram, fora deste PR: 2 testes de `tests/db/ops.test.ts`, que falham só em Windows, e 1 caso
intermitente de `tests/db/emergency-review3.test.ts`, de causa ainda sem prova (passou nas 2 repetições). Os testes de
`tests/db/r230b-espera-conexao.test.ts` precisam dos limites de tempo da CI (`--testTimeout=30000`).

## Não testado
- Navegador de verdade com duas abas (a corrida é provada pelo serviço, contra o banco).
- Servidor e provedores reais (frete, Mercado Pago, e-mail).
