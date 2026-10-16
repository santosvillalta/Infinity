# Handoff da coordenação (diário de 11 a 16/10/2026)

> [Índice da documentação](../../README.md) › **Histórico** › Coordenação

> **Registro histórico (sanitizado em 16/10/2026).** Diário vivo da coordenação: ordem de merge dos PRs, decisões do dono, travas e pendências. Mais recente no topo. Cópia de um documento de trabalho da coordenação: ids de sessão, links de artefatos do claude.ai e caminhos locais foram removidos (`<local>`, `<sessão>`); o conteúdo técnico e as decisões ficam. Não se reescreve — o estado vivo está em [`CURRENT_STATE.md`](../../00-comece-aqui/CURRENT_STATE.md) e [`NEXT_STEPS.md`](../../00-comece-aqui/NEXT_STEPS.md).

## 000. RETOMADA (15/10) — o limite do dono voltou
- Cron novo **<id da rotina>** (13,43) + keep_awake. Arquiteto e UI/UX retomados (mensagens com a ordem). **Docker Desktop do
  dono estava FECHADO** (runner fora): pedido ao dono para abrir. CI de dd9ed6c (#61) falhou em
  `tests/db/payment-reminder.test.ts` (Arquiteto corrige + R-119 + main); #59 DIRTY com def5eab (UI/UX incorpora).
- Pedido ao dono: **N** (e-mail do lembrete, 4 capturas enviadas). **L** (#59) depois da incorporação, numa galeria.
- Decisão da coordenação: "frete cobrado × frete real" no Financeiro = leitura nova só de soma (orders.shipping_cents),
  função pura + teste antes; /admin/custos passa a ler por serviço.

- 15/10 ~19h30: internet do PC caiu e derrubou Arquiteto e UI/UX → reanimados. **#59 aa5e4d4: PODE SEGUIR** (falta CI e
  "L" — galeria <link de artefato removido>). **#61 9096f39**: causa da falha do CI = trava do
  worker em src/jobs/runner.ts ("/runner/" casava com /actions-runner/ do CI) → nova src/jobs/entrypoint.ts; R-119;
  main def5eab. Revisão completa pedida (Opus), com atenção ao início do worker em Dockerfile/compose/scripts.

- 15/10 ~19h40: Docker voltou (runner no ar). "L sim" registrado no #59 (CI rodando). **Modelos (pedido do dono: a
  coordenação decide, sempre o mais barato sem comprometer):** UI/UX → **Sonnet 5.5** (telas); Arquiteto continua
  **Opus** ("Falar com o cliente" = acesso/dados pessoais; trocar para Sonnet em baixos/docs/manual); Revisor em Sonnet
  com subagente Opus nas revisões de dinheiro/acesso; Fable só na revisão final. Memória `politica-modelos` atualizada.

- 15/10 ~19h50: **Pedido do dono: e-mails com a identidade visual da loja** (layout único em templates.ts; migrar todos
  os e-mails; conteúdo/regras iguais; capturas claro/escuro para o "sim"). Na fila da UI/UX depois do Custos/Financeiro.

- 15/10 ~20h: **Pedido do dono: aviso de VENDA por e-mail para ele** (estilo "Prepare o pacote" do Mercado Livre, com a
  identidade da Infinity): ao virar PAGO, 1 e-mail para "E-mail para avisos de venda" (campo novo em Empresa) com itens,
  foto, prazo de despacho, frete, cidade/UF, botão para o painel; + aviso de nova solicitação de orçamento/manutenção
  (opção ligada por padrão; dono confirma). Na fila do Arquiteto depois do "Falar com o cliente" parte 1.

- 15/10 ~20h: **#61 9096f39 APROVADO COM RISCO RESIDUAL** (trava do worker ok; comentário 6203922839) → falta só o CI.

- 15/10 ~20h10: **Sessão nova "E-mails e avisos"** `<sessão>` (Sonnet; Postgres próprio
  `infinity-emails-pg` 5443; portas 3320–3339): layout único de todos os e-mails + aviso de venda/orçamento ao dono. Itens
  retirados das filas do Arquiteto e da UI/UX — **CORREÇÃO: o aviso de venda/orçamento ficou com o Arquiteto** (já tinha
  começado em claude/owner-sale-notice); a sessão de e-mails faz só o layout. **Pedido do dono: SEGURANÇA é pilar** → todas as sessões avisadas a usar
  as skills .agents/skills (reviewer, financial, visual, claude-handoff) e as bases (CLAUDE, AGENTS, PROJECT_CONTEXT,
  START_HERE, RISK_REGISTER). Memória `seguranca-pilar` criada. Riscos: R-117–R-118 (#59), R-119 (#61), R-120 (Falar com
  o cliente); próximo livre R-121 (a sessão de e-mails pede antes de usar). Migrations: 20261028170000 (Falar com o
  cliente); e-mails 20261028180000+.

- 15/10 ~20h30: **#59 MERGEADO → main = 2f7b49b.** Painel v33. CIs velhos de #61/#62/#63 cancelados (conflitos com o
  #59). **#61** incorporado pela coordenação em **13d5643** (LOW 45; bloco 111–130 com R-119, R-120 reservado, próximo
  R-121) → conferência curta pedida + CI. **#62** (Falar com o cliente, 58f6f44): conflito de CÓDIGO (admin-actions.ts,
  orcamentos page) → Arquiteto incorpora e registra no ACTION_IMPACT. **#63** (Custos/Financeiro, aa2261d): conflito em
  custos/page.tsx → UI/UX incorpora.

- 15/10 ~20h40: **#61 13d5643 PODE SEGUIR** (falta CI). A coordenação anterior (<sessão>) repassou dois pedidos do
  dono: (1) NF manual ("sobre o sebrae pode autorizar o lançamento das notas manualmente") → CONFIRMAR com o dono aqui
  antes de registrar; com o "sim": Arquiteto faz trava fiscal da prontidão aceitar declaração (data+responsável, formato
  BACKUP_RESTORE/ALERTS), R-39, LAUNCH_READINESS/NEXT_STEPS (Etapa 27 vira pós-lançamento), captura da tela de Status.
  (2) Pacote de docs (CURRENT_STATE, NEXT_STEPS, handoffs da coordenação em docs/08-historico/coordenacao/ sem dado
  sensível) → sessão E-mails e avisos (Sonnet), item 2.
  **CONFIRMADO pelo dono: "NF sim, é uma decisão minha"** (sem Sebrae) → item passado ao Arquiteto (depois do #62 e do
  aviso de venda) e à sessão de e-mails (NEXT_STEPS).

- 15/10 ~21h: **#64 aberto pelo Arquiteto** (aviso de venda/orçamento ao dono; 8978698; renderEmail + `footer`/`extra`;
  capturas em capturas\aviso-venda\) → revisão completa pedida (Opus; reviewer+financial+visual); correções voltam ao
  Arquiteto. Ordem do Arquiteto: #62 incorporar main (ainda DIRTY) → NF manual → parte 2. Sessão de e-mails avisada para
  manter `footer`/`extra` no layout. "Sim" do dono no e-mail do #64: pedir depois da revisão.

