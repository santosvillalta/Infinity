# Alerta "atenção no dinheiro": diz QUAL pedido e leva ao pedido (M-2 da revisão do #86)

Desenho, impacto, falhas e rollback: [`ALERTA_DINHEIRO_QUAL_PEDIDO.md`](../../05-seguranca/ALERTA_DINHEIRO_QUAL_PEDIDO.md). Só o e-mail do alerta `payment_anomaly` muda
(linhas por pedido e botão "Abrir o pedido #N"); regras de quando avisar, janelas, destino e envio não foram tocados.

| Arquivo | O que prova |
|---|---|
| [`before.log`](before.log) | Gravado ANTES do código (`main` `d770544b` + testes novos): 10 vermelhos nos unitários (e-mail sem número, botão no Centro de atenção, `orderRefOf` inexistente) e 4 no banco (a resolução do pedido ainda era um esboço que não acha nada). |
| [`after.log`](after.log) | Com a mudança: `security-alerts` (e-mail e regras) 54/54; banco `security-alerts-order` (novo) 4/4 e `security-alerts` 27/27; `tsc` e `eslint` limpos. Depois da revisão do #97 (M-1, M-2 e baixas): unitários 72/72 (inclui o contrato com os gravadores da auditoria), banco 4/4 e 27/27. |

O `before.log` tem duas rodadas: a primeira (antes do código) e a da revisão do #97 (11 vermelhos nos unitários e 2 no banco contra o head `76756350`).

Capturas antes/depois (computador e celular, claro e escuro) ficam na pasta da coordenação `capturas/dinheiro-em-duvida/`, fora do repositório.
