# Evidência — B-10 (aviso de "orçamento pronto/atualizado")

Documento da mudança: [`docs/03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md`](../../03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md).
Rodado localmente em 11/10/2026, com bancos de teste descartáveis (Postgres 16). O CI do PR é a prova oficial. A branch
nasceu empilhada no PR #43 (R-102); com o #43 na `main`, a base passou a ser a `main`.

| Arquivo | O que mostra |
|---|---|
| `before.log` | Testes escritos ANTES, no código do `e18fd7e`. Todos falham:<br>- puro: não existe o módulo `quote-notice`;<br>- estático (3/3): não há botão do WhatsApp, situação do aviso nem rótulos;<br>- banco (6/6): nenhum e-mail sai no envio. A seção do banco foi **refeita** (BAIXA-3 da revisão): o teste do reenvio já corrigido (enviado → expirado → em análise → enviado) falha porque nenhum e-mail sai, e não por transição inválida. |
| `after.log` | Depois, numa só rodada:<br>- typecheck e lint sem erros; unidade e estático 31/31;<br>- banco, um arquivo por vez: o B-10 e todas as suítes de orçamento, R-87, SEC-01/SEC-01B, R-88 e checkout. |
| `e2e.log` | E2E de orçamento (acesso, painel, solicitar) no build de produção local, nesta ordem:<br>- 6/7 na primeira passada; o `orcamento-acesso` estourou 60 s com o executor de CI local a 100% de CPU;<br>- sozinho, o `orcamento-acesso` passou;<br>- no build final: **7/7**. |

Os ajustes nos testes antigos foram intencionais. `quote-admin-flow`, `quote-email-lookup`, `sec01-quote-access` e
`sec01-review` contavam **todos** os e-mails e supunham que o envio do orçamento não mandava nenhum. Agora manda o aviso, de
propósito. Esses testes passaram a olhar só os e-mails de código, e as asserções sobre os códigos continuam iguais.

Na primeira passada do `after.log`, dois arquivos falharam por esse motivo. Isso foi corrigido, e a reexecução está no fim do
log. (O texto anterior dizia que um teste do B-10 usou uma transição inexistente no `after.log`; isso aconteceu no
`before.log`, que foi refeito — BAIXA-3.)

Capturas (computador e celular) ficam com a coordenação, para o "sim" do dono:
1. painel com o aviso enviado e o botão "Avisar pelo WhatsApp";
2. reenvio, com a mensagem "foi atualizado";
3. aviso que falhou, simulado pelo script de captura: a auditoria registra a falha;
4. telefone de outro país, sem botão e com o aviso;
5. e-mail "pronto";
6. e-mail "atualizado".

Os dois e-mails são o HTML real da caixa de saída local.

## Revisão independente (SHA `cd698b6`): correções, depois da `main` `e7e4698`
A base passou para a `main` (`6803eb1`, sem conflito). Plano e testes vieram antes do código (`ad4e486`).

| Arquivo | O que mostra |
|---|---|
| `review-before.log` | Testes das correções no código de `6803eb1`, sem as correções. Falham pelo motivo certo: MÉDIA-1 (a situação do aviso não diz se é reenvio), BAIXA-1 (e-mail aceito e auditoria falhando viram "falhou"), BAIXA-2 (com a consulta fechada, o e-mail sai), o texto "pode pedir" (puro) e o painel (estático: contava no histórico da tela; sem o estado "não enviado"). Os 2 testes de cobertura da BAIXA-4 ("envio substituído" e "o envio não emite código") já passam, como esperado. |
| `review-after.log` | typecheck e lint sem erros. Unidade e estático 17/17. Banco, um arquivo por vez, **143/143**: o B-10 (11) e todas as suítes de orçamento, R-102, SEC-01 e SEC-01B (com o interruptor fechado). |

Capturas novas (computador e celular) com a coordenação, em `coordenacao/capturas/55/` (índice no `LEIA-ME.md` da pasta):
painel enviado, reenvio "atualizado", aviso que falhou, telefone de outro país, os dois e-mails (texto novo "pode pedir") e,
novas, a consulta fechada depois e antes do envio. Faltam as telas da ALTA-1 (R-111) e da MÉDIA-2, que dependem do dono.

## Decisão do dono (C1, R-111) e textos da loja (MÉDIA-2), depois da `main` `ad53ffd` (#48)
A `main` com o #48 foi incorporada antes (`dd6a2d5`; conflito só nas contagens do registro). Plano e testes vieram antes do
código (`cdfb3eb`).

| Arquivo | O que mostra |
|---|---|
| `c1-before.log` | Testes no código de `dd6a2d5`, sem a mitigação: falham a máscara do e-mail e a mensagem do WhatsApp (puro), o destino do aviso no painel e os textos da loja (estático). |
| `c1-after.log` | typecheck e lint sem erros. Unidade e estático 22/22. Banco, um arquivo por vez, **143/143** (B-10, orçamentos, R-102, SEC-01 e SEC-01B). |

Capturas refeitas, com as novas (destino do aviso, mensagem do WhatsApp com o e-mail mascarado e os textos da loja), em
`coordenacao/capturas/55/` (índice no `LEIA-ME.md`). E2E não rodado localmente: os seletores dos E2E de orçamento não usam os
textos trocados; o CI prova.

## Incorporação da `main` `f3364a5` (#52 B7, #45, #53), em 11/10
- **Código:** o `getQuote` mesclou sozinho e ficou com as duas mudanças: só lê, com a conta única `computeQuoteTotals` (B7 do
  #52), e devolve a situação do aviso (`quoteNoticeState`, B-10).
- **Registro:** MEDIUM 29 (os 28 da `main` mais o R-111); LOW 41 (o da `main`); a nota "Não entram" é a da `main`; seções do R-110
  (#53) e do R-111 (este PR) mantidas.
- `merge-main-f3364a5-after.log`: typecheck e lint sem erros; unidade e estático 22/22; banco, um arquivo por vez, **144/144** (B-10,
  orçamentos com o B7, R-102, SEC-01 e SEC-01B).