- 15/10 ~21h10: revisor achou no #64: `saveOwnerNoticesAction` (empresa/actions.ts) sem classificação no ACTION_IMPACT →
  vai quebrar com a main; esperar o veredito e mandar UMA correção ao Arquiteto (incorporar main 2f7b49b + classificar).
  **#65** (coordenação anterior, a pedido do dono): 3 skills novas (.agents/skills/infinity-secure-change,
  infinity-coordination, infinity-windows-dev) + linha no CLAUDE.md/AGENTS.md; só docs → revisão Sonnet pedida; merge pela
  trava (sem tela). Depois do merge: incluir secure-change (autores) e windows-dev (todos) nos briefs. graphify-out local
  está velho (01/10): regenerar no worktree antes de confiar.

- 15/10 ~21h20: **#65 0a8130e: CORREÇÃO OBRIGATÓRIA** (M-1, texto da trava na skill infinity-coordination §2) → autor
  (coordenação anterior) corrige. **#62 8f38317** pronto (main incorporada; ACTION_IMPACT support.staff_message; LOW 45
  com R-120) → revisão completa pedida (Opus; depois do #64). Arquiteto: agora #64 (main + ACTION_IMPACT) → NF manual →
  parte 2. CI do #64 cancelado (ia mudar).

- 15/10 ~21h40: **#65 corrigido em b257444** (M-1 + B-1..B-5) → conferência pedida. **Dono aprovou o plano de
  SEGURANÇA** ("pode criar"; quem pegar o painel não acessa a conta do MP). Distribuição: **skill
  infinity-security-review** → UI/UX (depois do #63); **B1 2FA TOTP + reautenticação nas ações críticas + expiração de
  sessão + e-mail de aparelho novo (R-02)** e **B3 plano de emergência + comandos que faltarem** → Arquiteto (depois do
  #64 e da NF; antes da parte 2); **B2 alertas por e-mail (R-23)** → E-mails (depois do layout; antes do pacote de docs).
  Logo depois, se der antes de abrir ao público: backup cifrado fora do servidor (R-04) e LGPD (R-08). Dever de casa do
  dono no painel: 2FA em GitHub, e-mail, Mercado Pago, domínio e hospedagem.

- 15/10 ~22h: o dono pediu que a COORDENAÇÃO escreva a skill de segurança (item tirado da UI/UX). **#66 aberto**
  (claude/skill-security-review, worktree `scratchpad/wsec`): .agents/skills/infinity-security-review/SKILL.md + linha
  no AGENTS.md; só docs; check-doc-links OK → revisão pedida (Sonnet). Depois do #65: incorporar a main e pôr a skill na
  linha de skills do CLAUDE.md. #65 voltou a ter CORREÇÃO OBRIGATÓRIA (1 frase; erro de origem do revisor) → autor corrige.

- 15/10 ~22h20: **Pedido do dono: vigilância contínua** — a cada etapa, anotar vulnerabilidades/possibilidades em
  `coordenacao\vigilancia-seguranca.md` (registro vivo V-1…) e atualizar as skills. Memória `vigilancia-continua`.
  Primeiros achados aplicados: V-3 (SPF/DKIM/DMARC) e V-4 (troca dos dados da Empresa) → #66 em **22a0d8f**; V-4 também
  → alerta na sessão de E-mails e reautenticação no Arquiteto (B1). #65 corrigido em 11409a1 → conferência pedida.

- 15/10 ~22h40: **graphify**: worktree dedicado `<local>/graphify-main` (HEAD destacado na
  main) com mapa novo (graph.json 11,8 MB, main 2f7b49b). Cron novo **<id da rotina>** inclui "depois de cada merge: checkout da
  main no graphify-main + `graphify update .`". Sessões orientadas a usar `--graph <graphify-main>/graphify-out/graph.json`.
  #64 em 61f2c4f (ACTION_IMPACT ok) → revisão em andamento; Arquiteto começou a NF manual.

- 15/10 ~23h: **#67 aberto** (Arquiteto — NF manual: trava FISCAL aceita FISCAL_MANUAL_INVOICE_DECLARED_AT/BY; R-39
  CRITICAL→HIGH; LAUNCH_READINESS; capturas capturas\nf-manual\) → revisão (Opus + security) pedida. Arquiteto confirmou
  por leitura: MP_ACCESS_TOKEN só no env, lido só pelos 2 adaptadores; nada em banco/settings/painel/log. Arquiteto
  começou o B1 (2FA). Fila do revisor: #64 (rodando), #62, #66, #65 (delta 11409a1), #67. UI/UX tinha feito e-mails em
  paralelo (só local, claude/uiux-emails) → parou; achados em coordenacao\HANDOFF_UIUX_EMAILS_ACHADOS.md repassados à
  sessão de e-mails, que deve regravar as capturas `depois`.

- 16/10 ~1h (UTC): CI do #61 estourou 60 min no E2E (PC sobrecarregado) → rerun; sessões sem build/E2E local até a fila
  baixar (V-13). **#67: CORREÇÃO OBRIGATÓRIA só de docs** (código da trava aprovado; M-1/M-2) → Arquiteto. **#68 aberto**
  (E-mails: identidade em 27 e-mails; 55012f2; e-mails de código/segurança sem contatos de Empresa para não ler o banco
  antes do envio) → revisão pedida; galeria para o dono depois; sugestão "Ver pedido" nos e-mails de pedido = perguntar ao
  dono. **#63** em 308ae18 (main incorporada) → revisão pedida.

- 16/10 ~1h20 (UTC): **#68 em 2a2eecd** (filtro do `extra` HTML: ponto sensível) → revisor avisado. **Numeração
  reservada:** R-121–R-124 = alertas (E-mails); R-125–R-128 = 2FA/plano de emergência (Arquiteto); próximo livre R-129.
  Campo `notifications.alerts_email` (vazio → e-mail de avisos de venda) aprovado.

- 16/10 ~1h25 (UTC): **#62 CI FALHOU** no E2E orcamento-admin.spec.ts:44 (strict mode: e-mail do cliente aparece 2× na
  tela do orçamento) → Arquiteto corrige antes do B1. CI do #67 cancelado (vai mudar com as MÉDIAs de docs). #61 em rerun.

- 16/10 ~1h30 (UTC): **PAUSA — limite de SESSÃO do dono em 1%.** Turnos do Arquiteto, E-mails e Revisor interrompidos
  (as mensagens na fila rodam quando voltarem). Abertos: #61 (CI em rerun), #62 (E2E falhou → Arquiteto), #63 e #68
  (CORREÇÃO OBRIGATÓRIA — ler os comentários 6205981718 e o do #68 e repassar às autoras), #64 (revisão?), #65 (delta
  11409a1 a conferir), #66 (revisão), #67 (MÉDIAs de docs → Arquiteto). Ao voltar: reanimar as sessões, repassar as
  correções do #63 (UI/UX) e do #68 (E-mails), e seguir a rotina (cron <id da rotina>).

- 16/10 ~8h30 (Brasília): **RETOMADA.** Dono: "pode voltar a fazer tudo, eu autorizo você a abrir o docker" (memória
  `docker-autorizado`). Contêineres das sessões ligados (arqlocal, uiux, emails). **#66 corrigido em f5794b7** (A-1:
  tokens do Mercado Livre digitáveis só-escrita; A-2; B-1 R-25; B-2 R-14/R-15; B-3 arquivos certos) → conferência. **#63:
  CORREÇÃO** (M-1 período anterior; M-2 frete "sobra" com custo desconhecido; P-1 mostrar linhas do frete sem mudar a
  regra; P-2 kit sem custo → **R-129**) → UI/UX. **#68: CORREÇÃO** (M-1 `extra` HTML cru → blocos estruturados; M-2
  contatos de Empresa em ~25 e-mails → painel de impacto + risco; M-3 ordem de merge com #61/#62/#64 = coordenação) →
  E-mails. **#64 CI falhou** e **#62** com correção local caf490f → Arquiteto. #65 CI falhou (Vitest cancelado) → ver
  depois da conferência. Próximo livre de risco: **R-130**.

