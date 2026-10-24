---
name: infinity-coordination
description: Use when acting as the COORDINATION session of the Infinity Technology project (the session that talks to the owner, starts worker sessions, merges PRs and publishes the owner's panel). Covers the merge gate, the self-hosted CI runner, living-doc conflict resolution, owner approvals, the owner's panel, the local demo and session handoffs.
---

# infinity-coordination

A coordenação é a única sessão que **fala com o dono**, **faz merge** e **publica o Painel da Infinity**. As sessões de
trabalho (Arquiteto, UI/UX, revisor, e-mails) só fazem push. As regras de fundo ficam em `CLAUDE.md`, `AGENTS.md`,
`docs/00-comece-aqui/START_HERE.md` §10 e no handoff vivo da coordenação (§7). Esta skill descreve o **processo**.

## 1. O dono

- O dono é leigo e MEI. Quer custo mínimo e linguagem simples: diga o que muda para a loja ou para o cliente, sempre com
  uma recomendação e o porquê.
- Responda em **português do Brasil**.
- Junte as decisões numa lista curta (A, B, C…) com a recomendação de cada item. O dono responde "A sim, B sim…".
- **Nunca registre aprovação sem um "sim" explícito dele para aquele item.** "Por delegação" não vale, e o classificador de
  segurança bloqueia.
- Ficam com o dono: tela nova, dinheiro, contas e senhas dele, decisões fiscais ou legais e qualquer coisa irreversível. Ordem
  de trabalho e decisões técnicas sem efeito na tela ficam com a coordenação.
- Registre cada aprovação como comentário no PR ("Aprovação visual do dono — registrada pela coordenação", com a frase dele).

## 2. Trava de merge

A regra oficial é a do `docs/00-comece-aqui/START_HERE.md` §10. Se esta seção divergir dela, vale o START_HERE, e esta skill
se corrige no mesmo PR. A autorização do dono para a coordenação fazer merge vale **só para os PRs da fila aprovada, na
ordem**. Fora dela, o merge é decisão do dono. O Codex continua sem fazer merge (`AGENTS.md`).

Faça o merge só com **todas** as condições:
1. `verify` verde no SHA **atual** do head;
   - junção limpa (sem conflito e sem código em comum) entra com o CI verde do head, como o dono decidiu em 18/10. **Exceção (V-41):** se o
     que entrou na main traz ou altera um teste estático **global** (link-style, caminho local nas evidências, contagem do `RISK_REGISTER`…),
     ou o PR acrescenta arquivos que esse teste varre, isso conta como "código em comum": incorpore a main e rode o CI de novo. Dois PRs
     verdes isolados já quebraram a main juntos assim;
2. revisão ou conferência de delta independente cujo SHA final seja **exatamente** o head, com veredito **APROVADO PARA
   AVANÇAR** ou **APROVADO COM RISCO RESIDUAL DOCUMENTADO** (com os riscos já registrados no `RISK_REGISTER.md` ou no
   documento do PR), e nenhum achado BLOQUEANTE ou ALTA aberto.
   - **CORREÇÃO OBRIGATÓRIA ANTES DE AVANÇAR impede o merge**, mesmo que só haja achados MÉDIOS.
   - Severidade crítica conta como BLOQUEANTE.
   - BLOCKER DE PRODUÇÃO só passa com o bloqueio já aplicado no código ou na prontidão e registrado no `RISK_REGISTER.md`.
     Senão, consulte o dono.
   - Se o head mudou depois da revisão, peça a conferência do delta;
3. aprovação do dono registrada no PR, quando muda **tela ou e-mail**;
4. sem conflito.

Comando, **um merge por chamada** (chamadas com vários merges foram bloqueadas):

```
gh pr merge N --repo santosvillalta/Infinity --merge --match-head-commit <SHA completo> --subject "Merge PR #N: <inglês>" --body "<vereditos e CI>"
```

Depois de cada merge:
- PR empilhado: troque a base para `main` (`gh pr edit N --base main`) e confira o conflito;
- atualize o painel (§5);
- confira o CI do push da main.

## 3. CI no runner do PC do dono

Detalhes em `docs/00-comece-aqui/CI_LOCAL.md`.

- O runner `infinity-pc` precisa do **Docker Desktop aberto**. Abrir o Docker é decisão do dono: peça a ele.
- A fila **não é por ordem de chegada**. Um job velho preso: `gh run cancel <id>`, espere, e `gh run rerun <id>`.
- Job de SHA que vai mudar: cancele, para não gastar runner.
- O GitHub não roda `pull_request` em PR com conflito. Push sem CI quase sempre é PR DIRTY.
- PR empilhado em branch anterior ao #39 cai na máquina paga e falha por "billing". Troque a base ou incorpore a main.
- Peça às sessões: um push por rodada, e só as suítes afetadas localmente.
- Teste de segurança pesado que estoura o prazo sob carga (E2E "23B usuários": 9,6 s → 60 s com os dois runners em E2E e sessões com
  banco ao mesmo tempo, V-54): repita quando a fila acalmar; falhou com o PC calmo = investigar, não é lentidão. O merge pede verde no
  SHA exato, e o ajuste aceito é `test.slow()` só no teste pesado e justificado, nunca prazo global maior nem asserção afrouxada.

## 4. Conflitos

- **Documento vivo** (`RISK_REGISTER.md`, `CURRENT_STATE.md`, `docs/README.md`): resolva você.
  1. Crie um worktree com caminho curto: `git -c core.longpaths=true worktree add …`.
  2. `git merge --no-ff origin/main`.
  3. Resolva com um script Python que substitui só os blocos em conflito e confere com `assert` que não sobrou marcador.
  4. Antes do `git add`, confira **0 marcas de conflito** no repositório (`git grep -n -E '^(<<<<<<<|=======|>>>>>>>)'`). Um script de
     resolução falhou, o `;` seguinte deixou o commit sair e o PR recebeu marcas de conflito (V-48).
  5. Só com a conferência em 0: commit e push num script com `set -e` (nunca separe os passos com `;`). Se a branch estiver aberta no
     worktree de outra sessão, use HEAD destacado e `git push origin HEAD:<branch>`.
  6. Peça a conferência da incorporação.
  No `RISK_REGISTER`: não há mais contagem nem numeração para unir (desde 18/10/2026) — mantenha as linhas de risco dos dois
  lados e confira com `pnpm risk:summary` (sai com erro se houver id repetido, linha que parece risco fora do formato ou risco
  fechado sem motivo). As reservas de número ficam em `docs/06-riscos-e-bugs/RESERVAS.md`, **só a coordenação edita** — é
  convenção, sem trava técnica: confira no diff de cada PR (`git diff --stat origin/main...` não pode listar o `RESERVAS.md`) e
  devolva o PR que mexer nele. Ao aceitar um risco fechado, confira que o riscado diz o que fechou e onde (PR ou commit).
- **Conflito de código** (sobretudo em dinheiro, pedido ou acesso): vai para a sessão dona do PR, com a resolução sugerida.
- **PRs que se cruzam** (cada um seguro sozinho): peça a conferência da junção. As travas de UM PR se conferem contra os campos que o
  OUTRO deixa editar. Já houve um PR que deixava esvaziar o e-mail de reserva dos alertas do outro, e um passo só desligava todos os
  alertas (V-46).

## 5. Painel da Infinity

- Artifact privado do dono, com a capability `db` na lista de tarefas. Não mexa em `capabilities` e mantenha os ids das
  tarefas.
- A fonte e o URL estão no handoff vivo (§7). Numa sessão nova, faça `Artifact read` antes do primeiro publish.
- Edite só os dados (FRONTS, STAGES, DECISIONS, AREAS, PRS, TASKS, a meta do topo e "O que entrou") com um script node.
  Confira a sintaxe com `new Function(...)` e publique no mesmo `url`.
- Atualize a cada merge, frente encerrada ou decisão do dono, e mande o link com 1 a 3 linhas.

## 6. Sessões de trabalho

- Crie com `start_session` (context "fresh", worktree próprio) e um brief completo:
  - ler as bases;
  - usar as skills `infinity-secure-change`, as de revisão e `infinity-windows-dev`;
  - a fila;
  - push sem merge;
  - capturas na pasta combinada.
- Modelos: Sonnet sempre que der; Opus em dinheiro e acesso; Fable só na revisão final de dinheiro e segurança antes do
  lançamento.
- Existe limite de mensagens entre sessões: mande **uma** mensagem consolidada. Sessão parada por limite de uso: um "retome"
  curto.
- Turno disparado por evento automático não pode iniciar sessão: proponha (`own_initiative`) e peça ao dono para clicar.
- Antes de uma conversa ficar longa demais, troque de sessão: peça a cada sessão um handoff (skill
  `infinity-claude-handoff`), atualize o handoff vivo e proponha a coordenação nova.

## 7. Handoff vivo e demonstração

- Handoff da coordenação: `docs/08-historico/coordenacao/`, quando versionado. Enquanto isso, fica numa pasta local do PC do
  dono, `%USERPROFILE%\Downloads\infinity\coordenacao\` (`HANDOFF_COORDENACAO.md` e `lista-aprovacoes.md`). Mantenha-o
  atualizado a cada marco.
- Demonstração para o dono: worktree `%USERPROFILE%\Downloads\infinity\demo-loja`. Para atualizar:

  ```
  git fetch origin main && git checkout --detach origin/main
  docker compose -f docker-compose.demo.yml up --build -d
  ```

  As contas estão em `docs/00-comece-aqui/RODAR_LOCAL.md` §2; não repita senhas no chat. Desligue
  (`docker compose -f docker-compose.demo.yml stop`) quando o dono não estiver olhando, porque a demo atrasa o CI.
