# Evidência — B3: plano de emergência e comandos

Documento: [`docs/07-lancamento/PLANO_DE_EMERGENCIA.md`](../../07-lancamento/PLANO_DE_EMERGENCIA.md). Rodado localmente com banco de
teste descartável (`_test`); nada real. O CI do PR é a prova oficial.

| Arquivo | O que mostra |
|---|---|
| `before.log` / `after.log` | Rodada original do B3 ("Encerrar todas as sessões" e o resumo da auditoria). Observação da revisão (M-7): o `before.log` falha por módulo inexistente e a seção de comandos do `after.log` ficou cortada — refeita em `comandos.log`. |

## Revisão completa do PR #72 (16/10; conteúdo `6969cfa`, head `b062d23`)

O #69 corrigido (`8baf75f`) foi incorporado primeiro (`f627d2d`). O risco "sem tela de auditoria" do B3 passou de R-126 para
**R-127**, porque o R-126 ficou com o resíduo do 1º cadastro do 2FA do #69. Depois vieram o plano reescrito (`3c56a71`), os testes
**antes** (`6030b61`) e a correção.

| Arquivo | O que mostra |
|---|---|
| `revisao-before.log` | `tests/db/emergency-review.test.ts`: 9 de 11 falham pelo motivo certo. M-4: o desafio aberto ainda conclui o login e o navegador conhecido não volta como novo. Também falham M-1 (campo da Empresa), M-2 (preço), M-3 (por grupo), B-1 (controle e sentinela), B-8 (quem fez) e B-7 (datas). Os 2 de M-7 (sessão de quem clicou e concorrência) já passavam: faltavam e agora cobrem o comportamento. |
| `revisao-after.log` | Depois: os 11 passam, o `emergency-commands` ajustado (grupo novo e limite por grupo) passa, e as suítes de sessão, 2FA, troca de senha e operações não regridem. |
| `comandos.log` | Os comandos de servidor rodados de verdade: as mensagens de uso e de erro inteiras (data inexistente, fim antes do início, opções que se anulam, limite), o resumo vazio, o "Encerrar todas" pelo servidor e o resumo mostrando "sistema (por: …)". |

As receitas do plano (A-1 a A-3, M-5, M-6) são documentação e estão no §8 do plano. As revisões técnicas delas dependem do #69
corrigido: o break-glass que troca a senha e a ativação presa à sessão.