- 16/10 ~8h50: **#66 f5794b7 APROVADO PARA AVANÇAR** (falta CI). **#62 77bf0ca**: teste corrigido (e-mail aparece 2× de
  propósito); mas a revisão completa (8f38317) pede **M-1** (conversa presa ao cliente da época), **M-2** (rollback
  expõe conversas; ensaiar) e **M-3** (equipe iniciando contato = vetor de golpe; mitigar) → Arquiteto, antes do #67 e do
  B1. **#64** e **#65**: CI caiu por "runner lost communication" (PC sobrecarregado) → rerun dos jobs falhos. Vigilância
  V-14 e V-15.

- **PENDENTE REGISTRADO (condição 3 do #67, revisão 6214710627):** Endurecer a declaração da nota emitida à mão —
  responsável com letras e tamanho máximo (hoje aceita 'TODO', 'null', '...' e caracteres de controle), data com piso
  `2026-10-15` e dia de Brasília, mais testes (dia inexistente, só o responsável, placeholder); evidência do SHA final com
  typecheck/build — PR próprio; dono: Arquiteto (B-1 a B-4 do #67; B-9 opcional no R-83_R-86). Entra na fila de baixos.
- 16/10 ~9h: **#67 632a9b4 APROVADO COM RISCO RESIDUAL** (falta CI; pendentes registrados acima; B-5 = escolha do dono
  "Pronto × Atenção" no "sim" visual). **#68 em f3de096** (M-1: `extra` retirado → blocos estruturados; M-2: R-121 +
  painel de impacto de Empresa; M-3 ordem: #68 antes de #61/#62/#64; B-5 muda o texto de "senha alterada") → conferência
  do delta pedida. Patch para o #64 usar blocos: `side-session-notes\...\PATCH_64_BLOCOS.md` → Arquiteto. Alertas usam
  R-122–R-124. Pergunta opcional ao dono: tirar os contatos de Empresa dos e-mails de estorno/reembolso até haver alerta +
  reautenticação (R-121).

- 16/10 ~10h: "O sim, Pronto" registrado no #67 (falta só CI). Decisões do dono: Frete "pode" (UI/UX); contatos fora dos
  e-mails de estorno (E-mails, no #68); botão "Ver pedido" (E-mails, depois dos alertas). **#69 aberto** (B1 2FA: login em
  2 passos, 2FA obrigatório para admin, recuperação, sessão no servidor 30 min/8 h, stepUp 5 min, break-glass
  `pnpm ops:admin-reset-2fa`, trava ADMIN_MFA; migration 20261028180000; **R-125 HIGH achado e corrigido** — sessão antiga
  via o painel depois da troca de senha) → revisão completa (Opus + security) pedida; capturas `capturas\2fa-painel\`.
  #68 f3de096: correção curta pedida → E-mails. #62: Arquiteto ainda não fez M-1..M-3 → lembrado (antes do B3). Vigilância:
  Arquiteto anotou V-16..V-19.

- 16/10 ~9h30: **#61 MERGEADO → main = a18a5d7** (lembrete de pagamento; árvore = 13d5643, já verde → CI da main
  cancelado). Painel **v34** (tarefas novas do dono: 2FA em GitHub, e-mail, Mercado Pago, domínio/hospedagem). CIs velhos
  cancelados: #68 f3de096, #64 61f2c4f, #69 1dcc6f5, #63 e411d80. Conflitos só no RISK_REGISTER resolvidos pela
  coordenação: **#69 → 6008b57**, **#63 → 0b8aa51** (linha do bloco 111–130 lista as reservas R-120..R-129; corrigido o
  "R-125 – R-124" do #69 para R-122 – R-124; próximo livre **R-130**). #68 tem conflito de CÓDIGO
  (notifications.service.ts) → E-mails incorpora junto com a correção curta e migra o lembrete para o layout novo. #62
  incorpora no push das M-1..M-3 (Arquiteto). Revisor avisado dos SHAs novos (delta = #61).

## 00. PARADA (12/10, ~3h de Brasília) — LER PRIMEIRO
O dono pediu para PARAR (limite de uso das sessões quase no fim).
- Rotina automática (cron <id da rotina>) **apagada**. Arquiteto e UI/UX foram **interrompidos** (stop) com uma mensagem de
  "PARE" na fila: ao rodar de novo, cada um escreve `HANDOFF_ARQUITETO_2.md` / `HANDOFF_UIUX_2.md` aqui e para. O
  Revisor só termina a conferência do #59 (39be60e..b02bd6b) e para.
- **main = def5eab.** Abertos: **#59** (painel de impacto; b02bd6b; conferência APROVADO COM RISCO RESIDUAL, N1–N7
  fechados — comentário 6118500521; falta "L" do dono numa
  galeria das capturas que mudaram, CI e merge); **#61** (lembrete de pagamento; dd9ed6c; renumerar para R-119; falta
  revisão completa + captura do e-mail para o "sim" + CI). Trabalho sem PR: "Falar com o cliente" (Arquiteto, parte 1
  em andamento — ver o handoff dele/branch) e Custos/Relatórios (UI/UX, mal começou).
- Para retomar: recriar o cron (seção 7), keep_awake, ler os handoffs das sessões, e seguir a fila: #59 → #61 → Falar
  com o cliente (2 partes) → Custos/Relatórios → Frete mais fácil (se o dono disser "pode") → baixos rodada 2 →
  bateria final + Fable 5.1 → Manual do dono. Demo desligada.

## 0. ATUALIZAÇÃO — coordenação nova (11/10, ~15h de Brasília / 18h UTC)
A coordenação nova (iniciada pela <sessão>) assumiu. Vale o que está aqui; as seções abaixo continuam valendo
onde não forem contrariadas.
- **#48:** a coordenação incorporou a main (só RISK_REGISTER: nota "Não entram" com R-102 e R-103; contagens MEDIUM 29 /
  LOW 39) em **c5fccb6** (worktree `scratchpad/m48` da coordenação nova). Falta a conferência da incorporação (revisor) e o
  CI. Aprovação do dono já registrada.
- **#54:** a revisão SAIU (17:23 UTC): CORREÇÃO OBRIGATÓRIA, 1 MÉDIA no item 2 (próxima ação ignora cobrança retida,
  disputa e estorno sem resultado). Vai para a UI/UX.
- **Conflitos (merge-tree com a main e7e4698):** #46, #48 e #53 só RISK_REGISTER (a coordenação resolve antes de cada
  merge); #52 tem conflito de CÓDIGO em `quotes.service.ts` e #51 em `.gitignore` (Arquiteto).
- **Ordem de merge planejada** (um RISK_REGISTER de cada vez, para não gastar CI): #44 → #48 → #46 → #53 → #52 → #51 →
  #54 → #55 → #45.
- **Sessões novas** propostas como cartões (o app não deixa a coordenação iniciar quando a tarefa veio de outra sessão; o
  dono clica para iniciar): Arquiteto (<tarefa>), Revisor no Sonnet (<tarefa>; fila: incorporação do #48, delta
  do #53, revisão do #45), UI/UX (<tarefa>; fila: correção do #54, atalhos de data, item 6 por último).
- **Negado pelo classificador:** CronCreate da rotina, keep_awake e `gh run cancel` dos jobs velhos. Pedido ao dono.
- **Pedidos ao dono:** A (#53), B (#54), C (#55, e-mail digitado errado), D (R-106(d)). Ver `lista-aprovacoes.md`.
- Capturas do #53 para o dono: `scratchpad/pr53-para-o-dono` da coordenação nova (cópias com nomes claros).
- **Respostas do dono (~15h15):** A (#53) e B (#54) aprovados e registrados; C1 no #55 (registrado e repassado ao
  Arquiteto); D (R-106(d)) sem resposta; "pode" → cron `<id da rotina>` (13,43), keep-awake, 7 jobs velhos cancelados (ficaram
  na fila só #44 b0c6e5e e #48 c5fccb6). Demo DESLIGADA.
- **Sessões iniciadas pelo dono:** Arquiteto `<sessão>`; Revisor (Sonnet)
  `<sessão>`; UI/UX `<sessão>`.
- **Etiqueta de envio (pergunta do dono):** hoje o site NÃO compra etiqueta. O dono compra no site do Melhor Envio (ou
  Correios), imprime o PDF, posta e registra transportadora + rastreio no pedido (seção Expedição) → e-mail "Pedido N
  enviado" com o código. `MelhorEnvioLogistics.capabilities = {track:false, reverseLabel:false}`; a devolução também é
  manual (pós-venda, modo manual). **Decisão E1 do dono:** manual no lançamento; registrar a integração futura com vários
  serviços de frete (Jadlog, Melhor Envio, Loggi, SEDEX etc.) no backlog pós-lançamento (pedido ao Arquiteto, baixos
  parte 3) e no painel.
- **D sim** (R-106(d)) registrado no #46. #48 PODE SEGUIR em c5fccb6 (CI rodando). #53 PODE SEGUIR em 2a50315 (falta
  incorporar a main → conferência curta → CI). #45 APROVADO COM RESSALVAS em d8131bc (6 BAIXA; falta CI e trocar a base
  para main depois do #44). Ordem: #48 → #44 → #46 → #53 (resolver o RISK_REGISTER de cada um só depois do merge
  anterior, para não gastar CI).
- **#52** 631a48a (Arquiteto incorporou a main; conflito de código em quotes.service.ts): conferência PODE SEGUIR.
  **#51** b6f6a15 (main + BAIXA-1/2/3): conferência pedida ao revisor (subagente Opus). Os CIs dos dois foram
  CANCELADOS pela coordenação, porque o #48 mexe no RISK_REGISTER (linha LOW) e os dois voltarão a ter conflito: depois do
  #48, a coordenação resolve o RISK_REGISTER de cada um na vez dele, pede a conferência da incorporação e roda o CI.
  Cadeia do RISK_REGISTER (um por vez): #48 → #46 → #53 → #51 → #52 → #55. O #44 (sem RISK_REGISTER) entra quando o CI
  passar.
- **~16h: #48 MERGEADO → main = ad53ffd.** Painel v22 publicado (script `scripts/painel-v22.cjs`). #46 incorporado pela
  coordenação em **7cea4f1** (worktree `scratchpad/m46`; RISK_REGISTER MEDIUM 28 / LOW 40 + README) → conferência pedida
  ao revisor, depois CI. #54 corrigido pela UI/UX em **c23eb0c** (MÉDIA-1, BAIXA-1/3/4) → "F sim" do dono registrado;
  conferência do delta pedida ao revisor; CI c23eb0c na fila. #51 b6f6a15: APROVADO COM RESSALVAS (3 BAIXA). #55: o
  Arquiteto empurrou 25fca8e (MÉDIA-1, BAIXAs, doc da ALTA-1, R-111) sem a mitigação C1; CI cancelado; ele faz C1 +
  textos da MÉDIA-2 no próximo push e aí pede UMA conferência cd698b6..head. Atenção: #52 e #55 mexem no getQuote →
  quem entrar por segundo terá conflito de CÓDIGO (Arquiteto resolve). UI/UX seguiu para os atalhos de data.
- **~16h20: #44 MERGEADO → main = cb6d591.** #45 trocado para base main (MERGEABLE; head d8131bc ainda sem CI — disparar
  na vez dele, p. ex. fechar/reabrir o PR, porque o run antigo foi cancelado). #46 conferência PODE SEGUIR em 7cea4f1
  (CI na fila). #55 head **ef42f5b** (C1 + MÉDIA-2 + main ad53ffd) → conferência única cd698b6..ef42f5b pedida; CI
  cancelado (vai re-conflitar no RISK_REGISTER depois do #46). **#56** (UI/UX, atalhos de período na lista de pedidos,
  head 42e9a1e) → revisão pedida; CI na fila. Pedido ao dono: **G (#55) e H (#56)** na página
  <link de artefato removido> (fonte `scratchpad/aprovacoes-gh`). Painel ainda na v22 (atualizar
  com o #44 no próximo merge).
- **#54 c23eb0c:** conferência APROVADO COM RESSALVAS (6 BAIXA). Condições: CI (rodando), "F sim" (ok), registro de
  BAIXA-B, BAIXA-E e resíduos 2 e 3 (feito no PR, comentário 6112831033; Arquiteto registra como R-112+ nos baixos parte
  3). Pronto para merge quando o CI de c23eb0c ficar verde. Painel v23 publicado. CI da main cb6d591 cancelado (as
  próximas rodadas de PR cobrem).
- **~17h35: Arquiteto e Revisor pararam por limite (reset 17h30) e foram reanimados.** "g sim, h sim" registrados (#55,
  #56). **MERGEADOS: #46 (31147d0), #54 (b2b4e88), #56 → main = 87bf067.** CI da main 87bf067 rodando (deixar: é a
  integração dos três). **#53** incorporado pela coordenação em **dfe46d6** (worktree `scratchpad/m53`; MEDIUM 28 / LOW
  40) → conferência pedida ao revisor + CI na fila. **#45**: CI disparado por `gh workflow run ci --ref
  claude/placeholder-brand-offer` (d8131bc; não mexe em RISK_REGISTER). Painel v24 publicado. Próximos: #53 → #45 →
  #51 → #52 → #55 (#51/#52: RISK_REGISTER pela coordenação; #55 depois do #52 → conflito de código no getQuote, Arquiteto).
  UI/UX parada (done): só volta para o item 6 (estilo de link) quando o resto entrar.
- ~17h55: **#53 dfe46d6 PODE SEGUIR** (falta só CI, na fila). **#55 ef42f5b APROVADO COM RESSALVAS** (7 BAIXA N-1..N-7;
  conflita com a main no RISK_REGISTER — resolver na vez dele, depois do #52 por causa do getQuote; aí conferência da
  incorporação + CI).
- ~18h: CI da main 87bf067 VERDE. **#57 aberto pelo Arquiteto** (baixos parte 3, head 96ac7bb: R-114 aviso no
  "Cancelar" com retida, BAIXA-A lock_timeout, R-112..R-115 LOW 40→44, POS_LANCAMENTO.md, política de modelos) →
  revisão completa pedida; CI cancelado (re-conflita depois do #53); "I" pedido ao dono. Arquiteto seguiu para
  "Entrar com o Google" (chave desligada; doc antes). Cadeia do RISK_REGISTER: #53 → #51 → #52 → #55 → #57.
- ~18h40: "I sim" registrado (#57). **#53 MERGEADO → main = ca4462a.** Painel v25. **#58 aberto** ("Entrar com o
  Google" atrás de chave desligada, head b3dad53; R-116; fecha R-106 c) → revisão completa de segurança (Opus) pedida;
  CI cancelado; "J" pedido ao dono (capturas `capturas\google\`; LEIA-ME tem os 3 passos para ligar). **#52**
  incorporado pela coordenação em **e136392** (MEDIUM 28 / LOW 41) → conferência pedida + CI. **#51** tem conflito de
  CÓDIGO (customer-session.ts, imports) → Arquiteto incorpora. Arquiteto: bateria final só depois dos merges.
  Nova ordem: #45 (CI rodando) → #52 → #51 → #55 (Arquiteto incorpora: getQuote) → #57 → #58.
- ~18h55: "J,sim" registrado (#58). **#57 96ac7bb: APROVADO COM RESSALVAS com 1 MÉDIA** (o "não envolve dinheiro"
  continua no pós-venda com retida; R-114 superestima a cobertura) → Arquiteto corrige depois do #51 (pode haver
  captura nova para o dono). CI da main ca4462a cancelado (árvore = dfe46d6, já verde).
- ~19h: **#52 e136392 PODE SEGUIR** (falta CI, na fila). **#51**: Arquiteto incorporou a main em **a9cdccd** (conflito de
  código em customer-session.ts resolvido por ele); CI cancelado e conferência AINDA NÃO pedida: depois do #52 entrar, a
  coordenação incorpora a main de novo (só RISK_REGISTER) e pede UMA conferência b6f6a15..head novo.
- ~19h40: **#45 MERGEADO** (CI verde via workflow_dispatch, run 38172827266; só mensagens de recusa no padrão aprovado
  no #44) e **#52 MERGEADO → main = f3364a5.** Painel v27. **#51** incorporado de novo pela coordenação em **91e2f1d**
  (LOW 37; R-98 do PR, R-99 da main) → conferência única b6f6a15..91e2f1d pedida + CI. **#55**: vez dele → Arquiteto
  incorpora a main (getQuote). Restam: #51, #55, #57 (MÉDIA-1 em correção), #58 (revisão de segurança).
- ~19h50: **#58 b3dad53: CORREÇÃO OBRIGATÓRIA** (ALTA-1 pré-sequestro por cadastro legado não confirmado — o Google
  comprova a linha e mantém a senha de quem a criou; MÉDIA-1 adaptador real sem teste; MÉDIA-2 rollback de incidente) →
  Arquiteto corrige depois de incorporar a main no #55. **#57 corrigido em 6b534b4** (MÉDIA-1 + BAIXAs; merge da main
  ca4462a dentro) → conferência do delta pedida; "K" pedido ao dono (capturas 1, 3, 4); conflito de docs com f3364a5 →
  a coordenação resolve na vez dele (depois de #51 e #55).
- ~20h05: "K sim" registrado no #57. **#51 91e2f1d PODE SEGUIR** (CI na fila; CI da main f3364a5 rodando — deixar, é a
  integração do #45, testado só na branch). **PAINEL DE IMPACTO EM TODAS AS AÇÕES (pedido do dono):** existe
  `ImpactPanel` + `config/admin-actions.ts` (21 ações definidas; ~12 com painel). Pedido à UI/UX: fase 1 = levantamento
  de todas as ações + textos a partir do código em `coordenacao\impacto-acoes.md` (sem push); fase 2 (com OK da
  coordenação) = PR com o painel em todas, teste que obriga toda ação sensível a ter entrada, capturas para o "sim" do
  dono, revisor confere os textos (financial). Também alimenta o Manual do dono.
- ~20h15: **#55** incorporado pelo Arquiteto em **f824558** (getQuote mesclou sozinho; MEDIUM 29, LOW 41). CI cancelado:
  depois do #51 a coordenação incorpora de novo (docs) e pede UMA conferência ef42f5b..head novo. Arquiteto → #58.
- ~20h: **#58 corrigido em bcda675** (ALTA-1, MÉDIA-1/2, BAIXAs) → conferência do delta b3dad53..bcda675 pedida
  (depois do #57). **Painel de impacto — fase 1 pronta:** `coordenacao\impacto-acoes.md` (104 server actions; 80
  sensíveis; 13 com painel; 5 textos atuais errados A1–A5, dois de dinheiro). OK dado para a fase 2, que começa só
  depois do merge do #57 e do #55 (mesmo config/páginas) — AVISAR A UI/UX quando os dois entrarem.
- ~20h10: **#57 6b534b4 APROVADO COM RESSALVAS** (MÉDIA-1 fechada; 5 BAIXA de texto/doc). Falta: incorporar a main na
  vez dele (docs) + conferência curta + CI. CI do #58 bcda675 cancelado (vai re-conflitar); conferência do #58 pedida.
- ~20h30: **#51 MERGEADO → main = 358bcc6.** **#55** incorporado de novo pela coordenação em **a576565** (MEDIUM 29 =
  28 + R-111; LOW 37) → conferência única ef42f5b..a576565 pedida + CI. Próximos: #55 → #57 (docs pela coordenação) →
  #58 (conferência do delta rodando). Depois do #55 e do #57: avisar a UI/UX para a fase 2 do painel de impacto.
- ~20h40: **#58 bcda675 APROVADO COM RESSALVAS** (ALTA-1 fechada; MÉDIA-1/2 fechadas com ressalva; 6 BAIXA; nenhum
  arquivo de tela mudou → "J,sim" vale). Falta: incorporar a main na vez dele (docs, depois do #55 e do #57) + conferência
  curta + CI.
- ~21h30: **#55 MERGEADO → main = f2f238e.** **#57** incorporado pela coordenação em **ed1dfa1** (MEDIUM 29, LOW 41,
  bloco 111–130 com R-112..R-115, próximo livre R-116) → conferência pedida + CI. Último: **#58** (usa R-116 → na vez
  dele, renumerar? NÃO: R-116 é dele; atualizar "próximo livre" para R-117). Depois do #57: avisar a UI/UX (fase 2).
- ~22h: **#57 MERGEADO → main = b0f6718.** Painel v30. **#58** incorporado pela coordenação em **d0b53e7** (MEDIUM 29,
  LOW 42, R-116, próximo livre R-117) → conferência pedida + CI. **UI/UX avisada: fase 2 do painel de impacto começou**
  (PR novo a partir de b0f6718). Depois do #58: atualizar a DEMO (pedido do dono) e chamar o Arquiteto para a bateria
  final (rodada 2 dos baixos antes, se ainda fizer sentido).
- ~22h40: **#58 d0b53e7 PODE SEGUIR** (CI rodando). **#59 aberto pela UI/UX** (painel de impacto, head 8425122, 35
  arquivos, mexe no RISK_REGISTER) → revisão completa pedida (Opus; textos × serviços); CI cancelado (re-conflita depois
  do #58). Capturas: `capturas\impacto\` (34 telas, 13 MB) → depois da revisão, montar uma página-galeria para o "L" do
  dono (como a de G/H).
- ~23h30: **#58 MERGEADO → main = f40dc78. LOTE COMPLETO** (#44, #45, #46, #48, #51–#58). Painel v31 (atenção: regex
  de string do painel tem de aceitar `\"` — use `(?:[^"\\]|\\.)*`). **Demo sendo atualizada** para f40dc78 (pedido do
  dono). Aberto: **#59** (painel de impacto, em revisão). Próximo: depois do #59 → chamar o Arquiteto para rodada 2 dos
  baixos (sobras de #51/#52/#53/#55/#57/#58) e bateria final + Fable 5.1 + Manual do dono.
- ~23h40: **DEMO ATUALIZADA** para f40dc78 (saudável; aberta no navegador ao lado). Desligar quando o dono terminar de
  olhar (`docker compose -f docker-compose.demo.yml stop` em demo-loja), porque atrasa o CI do #59.
- ~0h: CI da main f40dc78 VERDE. **#59 8425122: CORREÇÃO OBRIGATÓRIA** (3 textos que levam a decidir errado — pedido,
  expedição, devolução — e outros I/O na tabela da revisão) → UI/UX corrige + incorpora a main f40dc78 num push só.
- ~0h40: **#59 corrigido em 39be60e** (2 pushes; main f40dc78 incorporada; CI VERDE) → conferência do delta pedida.
  Depois: página-galeria das capturas para o "L" do dono. Dono perguntou se "Solicitar avaliação" funciona: a
  coordenação testou na demo (fluxo completo, pedido de teste #1 criado só no banco da demo) e funcionou; pedido ao dono
  dizer onde falhou. Demo LIGADA até o dono avisar.
- ~1h10: **Bug do dono na demo:** "Solicitar avaliação" (manutenção, etapa 4) no PC "atualiza e não sai da página".
  Reproduzido o envio com os dados dele + contato válido: funciona. Causa provável: erro de contato (ou do servidor)
  aparece no topo da etapa/form, fora da tela; o submit não rola nem foca. Pedido à UI/UX: PR novo pequeno (rolar/focar
  o primeiro erro + aviso junto do botão; mesmo padrão no orçamento/checkout) com capturas para o "sim" do dono.
  Pedido #8 do dono existe (aguardando pagamento: a demo não tem pagamento online) → está em "Pedidos", não em
  "Operação de hoje → A enviar" (só pagos). Pedidos de teste criados pela coordenação no banco da demo: manutenção #1 e
  #2 (fictícios, @exemplo.com).
- ~1h20: **Decisão "A" do dono: lembrete de pagamento** (1 e-mail ~10 min antes de vencer a reserva; só sem cobrança em
  andamento; idempotente) → Arquiteto, PR novo com rito completo; captura do e-mail para o "sim" do dono.
- ~1h30: **Pedido do dono: conversa com o cliente a partir do orçamento** ("Pedir informações ao cliente" → caso de
  Atendimento ligado ao orçamento; e-mail SEM o texto da mensagem; acesso por código sem conta; aviso C1; limite de
  e-mail: 1ª mensagem + no máx. 1 a cada 12 h se o cliente não viu/respondeu). Na fila do Arquiteto, depois do lembrete
  de pagamento. Regras definidas pela coordenação; o dono foi avisado e pode mudar. **Ampliado pelo dono:** "Falar com
  o cliente" em TODAS as telas com cliente (orçamento, pedido, pós-venda, devolução/estorno) — serviço único no módulo
  support + componente único; pode vir em 2 PRs. **E bem separado no Atendimento** (origin próprio; abas "Abertos pelos
  clientes" × "Iniciados pela loja" + filtro por vínculo; uma conversa por entidade; vínculo em destaque).
- ~1h40: Dono achou **Frete** confuso → explicado (CEP de origem, retirada, Melhor Envio principal, tabela própria
  opcional, testar); proposta de página mais fácil aguardando "pode" do dono. Dono pediu **Custos e Relatórios** no
  visual do painel e "com mais coisa" → na fila da UI/UX (depois da correção do erro fora da tela), só lendo dos serviços
  existentes; capturas para o "sim".
- ~1h30 (04:27 UTC): **#59 39be60e: APROVADO COM RISCO RESIDUAL, condicionado** (M1–M3 fechados; 7 BAIXA N1–N7; B9/B11/B14
  parciais sem registro). Pedido à UI/UX: corrigir N1/N2 + registrar resíduos num push → conferência curta → galeria
  para o "L" do dono → merge.
- ~2h (05:00 UTC): **#60 aberto** (UI/UX: erro do formulário à vista do botão; c7b6ba6) → revisão pedida; CI rodando.
  **#61 aberto pelo Arquiteto** (lembrete de pagamento). Numeração combinada: #59 = R-117–R-118; #61 → R-119 (Arquiteto
  renumera); "Falar com o cliente" = R-120+ (2 partes; usa o catálogo atual e registra no ACTION_IMPACT depois do #59).
- ~2h05: **Demo DESLIGADA** a pedido do dono ("pode tirar a loja do ar").
- ~2h40: "M,sim" → **#60 MERGEADO → main = def5eab.** **#59** corrigido em b02bd6b (código fad2fe8: N1/N2 + resíduos)
  → conferência curta pedida; depois galeria para o "L". **#61** (lembrete, dd9ed6c) CI rodando; o Arquiteto avisa para
  revisão + captura do e-mail. UI/UX segue para Custos/Relatórios.
- ~2h50: **o dono foi dormir.** Durante a noite: merges só do que passar na trava SEM precisar de "sim" novo; o que
  precisar de "sim" (L do #59, e-mail do #61, telas do "Falar com o cliente" e de Custos/Relatórios) fica juntado em
  `lista-aprovacoes.md` para a manhã. Pendência opcional do dono: "pode" para simplificar a página de Frete.
- **MANUAL DO DONO (pedido do dono, 11/10 ~19h10; no painel v26):** no fim de tudo, depois da bateria final, um manual
  completo de funcionamento do site, bem estruturado e fácil de consultar — sobretudo QUANDO ESTORNAR OU NÃO: reembolso,
  cancelamento antes/depois do envio, desistência a caminho (R-103, F=2), devolução/arrependimento, cobrança retida,
  disputa, estorno sem resposta, orçamento, frete/etiqueta (E1). Plano: o Arquiteto escreve a partir do código final
  (tabela por situação: o que aconteceu / o que o site fez / o que o dono faz / estornar sim ou não / onde clicar), o
  revisor confere contra o código (skill financial), e a coordenação publica como página com índice e busca (artifact)
  + cópia no repo (docs). Já está na fila do Arquiteto como último item antes do relatório final.
- **Demo:** o dono pediu para atualizar a demonstração UMA vez, quando o último pacote do lote entrar (#44, #46, #54,
  #53, #51, #52, #45 e #55). Até lá, fica desligada. Depois de atualizar (seção 7b), avisar o dono com o endereço.

Escrito pela sessão de coordenação "Arquiteto chat continuidade" (<sessão>). O dono pediu
para trocar as sessões longas por novas, para economizar tokens. A coordenação nova lê este arquivo e continua **do mesmo
jeito**.

## 1. Quem é o dono e como falar com ele
- Eduardo, dono da Infinity Technology (peças de painel de LED). É **leigo** em tecnologia e **MEI**,
  vende para pessoa física, não tem contador, faz tudo sozinho e quer **custo mínimo**.
- Responder **sempre em português do Brasil**, em linguagem simples: explicar o que muda para a loja ou para o cliente, sempre
  com recomendação e o porquê, e transformar decisões técnicas em perguntas de sim/não.
- **Pedido permanente:** a cada etapa concluída (merge na main, frente que termina, decisão que muda o plano), atualizar o
  Painel da Infinity e mandar o link (seção 6).
- As memórias do projeto (`<local>/.claude/projects/...infinity-store/memory/MEMORY.md`) carregam sozinhas e valem:
  idioma, perfil, política de modelos, direito de arrependimento, delegação, painel etc.

## 2. Regras que não mudam
- **Trava de merge** (START_HERE §10). Merge só com as quatro condições:
  - (a) CI `verify` verde no SHA atual do head;
  - (b) revisão ou conferência de delta independente cujo SHA final seja **exatamente** o head, sem BLOQUEANTE nem ALTA;
  - (c) aprovação visual do dono registrada no PR, quando a tela muda;
  - (d) sem conflito.
- **Aprovação do dono:** nunca registre aprovação sem um "sim" explícito dele para aquele item. O classificador de segurança
  bloqueia aprovação "por delegação". Junte os pedidos numa lista curta com recomendação (ele responde "A sim, B sim…").
  Registre cada aprovação como comentário no PR ("Aprovação visual do dono — registrada pela coordenação"), com a frase dele.
- **O dono delegou:** "faça tudo que não precisar da minha aprovação". Prioridade, ordem e decisões técnicas sem efeito na
  tela ficam com a coordenação. Com o dono ficam: dinheiro, contas e senhas dele, decisões fiscais ou legais com risco,
  qualquer coisa irreversível e toda tela nova.
- **Política de modelos:** Opus 5.5 no trabalho e nas revisões normais; Sonnet 5.5 em revisões simples; **Fable 5.1 só na
  revisão final de dinheiro e segurança** antes do lançamento.
- **Lei:** quem compra sem conta precisa conseguir cancelar, trocar e devolver pelo site (CDC art. 49; Decreto 7.962/2013
  art. 5º). Nunca recomende tirar esse caminho.
  - Decisão do dono (F=2): estorno do arrependimento **quando o produto voltar**. A coordenação recomendou o contrário; o
    risco foi aceito e registrado no #48.
- Não pedir nem aceitar credenciais no chat; elas vão só no `.env`, pelo próprio dono.
- A **Infinity AI** (PRs #15, #17, #19, #23) está **PAUSADA** a pedido do dono. Não mexer.

## 3. Como o trabalho anda
- **CI:** roda de graça num **runner self-hosted no PC do dono** (contêiner `infinity-ci-runner`, label `infinity-local`,
  variável do repositório `CI_RUNNER`; documento `docs/00-comece-aqui/CI_LOCAL.md`).
  - Precisa do Docker Desktop aberto.
  - O GitHub **não segue a ordem de chegada** com esse runner. Se um job velho ficar preso na fila, use `gh run cancel` e
    depois `gh run rerun`.
  - Um job dura ~25–35 min. Peça às sessões **um push por rodada** e que rodem **só as suítes afetadas** localmente.
  - PR empilhado em branch antiga roda na máquina paga e falha por "billing". Troque a base para main ou incorpore a main.
- **Merges: a coordenação faz.**

  ```
  gh pr merge N --repo santosvillalta/Infinity --merge --match-head-commit <SHA completo> --subject "Merge PR #N: … (inglês)" --body "<vereditos e CI>"
  ```

  Faça um merge por comando. Comandos com vários merges foram bloqueados.
- **Conflitos:** quase sempre em documentos vivos (`docs/06-riscos-e-bugs/RISK_REGISTER.md`,
  `docs/00-comece-aqui/CURRENT_STATE.md`, `docs/README.md`).
  - A coordenação resolve num worktree do scratchpad: `git -c core.longpaths=true worktree add …`, depois
    `git merge --no-ff origin/main`, resolve com um script Python (exemplo em `scripts/`), faz commit e push.
  - Se a branch estiver em uso no worktree de outra sessão, use HEAD destacado: `git push origin HEAD:<branch>`.
  - Depois peça a conferência da incorporação ao revisor.
  - **Conflito de código** vai para a sessão dona do PR.
  - No RISK_REGISTER, confira as contagens MEDIUM/LOW e a linha de numeração. Próximo número livre: **R-111**, no bloco novo **111–130** ("riscos da main, continuação"). O "próximo trilho" passou para 131–140 (decisão da coordenação, 11/10). Migrations
    novas da loja: 20261028+.
- **Mensagens entre sessões:** existe um limite (~10 por janela). Mande **uma** mensagem consolidada por vez. Quando uma
  sessão para por limite de uso, mande uma mensagem curta de "retome".
- **Capturas:** as sessões salvam em
  `<local>/side-session-notes/<id-da-coordenação>/capturas-*`. Esse caminho muda com a sessão
  nova: diga às sessões onde salvar.
  - As capturas que já existem estão em
    `<local>/side-session-notes/<sessão>/` (por exemplo,
    `capturas-r101-revisao`, do #53). Para não depender de pasta de sessão, peça às sessões novas que salvem em
    `<local>/coordenacao/capturas/<pr>/`.
  - Para mostrar ao dono, copie para o scratchpad com nomes claros (A-…, B-…) e envie com SendUserFile (`display: attach`).
  - Algumas sessões publicam as capturas num artifact e mandam o link.

## 4. Estado dos PRs (main = e7e4698, depois do #43)
**Na main:** #34, #35, #36, #37, #38, #39 (runner), #40, #41, #42, #43 (R-102), #47 (R-99), #49 (R-89), #50.

| PR | O quê | Situação |
|---|---|---|
| #44 | bloquear publicação com texto provisório | dono aprovou. Head b0c6e5e, conferência da incorporação APROVADA. Falta CI (na fila). Depois que entrar, trocar a base do #45 para main. |
| #45 | acompanhamento do #44 (marca e opção de venda) | empilhado no #44. Quando o #44 entrar, trocar a base para main. Precisa de revisão. |
| #46 | R-104: conta não herda telefone/CPF de quem comprou sem conta | sem tela. Head 7648c3f, conferência APROVADA no head. Falta CI (na fila). O resíduo R-106(d) precisa do aceite do dono, sem tela. |
| #48 | R-103: desistir com o pedido a caminho, pop-up "Como fazer a devolução", F=2 | dono aprovou com ajustes, conferidos pela coordenação. Head 2828d94, com a main incorporada e D-1 a D-5. Conferência curta (Sonnet) rodando. Falta CI. |
| #51 | baixos parte 1 (R-91, R-92, R-96, R-98) | aa4e83e, PODE SEGUIR. **DIRTY de novo** depois do #43; provavelmente só o RISK_REGISTER (a coordenação pode resolver). Sem tela. |
| #52 | baixos parte 2a (B7 + BAIXAs) | 5e3d3db, numeração alinhada ao bloco 111–130. **DIRTY de novo** depois do #43. Precisa de conferência no head. Sem tela. |
| #53 | R-101: textos do painel (cobrança retida, pagamento tardio, exceções) | **2a50315**: as 6 BAIXA corrigidas. Falta a conferência curta desse delta. Capturas novas de E e F em `coordenacao\capturas\pr53\`; as outras (A, B, D, G, H) estão em `side-session-notes\<sessão>\capturas-r101-revisao`. **DIRTY de novo** depois do #43. Depois disso, mostrar ao dono e pedir o "I sim". |
| #54 | prévia, itens 1 e 2: fotos em "Meus pedidos" do cliente e próxima ação no topo do pedido do painel (sessão UI/UX) | 350f606, base main. Capturas: <link de artefato removido> Revisão independente pedida ao revisor. Precisa do "sim" do dono. |
| #55 | B-10: e-mail de "orçamento pronto" e "atualizado", e botão "Avisar pelo WhatsApp" | cd698b6, base main. **Revisão: CORREÇÃO OBRIGATÓRIA.** ALTA: com um e-mail digitado errado no pedido de orçamento, o dono daquele e-mail recebe o aviso, pede o código e consegue ver e APROVAR o orçamento. Precisa corrigir o texto do documento, registrar o risco e pedir **um aceite novo do dono** (ou mudar o desenho). Capturas em `capturas-b10-aviso-orcamento`. |

**Pendente de construir:**
- B-10: e-mail automático de orçamento pronto e atualizado, mais o botão "Avisar pelo WhatsApp". O dono já aprovou a ideia;
  as telas e os e-mails precisam de captura.
- "Entrar com o Google" atrás de uma chave, aplicando a limpeza do R-106(c). O botão precisa do "sim" do dono, e as
  credenciais OAuth vêm dele.
- Baixos restantes.
- Prévia UI/UX:
  - itens 1 (fotos dos itens em Minha conta) e 2 (próxima ação destacada no pedido do painel);
  - item 6 (um estilo de link no painel, 251 ocorrências): por último;
  - atalhos de data na lista de pedidos;
  - menu do painel em 8 grupos: precisa da decisão do dono sobre os nomes.
- Unificar `civilDayBounds` (#42) e `endOfStoreDay` (#43) em `lib/dates.ts`: os dois já estão na main, então pode ser feito.
- No fim: **bateria final + revisão com o Fable 5.1** (dinheiro e segurança) e relatório final ao dono.

## 5. Sessões
As sessões antigas foram mandadas encerrar com handoff:
- **Arquiteto (local)** `<sessão>`: **encerrado**. O handoff dele é o `HANDOFF.md` da
  branch `claude/arquiteto-handoff`, commit **da3e49e**. Leia com
  `MSYS_NO_PATHCONV=1 git show "origin/claude/arquiteto-handoff:HANDOFF.md"`.
  - O último relatório dele está em `ARQUITETO_ULTIMO_RELATORIO.md`, nesta pasta.
  - Os scripts de apoio dele estão em `handoff/arq-local/`, na branch do handoff.
  - A fila dele: conflitos de #53, #52 e #51 → #46 → #48 → B-10 (#55) → Google atrás de uma chave → baixos → bateria
    final com o Fable 5.1.
  - **Cuidado ao apagar worktrees** (vale para todos): desfaça o atalho do `node_modules` com `cmd //c rmdir`, sem `/s`,
    e só depois rode `git worktree remove`.
