# HANDOFF — sessão "Arquiteto"

> Branch **só** deste arquivo: `claude/arquiteto-handoff` (sem PR, sem merge). Pasta `handoff/` = scripts de apoio;
> `handoff/arq-local/` = scripts do Arquiteto local (captura, banco de E2E, edição de arquivos).
>
> **Última atualização:** 2026-10-11 ~17:50 UTC (14:50 em Brasília). O Arquiteto local (worktree `.claude/worktrees/dreamy-cohen-e8452d`)
> foi **encerrado a pedido do dono, para economizar tokens**. Um **Arquiteto novo** assume daqui. Ele é coordenado pela sessão local
> "Arquiteto chat continuidade" (id `local_a3b4cd34-01e5-4af4-894c-514722393ad6`).
> Tudo abaixo de "HISTÓRICO" é registro antigo: vale o que está nesta primeira parte.

## ⇢ PARA O ARQUITETO NOVO — COMECE AQUI

### 1. Quem faz o quê
- **A coordenação faz TODOS os merges**:
  - trava do merge: revisão sem BLOQUEANTE nem ALTA, CI verde no runner `infinity-pc` e o "sim" do dono quando há tela;
  - a coordenação também publica no painel do dono. O Arquiteto **não** publica lá; só reporta cada marco à coordenação.
- **O Arquiteto faz:** código, testes, documentação, evidência, capturas e as revisões por subagente.
- **Contato com a coordenação:** `SendMessage` para `local_a3b4cd34-01e5-4af4-894c-514722393ad6`. A última mensagem de cada turno é
  repassada automaticamente.
- **O dono (Eduardo):** é leigo em tecnologia. Responder em português do Brasil, em linguagem simples.

### 2. `main` e PRs (11/10, ~17:50 UTC)
`main` = **`e7e4698`**: o #43 (R-102) acabou de entrar. Antes dele já tinham entrado o #38 (R-87), o #41, o #47 (R-99), o #49
(R-89) e o #50 (R-88).

**#48 — R-103, desistir pelo site com o pedido a caminho**
- Branch `claude/r103-withdraw-in-transit`, head `2828d94`.
- Situação: as conferências de `713c53c` e de `2828d94` deram **PODE SEGUIR**. Os ajustes do dono estão feitos:
  - pop-up "Como fazer a devolução";
  - decisão **F=2**: estornar a devolução quando o produto voltar; o cancelamento continua "estornar logo".
- Falta:
  - CI verde em `2828d94` (o CI do head anterior não vale);
  - "sim" do dono nas capturas `capturas-pr48-ajustes-dono` (a coordenação já conferiu);
  - BAIXA de texto N-1 e N-2 da última conferência (comentário no PR), que vão para o PR de baixos;
  - B-5: dois textos ao cliente que o dono decide (registrados no doc do R-103).

**#46 — R-104, a conta não herda os dados de quem comprou sem conta**
- Branch `claude/r104-account-guest-data`, head `7648c3f`. A coordenação incorporou a `main` em `18a69f1`; o `7648c3f` vem depois.
- Situação:
  - a revisão do merge `3ef66df` achou a M-1 (interação R-99 × R-104), corrigida em `bf3f234`, com conferência **PODE SEGUIR**;
  - a B-1 (só texto) foi corrigida em `7648c3f`.
