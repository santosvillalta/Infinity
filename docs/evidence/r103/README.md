# Evidência — R-103 (desistir pelo site com o pedido a caminho)

Documento da mudança: [`docs/03-funcionalidades/R-103_DESISTENCIA_A_CAMINHO.md`](../../03-funcionalidades/R-103_DESISTENCIA_A_CAMINHO.md).
Tudo rodou localmente em 11/10/2026, num banco de teste descartável (Postgres 16). O CI do PR continua sendo a prova oficial.

| Arquivo | O que mostra |
|---|---|
| `before.log` | Testes escritos ANTES da implementação, rodados no código antigo. No modelo, 2 falharam e 6 passaram. No banco do R-103, 3 falharam e 1 passou ("permissão de outro pedido não serve", que já valia antes). |
| `before-motivos.log` | O teste de motivo restrito, acrescentado ao revisar as capturas, rodado antes da correção. Falhou: o servidor aceitava "danificado" com o pedido a caminho. |
| `after.log` | Depois da implementação, as suítes afetadas, uma por vez: modelo 8/8, R-103 5/5, R-87 19/19, pós-venda 10/10, conta 17/17, devoluções 20/20, endurecimento 11/11, delta do R-87 4/4. |
| `e2e.log` | `pos-compra` + `conta` no build de produção local (porta 3241), 16/16. |

Capturas (computador e celular) ficam com a coordenação, para a aprovação do dono:
1. topo do pedido enviado;
2. botão "Desistir da compra";
3. formulário com os 3 motivos;
4. confirmação com o texto definido;
5. lista do painel com o selo "Pedida antes da entrega";
6. detalhe com a nota da equipe.