- **Integrar a Prévia UI/UX** `<sessão>`: **encerrada**. O handoff completo, com as
  armadilhas do Playwright no Windows, das fixtures e das capturas, está em `HANDOFF_UIUX.md`, nesta pasta.
- **Revisor** `<sessão>`: é só um revisor. Crie um novo quando precisar.

Ao criar as sessões novas (start_session, context "fresh"), dê a cada uma um brief completo:
- regras da seção 2;
- ambiente: um worktree próprio, portas próprias, banco de teste próprio, encerrar só o próprio PID;
- convenções da seção 3;
- a fila dela.

A **coordenação faz os merges**; as sessões só fazem push. Uma sessão de Arquiteto, uma de UI/UX quando houver trabalho de
tela, e um revisor sob demanda.

## 6. Painel da Infinity
- Artifact: <link de artefato removido> (tem a capability `db` para a lista de tarefas do dono; não
  mexa em `capabilities` e mantenha os ids de TASKS).
- Fonte: `<local>/coordenacao/painel-infinity.html`.
  - **Antes de publicar pela primeira vez na sessão nova**, use `Artifact` com `action: "read"` e esse `url`.
  - Depois publique com `file_path` e `url`.
- Para atualizar, edite só os dados (arrays FRONTS, STAGES, DECISIONS, AREAS, PRS, TASKS, a meta do topo e a lista "O que
  entrou") com um script node, como o exemplo `scripts/exemplo-atualizar-painel.cjs`. Confira a sintaxe com
  `new Function(...)` antes de publicar.

## 7. Rotina automática
- Crie um **CronCreate** recorrente (minutos 13 e 43 de cada hora) com o prompt de retomada:
  - checar CI e PRs;
  - fazer os merges que passam na trava;
  - resolver conflitos de documentação;
  - reanimar sessões paradas por limite;
  - atualizar o painel;
  - juntar as aprovações em `lista-aprovacoes.md`.
- O cron é só da sessão: morre quando ela acaba.
- Use também `mcp__ccd_host__request_keep_awake` (`session_idle`).

## 7b. Demonstração para o dono ver o site
- O dono quer ver **todas as mudanças** no site, rodando no PC dele.
- Worktree em `<local>/demo-loja`, com HEAD destacado na main.
- Para atualizar:

  ```
  cd <local>/demo-loja
  git fetch origin main && git checkout --detach origin/main
  docker compose -f docker-compose.demo.yml up --build -d
  ```

  Isso leva ~10 min e roda as migrations e o seed só no banco da demo.
- Endereços: loja em http://localhost:3000, painel em /admin, caixa de e-mails de teste em /dev/caixa-de-saida. As contas de
  demonstração estão em `docs/00-comece-aqui/RODAR_LOCAL.md` §2; não repita senhas no chat.
- Abra no navegador ao lado da conversa com `preview_start` e o `url`.
- A demo pesa no PC. Desligue (`docker compose -f docker-compose.demo.yml stop`) quando o dono não estiver olhando, para não
  atrasar o CI.

## 8. Lista de aprovações
`<local>/coordenacao/lista-aprovacoes.md`: o que o dono já aprovou, o que falta e as notas técnicas.
Mantenha atualizada.

## 9. Dever de casa do dono (lembrar quando fizer sentido)
- Sebrae: nota fiscal sob pedido (MEI) e o momento do estorno no arrependimento.
- Contas de TESTE do Mercado Pago.
- Domínio, hospedagem e e-mail (Resend).
- Número do WhatsApp em Painel → Empresa.
- Preços, estoque e fotos dos produtos.
- Credenciais do Google (OAuth) para o "Entrar com o Google" e para o Gemini, quando a IA voltar.