- Falta:
  - incorporar a `main` nova se o GitHub acusar conflito (o #43 entrou depois);
  - CI;
  - **aceite do dono para o R-106 (d)**: no login antes do código, num navegador sem o cookie do cadastro, o nome digitado se perde.

**#53 — R-101, textos do painel sobre dinheiro**
- Branch `claude/r101-panel-texts`, head `2a50315`.
- Situação: foram três conferências.
  - A 1ª e a 2ª pediram correção (MÉDIA-1, MÉDIA-2, depois MÉDIA-A); está tudo corrigido.
  - A 3ª, em `8e9ca2c`, deu **PODE SEGUIR** com 6 BAIXA. A coordenação pediu para corrigir já; estão corrigidas em `1afa37f` e
    `2a50315`, junto com a numeração nova.
- Falta, nesta ordem:
  1. Incorporar a `main` nova: **está em CONFLITO depois do #43**, provavelmente só `RISK_REGISTER.md`. Na nota "Não entram"
     devem aparecer R-87, R-88, R-99, R-89, R-102 e R-101. LOW = a contagem da `main` − R-101 + R-110.
  2. **Conferência curta do delta `8e9ca2c..head`** (Sonnet basta; skills reviewer e financial).
  3. CI.
  4. "Sim" do dono: capturas A, B, D, G e H em `capturas-r101-revisao`; E e F novas em
     `C:\Users\evo\Downloads\infinity\coordenacao\capturas\pr53\`.
     A coordenação está segurando a aprovação até essas capturas chegarem; **avise que estão lá**.

**#52 — baixos, parte 2a**
- Branch `claude/low-risks-docs-tests`, head `5e3d3db`.
- Situação: a conferência do merge `fa73e5e` deu **PODE SEGUIR** com 5 BAIXA. A numeração já está alinhada (bloco 111–130).
- Falta:
  - **incorporar a `main`** (CONFLITO depois do #43; provavelmente só `RISK_REGISTER.md`);
  - CI;
  - as 5 BAIXA (comentário no PR), que vão para o próximo PR de baixos.

**#51 — baixos, parte 1 (R-91, R-92, R-96, R-98 e o achado 6, R-96 × R-87)**
- Branch `claude/low-risks-money-access`, head `aa4e83e`.
- Situação: a conferência do delta `4cf38e4..aa4e83e` deu **PODE SEGUIR** com 3 BAIXA:
  - BAIXA-1: no 2º caminho de pedido repetido (`checkout.service.ts`, por volta da linha 305, a corrida), falta o `withoutAccount`;
  - BAIXA-2: pedido da conta repetido depois de a sessão acabar ganha permissão portadora; corrigir junto com a BAIXA-1 ou
    registrar como resíduo do R-96;
  - BAIXA-3: o texto do R-96 não cita a exceção.
- Falta: **incorporar a `main`** (CONFLITO), CI e as BAIXA (agora ou no PR de baixos).

**#55 — B-10, e-mail "orçamento pronto/atualizado" e botão "Avisar pelo WhatsApp"**
- Branch `claude/b10-quote-ready-notice`, head `cd698b6`.
- **A base era a branch do #43, que já entrou: trocar a base para `main` e incorporar a `main`.**
- A revisão (Opus) deu **CORREÇÃO OBRIGATÓRIA**. Comentário: https://github.com/santosvillalta/Infinity/pull/55#issuecomment-6111685090
- **ALTA-1:**
  - Problema: o doc diz que um e-mail digitado errado expõe "só número e validade". É falso: o terceiro pede o código, que chega
    a ele, e vê e aprova o orçamento.
  - Fazer: corrigir o doc; registrar o risco (R-111, bloco novo, ou acréscimo ao R-72); pedir o **aceite do dono**.
  - Recomendado: mostrar "O aviso vai para x@y" ao lado do botão de envio.
- **MÉDIA-1:**
  - Problema: "atualizado" tem duas fontes. O e-mail usa `sentAt != null`; o WhatsApp conta `quote.status.sent` no histórico, que
    tem `take: 30`.
  - Fazer: usar uma fonte só (o `kind` gravado na auditoria do aviso, ou uma contagem sem `take`), com teste.
- **MÉDIA-2:**
  - Problema: a loja ainda diz "Receba os valores por e-mail" (`orcamento/page.tsx`) e "enviados por e-mail" (wizard), mas o aviso
    não leva valores.
  - Fazer: mudar os textos, com aprovação visual do dono, ou deixar o B-10 parcialmente aberto no `BUG_TRIAGE`.
- **BAIXA-1 a 5:**
  - try único para envio e auditoria;
  - `QUOTE_PUBLIC_ACCESS=closed`;
  - evidência;
  - testes de "envio substituído" e de "o envio não emite código";
  - mudar valores de orçamento já enviado não avisa.
- Depois: novas capturas e uma conferência independente.
- Capturas atuais (antes da correção): `capturas-b10-aviso-orcamento`.

> Pastas de capturas: `C:\Users\evo\AppData\Roaming\Claude\side-session-notes\local_a3b4cd34-01e5-4af4-894c-514722393ad6\`
> (pasta de notas da coordenação), salvo quando a coordenação indicar outra.

### 3. Fila, em ordem (acordada com a coordenação; um item de cada vez, um push por PR)
1. **#53:**
   - incorporar a `main` (resolver o `RISK_REGISTER`);
   - conferência curta do delta `8e9ca2c..head`;
   - avisar a coordenação: as capturas E e F estão em `coordenacao\capturas\pr53`.
2. **#52:** incorporar a `main`, depois CI.
3. **#51:** incorporar a `main` e, se der, as BAIXA-1 e 2, com teste antes; depois a conferência.
4. **#46:** incorporar a `main` se houver conflito; o aceite do R-106 (d) fica com a coordenação e o dono.
5. **#48:** só esperar CI e "sim" (nada a fazer, salvo pedido).
6. **B-10 (#55):** trocar a base para `main`, corrigir ALTA-1, MÉDIA-1, MÉDIA-2 e as BAIXA, fazer capturas novas e pedir conferência.
7. **"Entrar com o Google"** atrás de uma chave DESLIGADA:
   - aplica a mesma limpeza do R-104 (`clearInheritedGuestData`): é o R-106 (c);
   - teste antes;
   - depende do #46 na `main`;
   - depois: o login com a Apple.
8. **Baixos restantes**, num PR de baixos (parte 3):
   - #43 F1: orientação do doc para banco local que aplicou a migration `…140000`;
   - #48 N-1, N-2, N-3;
   - #51 BAIXA-1 a 3, se não forem feitas no item 3;
   - #52 BAIXA 1 a 5;
   - #49 B-4, B-5, N-5;
   - R-110 (resíduos de prontidão do R-101);
   - política de modelos no `START_HERE.md` §10.
9. **Bateria final:** regressão e revisão do sistema, com a rodada **Fable 5.1** (só dinheiro e segurança: Checkout Pro, estorno,
   estoque, login e contas, dados pessoais). Depois, o relatório final vai para a coordenação publicar.

### 4. Convenções (obrigatórias)
- **Rito do `CLAUDE.md`** para tudo que toca dinheiro, pedido, estoque, acesso ou dados pessoais:
  1. doc com impacto, cenários de falha e rollback **antes** do código;
  2. **teste antes** (falha antes, passa depois), com o log "antes" na evidência;
  3. **revisão independente por subagente**, nunca o autor, lendo por SHA e publicando o resultado como comentário no PR:
     - Opus com as skills `.agents/skills/infinity-reviewer` e `infinity-financial-review` quando há dinheiro, pedido, estoque
       ou webhook;
     - só reviewer quando é acesso ou dados pessoais;
     - Sonnet para deltas pequenos ou só de texto.
- **Evidência** em `docs/evidence/<tema>/`:
  - logs sem caminhos locais (trocar por `<repo>`/`<local>`) e só e-mails `@exemplo.com`;
  - os `*.log` estão no `.gitignore`: use `git add -f`.
- **Capturas** de toda tela ou e-mail novo, no computador (1280 px) e no celular (390 px), na pasta de notas da coordenação ou onde
  ela indicar. Mudança visual só entra com o "sim" do dono (é a coordenação quem pede).
- **Um push por PR por rodada.** Sem commit de trabalho em andamento em branch com PR aberto.
- **Localmente, só as suítes afetadas**, um arquivo de cada vez (`--no-file-parallelism`). O CI do runner é a prova da suíte inteira.
  Com o runner local ocupado (container `infinity-ci-runner` a 100% de CPU), use `--testTimeout=30000 --hookTimeout=60000`.
  Há testes do R-99 e o E2E `orcamento-acesso` que estouram o tempo por carga, não por lógica.
- **Merge da `main` no PR:** o conflito de código é do dono do PR (o Arquiteto); o de texto, às vezes, a coordenação resolve.
  Em `RISK_REGISTER.md`, contar a partir da `main` e pôr o risco implementado na nota "Não entram".
- **Numeração de riscos** (decisão da coordenação, 11/10):
  - o bloco 91–110 acabou (R-109 no #52, R-110 no #53);
  - a `main` continua no **bloco 111–130**: **próximo livre R-111**;
  - o próximo trilho fica no bloco 131–140.
- **Migrations:**
  - o timestamp tem de ser **posterior** à última da `main` e de todo PR aberto (`START_HERE.md` §10);
  - hoje a última é `20261028160000_quote_accepted_snapshot` (R-102), então a próxima é **`20261028170000` ou depois**;
  - `20261023`–`20261027` estão reservadas à Infinity AI.
- **Nunca** fazer commit de `graphify-out/`, nem mexer em `.github/workflows/ci.yml`.
- **Credenciais de teste:** só em `scripts/e2e/accounts.ts` (ler dali, nunca repetir em chat). Seed: `admin@infinity.local`.
- Não usar o painel do dono (artifact) e não trocar o checkout da pasta principal do repositório.
- Encerrar só os processos que você mesmo subiu. Nunca duas suítes no mesmo banco ao mesmo tempo.
- `rm` de variável sempre com `"${VAR:?}"`.

### 5. Ambiente local (Windows 11, computador do dono)
- **Worktree do Arquiteto:** `.claude/worktrees/dreamy-cohen-e8452d`, hoje na branch `claude/r103-withdraw-in-transit` (#48), limpo.
  - Para outro PR: `git checkout` do branch, ou `--detach <sha>` quando o branch está aberto em outro worktree.
  - Depois de trocar de branch: `pnpm prisma generate`; `rm -rf .next/types`.
- **Postgres de teste:** container `infinity-arqlocal-pg`, porta **5442**, usuário e senha `infinity`. Bancos:
  - `infinity_store_test`: E2E; zerado por `handoff/arq-local/e2e-reset-local.sh`;
  - `infinity_review_test`: testes de banco (`DATABASE_URL=postgresql://infinity:infinity@localhost:5442/infinity_review_test`);
    falta aplicar a migration `…160000`, que entrou com o #43: `prisma migrate deploy` antes;
  - `infinity_r102_test`: criado para o #43; **pode ser apagado** (`DROP DATABASE`).
  - As portas 5436, 5437, 5440 e 5441 são de outras sessões: não mexer.
- **E2E e capturas:** só em `127.0.0.1`, portas **3240–3259**.
  - Configurações em `.claude/launch.json` (porta 3241), usadas pelo `preview_start`:
    - `arq-e2e-3241`: suíte main;
    - `arq-status-3241`: captura parecida com produção;
    - `arq-cp-3241`: Checkout Pro com o gateway de teste.
  - A `launch.json` fica fora do git. Ela chama `start-*-server.sh` na pasta de rascunho da sessão encerrada. As cópias estão em
    `handoff/arq-local/`.
  - Se a pasta antiga sumir, aponte a `launch.json` para as cópias e ajuste no `start-cp-server.sh` a pasta do `cp-fixture`.
  - O `AUTH_SECRET` desses scripts é gerado na hora (`openssl rand`); não há segredo fixo.
  - Build: `DATABASE_URL=postgresql://none:none@127.0.0.1:1/none NEXT_PUBLIC_SITE_URL=http://localhost:3241 pnpm build`. O
    `EPERM` na etapa `standalone` é normal no Windows: o build compila mesmo assim.
  - E2E: `E2E_BASE_URL=http://localhost:3241 NEXT_PUBLIC_SITE_URL=http://localhost:3241 E2E_SUITE=main pnpm exec playwright test <specs>`.
  - Capturas: scripts em `handoff/arq-local/` (`shots-*.cjs` e fixtures `cap-*.ts`), rodados com
    `NODE_PATH=<worktree>/node_modules node <script> <saída> <worktree> [dir-do-fixture]`.
- **Python:** `C:/Users/evo/AppData/Roaming/uv/python/cpython-3.14-windows-x86_64-none/python.exe -X utf8`; não há `python` no PATH.
  - Para editar preservando CRLF, use `handoff/arq-local/edhelp.py`. Ele aceita caminho longo (prefixo `\\?\`).
  - **Armadilha:** o heredoc do Bash desta ferramenta come barras invertidas (`\\.` vira `\.`). Para texto com barra invertida,
    use a ferramenta Write ou Edit.
  - Caminho com mais de 260 caracteres falha no Python sem o prefixo.
- **Worktrees da pasta de rascunho da sessão encerrada.** Todos estão limpos e com tudo enviado, e podem ser removidos:
  - `m43x`: detached, #43 já integrado;
  - `m46`: branch #46;
  - `m51`: branch #51;
  - `m52`: detached, #52;
  - `m53`: branch #53;
  - `mb10`: branch B-10;
  - `merge-wt`;
  - `handoff-wt`: detached, este arquivo.
  - Os da coordenação (`ci-wt`, `demo-wt`, `m34`, `m38`, `m40`, `m41`, `m43`, e um outro `m46`, na pasta de rascunho
    `2937730d…`) **não são seus**. Também não mexer em `quirky-hugle-10bdcb`.
- **⚠ Antes de remover um desses worktrees:** vários têm `node_modules` como **junção** (atalho) para o
  `node_modules` do worktree principal.
  - Remova a junção primeiro: `cmd //c rmdir "<worktree>\node_modules"`, sem `/s`.
  - Depois: `git worktree remove --force <worktree>`.
  - Apagar recursivamente sem tirar a junção pode apagar o `node_modules` verdadeiro.
  - Alguns também têm cópias de `src/generated` e `.env.test`, que o git ignora.

### 6. Decisões do dono que afetam o código
- **R-103, F = opção 2 (11/10):**
  - na **devolução** por arrependimento, o estorno sai **quando o produto voltar**;
  - painel: "Arrependimento (7 dias) — estornar quando o produto voltar". Cliente: "O valor integral é devolvido assim que o
    produto voltar à loja";
  - o **cancelamento** continua "estornar logo";
  - o risco legal (Decreto 7.962 art. 5º §3º) foi **aceito pelo dono**, contra a recomendação da coordenação;
  - pop-up "Como fazer a devolução" com 5 passos.
- **R-102 (#43, na `main`):**
  - depois do "Aprovar" do cliente, os valores travam;
  - a conversão em pedido confere a foto do aceite (impressão digital, total, desconto, frete e itens);
  - reabrir apaga a aprovação.
- **A2:** frete 0 do orçamento aparece como "R$ 0,00" (`quoted`), nunca "Grátis".
- **A6:** é o próprio R-102. O cliente só aprova vendo os valores; o aceite exige `seenValues`, a impressão digital da página.
- **I2:** só o cliente aprova, pelo site. O painel não registra aprovação por telefone nem por WhatsApp (o "aceito" pelo painel é
  recusado).
- **R-99, desenho Y:**
  - todo cadastro guarda na linha a senha do último cadastro (`pending_signup_hash` e `pending_signup_until`, 60 min);
  - a conta nova nasce **sem senha utilizável**;
  - o login com essa senha responde "Falta confirmar seu e-mail" igual para todo e-mail.
- **R-73(e):** o orçamento só é enviado com o frete definido (valor ou retirada).
- **B-10 ("B, sim"):** e-mail automático de "orçamento pronto/atualizado" e botão "Avisar pelo WhatsApp". Está no PR #55, que
  precisa de correção; a ALTA-1 exige um aceite novo do dono.
- **Política de modelos:** Opus 5.5 no normal, Sonnet 5.5 em revisões simples, **Fable 5.1 só na revisão final** de dinheiro e
  segurança.

### 7. Riscos e pendências do dono, para lembrar
- **Aceite pendente:**
  - R-106 (d), do #46;
  - a ALTA-1 do B-10: e-mail digitado errado leva um terceiro ao orçamento.
- **Para o dono decidir:** os textos do B-5 do #48.
- **Resíduos abertos:**
  - R-110: a cobrança retida nunca sai da prontidão, e o texto da prontidão diz mais do que o SQL conta;
  - R-105, R-106 (a, b, c), R-107 e R-108.

---

# HISTÓRICO (registro das sessões anteriores — não é o estado atual)

## (histórico) Arquiteto local — estado em 11/10 ~08:00 UTC

### Estado (11/10, ~08:00 UTC) — retomar daqui
- `main` = `4954df2` (#36 e #37 integrados pela coordenação; #39: CI no runner `infinity-pc`). **A coordenação faz os merges**
  (trava: revisão sem BLOQUEANTE/ALTA, CI verde, "sim" do dono quando há tela). Eu faço código, revisões e capturas.
- Worktree: `.claude/worktrees/dreamy-cohen-e8452d` (troca de branch entre os PRs; os revisores leem por SHA). O branch do
  #34 está aberto no worktree da coordenação (`scratchpad/m34`) — não trocar para ele aqui.
- **Rodar localmente só as suítes afetadas** (o CI do runner é a prova da suíte inteira). Um push por rodada.

| PR | Head | Situação | Falta |
|---|---|---|---|
| #34 R-88 | `ffd2ce9` (merge da main pela coordenação) | aprovado | **teste `quoteSent` sem frete quebra 7 testes** (avisado à coordenação; a linha está no #47); CI |
| #35 nota fiscal | `d9dae84` | aprovado; visual ok | CI |
| #38 R-87 | `397fd90` | conferências ok (só BAIXAS); telas 2, 5b, 7b, 8b aprovadas | "sim" do dono na captura 11 e aceite do R-105; CI |
| #43 R-102 + A2 + validade | `9a76ab3` (base main) | revisão + 2 conferências: só BAIXAS no fim | CI; "sim" do dono nas capturas `capturas-r102-orcamento-aprovado/` (1–5) |
| #46 R-104 (empilhado no #38) | `b00ea24` | revisão + conferência: só BAIXAS | merge do #38; CI |
| #47 R-99 (empilhado no #34) | `e947721` | revisão independente rodando | revisão; CI |

- **Numeração:** R-102 (#43), R-103–R-105 (#38), R-106 (#46: resíduos do R-104); próximo livre **R-107**. Migrations:
  `20261028120000` (#34), `130000` (#38), `140000` (#43), `150000` (#47); próxima `160000`.
- **Fila depois:** R-103 (proposta ao dono na pasta de notas: desistência a caminho vira devolução "pedida antes da entrega";
  3 decisões), "Entrar com o Google" (aplicar a limpeza do R-104 — R-106 c), PR dos baixos, bateria final, revisão Fable.
- **Texto provisório na loja:** com a sessão UI/UX (`local_793c7acb`), não comigo.
- **BAIXAs para o PR dos baixos:** #43 (D4 confirmação só no navegador; E1–E6 da última conferência), #46 (C-1–C-6), #38
  (E-1–E-6), R-100, R-101, B7 (`getQuote` sem trava), botão "Liberar códigos" (R-88), filtro de datas UTC do Financeiro,
  `admin/page.tsx` com `db.product.findMany` (regra UI × Prisma), R-91–R-98.
- **Para o dono (pela coordenação):** I2 do #43 — só o cliente aprova orçamento (aprovação por telefone não é registrável
  pelo painel); B8 — trilho da IA precisa portar a trava do aceito; R-106 (a) — pedir o nome na redefinição de conta nova?

### Correções ao "estado exato" da nuvem (recebidas da coordenação ao assumir)
- **#29 (UI/UX) integrado** (`49a4930`, 20:37 UTC). Visual aprovado pelo dono. Revisão independente: **APROVADO COM
  RESSALVAS** — 1 MÉDIA (falta E2E do cadastro de produto, da barra de atalhos do celular e do login novo; a abertura
  automática do grupo com campo inválido não foi vista rodando) e 9 BAIXAS (ex.: `getNavBadges` chamado 2× e em série na
  Visão geral; reduced-motion; 404 do painel; alvos de 40 px; doc com SHA de base antigo). Lista completa:
  https://github.com/santosvillalta/Infinity/pull/29#issuecomment-6101794189 → **"PR de acabamento do #29"**, junto dos baixos (item 7).
- **IA PAUSADA pelo dono:** #15 → #17 → #19 → #23 e a branch `claude/infinity-ai-integration` (já com push em `3a6373d`).
  Não tocar. Datas `20261023`–`20261027` seguem reservadas para a IA; migration nova da loja: `20261028`+.
- **Achado da sessão UI/UX:** `tests/e2e/orcamento-admin.spec.ts:44` roda em ~59,6 s para limite de 60 s (frágil).
  Investigar a causa da lentidão ao tocar nessa área; não basta aumentar o limite.
- **R-73(e) DECIDIDO pelo dono (10/10 ~22:00 UTC):** "sim exigir o frete antes de enviar o orçamento". Regra: o painel NÃO
  deixa ENVIAR o orçamento ao cliente sem o frete definido (valor ou retirada), com mensagem clara do que falta. Entra na
  fila como item **5b** (depois de R-87/R-88/R-90), junto do acompanhamento do R-73 (itens a–d da §3 item 4 deste arquivo).
  Rito completo (teste antes, impacto e rollback) + aprovação visual do dono (botão Enviar e mensagem no painel).
- **Contexto do dono:** não tem contador e cuida de tudo sozinho (pesa no fiscal/Stage 27 e em qualquer tarefa
  operacional: textos e procedimentos precisam ser autoexplicativos).

### Política de modelos (decisão do dono, 10/10/2026)
- **Opus 5.5:** trabalho normal e revisões de PR.
- **Sonnet 5.5:** revisões simples ou mecânicas.
- **Fable 5.1:** SÓ numa rodada de revisão final antes do lançamento, focada em dinheiro e segurança (Checkout Pro,
  estorno, estoque, login e contas, dados pessoais). Nunca em rotina nem para rodar testes.
- Cada revisão registra o modelo usado. **Falta registrar no `START_HERE.md` §10** (próximo PR de documentação).

### Fila autorizada (mesmo critério do §10)
1. #30 R-52 — **integrado** (`df99680`, 20:41 UTC).
2. #31 registro R-83 – R-98 — **integrado** (`1b568e7`, 21:03 UTC).
3. #32 R-82 — `main` com #29/#30 incorporada em `8b097c7` (o #31 é só doc, sem conflito, nenhum teste lê esses docs); CI
   rodando → merge.
4. **PR #33** bloqueios de produção R-83 – R-86 (`claude/production-blockers`, head `5a9f350`). Feito: implementação
   (`b3c565b`), docs e evidência (`5a9f350`); teste escrito antes 9/10 falhando → 10/10; prova real de subida
   (`next start`; standalone não gera no Windows por causa do lockfile do repositório pai). **Falta:** CI (rodando), revisão
   independente (subagente Opus 5.5 rodando; banco próprio `infinity_review_test` na porta 5442; comentário no PR + cópia em
   `side-session-notes/.../revisao-pr33-resultado.md`) e **aprovação do dono** para 4 linhas novas na tela Status do painel
   (capturas em `side-session-notes/.../capturas-pr33-status/`, pedido enviado à coordenação ~21:12).
   Desvios do plano (no doc, todos do lado seguro): `.env.example` mantém o `AUTH_SECRET` de exemplo (Auth.js exige segredo
   até em dev; produção recusa); adapters de teste usam `assertNotProductionRuntime`; teste confere `reason`, não a mensagem.
5. R-87 (A1), R-88 (A2), R-90 (G3); R-89 só com aprovação visual.
   - **R-88 = PR #34** (`claude/r88-code-attempt-cap`, head `c8b077b`; migration `20261028120000_access_code_failures`).
     Teste antes 13/13 falhando → 14/14. Falta: revisão independente (Opus 5.5, rodando; banco `infinity_review_test`),
     CI, aprovação do dono para a mensagem nova (capturas em `side-session-notes/.../capturas-r88-bloqueio-codigo/`,
     pedido ~21:50). Depois do merge do #33: incorporar a `main` e atualizar CURRENT_STATE e o resumo do RISK_REGISTER
     (R-88 corrigido → MEDIUM −1).
   - **R-87:** desenho em andamento — precisa de migration (`orders`: pedido feito com ou sem sessão; usar `20261028130000`
     ou depois) e de acesso em 2 níveis (o navegador que comprou × a conta vendo pedido feito sem login). Proposta a
     confirmar com o dono: esconder também documentos fiscais (têm o endereço) e ações de pós-venda nesses pedidos.
5b. **R-73 (acompanhamento) + R-73(e):** (a) `assertShippingDefined` no `openCheckoutSession` e no `payOrder` (teste já
    escrito no `quote-checkout-pro.test.ts`, 3º teste — conferir se ainda falha); (b) orçamento com frete 0 → `priceStatus`
    "quoted" (visual); (c) dica e aviso do frete no painel (visual); (d) nota no RISK_REGISTER; (e) **não ENVIAR orçamento sem
    frete definido** (valor ou retirada) — decisão do dono. Visual de (b), (c), (e): capturas + aprovação antes do merge.
6. "Entrar com o Google" (clientes).
7. Baixos R-91 – R-98 + acabamento do #29 + **pendências das revisões do #33**:
   - 1ª revisão (Opus): (7) texto do `CHECKOUT_PRO` na prontidão igual quando abre e quando recusa — muda texto da tela
     Status (aprovação do dono); (8) teste de webhook/reconcile/jobs com a trava `homologation_outside…` ativa e pedido com
     sessão `open`/`unknown` (recomendado ANTES da homologação real R-06); (9) `MP_HOMOLOGATED_AT` aceita data futura e
     dia inexistente (ajustar os testes que usam `2026-10-15`).
   - delta (Sonnet): comentário "o app usa o valor aparado" impreciso (o Auth.js lê `process.env.AUTH_SECRET` cru,
     `src/lib/auth.ts:18`); citar a regra do "trivial" em `HOMOLOGACAO_R06.md:100`, doc R-83 e `.env.example`; separar o
     teste da revisão em dois `it`; dar IDs aos achados 7–9 (R-99+); "container `tools`" não existe → `docker compose -f
     docker-compose.prod.yml run --rm worker pnpm ops:readiness` (RISK_REGISTER R-84, CURRENT_STATE); qualificador "com o
     Checkout Pro desligado" no R-86 (CURRENT_STATE, LAUNCH_READINESS); comentário obsoleto "segredos fortes fixos" no
     teste do R-52; opcional: `AUTH_SECRET` dos testes por `randomBytes` e marcadores `segredo-forte-de-teste`/`sentinela`.
   - #32: os 2 detalhes opcionais (a/b) do revisor da nuvem.
8. Bateria final (regressão + revisão do sistema, com a rodada Fable 5.1) → relatório final.
**Painel do dono (combinado de 10/10 ~21:25):** quem publica no painel (`https://claude.ai/artifact/DWpK8rxJzrbK8pVNmKqfAq`,
versão 5) é a COORDENAÇÃO. O Arquiteto NÃO publica nele; reporta cada merge e marco (uma linha do que entrou + próximo passo)
e, no item 8, manda o conteúdo do relatório final para a coordenação publicar.
Toda mudança VISUAL: parar, capturas (computador e celular) e aprovação do dono pela coordenação antes do merge.

### Ambiente local (Windows 11)
- Python: `C:/Users/evo/AppData/Roaming/uv/python/cpython-3.14-windows-x86_64-none/python.exe -X utf8` (não há `python` no PATH).
- Postgres de teste do Arquiteto local: container próprio, porta **5442** (5436, 5437, 5440, 5441 são de outras sessões).
  E2E nas portas 3240–3259, só em 127.0.0.1, URL `http://localhost:PORTA`.
- 2 falhas conhecidas e alheias no Windows em `tests/db/ops.test.ts` (regex `\n` × CRLF; `export.sh` sem zip).
- Economia: o CI do GitHub é a prova principal; localmente só as suítes afetadas.
- Worktrees extras desta sessão (pasta de rascunho, caminho LONGO): `handoff-wt` (este arquivo) e `merge-wt` (merges de PR).
  O `check-doc-links.py` dá falso "quebrado" ali (limite de 260 caracteres do Windows): rodar a checagem no worktree principal.
- Servidor de captura do painel: `.claude/launch.json` local (`arq-status-3241`, Git Bash explícito) + seed no banco `_test`;
  conta do seed `admin@infinity.local`.

### Registro desta sessão
| Hora (UTC) | Etapa | Resultado |
|---|---|---|
| 20:38 | Assumiu; conferiu GitHub: heads de #30/#31/#32 iguais ao handoff; CI #30 e #31 verdes; #32 rodando | — |
| 20:41 | Merge do #30 (revisão da nuvem APROVADO PARA AVANÇAR; CI `38083225066` verde no `3ebc747`; junção com `49a4930` conferida localmente) | `main` = `df99680` |
| 20:50 | #31: `main` incorporada (`e4a5efe`), links da doc OK | CI rodando |
| 21:01 | #32: `main` incorporada (`8b097c7`) | CI rodando |
| 21:03 | Merge do #31 (revisão da nuvem APROVADO PARA AVANÇAR; CI `38084806401` verde no `e4a5efe`). CI pós-merge do `df99680` (#29+#30) verde | `main` = `1b568e7` |
| 21:07 | PR #33 aberto (R-83 – R-86) | CI + revisão independente rodando |
| 21:12 | Capturas da tela Status (computador e celular) → pedido de aprovação do dono à coordenação | — |
| 21:17 | Merge do #32 (revisão da nuvem APROVADO PARA AVANÇAR; CI `38086047627` verde no `8b097c7`) | `main` = `f7c6f5a` |
| 21:23 | **Dono aprovou** as 4 linhas novas da tela Status do #33 (comentário da coordenação no PR) | — |
| 21:28 | CI do #33 verde no `5a9f350` (run `38086405415`) | — |
| 21:31 | Revisão do #33 (Opus 5.5): APROVADO COM RISCO RESIDUAL DOCUMENTADO, 0 BLOQUEANTE/ALTA, 1 MÉDIA + 8 BAIXA | — |
| 21:33 | #33: `main` `f7c6f5a` incorporada (`9f660c6`) + correções 1, 2, 4, 5 e resíduos 3, 5, 6 (`16efd6c`) | CI rodando |
| 21:40 | Conferência do delta do #33 (Sonnet 5.5): APROVADO COM RISCO RESIDUAL DOCUMENTADO, 8 BAIXA (→ item 7) | falta: CI do `16efd6c` → merge |
| 21:48 | PR #34 aberto (R-88) | revisão (Opus 5.5) + CI + aprovação do dono |
| 21:53 | Merge do #33 (Opus + Sonnet delta: APROVADO COM RISCO RESIDUAL DOCUMENTADO; CI `38088101819` verde no `16efd6c`; visual aprovado) | `main` = `a3d563c` |
| 21:58 | R-87: 3 perguntas ao dono (restringir todos os pedidos sem login; esconder nota fiscal e pós-venda; resíduo da consulta por e-mail) | aguardando |
| 22:02 | Dono decidiu R-73(e) = exigir frete antes de enviar o orçamento → item 5b | — |

---

## (histórico) Estado na troca de sessão (10/10/2026, ~20:35 UTC)
A sessão da nuvem parou a pedido do dono (economia). Uma sessão LOCAL continua. **Esta seção vale mais que o resto do arquivo**
(o que vem depois é histórico). Confira os SHAs no GitHub antes de agir.

### `main`
`a401ea6` (#28). CI pós-merge verde (run 136). 37 migrations. Fila aprovada de 10/10 concluída (#26, #27, #25, #28).

### PRs abertos
Todos abertos por esta sessão. Nenhum tem comentário de revisão no GitHub: as revisões independentes são relatórios de
subagentes (resumidos aqui). Merge: commit de merge, título `Merge PR #N: …` (inglês), corpo com veredito da revisão e CI.

| PR | Branch / head | O que é | Revisão independente | CI no head | Próximo passo |
|---|---|---|---|---|---|
| #30 | `claude/r52-production-ip-policy` / `3ebc747` | R-52: produção não sobe sem política de IP (`src/instrumentation.ts` + `src/lib/runtime-env.ts`); também recusa `TRUSTED_PROXY_HOPS` inválido | **APROVADO PARA AVANÇAR** (re-revisão do delta `8ccdadd..3ebc747`) | em andamento desde 20:18 | CI verde → merge (1º). Achado 4 (prontidão duplica a regra) vai no PR dos bloqueios; 5b está no #31 |
| #31 | `claude/system-review-findings` / `2b481ef` | registro R-83 – R-98, status corrigidos, decisões e fila no `CURRENT_STATE` | **APROVADO PARA AVANÇAR** (re-revisão; R-40 corrigido para ATIVO) | em andamento desde 20:21 | CI verde → merge DEPOIS do #30. Conflito esperado no `CURRENT_STATE.md` (os dois removem os pendentes 6/7 e acrescentam as decisões de ~19:45): ficar com o texto do #31 (é o mais completo) e conferir com `check-doc-links.py`; depois CI de novo |
| #32 | `claude/r82-ip-followup` / `7a25cfb` | R-82: `adminLoginContext` testado, guarda de header por nome literal (caminho exato), rótulo fixo na auditoria, testes dos limites do checkout | **APROVADO PARA AVANÇAR** (re-revisão do delta `4414d36..7a25cfb`) | em andamento desde 20:27 | CI verde → merge (depois do #30; a exceção `src/lib/runtime-env.ts` do guarda só passa a valer com o #30 — mesclagem verificada verde pelo revisor). Nits opcionais NÃO feitos: (a) o guarda dos isentos não pega `h.get(XFF)` via parâmetro `Headers` (acrescentar `|\bHeaders\b|\.get\(`); (b) `code()` trata `//` dentro de string como comentário |
| #29 | (outra sessão) | melhorias visuais de UI/UX | — | — | aguarda aprovação visual do dono. Cria `docs/UIUX_PREVIEW_INTEGRATION.md` no TOPO de `docs/`: depois da reorganização, deveria ir para `docs/03-funcionalidades/` com linha no índice `docs/README.md` |
| #15 → #17 → #19 → #23 | (IA) | Infinity AI | — | — | estacionado; sessão IA IMPLEMENTAÇÃO em `claude/infinity-ai-integration` (sem push); migrations na faixa reservada `20261023`–`20261027` |

### Branch sem PR (trabalho em andamento)
`claude/production-blockers` / `ad6c5e1` — R-83 a R-86 (ordem 4). Commits: `998ce9f` = análise de impacto e rollback ANTES do
código (`docs/07-lancamento/R-83_R-86_BLOQUEIOS_PRODUCAO.md` + linha no índice); `ad6c5e1` = teste
`tests/db/production-blockers.test.ts` escrito ANTES (falha por desenho; importa `runtime-env.ts`, que chega com o #30).
**Próximo:** depois do merge do #30, `git merge origin/main` na branch; implementar conforme o doc; ajustar `tests/db/ops.test.ts`
(o cenário "READY" não tem `NODE_ENV` e passa a ser "só FISCAL bloqueado"); evidência antes/depois; prova real de subida para
segredos fracos (`handoff/artefatos-nuvem/r52-proof.sh`); PR; revisão independente com `infinity-reviewer` E
`infinity-financial-review` (toca Checkout Pro); CI; merge. Decisões de desenho já escritas no doc:
- servidor de homologação se declara `APP_ENV=homologation` (continua "produção" para as guardas; atualizar `HOMOLOGACAO_R06.md`
  §2.2 no PR) — porque a homologação real roda com `NODE_ENV=production` e recusar `homologation` "em produção" a impediria;
- `productionBlockers` ganha `homologation_outside_homologation_server` (só abrir/oferecer sessão; observação de sessões e
  cobranças existentes inalterada);
- `assertNotProduction` passa a exigir banco `*_test` (cobre os 20 scripts de `scripts/dev` e `scripts/e2e`);
- prontidão: `FISCAL` sempre BLOQUEADO; `BACKUP_RESTORE_PROVEN_AT` e `ALERTS_CONFIGURED_AT` declarados por data; `RUNTIME`
  (PRONTO só com `NODE_ENV=production` e `APP_ENV` vazio/`production`); cobrança direta BLOQUEADA em produção; texto do
  `PAYMENT_HOMOLOGATION` sem boleto; usar `isProductionRuntime`/`clientIpPolicyValid`/`productionSecretsError` de `runtime-env`;
- segredos fracos ou de exemplo recusam subir no mesmo gancho do R-52; `.env.example` com `AUTH_SECRET=""`.

### Revisões em andamento ou interrompidas
**Nenhuma.** Todas terminaram com relatório. Nenhum agente rodando. A checagem programada desta sessão foi apagada e as
assinaturas de atividade dos PRs #30–#32 foram removidas: **a sessão local precisa acompanhar o CI e fazer os merges.**

### Ordem autorizada de correção (dono, ~20:05 UTC; mesmo critério de merge; mudança visual só com aprovação do dono)
1. #30 (R-52) → 2. #31 (registro) → 3. #32 (R-82) → 4. bloqueios de produção R-83 – R-86 (branch acima) → 5. R-87 e R-88 (rito
completo, decisões abaixo) e R-90 (procedimento e rótulo do painel); R-89 com aprovação visual → 6. "Entrar com o Google" (depois
de R-87/R-88) → 7. baixos R-91 – R-98 → refazer a bateria final (regressão + revisão do sistema) depois que #29 e a IA entrarem,
antes do lançamento → painel e relatório final.
Critério de merge: `START_HERE.md` §10 + autorizações do dono (fila; R-82; R-52 e a ordem acima com o mesmo critério): revisão
independente sem BLOQUEANTE/ALTA aberto, CI verde no último commit, aprovação visual registrada quando houver mudança visual.

### Decisões do dono (10/10)
- **#27** (integrado fora da ordem): **manter** (~19:45).
- **R-52:** em PRODUÇÃO, recusar subir sem a política de IP, com mensagem que diga a variável exata; dev, testes e demonstração
  inalterados (~19:45). Implementado no #30.
- **R-82:** autorizado, mesmo critério (~19:45).
- **Bateria final** vale para a `main` atual; refazer antes do lançamento depois de #29 e IA (~19:45).
- **A1 = R-87:** checkout sem login nunca altera conta existente (dados só no pedido); o pedido aparece em "Minha conta" marcado
  "feito sem entrar na conta", sem endereço, observação nem botão Pagar; quem comprou paga pelo link do pedido (~20:05).
  Pontos de código: `checkout.service.ts` `upsertCustomer` (ramo sem sessão) e o endereço salvo com `isDefault: true`;
  `order-access.ts` `canAccessOrder` (o acesso pela conta não pode liberar pagar/verificar desse pedido).
- **A2 = R-88:** teto de 10 tentativas erradas por e-mail e finalidade em 24 h (soma durável); depois nenhum código vale até a
  janela acabar (mensagem + WhatsApp); não emitir código novo a cada login quando há um recente; teto diário de e-mails (~20:05).
- **G3 = R-90:** por ora, cancelar e refazer; ação humana com prova só depois da homologação. ATENÇÃO: sessão `unknown` sem
  preferência hoje impede cancelar (o pedido fica parado e visível) (~20:05).
- **Ordem de correção** acima, autorizada com o mesmo critério (~20:05).
- **Google (~20:15):** "Entrar com o Google" para CLIENTES (painel não; Apple depois), depois de R-87/R-88. OIDC Authorization Code
  + PKCE, `state`, `nonce`; ID token validado no servidor (assinatura, `iss`, `aud`, `exp`); adapter atrás de porta em
  `src/integrations/auth/google`; usa `socialLogin.google` de `config/customer-account.ts` (hoje `{ google: { enabled: false } }`),
  desligado por padrão e só aparece com credenciais reais; vínculo pelo `sub` em tabela própria (depois do 1º vínculo, entra pelo
  `sub`, nunca só pelo e-mail); e-mail com conta existente só liga com `email_verified = true`; só nome e e-mail (LGPD); sessão
  igual à de hoje (token novo a cada login), auditoria, limites por IP confiável; migration `20261028`+ (a reserva
  `20261023`–`20261027` da IA já está no `START_HERE.md` §10 desde o #28 — confirmar no PR); rito completo, testes com provedor
  falso (sem rede), item na prontidão, revisão independente, aprovação visual do botão (computador e celular); guia ao dono para
  criar o cliente OAuth no Google Cloud (mesmo projeto do Gemini), URI de redirecionamento local e do domínio, chave fora do repositório.
- **Política de modelos:** **não encontrei registro desta decisão** nesta sessão (nem no contexto disponível, nem no repositório,
  nem neste arquivo). Confirmar com o dono e registrar aqui.

### Revisão do sistema inteiro (`main` `a401ea6`)
Consolidação enviada ao dono: `handoff/artefatos-nuvem/revisao-sistema-10-10.md` (achados → R-83 – R-98, registrados no #31).
Sondas temporárias dos revisores (não commitadas no produto): `handoff/artefatos-nuvem/sys-pay-repro.test.ts`,
`sys-acc-probe.test.ts.txt` + `.log`, `sysops-rb/` (cadeia de rollback e deriva). Outros: `painel-infinity.html` (fonte do painel
`https://claude.ai/artifact/DWpK8rxJzrbK8pVNmKqfAq`), `docs-reorg/` (script e tabela de movimentos da reorganização),
`findings_edit.py`, `r52-proof.sh`, relatórios de revisão do Docker e do orçamento.

### Armadilhas novas desta etapa (as antigas seguem na §6)
- Next 15.5: o `register()` do `instrumentation` roda na subida pelo `prepare()` do construtor, não aguardado (o erro só vira log
  "Failed to prepare server") → a recusa precisa de `process.exit(1)`, não de `throw`.
- `next build` exige `DATABASE_URL` definido (fictício serve: `postgresql://nobody:nobody@127.0.0.1:1/none`); a imagem roda
  `node .next/standalone/server.js`.
- `scripts/dev/check-doc-links.py` confere todo arquivo UTF-8 versionado, menos `docs/evidence/` e `prisma/migrations/`; recusa
  referência curta `docs/0N`; ainda não roda no CI.
- Nunca editar migration aplicada nem corrigir deriva com `db:migrate:dev` (derrubaria `search_vector`, trigram e 5 FKs só do SQL).
- `git checkout --ours <arquivo>` pega o arquivo INTEIRO do nosso lado (perde mudanças não conflitantes do outro). Para resolver só
  o trecho: `git checkout -m <arquivo>` e editar os marcadores (rótulos `ours`/`theirs`).
- `tests/db/ops.test.ts`: o `ENV_PRODUCAO` não tem `NODE_ENV`.
- Disco: o cache de build do Docker enche o disco (`docker builder prune -af`).
- Worktrees descartáveis com mudanças locais, que NÃO precisam ser preservadas: `wt-docstest` (teste antigo da reorganização) e
  `wt-ip` (branch local antiga `ip-trusted`, superada pelo #25).

## 0. QUEM CONDUZ AGORA (histórico — ver o estado exato acima)

**COORDENAÇÃO (dono, ~15:05 UTC):** a sessão LOCAL "Arquiteto chat continuidade" passa a coordenar esta sessão da nuvem e a
sessão "IA IMPLEMENTAÇÃO". A IA trabalha em paralelo na branch `claude/infinity-ai-integration`, sem merge e sem tocar nas
branches da nuvem. **A nuvem não mexe nessa branch.** Ordem: primeiro a fila da nuvem (#25, #26, demonstração #27,
documentação, bateria final); a IA só entra depois, com autorização do dono. **Na reorganização de `docs/`, registrar aqui a
lista de arquivos movidos (antigo → novo) para a IA se ajustar.**
**Migrations (dono, ~15:15 UTC):** `20261023`–`20261027` reservadas para a IA; migration nova da loja usa `20261028` ou depois
(registrado no `START_HERE.md` §10 do PR de documentação, `21b8b31`).

**A sessão da NUVEM conduz a fila desde 12:50 UTC**, a pedido do dono ("continue de onde parou"). **Sessão local: sem push
na `main` e nas branches da fila** (#25 `claude/r33-r57-trusted-ip`, #26 `claude/r72-quote-pending-view`,
#27 `claude/local-demo-docker`). Se a nuvem parar (créditos), siga a seção 3 a partir do estado real
no GitHub.

### Histórico: sessão local assumiu (2026-10-10 09:55 UTC)

A sessão na nuvem ficou **2 h sem nenhuma atividade no GitHub** (última: 07:46 UTC). A sessão LOCAL "Arquiteto chat
continuidade" (computador do dono) assumiu a fila a pedido do dono. **Se a sessão da nuvem voltar: não faça push nas
branches abaixo sem antes ler a seção 0 atualizada** — duas sessões escrevendo na mesma branch se atropelam.

- **Sem merge na `main` nesta retomada.** O dono foi dormir sem responder ao pedido de merge da sessão local; tudo fica
  "pronto para merge" e a decisão é dele de manhã (a trava do §1 continua sendo a regra quando ele autorizar).
- Estado conferido às 09:50 UTC: `main` = `afb71df` (#20, #21, #22, #11 integrados). #9 = `2085604`, CI verde, `main`
  incorporada. #13 = `48c378f` (teto de TENTATIVAS commitado), CI verde.
- O que a sessão local está fazendo: ver "Retomada local" no fim deste arquivo (atualizado a cada etapa).

## 1. Tarefa em andamento

**Missão da noite (autorizada pelo dono, 10/10, ~05:15 UTC):**
- fechar os pacotes de segurança;
- integrar o **Checkout Pro como ÚNICA forma de pagamento**;
- revisar tudo para trás;
- organizar, categorizar e padronizar a documentação;
- deixar a loja pronta para o dono rodar e testar no computador dele (Docker, `localhost`);
- tudo funcionando até a "etapa 2" do roteiro.

**Trava do merge (fonte única: `docs/START_HERE.md` §10, no PR #20; registrada também no comentário
https://github.com/santosvillalta/Infinity/pull/20#issuecomment-6095078800):** merge sem nova consulta dos PRs da fila
aprovada, **na ordem**, com CI verde no último commit, revisão independente com veredito APROVADO ou APROVADO COM
RESSALVAS e **nenhum achado BLOQUEANTE ou ALTA aberto** (na escala da skill `infinity-reviewer`: crítica = BLOQUEANTE;
CORREÇÃO OBRIGATÓRIA impede; BLOCKER DE PRODUÇÃO só com o bloqueio aplicado e registrado), e aprovação visual do dono
registrada no PR quando houver mudança visual. Fora disso, merge é decisão do dono.

**Agora (14:50 UTC):** `main` = **`3210e49`**. Integrados hoje:
- #20 (`a373155`);
- #21/R-71 (`afb71df`);
- #9/Checkout Pro (`2e85f6c`);
- #10 (`52038af`);
- #12 (`ec6b5df`);
- #13 (`0be6e18`);
- **#24/acompanhamento R-71 (`3210e49`)**.

| PR | Head | Revisão | CI | Próximo |
|---|---|---|---|---|
| [#25](https://github.com/santosvillalta/Infinity/pull/25) R-33/R-57 | `31ab4e5` (main `3210e49` integrada; 43/43 IP + R-71) | **revisão independente rodando** (2ª tentativa; a 1ª caiu no limite de uso do revisor) | rodando | veredito + CI → merge |
| [#26](https://github.com/santosvillalta/Infinity/pull/26) R-72 | `c6b25bd` (`151cf33` = achados 1–6 da revisão) | `9daf913`: APROVADO COM RISCO RESIDUAL DOCUMENTADO; conferência curta de `151cf33` pedida | rodando | **aprovação visual do dono** (8 capturas novas ~14:45 UTC) + conferência + CI |
| [#27](https://github.com/santosvillalta/Infinity/pull/27) demo Docker | `ca0e76e` | **revisão independente rodando** | rodando | veredito + CI → merge |

Demo validada no Docker real (nuvem): setup idempotente, app saudável, worker; fumaça no navegador (painel, pedido nº 7,
orçamento nº 1, health). `127.0.0.1` recusa orçamento (Origin) e o login do painel FUNCIONA (guia corrigido).

## 2. Feito e validado

**NOVA TAREFA DO DONO (~20:15 UTC) — "Entrar com o Google" para CLIENTES** (painel inalterado; Apple depois), na fila
**depois de R-87 e R-88**. OIDC Authorization Code + PKCE, `state` e `nonce`; ID token validado no servidor (assinatura,
`iss`, `aud`, `exp`); adapter atrás de porta em `src/integrations/auth/google`; usa `socialLogin.google` de
`config/customer-account.ts` (hoje `{ google: { enabled: false } }`), desligado por padrão e só aparece com credenciais
reais. Vínculo por `sub` em tabela própria (depois do 1º vínculo, entra pelo `sub`, nunca só pelo e-mail); e-mail com conta
existente só liga com `email_verified = true`. Só nome e e-mail (LGPD). Sessão igual à de hoje, auditoria e limites por IP
confiável. Migration `20261028`+ (a reserva 20261023–27 da IA já está no `START_HERE.md` §10 desde o #28 — confirmar no
PR). Rito completo + testes com provedor falso + item na prontidão + aprovação visual do botão (computador e celular) +
guia ao dono (cliente OAuth no Google Cloud, mesmo projeto do Gemini; URI local e do domínio; chave fora do repositório).
**PRs abertos (~20:20):** #30 R-52 (revisão: APROVADO PARA AVANÇAR; baixos corrigidos em `3ebc747`, re-revisão do delta);
#31 registro dos achados (revisão rodando); #32 R-82 (revisão rodando).

**REVISÃO DO SISTEMA (main `a401ea6`, ~19:40–20:00 UTC), 3 revisores:** pagamento = APROVADO COM RISCO RESIDUAL
DOCUMENTADO (condição: registrar); acesso e dados pessoais = BLOCKER DE PRODUÇÃO (A1, A2); prontidão = BLOCKER DE PRODUÇÃO
(readiness diz READY sem fiscal/backup/alertas — ALTA). Achados novos a registrar como **R-83 em diante** (a faixa 71–90
acaba no R-90; abrir bloco 91–110 para a `main`). **DECISÕES DO DONO (~20:10 UTC):**
- **A1** (checkout sem login com e-mail de conta confirmada altera a conta): nunca alterar a conta; o pedido aparece em
  "Minha conta" **marcado "feito sem entrar na conta", sem endereço, observação nem botão Pagar** (quem comprou paga pelo link).
- **A2** (sem teto acumulado de tentativas de código): **10 erros por e-mail e finalidade em 24 h**; depois nenhum código
  vale até a janela acabar (mensagem + WhatsApp); não emitir código novo a cada login quando já há um recente.
- **G3** (sessão vencida/desconhecida deixa o pedido sem saída): **por ora, cancelar e refazer**; documentar o procedimento
  real (ATENÇÃO: sessão `unknown` sem preferência hoje impede cancelar — registrar). Ação humana com prova fica para depois
  da homologação.
- **Ordem autorizada com o mesmo critério de merge:** (1) PR de registro dos achados; (2) bloqueios de produção P1–P4
  (readiness fiscal/backup/alertas; Checkout Pro recusa `homologation` em produção + scripts exigem `_test`; segredos na
  subida; cobrança direta BLOQUEADA); (3) A1, A2, G3 e G1 (G1 muda texto: aprovação visual do dono); (4) baixos.
Consolidação completa: `scratchpad/revisao-sistema-10-10.md` (enviada ao dono). PR #30 (R-52) aberto, revisão rodando.

**DECISÕES DO DONO (~19:45 UTC):**
1. **#27: manter** (integrado fora da ordem; não reverter).
2. **R-52: em PRODUÇÃO, recusar subir sem política de IP**, com mensagem que diga exatamente qual variável preencher; em
   desenvolvimento, testes e demonstração local nada muda. Implementação: guarda na inicialização do servidor web
   (`src/instrumentation.ts`), não no `parseEnv` (a readiness e os scripts precisam continuar rodando para relatar).
   Merge com o mesmo critério do R-82 (dito ao dono; ele pode reservar o merge para si).
3. **R-82: autorizado** com o critério de sempre (revisão independente sem BLOQUEANTE/ALTA + CI verde no último commit).
**Coordenação:** em paralelo, PR **#29** (melhorias visuais de UI/UX; aguarda aprovação visual do dono; mexe só em
telas/componentes, `tests/e2e/checkout.spec.ts` e cria `docs/UIUX_PREVIEW_INTEGRATION.md` NO TOPO de `docs/` — depois da
reorganização, deveria ir para `docs/03-funcionalidades/` com linha no índice `docs/README.md`; `check-doc-links.py` não
reclama, o padrão do índice sim) e a integração da **Infinity AI** (PR em rascunho, sem merge). A bateria final e a revisão do
sistema inteiro valem para a `main` atual (`a401ea6`); **antes do lançamento, refazer a bateria final depois que #29 e IA
entrarem.** Revisão do sistema: 3 revisores rodando desde ~19:40 (pagamento; acesso e dados pessoais; prontidão).

**17:08 UTC — #28 integrado (`a401ea6`). FILA APROVADA CONCLUÍDA** (#26, #27, #25, #28). Revisão de `45913d5`: CORREÇÃO
OBRIGATÓRIA (verificador de links com OK falso — só olhava algumas extensões; menções velhas em `.env*.example` e
`schema.prisma`; referências curtas `docs/0N` ambíguas; números sem base no R-73) → corrigido em `44e8cd0`; re-revisão
APROVADO PARA AVANÇAR; nota não bloqueante em `bf692b7`; CI verde. `docs/` agora é por categoria: índice `docs/README.md`
(tabela de movimentos), verificador `python3 scripts/dev/check-doc-links.py` (não roda no CI). O `CURRENT_STATE` da `main`
ainda diz "fila: só este PR" — atualizar no próximo PR.
**Próximos (ordem aprovada):** bateria final na `main` (regressão + revisão do sistema inteiro), painel e relatório. **Fora da
fila aprovada (merge só com o dono):** PR do R-82. **Decisões do dono pendentes:** #27 fora da ordem (manter/reverter); R-52.

**16:30 UTC — PR de documentação aberto: #28** (branch `claude/epic-hypatia-s4336i`, head `45913d5`). Revisão independente
rodando; CI. **`docs/` reorganizado por categoria** — PARA A SESSÃO DA IA (`claude/infinity-ai-integration`): depois do merge do
#28, ao trazer a `main`, o git segue as renomeações; referências NOVAS da branch da IA a `docs/<arquivo>.md` precisam do caminho
novo (tabela abaixo). Conferir com `python3 scripts/dev/check-doc-links.py`. Migrations aplicadas e `docs/evidence/` mantêm os
caminhos antigos de propósito. `docs/rollback/` e `docs/evidence/` não mudaram de lugar.

<details><summary>Movimentos (antes → agora, 42 arquivos)</summary>

| Antes | Agora |
|---|---|
| `docs/00-RECONCILIACAO.md` | `docs/01-negocio-e-dados/00-RECONCILIACAO.md` |
| `docs/01-ANALISE-DADOS.md` | `docs/01-negocio-e-dados/01-ANALISE-DADOS.md` |
| `docs/02-ARQUITETURA.md` | `docs/02-arquitetura/02-ARQUITETURA.md` |
| `docs/03-MODELO-DADOS.md` | `docs/02-arquitetura/03-MODELO-DADOS.md` |
| `docs/04-PLANO-IMPLEMENTACAO.md` | `docs/07-lancamento/04-PLANO-IMPLEMENTACAO.md` |
| `docs/05-DADOS-PENDENTES.md` | `docs/01-negocio-e-dados/05-DADOS-PENDENTES.md` |
| `docs/06-PRINCIPIOS-UX.md` | `docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md` |
| `docs/BUG_TRIAGE.md` | `docs/06-riscos-e-bugs/BUG_TRIAGE.md` |
| `docs/CHECKOUT_PRO.md` | `docs/04-pagamentos/CHECKOUT_PRO.md` |
| `docs/CORE_PLATFORM_MAP.md` | `docs/02-arquitetura/CORE_PLATFORM_MAP.md` |
| `docs/CURRENT_STATE.md` | `docs/00-comece-aqui/CURRENT_STATE.md` |
| `docs/HANDOFF_24B3.md` | `docs/08-historico/HANDOFF_24B3.md` |
| `docs/HANDOFF_25.md` | `docs/08-historico/HANDOFF_25.md` |
| `docs/HANDOFF_26.md` | `docs/08-historico/HANDOFF_26.md` |
| `docs/HANDOFF_26A.md` | `docs/08-historico/HANDOFF_26A.md` |
| `docs/HANDOFF_26C.md` | `docs/08-historico/HANDOFF_26C.md` |
| `docs/HOMOLOGACAO_LOCAL_RESULTADOS.md` | `docs/04-pagamentos/HOMOLOGACAO_LOCAL_RESULTADOS.md` |
| `docs/HOMOLOGACAO_R06.md` | `docs/04-pagamentos/HOMOLOGACAO_R06.md` |
| `docs/LAUNCH_READINESS.md` | `docs/07-lancamento/LAUNCH_READINESS.md` |
| `docs/NEXT_STEPS.md` | `docs/00-comece-aqui/NEXT_STEPS.md` |
| `docs/ORCAMENTO_MANUTENCAO_UX.md` | `docs/03-funcionalidades/ORCAMENTO_MANUTENCAO_UX.md` |
| `docs/PRODUCTION_ROLLOUT_PLAN.md` | `docs/07-lancamento/PRODUCTION_ROLLOUT_PLAN.md` |
| `docs/R-33_R-57_IP_CONFIAVEL.md` | `docs/05-seguranca/R-33_R-57_IP_CONFIAVEL.md` |
| `docs/R-71_ACESSO_PEDIDO.md` | `docs/05-seguranca/R-71_ACESSO_PEDIDO.md` |
| `docs/R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md` | `docs/05-seguranca/R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md` |
| `docs/REVERSIBILITY_POLICY.md` | `docs/05-seguranca/REVERSIBILITY_POLICY.md` |
| `docs/RISK_REGISTER.md` | `docs/06-riscos-e-bugs/RISK_REGISTER.md` |
| `docs/RODAR_LOCAL.md` | `docs/00-comece-aqui/RODAR_LOCAL.md` |
| `docs/SEC-01B_ORCAMENTOS_POR_EMAIL.md` | `docs/05-seguranca/SEC-01B_ORCAMENTOS_POR_EMAIL.md` |
| `docs/SEC-01_ORCAMENTO_PUBLICO.md` | `docs/05-seguranca/SEC-01_ORCAMENTO_PUBLICO.md` |
| `docs/SECURITY_BASELINE.md` | `docs/05-seguranca/SECURITY_BASELINE.md` |
| `docs/SECURITY_HARDENING_PLAN.md` | `docs/05-seguranca/SECURITY_HARDENING_PLAN.md` |
| `docs/START_HERE.md` | `docs/00-comece-aqui/START_HERE.md` |
| `docs/THREAT_MODEL_ADMIN.md` | `docs/05-seguranca/THREAT_MODEL_ADMIN.md` |
| `docs/admin-estoque.md` | `docs/03-funcionalidades/admin-estoque.md` |
| `docs/admin-precos.md` | `docs/03-funcionalidades/admin-precos.md` |
| `docs/admin-produtos.md` | `docs/03-funcionalidades/admin-produtos.md` |
| `docs/auth-admin.md` | `docs/03-funcionalidades/auth-admin.md` |
| `docs/banco.md` | `docs/02-arquitetura/banco.md` |
| `docs/carrinho.md` | `docs/03-funcionalidades/carrinho.md` |
| `docs/loja-publica.md` | `docs/03-funcionalidades/loja-publica.md` |
| `docs/seed.md` | `docs/02-arquitetura/seed.md` |

</details>

**16:30 UTC — #25 integrado (`13a6eee`)**: revisão independente (reiniciada às 15:55) APROVADO COM RISCO RESIDUAL
DOCUMENTADO; condição D (R-52 reescrito: sem `CLIENT_IP_SOURCE`, nenhum limite por IP funciona, loja e painel) em `c3f7da2`;
CI verde. Acompanhamento **R-82** (ligação do R-57 em `auth.ts` sem teste, guarda estático heurístico, rótulo da auditoria,
testes de pedido/frete do checkout) → PR próprio com revisão (toca autenticação). Decisão do dono registrada no R-52 e no
`CURRENT_STATE`: recusar subir em produção sem política, ou avisar no boot. Documentação recebeu a `main` (`51ec193`).
**Fila agora: só o PR de documentação** (reorganização de `docs/` + lista de movimentos aqui), depois R-82, bateria final.

**15:55 UTC — revisão do #25:** a revisão independente iniciada às 14:33 foi **interrompida às 14:35** e não voltou; os
relatos de "revisão rodando" depois disso estavam errados. Reiniciada às 15:55 sobre `90b0e8f` (mesmo pedido, atualizado
para a `main` `5defaf1`). Checagem de segurança armada para 16:52 UTC.

**15:45 UTC — #27 integrado (`5defaf1`)**: re-revisão APROVADO COM RISCO RESIDUAL DOCUMENTADO (R-81, registrado no
próprio PR em `1c96bd2`), CI verde. **Fora da ordem da fila:** entrou antes do #25 (ainda em revisão), o que a autorização do
`START_HERE.md` §10 não cobre. Conferido: #25 continua sem conflito com a nova `main`, e o guia do #27 não depende dos limites
por IP. Exceção informada ao dono; reverter só se ele pedir. Branch de documentação recebeu a `main` (`3dddb84`; R-81 uma vez,
estado atualizado). Fila agora: #25 → documentação.

**Desde 14:50 UTC:**
- **#26 integrado** (`da25036`): visual aprovado pelo dono (~14:55, registrado no PR), conferência APROVADA, CI verde.
- **Main `da25036` levada a #25 (`90b0e8f`, CI verde; 130/130 local), #27 (`2cb54b6`) e documentação (`93b4992`).**
- **#27:** a revisão (`ca0e76e`) deu CORREÇÃO OBRIGATÓRIA (A1: token real cobraria de verdade e o guia dizia o contrário;
  A2: CRLF no Windows; A3–A9: guia × código, foto, volumes, marcador). Corrigido em `1999980` e validado no Docker real,
  inclusive scripts em CRLF dentro da imagem. Re-revisão pedida ao mesmo revisor (`aed560868f183243c`).
- **Docs:** R-81 (demo não distingue token de teste × real), reserva de migrations da IA no START_HERE §10 (`21b8b31`).
- **Armadilha:** o cache de build do Docker encheu o disco (22 GB): `docker builder prune -af` depois de cada validação.

**Desde 14:15 UTC:**
- O processo da sessão reiniciou ~14:25 UTC (Postgres e `dockerd` caíram: `service postgresql start`; `nohup dockerd &`).
  O dono pediu para continuar e autorizou commit/push sem nova pergunta (~14:40 UTC).
- **#24 integrado** (`3210e49`): conferência de `89b6879` confirmou a condição; CI verde.
- **#26 `151cf33`:** item fixo da manutenção visível (`kind`), "Item do pedido", nota por estado, testes (4/4; o da
  manutenção falha em `8023d38`), `PROJECT_CONTEXT` §11g. Capturas: `scratchpad/r72-captura.spec.ts` +
  `scratchpad/r72-extra.ts` (copiar para `tests/e2e/zz-…` e `scripts/e2e/zz-…`, rodar e APAGAR); build com
  `NEXT_PUBLIC_SITE_URL=http://localhost:3200`, banco `infinity_r72_e2e_test`, e exportar `AUTH_SECRET`/`APP_ENCRYPTION_KEY`
  (sem eles o servidor do E2E não sobe).
- **Atenção (honestidade):** um comando que o dono recusou já tinha feito commit+merge locais na demo (`e9bc9d6`,
  `ca0e76e`); só o push não aconteceu. Foi enviado depois da autorização.
- **Demo:** cópia de validação `scratchpad/demo-validate2` (CA do proxy + `!.sandbox-ca.crt` no `.dockerignore`, só lá).

**Desde 13:20 UTC:**
- **#13 integrado** (`0be6e18`, merge commit; trava: fila #10 → #12 → #13, CI verde em `76ac833` com as 3 suítes E2E,
  revisão de `76ac833` APROVADO COM RESSALVAS só com baixas, visual aprovado no PR #12). Corpo do PR atualizado antes.
- **R-72 (#26):** `8023d38` — `publicQuoteView` em `quotes.service.ts` (o que o visitante escreveu só aparece com `sentAt`);
  `quote-card.tsx` ("Item descrito no seu pedido" + nota); teste `tests/db/r72-quote-pending-view.test.ts` (3 falhas antes,
  3/3 depois, `docs/evidence/r72/`); docs `R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md`, `RISK_REGISTER` R-72, UX. Suítes de
  orçamento 120/120. Capturas em `scratchpad/r72-shots/` (spec temporária fora do repo: `scratchpad/r72-captura.spec.ts`).
- **#24:** `c8a9185` (merge da main, limpo) + `1f52921` (teste estático: conta toda menção, exato por arquivo; prova
  `docs/evidence/r71/followup-guard-variants.log` — antes 10 de 15 desvios passavam, depois 0). Local 25/25.
- **#25:** `a4e77a2` (merge da main) + `1cfedf7` (docs: não está mais empilhado). Base trocada para `main`.
- **#24 `89b6879`:** a conferência de `1f52921` deu APROVADO COM RISCO RESIDUAL DOCUMENTADO com a condição de fechar ou
  registrar X1 (action nova via helper local) e X2 (assinar direto com `accessGrantMac`). Fechados no teste: exportações
  fixas (2 arquivos `"use server"` + `order-access.ts`) e contagem de `accessGrantMac`/`serverSecret`; 19 desvios pegos.
  Confirmação curta pedida ao mesmo revisor.
- **Acompanhamento do R-73 — decisão:** a trava no `payOrder` quebra 18 suítes antigas (os fixtures ligam
  `allow_unquoted_shipping` e pagam pedido "a combinar" pela cobrança direta). Proteger um caminho DESLIGADO (só Checkout
  Pro, decisão do dono) não vale reescrever 18 fixtures agora: vira **pré-condição para religar a cobrança direta**
  (registrar no `RISK_REGISTER` R-73 no PR de documentação; o teste pronto está em `scratchpad/r73f-payorder-test.ts.txt`).
  Rótulo "Grátis" do frete 0 de orçamento, dica do painel e nota das sessões antigas: também só registro + pergunta ao dono.
  `wt-r73` pode ser removido.
- **Demo Docker:** `wt-demo` tinha um cherry-pick vazio pendurado (`git cherry-pick --quit`); `aec9844` merge da main;
  `6753999` docs.
- **Armadilha nova:** o `git rerere` NÃO reaplicou a resolução quando refiz o merge com outro rótulo (`origin/main` ×
  `76ac833`); conferir sempre `grep -c '<<<<<<<'` antes do `git add` e comparar `git write-tree` com a árvore validada.
- **Armadilha nova 2:** worktree que recebe a `main` precisa de `pnpm prisma generate` + `prisma migrate deploy` no banco
  `_test` dele (as migrations do SEC-01B criam `quote_viewer_sessions`); sem isso o typecheck e os testes quebram.

**Desde 07:05 UTC:**
- **#20:** `9c2ec7c` (3 médias de texto da re-revisão: toda migration é alto risco; teste ANTES da correção; impacto e
  rollback ANTES de implementar; uma trava só) e `039e76a` (trava na escala da skill; `CURRENT_STATE` aponta o §10 como
  fonte única; regra do `CLAUDE.md` vale desde o merge, ajuste em PR próprio). Comentário com decisões e trava no PR #20.
  Corpo do PR #12: "Checkpoint 1 aprovado pelo dono em 10/10"; checkpoint 2 ("Minha conta → Orçamentos") fica para PR próprio.
- **#21:** `4e99f83` e `dc0286f` = merges do #20 (conflito só na linha R-71 do `RISK_REGISTER`, mantida a do #21).
- **#9 `eab562e`** (re-revisão de `30dbafb`): prazo mínimo do link 5 min (`minTermSeconds`) com mensagem "termina às
  HH:MM"; reserva VENCIDA mas ainda `active` é liberada e realocada (30 min) no início do pagamento
  (`allocateOrderStock(reserve, { releaseExpiredAt })`, mesma auditoria do job, nunca com cobrança viva); `opensAt` →
  `expiration_date_from`; página mostra a reserva mais curta; teste das ações monta o cookie com `addOwnedOrder` (compatível
  com o R-71). 348/348 nas suítes de pagamento/estoque/R-37/adapter. Evidência em `docs/evidence/checkout-pro-review/`.
- **Orçamento `f2d9caa`** (re-revisão de `b92ff10`): validação de itens/fotos antes da contagem; `peek`; mensagem com o
  tempo real; testes das ações (`tests/db/quote-actions.test.ts`); A1 com `pg_blocking_pids`. 126/126; CI verde.
- **Orçamento — em andamento (não commitado, `wt-quote`):** balde de TENTATIVAS (`config/quotes.ts`
  `attemptsPerIp` 30/h, `attemptsPerEmail` 15/h; `hitPublicQuoteAttempt` logo depois do schema, antes de qualquer banco);
  nova ordem: schema → tentativa → reenvio (devolve o número mesmo com a cota de criação esgotada) → `peek` da criação →
  validação → `hit` da criação → grava (orçamento e manutenção). Testes novos em `quote-review-fixes.test.ts`; docs R-72,
  UX §5, `PROJECT_CONTEXT`, SEC-01 (texto neutro sobre #20/#21).
- **R-33/R-57** (`wt-ip`, branch local `ip-trusted`, sem commit): 135/135 nas suítes afetadas.
- **Docker:** o achado MÉDIO da revisão (`.dockerignore`) já foi corrigido no `74bdb8f` (#22, merged).


**PR #20** (`c171be8`, `3464d4c`) — só documentação:
- `CURRENT_STATE` (fila de PRs, decisões);
- regra de faixas de IDs de risco: main ≤ R-41 · #9 R-42–R-50 · orçamento R-51–R-60 · IA R-61–R-70 · novos R-71+;
- **R-71 (HIGH)** registrado;
- B-08 marcado como corrigido;
- regra de timestamp de migration;
- regra permanente do dono no `CLAUDE.md`: **segurança e dinheiro vêm antes de prazo**.

**PR #21 R-71** (`1fee950` código, `6c322bf` docs):
- entradas do cookie `infinity_orders` = `<uuid>.<exp>.<hmac>` assinadas;
- `src/lib/access-grant.ts` (segredo + MAC, sem dependências de domínio);
- `config/customer-account.ts` → `orderAccess`.

Validação local (Linux):

| Verificação | Resultado |
|---|---|
| `r71-order-access.test.ts` | 8/8; os 2 de reprodução falham em `e8d483a` — evidência em `docs/evidence/r71/` |
| Vitest completo | 1251. Único timeout: `r37-review-blockers`, rodando junto com `next build`; isolado 22/22 ×3 |
| typecheck / lint | limpos (lint com 4 avisos antigos) |
| build | OK |
| E2E `main` | 108 + 3 pulados |
| E2E `endereco` | 6/6 |

**PR #22 Dockerfile** (`15f37b0` + `74bdb8f`), validado num daemon Docker real. Antes, nenhuma imagem montava e o worker não rodava. Correções:
- `corepack@0.31.0`, versão fixa;
- `COPY patches`;
- `DATABASE_URL` fictícia só no build;
- `mkdir -p public`;
- `COREPACK_HOME=/opt/corepack` legível;
- em `74bdb8f`: `.dockerignore` espelhando o `.gitignore` com `**/` (chaves, dumps, `.env` em subpastas, `.claude`, artefatos e `src/generated` fora do contexto) e `COREPACK_ENABLE_NETWORK=0`.

Revisão: APROVADO COM RESSALVAS. Ficaram para registrar como risco BAIXO (R-72+), no PR final de documentação:
- CI sem `docker build`;
- corepack instalado pelo registry (alternativa: Node 22.14+ fixado por digest);
- código da imagem gravável pelo usuário `app` (`--chown`);
- `.nvmrc` = 22 flutuante × imagem 22.12.0.

**PR #9** (meus commits sobre `5afe3d4`):
- `8160adb` — `PAYMENT_DIRECT_CHARGE_ENABLED` (padrão false): `payOrder` recusa no servidor; com o Checkout Pro mal configurado, falha fechada; telas usam `directChargeReady()`; prontidão `PAYMENT_PATH`; `MP_PUBLIC_KEY` só exigida com cobrança direta; `back_urls`/`auto_return` só com HTTPS (o Mercado Pago recusa `localhost`); testes `tests/db/payment-direct-off.test.ts` (6) e caso sem HTTPS em `mp-checkout-pro.test.ts`; suítes antigas ligam a cobrança direta via `tests/db/env-setup.ts` e Playwright `main`/`endereco`, e a suíte `checkout-pro` roda com ela desligada;
- `edf42a4` — `ops.test` de produção com o Checkout Pro ligado e contratos simulados;
- `51246ca` — docs (`CHECKOUT_PRO.md`, tabela de decisões).

Vitest completo nesta branch: 1425/1426. A falha era o `ops.test`, já corrigido: 17/17.

**Demonstração Docker** (`f9c977f`, branch `claude/local-demo-docker`):
- arquivos: `docker-compose.demo.yml`, `scripts/local/demo-setup.sh`, `.env.demo.example` (+ exceção no `.gitignore`), `docs/RODAR_LOCAL.md`;
- validado: imagens montam com o Dockerfile do #22; `setup` idempotente; app saudável; worker rodando jobs; teste de fumaça no navegador (`handoff/demo-smoke.cjs`) entrou no painel e criou o pedido nº 7.

**Trilho do orçamento — correções da revisão** (`b92ff10` na branch do #13; worktree local `wt-quote`, banco `infinity_quote_test`):
- **A1/R-56 (fechado):** `placeOrderFromQuote` trava a linha do orçamento (`FOR UPDATE`) e relê itens/preços dentro da
  transação; conversão repetida devolve o mesmo pedido (e-mail uma vez). Antes: pedido R$ 49,75 × orçamento R$ 0,01 e
  erro de índice único em conversão dupla.
- **A2/R-72:** `requestPublicQuote` (Origin + cota por IP confiável 20/h e por e-mail 5/h, `config/quotes.ts`
  `quoteRequestRate`); `requestPublicMaintenance` usa a MESMA cota; `/api/manutencao` passou a usar `rateLimitIpKey`
  (antes: 1º X-Forwarded-For, burlável) e devolve 429 para `rate_limited`.
- **A4:** `quote-access.ts` não desduplica antes da assinatura. **A5:** `src/modules/quotes/quote-admin-input.ts`
  (`seenQuoteStatus`, falha fechada sem `from`).
- Docs: R-50 → R-71 (linha removida; o R-50 é do #9), R-51/R-52 ampliados, R-56 fechado, R-58/R-59 novos, R-72 (faixa da
  `main`), `PROJECT_CONTEXT` §11g, `.env.example` `QUOTE_PUBLIC_ACCESS`, ordem dos rollbacks, seção 5 do
  `ORCAMENTO_MANUTENCAO_UX.md`; página `/orcamento` sem Prisma (`quoteRequestProduct`); `truncateAll` limpa
  `quote_viewer_sessions` e `access_code_verify_marks`.
- Provas: `tests/db/quote-review-fixes.test.ts` (8) + teste da rota em `maintenance.test.ts`; antes/depois em
  `docs/evidence/quote-review/` (antes: 3 falhas + rota burlável; depois: verde). Vitest completo 1165/1169 — as 4 falhas
  foram corrigidas/explicadas (rota; `marketplace` exige `APP_ENCRYPTION_KEY`, que o CI define).

**Integrando** (sessão `session_01Rqk6sPJsxFBe45qz4t78ZK`): o A-5 está correto (`32b77fe`/`5afe3d4`, CI verde run 38025548436). A sessão confirmou que não faz mais push até nova mensagem.

## 3. Próximos passos (em ordem)

1. ~~#24~~ integrado (`3210e49`).
2. **#25:** revisão independente (rodando). Se vier sem BLOQUEANTE/ALTA e o CI do `1cfedf7` estiver verde → merge. O ponto
   MÉDIO de desenho (sem política de IP) entra como risco documentado ou acompanhamento, conforme o veredito. Antes do merge,
   conferir se o #24 entrou (os dois mexem em `meus-pedidos/actions.ts`: o #25 troca `requestIp` por `trustedRequestIp`);
   se entrou, `git merge origin/main` no #25 e rodar de novo.
3. **#26 (R-72):** revisão independente (rodando) + CI + **aprovação visual do dono registrada no PR** → merge.
4. **Acompanhamento do R-73 → só no PR de documentação** (decisão de 14:10 UTC; ver seção 2). Itens:
   - (a) `assertShippingDefined` exportada de `payments.service.ts` e usada no `openCheckoutSession` (hoje inline) e no
     `payOrder`, logo depois da checagem de status. Teste ANTES já escrito no `tests/db/quote-checkout-pro.test.ts` (3º
     teste, falha no código atual: o `payOrder` cobrava sem o frete);
   - (b) pedido de orçamento com frete 0: `priceStatus "quoted"` em vez de `"free"` (a tela mostra "R$ 0,00", não
     "Grátis"); **visual**;
   - (c) painel: dica do frete ("vazio = a combinar; defina antes de virar pedido") e aviso na seção "Converter em pedido"
     quando o frete está vazio; **visual**;
   - (d) nota no `RISK_REGISTER` R-73 sobre sessões do Checkout Pro abertas antes da versão (na prática não existem: a
     produção nunca rodou);
   - (e) decisão do dono: exigir frete definido antes de ENVIAR o orçamento?
   Visual de (b)/(c): capturas para o dono antes do merge.
5. **Demo Docker:** `claude/local-demo-docker` (`f9c977f`) sobre a `main` final; `RODAR_LOCAL.md` com
   `http://localhost:3000` (não `127.0.0.1`: Origin) e linhas novas no roteiro (reserva vencida → nova separação de 30 min;
   orçamento → pedido → pagamento). PR, CI, merge; validar com Docker (subir `dockerd` de novo).
6. **PR de documentação:** reorganização (`docs-reorg/`); recontagem do resumo do `RISK_REGISTER` (R-51…R-59, R-72, R-73);
   riscos novos **a partir do R-74** (rascunho `scratchpad/docs-reorg/riscos-novos.md` usa R-73…R-79: RENUMERAR para
   R-74…R-80); inexatidões da revisão do #9 (fila sem a trava visual; "revisão visual pendente" no `CHECKOUT_PRO.md`);
   linhas velhas do `CURRENT_STATE`; caminhos `/home/user` em outras pastas de evidência; calibração do `minTermSeconds`.
7. **Regressão final na `main`** + **revisão do sistema inteiro** (2–3 revisores: pagamento ponta a ponta; acesso e dados
   pessoais; prontidão/produção).
8. Painel (`https://claude.ai/artifact/DWpK8rxJzrbK8pVNmKqfAq`) e relatório final ao dono (simulado × só a homologação real
   prova).

## 4. Decisões pendentes do dono
- **Visual do R-72 (#26):** 4 capturas enviadas ~13:58 UTC (pedido recebido × enviado, computador × celular). Merge só com a aprovação registrada no PR.
- **R-73 (e):** exigir o frete definido antes de ENVIAR o orçamento? Hoje a conversão exige; o cliente pode aprovar sem saber o frete e vê o total no Mercado Pago antes de pagar.
- **Fiscal (STAGE 27):** conversar com o contador sobre MEI (nota por tipo de cliente, limite de faturamento ML + site) antes da 27A.
- **Homologação real do Mercado Pago (R-06):** exige domínio público com HTTPS (webhooks reais). O teste local cobre só as contas de teste, com confirmação por consulta a cada ~2 min.
- **Estorno `unknown` preso:** definir o procedimento de liberação com prova positiva do Mercado Pago na homologação. Hoje fica reservado, que é o lado seguro.
- **Prazo do cookie de pedido** (90 dias, igual ao anterior): decisão de produto se quiser encurtar.
- ~~R-72 (resíduo)~~ — **decidido pelo dono em 10/10 (~12:50 UTC): fazer** o "aguardando análise" (§3 item 2).
- ~~Visual do #9~~ — **aprovado pelo dono em 10/10 (~12:50 UTC)**, registrado no PR #9.
- **IA:** estacionada (sequência aprovada pelo dono). Ao retomar: renumerar R-41–R-43 → R-61–R-63, restaurar o R-41 da main e renomear as migrations `ai_*` para datas depois de `20261022`.

## 5. Regras e limites seguidos
- `CLAUDE.md` (pt-BR, arquitetura modular, segurança primeiro, nada de seed destrutivo/reset fora de `_test`, sem atualizar dependências sem necessidade) e `PROJECT_CONTEXT.md` §5.
- **Merge:** só pela trava do §1 (CI verde no último commit + revisão independente sem BLOQUEANTE/ALTA aberto + aprovação visual registrada quando houver). Merge commit; nunca rebase/force-push em branch compartilhada; nunca pular, desligar ou colocar em quarentena um teste.
- **Pagamento: só Checkout Pro.** Estorno de Checkout Pro só no painel do Mercado Pago (A-10). Resultado desconhecido nunca vira "falhou" (fica reservado).
- **IDs de risco** pela faixa do trilho; **migrations** sempre posteriores à main e aos PRs abertos.
- Nunca pedir nem colar segredo em chat; `.env*` nunca versionado (exceções: `.env.example`, `.env.demo.example`).
- Esta branch: sem PR, sem merge.
- A sessão "Integrando" está parada a pedido desta. Avisar por `send_message` quando quiser que ela volte.

## 6. O que só estava na cabeça (comandos, armadilhas, hipóteses)

**Ambiente**
- **Banco local (nuvem):**
  - `service postgresql start`;
  - papel `infinity`/`infinity` (superuser);
  - bancos `infinity_store_test` (pasta principal), `infinity_cp_test` (worktree do #9), `infinity_demo_test` (Docker);
  - `.env.test` por worktree, com `DATABASE_URL`, `APP_ENV=test`, `NEXT_PUBLIC_SITE_URL=http://localhost:3200`, `SEED_ADMIN_PASSWORD=dev-only-change-me`.
- **Segredos para testes:** `export AUTH_SECRET=$(openssl rand -base64 32) APP_ENCRYPTION_KEY=$(openssl rand -base64 32)`.
- **E2E na nuvem:** `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm test:e2e` (o Playwright 1.51 não tem o próprio Chromium aqui). O build precisa existir antes (`DATABASE_URL=postgresql://nobody:nobody@127.0.0.1:1/none pnpm build` com `NEXT_PUBLIC_SITE_URL` igual ao do E2E).
- **Não rodar Vitest e `next build` ao mesmo tempo:** a disputa de CPU dá timeout de 5 s em `r37-review-blockers` ("fora de ordem…"). Isolado, passa.

**Docker na nuvem (só para validar)**
- `dockerd` iniciado à mão, em segundo plano.
- O Docker Hub funciona; o CDN do ECR é bloqueado.
- Os builds precisam da CA do proxy. Fazer isso **só numa cópia de validação**, nunca commitado: `COPY .sandbox-ca.crt` + `NODE_EXTRA_CA_CERTS` + `npm_config_cafile` no estágio `base`, antes do corepack.
- `apt-get` não funciona dentro do build (DNS do Debian). Por isso o OpenSSL não foi adicionado; o aviso do Prisma é inofensivo.

**Integrações e ambiente de teste do Mercado Pago**
- O Mercado Pago **não é alcançável** daqui (`api.mercadopago.com` bloqueado). O teste real com contas de teste só roda na máquina do dono.
- O Mercado Pago **não aceita `localhost` em `back_urls`**. Por isso o retorno automático só é enviado com HTTPS.
- Estorno por API com credencial de teste dá 401 (homologação de 02/10).
- **Prontidão:** o Checkout Pro em `production` fica BLOQUEADO até K1/K6 serem comprovados por mudança de código revisada, depois da homologação. É proposital.

**Armadilhas de código**
- **Ciclo de import:** não importar `customer-auth.service` a partir de `orders/order-access`. O caminho é pagamentos → `ops/readiness` → política de senha: `KNOWN_WEAK_PASSWORDS is not iterable`. Use `src/lib/access-grant.ts`.
- `.gitignore` é Latin-1: editar por bytes, não como UTF-8.
- O trilho do orçamento define `accessGrantMac` em `customer-auth.service`. O merge de teste com o R-71 mesclou sozinho; só o `RISK_REGISTER` conflitou.

**Testes (descobertos nesta etapa)**
- `*.log` está no `.gitignore`: evidência em `docs/evidence/**` entra com `git add -f` (já sanitizada: sem caminhos do
  sandbox, sem segredos).
- `tests/db/setup.ts` `truncateAll` lista as tabelas À MÃO: tabela nova sem FK para uma tabela da lista sobra entre
  execuções (foi o caso de `quote_viewer_sessions`). Rodar uma suíte 2× seguidas revela isso.
- Teste de limite por IP confiável na rota: muda `env.CLIENT_IP_SOURCE`/`TRUSTED_PROXY_HOPS` dentro do teste com
  `try/finally` (o `env` é lido a cada chamada de `clientIpPolicy()`).

**Documentação e demonstração**
- `docs/rollback/*.sql` e `docs/evidence/` **não podem mudar de lugar** (testes leem os rollbacks). O script de reorganização não os move.
- Demo: o `.env.demo` do dono precisa de `CHECKOUT_PRO_ENABLED=true`, `MP_ACCESS_TOKEN` (vendedor de TESTE) e `MP_EXPECTED_ACCOUNT_ID`, sem aspas. A caixa de e-mails de teste fica em `/dev/caixa-de-saida`. Contas fictícias em `docs/RODAR_LOCAL.md`.

**Hipóteses**
- O timeout do `r37-review-blockers` é só disputa de CPU: o CI passou.
- A Preferences API é "legada" (R-50 do #9); migrar para a Orders API trocaria só o adapter.

**Painel do dono:** `https://claude.ai/artifact/DWpK8rxJzrbK8pVNmKqfAq`. O fonte HTML está só na sessão da nuvem. Uma sessão local pode lê-lo com a ferramenta Artifact e republicar.

### Comandos úteis
```bash
# estado
git fetch origin && git log --oneline -3 origin/main
# atualizar este arquivo
git -C <worktree-do-handoff> add HANDOFF.md handoff && git commit -m "handoff: <etapa>" && git push origin claude/arquiteto-handoff
# links da documentação
python3 handoff/check-doc-links.py
# demonstração local (dono)
docker compose -f docker-compose.demo.yml up --build -d && curl -s http://127.0.0.1:3000/api/health
```

## Retomada local (sessão "Arquiteto chat continuidade", computador do dono)

| Hora (UTC) | Etapa | Resultado |
|---|---|---|
| 09:55 | Assumiu; conferiu `main`, #9 e #13 no GitHub | ver §0 |
| 10:00 | Conferência do #9 desde `eab562e` (só testes, docs e merges da `main`; conflitos só em docs, via `--remerge-diff`) | **APROVADO** — comentário no #9. CI do `2085604` já roda as 3 suítes E2E (`checkout-pro` 11/11): a suíte local não foi necessária |
| 10:02 | Conferência do teto de TENTATIVAS do orçamento (`48c378f`) | **APROVADO** — comentário no #13 (sem IP confiável fica só o balde por e-mail: é o R-52, já registrado) |
| 10:07 | PR de acompanhamento do R-71 (§3 5c) | **#24** (`claude/r71-followup`, base `main`): `VerifiedOrderId`, 5 testes de borda, nota do `ttlDays`, README da evidência. Local 24/24, typecheck/lint limpos. Falta revisão independente |
| 10:13 | R-33/R-57 refeito (a branch `ip-trusted` da nuvem se perdeu) | **#25** (`claude/r33-r57-trusted-ip`, base = branch do #13): antes 5 falhas, depois 6/6; suítes de IP 171/171; typecheck/lint limpos. Revisão de código da própria sessão (não independente): 2 correções em `b79010f`, 4 pontos para o revisor/dono no comentário do PR |
| 10:25 | Painel do dono atualizado (versão 3) | https://claude.ai/artifact/DWpK8rxJzrbK8pVNmKqfAq |

**Armadilhas locais (Windows):** não rodar duas suítes de banco ao mesmo tempo no MESMO banco (`truncateAll` de uma apaga a outra; usar um banco por rodada). `ops.test` tem 2 falhas só no Windows (regex com `
` × CRLF; `export.sh` com caminho do Windows) — o CI Linux é a referência. Postgres local da retomada: container `infinity-arq-pg`, porta 5440, bancos `infinity_store_test` e `infinity_quote_test`.

**Próximo (depende do dono):** autorizar merge do #9 → integrar o trilho do orçamento (§3 item 4) → #25 (base → `main`) → #24 → demo (§3 item 6) → documentação (§3 item 7) → regressão final (§3 item 8).

Plano desta retomada (sem merge):
1. Conferência curta do #9 desde `eab562e` (só testes + docs + merges da `main`) e suíte E2E `checkout-pro` local no
   `2085604` — o CI roda só `main` + `endereco`, então o `checkout-pro` com o R-71 ainda não foi provado.
2. Conferência do revisor sobre o teto de TENTATIVAS do orçamento (`48c378f`).
3. PR de acompanhamento do R-71 (§3 5c), a partir da `main`.
4. Refazer o rascunho R-33/R-57 (a branch `ip-trusted` ficou só na nuvem e se perdeu).
5. Relatório da manhã ao dono + painel.
| 12:50 | (nuvem) Dono de volta: visual do #9 aprovado; R-72 "aguardando análise" decidido (fazer) | — |
| 12:58 | (nuvem) Merge do #9 pela trava (CI verde `2085604`, E2E 3 suítes, revisão APROVADO, visual registrado) | `main` = `2e85f6c` |
| 13:15 | (nuvem) Trilho integrado com a `main`: #10 `a9be917` (Vitest 1496/1496), #12 `9d8f7d0`, #13 `90f0062` (+ teste orçamento→Checkout Pro, auditoria das recusas) | CI e conferência do revisor rodando |
