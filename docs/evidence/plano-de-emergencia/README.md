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

## 2ª revisão do PR #72 (16/10; delta `b062d23..fbcf176`, comentário 6227009467)

O #69 com a 2ª revisão (`be75b7c`) foi incorporado primeiro (`38a8a4f`). Depois vieram o plano e o desenho (§9) **antes** do código
(`4e2e194`), os testes **antes** (`a9d702a`) e a correção. O que ficou para depois está no **R-128**, número reservado pela coordenação
para o B3. Enquanto o N-2 do #69 não estiver no main, o plano mantém o comando de servidor como saída principal.

| Arquivo | O que mostra |
|---|---|
| `revisao2-before.log` | `tests/db/emergency-review2.test.ts`: 9 de 10 falham pelo motivo certo. N-1: não há comando de servidor para desativar ou reativar uma conta. N-2: a senha antiga conferida antes da troca ainda vira desafio ou sessão válidos depois dela. N-3: os aparelhos são apagados e a auditoria não traz contagens. Também falham M-3, M-2, N-10 e N-4. O teste da server action (M-7) já passava: faltava o teste. |
| `revisao2-after.log` | Depois: os 10 passam. Passam também o `emergency-review` (11) e o `emergency-commands` (7, com os grupos novos). As suítes de sessão, 2FA (com as duas revisões do #69), troca de senha e operações não regridem. Typecheck, lint dos arquivos alterados e unidade sem erros. |
| `comandos.log` (seção nova no fim) | `ops:admin-deactivate` e `ops:admin-reactivate` rodados de verdade: o uso e o usuário inexistente. Também o resumo recusando `--limite 500` e a opção errada `--dese`. A desativação de verdade (sessões caindo, auditoria "sistema (por: …)", último administrador protegido) está nos testes de banco. |

## 3ª revisão do PR #72 (17/10; delta `fbcf176..d87e134`, comentário 6228434075)

O #69 com a 3ª revisão (`e5ea0c8`, recuperação por HMAC e `main` 7ba1b34) foi incorporado primeiro (`365832a`). Depois vieram o
desenho (§10 do plano) e os testes **antes** (`44f7623`) e a correção.

| Arquivo | O que mostra |
|---|---|
| `revisao3-before.log` | `tests/db/emergency-review3.test.ts`: 10 falham pelo motivo certo — não existe `ops:admin-restore-owner` (A-1: o dono desativado e rebaixado não volta sem SQL; a senha que o invasor viu continuaria valendo), o servidor não desativa o último administrador (a conta do invasor), não há lista de usuários nem conta-alvo no resumo (M-1), o resumo por grupo enterra "aparelho novo" e bloqueio e não há `--acao` (M-4), a sessão nascida na desativação revive (B-1), invisíveis da categoria Cf passam (B-5) e ações do #62 e de catálogo ficam fora (B-6). Os 3 do M-3 são cobertura das defesas do N-2 (passam antes e depois). |
| `revisao3-after.log` | Depois: os 13 passam; `emergency-review2` (o servidor agora desativa o último administrador, com aviso), `emergency-review`, `emergency-commands` (grupo novo), o `r82-ip-followup` que derrubou o CI de `d87e134` e as suítes de 2FA, sessão, troca de senha e operações não regridem. Unidade 691/691. |
| `comandos.log` (refeito) | Os comandos rodados de verdade num banco `_test` descartável, com o cenário do A-1 (invasor administrador, dono rebaixado e desativado): `ops:admin-list-users`, `ops:admin-restore-owner` (o invasor sai desativado, o dono volta administrador), `ops:admin-deactivate` no último administrador (desativa e avisa), o resumo com a conta-alvo e `--acao`, e as recusas de opção. A senha provisória foi omitida. |

## 4ª revisão do PR #72 (17/10; delta `d87e134..8baff52`, comentário 6229919442)

O #69 com a 4ª revisão (`b42ff46`: perdi o celular pelo painel, orçamento enviado com falha fechada) foi incorporado primeiro
(`e432cd2`). Depois vieram o desenho (§11 do plano) e os testes **antes** (`2882e1e`) e a correção.

| Arquivo | O que mostra |
|---|---|
| `revisao4-before.log` | `tests/db/emergency-review4.test.ts`: os 10 falham pelo motivo certo. M4-1 (corrida determinística: o `restore-owner` fica parado DENTRO da transação enquanto a requisição já autorizada começa): a senha provisória do invasor, a conta nova e a troca da própria senha gravam DEPOIS do commit do restore. M4-2: a conta financeiro e a de atendimento do invasor seguem ativas. M4-3: a conta desativada pelo servidor volta pela tela sem senha nem 2FA novos. B4-4/B4-9/B4-5/B4-2: lista sem os campos novos, sem prévia da conta-alvo, e-mail cortado no resumo, comando sem confirmação. O intruso com `revokedAt` (B4-1) e a regra do r82 (B4-3) já passavam (cobertura). |
| `revisao4-after.log` | Depois: os 10 passam; as suítes de emergência, 2FA (com a 4ª revisão do #69), sessão, troca de senha, operações e o r82 não regridem; unidade, typecheck e lint limpos. |
| `comandos.log` (refeito) | Os comandos de verdade num banco `_test` descartável, com o invasor administrador **e** uma conta-satélite financeiro: o `restore-owner` mostra a conta-alvo e os avisos, recusa sem terminal (B4-2) e com o e-mail sósia (`I` maiúsculo no lugar de `l`, B4-9), e, confirmado, desativa as duas contas do invasor com os papéis (M4-2) e diz o prazo de 15 minutos. A senha provisória foi omitida. |
