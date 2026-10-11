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

## Correções da revisão independente (PR #48, SHA `ecc11da`)
| Arquivo | O que mostra |
|---|---|
| `review-before.log` | Testes novos dos achados M-1, M-2 e B-1, rodados no código revisado. **4 falham**: M-1 (pedido estornado com envio postado ainda oferece desistência) e M-2 (devolução normal depois da entrega pelo rastreio recebe o e-mail de desistência), no modelo e no banco. No banco, o caso M-1 foi refeito simulando direto o estado "estornado": o estorno manual de teste fica retido sem prova, que é o comportamento do R-38. |
| `review-after.log` | Depois das correções, uma suíte por vez: modelo 9/9, R-103 7/7, R-87 19/19, delta do R-87 4/4, pós-venda 10/10, conta 17/17, devoluções 20/20, endurecimento 11/11. |
| `review-e2e.log` | `pos-compra` + `conta` no build de produção local, 16/16. |

Veto do M-3 pela coordenação (rodada 3): o painel voltou a "estornar logo", e a confirmação ao cliente ficou neutra ("a
equipe confirma o estorno por e-mail"). Logs: `m3-before.log` (o teste do texto falha antes) e `m3-after.log`.

As capturas da rodada 3 (formulário com "Fale com o atendimento"; confirmação neutra; painel com "estornar logo" e a nota nova) ficam com
a coordenação.

## Ajustes do dono (rodada 4: aprovação "com ajustes", 11/10)
Incorpora a `main` com o #38. Pop-up "Como fazer a devolução"; decisão F = opção 2 ("estornar quando o produto voltar" na
devolução; o cancelamento continua "estornar logo").

| Arquivo | O que mostra |
|---|---|
| `owner-before.log` | Testes novos rodados ANTES dos ajustes. **Falham:** selo, aviso, texto e passos (5/5, `config`); a janela (1/1, componente); e, no banco, 1 de 7 — o teste parou na primeira asserção (texto do e-mail); a parte do `beforeDelivery` na visão do cliente não chegou a rodar no código antigo (revisão do delta, B-2). |
| `owner-after.log` | Depois: unidade 17/17 (texto, janela, cartão público, modelo). Banco, um arquivo por vez, 95/95: R-103, pós-venda, conta, delta do R-87, R-87, devoluções, rastreio e concorrência. |
| `owner-checks.log` | typecheck limpo; lint sem erros. Os 5 avisos são de arquivos que esta rodada não mexe. |
| `owner-e2e.log` | `pos-compra` + `conta` no build de produção local (porta 3241), 16/16. |

Capturas (computador e celular) ficam com a coordenação, para a aprovação do dono:
1. formulário com o botão "Como fazer a devolução";
2. janela aberta com os 5 passos (Esc fecha e devolve o foco ao botão);
3. confirmação com o texto novo;
4. cartão da solicitação com o botão e a janela;
5. lista do painel;
6. detalhe com "Arrependimento (7 dias) — estornar quando o produto voltar" e o aviso novo.

## Revisão do delta dos ajustes do dono (SHA `713c53c`: PODE SEGUIR, só BAIXA)
Correções recomendadas antes do merge.

| Achado | O que foi feito |
|---|---|
| B-1 | A visão do cliente agora também é conferida no caso negativo: devolução comum sem a marca. |
| B-3 | O rótulo "Como fazer a devolução" tem de estar dentro do botão. |
| B-8 | Só o cancelamento diz "estornar logo". |
| B-2 e B-7 | Evidência e texto do processo corrigidos. |
| B-4 | O R-87 aponta para a atualização. |
| B-6 | Cenário "devolução perdida no caminho de volta" registrado no doc. |

- `delta-low-before.log`: o teste do B-8 falha com o `config/after-sales.ts` do `713c53c`. Os testes do B-1 e do B-3 são
  de cobertura e passam no código atual, como esperado.
- `delta-low-after.log`:
  - unidade 7/7;
  - banco 21/21 (R-103, pós-venda, delta do R-87);
  - typecheck sem erros; lint sem erros — log em `delta-low-lint.log` (revisão do delta, D-1).

B-5 (textos ao cliente) fica para o dono decidir; a coordenação foi avisada.
