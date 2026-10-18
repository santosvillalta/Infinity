# LGPD parte 1 (PR-L0) — evidência

Mudança: a política de privacidade escrita (texto pronto para o dono publicar), o canal "Privacidade", o aviso discreto de estatística com
"Recusar estatística" e a trava que impede publicar política com campo `[PREENCHER…]` sem preencher.
Desenho, decisões do dono e rollback: [`R-08_LGPD_DIREITOS_DO_TITULAR.md`](../../05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md) §8 e §12.
Texto e passo a passo: [`PRIVACIDADE_TEXTO_PARA_PUBLICAR.md`](../../07-lancamento/PRIVACIDADE_TEXTO_PARA_PUBLICAR.md).

| Arquivo | O que prova |
|---|---|
| [`before.log`](before.log) | Gravado ANTES do código: os 3 arquivos de teste novos falham pelo motivo certo (os módulos `stats-choice`, `stats-notice` e a ação `estatistica/actions` ainda não existem). |
| [`after.log`](after.log) | Com a mudança: unitários 32 arquivos / 320 testes, banco `lgpd-parte1` 11/11 (12/12 depois das correções da revisão), `analytics` 20/20, `search-insights` 16/16, `owner-sale-notice` 14/14, E2E `lgpd-estatistica` 5/5, `eslint` e `tsc` limpos. |

Depois da revisão independente do #93 (head `9ee52b5c`): a seção 7 da política só promete analisar e responder em até 15 dias (apagar/anonimizar e mandar cópia foram para "Para acrescentar depois"), a trava `preencher:` só vale no começo de linha, entraram os 4 últimos dígitos do cartão e o WhatsApp, a data das decisões é 19/10 e a data-limite do PR-L2/PR-L4 (publicação + 5 meses) está no `NEXT_STEPS.md`. O `before.log` e o `after.log` ganharam uma seção cada, com esse antes (2 vermelhos) e depois (verde).

Capturas antes/depois (computador e celular, claro e escuro), com dados fictícios só num banco de teste isolado, ficam na pasta da
coordenação `capturas/lgpd-parte1/`, fora do repositório.

O que NÃO está provado aqui: a suíte E2E completa (roda no CI); a leitura de advogado/contador do texto (recomendada antes de publicar);
os prazos de apagamento (PR-L1, PR-L2, PR-L4 — ver R-08 §12.3).
