# Evidência — B-10 (aviso de "orçamento pronto/atualizado")

Documento da mudança: [`docs/03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md`](../../03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md).
Rodado localmente em 11/10/2026, com bancos de teste descartáveis (Postgres 16). O CI do PR é a prova oficial. Branch
empilhada no PR #43 (R-102).

| Arquivo | O que mostra |
|---|---|
| `before.log` | Testes escritos ANTES, no código do `e18fd7e`. Todos falham:<br>- puro: não existe o módulo `quote-notice`;<br>- estático (3/3): não há botão do WhatsApp, situação do aviso nem rótulos;<br>- banco (6/6): nenhum e-mail sai no envio. |
| `after.log` | Depois, numa só rodada:<br>- typecheck e lint sem erros; unidade e estático 31/31;<br>- banco, um arquivo por vez: o B-10 e todas as suítes de orçamento, R-87, SEC-01/SEC-01B, R-88 e checkout. |
| `e2e.log` | E2E de orçamento (acesso, painel, solicitar) no build de produção local, nesta ordem:<br>- 6/7 na primeira passada; o `orcamento-acesso` estourou 60 s com o executor de CI local a 100% de CPU;<br>- sozinho, o `orcamento-acesso` passou;<br>- no build final: **7/7**. |

Os ajustes nos testes antigos foram intencionais. `quote-admin-flow`, `quote-email-lookup`, `sec01-quote-access` e
`sec01-review` contavam **todos** os e-mails e supunham que o envio do orçamento não mandava nenhum. Agora manda o aviso, de
propósito. Esses testes passaram a olhar só os e-mails de código, e as asserções sobre os códigos continuam iguais.

Na primeira passada do `after.log`, dois arquivos falharam por esse motivo e um teste do B-10 usou uma transição que não
existe (de enviado direto para em análise). As duas coisas foram corrigidas, e a reexecução está no fim do log.

Capturas (computador e celular) ficam com a coordenação, para o "sim" do dono:
1. painel com o aviso enviado e o botão "Avisar pelo WhatsApp";
2. reenvio, com a mensagem "foi atualizado";
3. aviso que falhou, simulado pelo script de captura: a auditoria registra a falha;
4. telefone de outro país, sem botão e com o aviso;
5. e-mail "pronto";
6. e-mail "atualizado".

Os dois e-mails são o HTML real da caixa de saída local.
