# CURRENT STATE — 16/10/2026 (manhã)

> [Índice da documentação](../README.md) › **Comece aqui**

> Estado REAL do repositório. Fonte de cada item: os documentos citados (não repetidos aqui).
> Atualize este arquivo ao fim de cada bloco; se divergir do código ou dos documentos oficiais, o código e os documentos
> oficiais (RISK_REGISTER, BUG_TRIAGE, LAUNCH_READINESS) vencem — e este arquivo deve ser corrigido.

## Referência
> SHA e CI de cada PR aberto ficam na página do PR (envelhecem rápido aqui); este arquivo guarda decisões, ordem e ações.
- **16/10/2026 (manhã): `main` = `830aa77`** — #67 (nota fiscal emitida à mão no lançamento: a trava `FISCAL` da prontidão aceita a
  declaração com data + responsável; R-39 CRITICAL → HIGH) sobre `a18a5d7`, o #61 (lembrete de pagamento: um e-mail ~10 min antes de a
  reserva vencer, só sem cobrança em andamento; o worker passa a abrir por nome exato de arquivo). **Migrations na `main`: 41** (a
  última, `20261028160000_quote_accepted_snapshot`; as novas dos PRs abertos começam em `20261028170000`). Antes: `2f7b49b` (#59,
  painel de impacto em toda ação sensível), `def5eab` (#60, erro do formulário à vista do botão), `f40dc78` (#58, "Entrar com o
  Google" para clientes, chave desligada por padrão).
- **11 a 15/10/2026: lote de segurança, acabamento e pedidos do dono** — integrados #31 a #58, um a um (ver "CONCLUÍDO"), cada
  um com a regra de merge do `START_HERE.md` §10 (CI verde no último commit, revisão independente sem BLOQUEANTE ou ALTA, "sim"
  visual do dono quando há tela). Cada "sim" do dono e a decisão de negócio ficaram em
  [`lista-aprovacoes.md`](../08-historico/coordenacao/lista-aprovacoes.md).
- **Veredito de lançamento em 16/10: continua NÃO PRONTO PARA PRODUÇÃO** ([`LAUNCH_READINESS.md`](../07-lancamento/LAUNCH_READINESS.md)):
  falta a homologação real do Mercado Pago (R-06), a configuração de produção (domínio com HTTPS, e-mail real, proxy) e o dono
  declarar a nota emitida à mão na prontidão (decisão de 15/10; a trava `FISCAL` já a aceita desde o #67). O que mudou desde 10/10 foi o código: os
  bloqueios de produção (R-83 a R-86) já estão na `main`.
- **Documentos de trabalho da coordenação** (diário de 11 a 16/10, aprovações do dono, handoffs da UI/UX e do Arquiteto,
  levantamento do painel de impacto) foram versionados, sem dado sensível, em
  [`08-historico/coordenacao/`](../08-historico/coordenacao/HANDOFF_COORDENACAO.md). São registro histórico; o estado vivo é este arquivo.
- **10/10/2026 (noite, ~20:40 UTC):** integrados #29 (UI/UX: 14 mudanças visuais da prévia; visual aprovado pelo dono;
  revisão independente APROVADO COM RESSALVAS — 1 MÉDIA e 9 BAIXAS para o PR de acabamento) e #30 (R-52: produção não
  sobe sem a política de IP).
- **10/10/2026 (fim da tarde, ~17:10 UTC): `main` = `a401ea6`** — #28 (documentação: riscos R-74–R-80 e B-10, `docs/`
  por categoria, índice e verificador de links). CI pós-merge verde (run 136). **Fila aprovada de 10/10 concluída.**
  **Revisão do sistema inteiro** nessa `main` (3 revisores, ~19:40–20:00 UTC): pagamento APROVADO COM RISCO RESIDUAL
  DOCUMENTADO; acesso e dados pessoais e prontidão BLOCKER DE PRODUÇÃO → R-83 a R-98 no `RISK_REGISTER`.
- 10/10/2026 (tarde, ~16:30 UTC): `main` = `13a6eee` — #25 (R-33/R-57: limites por IP da loja e do login do painel só
  pela origem confiável). Revisão independente: aprovado com risco residual documentado (R-52 reescrito; acompanhamento
  R-82). Sem migration (37).
- 10/10/2026 (tarde, ~15:45 UTC): `main` = `5defaf1`. Entraram #26 (R-72: o texto de quem pediu só aparece depois do
  envio do orçamento; `da25036`) e #27 (demonstração local no Docker; `5defaf1`). Migrations: **37** (nenhuma nova).
  **O #27 entrou antes do #25**, fora da ordem da fila aprovada (o #25 ainda aguardava a revisão independente). Conferido:
  os dois não conflitam nem dependem um do outro; a exceção foi informada ao dono.
- 10/10/2026 (tarde, 15h UTC): `main` = `3210e49`. Entraram:
  - o trilho do orçamento: #10 SEC-01, código no e-mail (`52038af`); #12 SEC-01B, consulta só pelo e-mail (`ec6b5df`); #13
    pedido guiado e correções da revisão, inclusive R-73, frete obrigatório para virar pedido (`0be6e18`). Migrations
    `20261020`–`20261022`, **37 no total**;
  - #24, acompanhamento do R-71: id de pedido conferido pelo tipo e teste estático de quem emite permissão (`3210e49`).
- 10/10/2026 (tarde): `main` = `2e85f6c` — PR #9 (Checkout Pro, a ÚNICA forma de pagamento; migrations
  `20261016`–`20261019`, 34 no total) sobre `afb71df`. R-71 corrigido (PR #21).
- 10/10/2026 (manhã): `main` = `afb71df` — PR #20 (estado, regras de coordenação, regra de segurança do dono;
  `a373155`) + PR #21 (R-71: permissão assinada no cookie de pedido; `afb71df`), sobre `103fa65`. Migrations na `main`:
  **30** (nenhuma nova). PRs abertos: ver § "Fila de PRs abertos".
- 10/10/2026 (madrugada): `main` = `103fa65` — `e8d483a` (merge do PR #8 — R-38, CI pós-merge verde run 38019711792)
  + PR #22 (Dockerfile de produção volta a montar) + PR #11 (skill de revisão visual). Migrations na `main`: 30 (a
  última é `20261015120000_r38_provider_status_confirmation`).
- 09/10/2026: `main` = `4026a89` (PR #16 backport do #418 via `patches/next@15.5.25.patch`; PR #18 `postgres:16` do
  ECR Public no CI; PR #14 `requireCurrentUser` nas páginas do painel). A branch `claude/affectionate-tesla-k1omga`
  (PR #8, R-38) incorporou essa `main` por merge commit; migrations: 30 (nenhuma nova na `main`). PR #8 integrado depois (`e8d483a`).
- 01/10/2026: `main` = `66800c9` (PR #6 skills do Codex, PR #7 Graphify no CLAUDE.md — só documentação). Trabalho em curso:
  branch `claude/affectionate-tesla-k1omga` (R-38 + 6 revisões do Codex; migrations novas 20261010–20261015: 30 no total).
- Antes de 01/10/2026: `main` = `3f41054` (merge do PR #4 — R-37). Antes: `9055194` (PR #3), `a1992f7` (PR #2), `e85dfe9` (PR #1).
- Na época do `3f41054`: migrations 24 (a última era `20261009120000_payment_exception_guards`). CI pós-merge do `main` verde (run 36648354392): Vitest 95
  arquivos / 1074 testes, build, E2E `main` 103 + 3 pulados por desenho, `endereco` 6/6.
- Histórico abaixo (PR #2):
- CI real verde no conteúdo do `main` (run 36517492741, commit `cf3bc21`, `ubuntu-latest`): migrations 21/21, typecheck,
  lint (0 erros; 1 aviso conhecido — R-32), Vitest 91 arquivos / 988 testes, build, E2E `main` 98 passados + 3 pulados por
  desenho, E2E `endereco` 6/6, nenhuma integração externa real, 0 `ECONNRESET`, 0 #418.
- Veredito de lançamento: **NÃO PRONTO PARA PRODUÇÃO** ([`LAUNCH_READINESS.md`](../07-lancamento/LAUNCH_READINESS.md)): nota fiscal
  emitida à mão ainda sem a declaração (gate `G-FISCAL`, R-39 — decisão do dono de 15/10/2026, sem confirmação do Sebrae; NF-e
  automática é pós-lançamento) + `pnpm ops:readiness` BLOCKED (configuração de produção e `PAYMENT_HOMOLOGATION`).

## CONCLUÍDO
| Bloco | O que entregou | Onde |
|---|---|---|
| Etapas 1–26 e 26A | loja, checkout, pagamento (código), pedidos, frete, painel, analytics, pós-venda, logística, atendimento | `PROJECT_CONTEXT.md` §11*, HANDOFFs |
| 26B — auditoria | risk register, triagem de bugs, launch readiness, plano de segurança e de rollout | `RISK_REGISTER.md`, `BUG_TRIAGE.md`, `LAUNCH_READINESS.md` |
| 26C.1 — IP confiável no login do admin (R-01) | política explícita `CLIENT_IP_SOURCE`; limite por conta sempre ativo. **Mitigado no código; depende de configurar o proxy em produção** | `HANDOFF_26C.md` §26C.1 |
| 26C.2 — CI autocontido (R-05 RESOLVIDO) | E2E sem preparo manual, suítes `main`/`endereco`, workflow endurecido, artefatos na falha; prova real no GitHub Actions | `HANDOFF_26C.md` §26C.2 |
| 26C.3 — estorno ambíguo + timeout + conciliação (R-03 resolvido na arquitetura; R-12 resolvido para o MP) | estado `unknown` reserva o teto; timeout e classificação de falhas no MP; conciliação só-consulta (botão, job, webhook); fixture de analytics determinística | `HANDOFF_26C.md` §26C.3 |
| CI real verde | PR #1 e PR #2 mergeados com CI verde no último commit | GitHub Actions |
| R-37 — cobrança com resultado ambíguo | tentativa + conciliação + liquidação atômica + exceções de pagamento | PR #4 (`3f41054`) |
| R-38 — conciliação de estorno | identidade financeira, conclusão recuperável, legado; 6 revisões do Codex tratadas; migrations `20261010`–`20261015` | PR #8 (`e8d483a`, 10/10) — `HANDOFF_26C.md` §R-38 |
| #418 (R-21/B-04), B-08, CI | backport do React (PR #16), `requireCurrentUser` no painel (PR #14), `postgres:16` do ECR Public no CI (PR #18) | `main` `4026a89` |
| Pagamento só pelo Checkout Pro (decisão do dono) | sessão ≠ cobrança, conta/ambiente conferidos, estorno só no painel do MP (A-10), cobrança direta desligada no servidor | PR #9 (`2e85f6c`) — `CHECKOUT_PRO.md` |
| R-71 — cookie de pedido | permissão ASSINADA e com prazo; id conferido pelo tipo; teste estático de quem emite | PR #21 (`afb71df`), PR #24 (`3210e49`) — `R-71_ACESSO_PEDIDO.md` |
| R-72 (resíduo) — texto plantado | na consulta do cliente, o texto de quem pediu só aparece depois do envio do orçamento | PR #26 (`da25036`) — `R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md` |
| Demonstração local para o dono | loja, painel e tarefas automáticas no Docker com dados fictícios; Checkout Pro com contas de TESTE (R-81: a loja não distingue token de teste de token real) | PR #27 (`5defaf1`) — `RODAR_LOCAL.md` |
| R-33/R-57 — IP confiável nos limites | todo limite por IP da loja e o login do painel usam a mesma política (`CLIENT_IP_SOURCE`); header ausente ou recusado cai no balde `ip-indisponivel`, nunca sem limite. Sem política, nenhum limite por IP funciona (R-52; a prontidão bloqueia produção) | PR #25 (`13a6eee`) — `R-33_R-57_IP_CONFIAVEL.md` |
| Orçamento público (SEC-01/01B) | código no e-mail, consulta só pelo e-mail, pedido guiado, cota e teto de tentativas (R-72), conversão travada (A1), frete obrigatório para virar pedido (R-73) | PRs #10, #12, #13 — `SEC-01_ORCAMENTO_PUBLICO.md`, `SEC-01B_ORCAMENTOS_POR_EMAIL.md`, `ORCAMENTO_MANUTENCAO_UX.md` |
| Revisão do sistema: bloqueios de produção (R-83 – R-86), R-82, R-52 | a prontidão ganha `FISCAL`, `BACKUP_RESTORE`, `ALERTS` e `RUNTIME`; produção não sobe com segredo fraco nem sem política de IP, e a prontidão bloqueia a cobrança direta religada; Checkout Pro `homologation` só em `APP_ENV=homologation` | PRs #30, #32, #33 — `R-83_R-86_BLOQUEIOS_PRODUCAO.md` |
| R-88, R-99 — códigos e enumeração | teto de 10 erradas por e-mail e finalidade em 24 h e teto diário de códigos; cadastro e login não revelam se há conta ou compra; botão "Liberar códigos deste e-mail" no painel | PRs #34, #47, #50 — `R-88_TETO_TENTATIVAS_CODIGO.md`, `R-99_CADASTRO_LOGIN_SEM_ORACULO.md`, `R-88_BOTAO_LIBERAR_CODIGOS.md` |
| R-87, R-104 — pedido sem conta | o pedido feito sem login nunca altera a conta; quem comprou sem conta cancela, troca e devolve pelo site (lei); a conta nova não herda telefone nem CPF do visitante | PRs #38, #46 — `R-87_PEDIDO_SEM_CONTA.md`, `R-104_CONTA_NAO_HERDA_DADOS.md` |
| R-89, R-90 — cobrança em andamento | sem "Continuar no Mercado Pago" com cobrança em andamento (nada de pagar duas vezes); rótulos do painel para sessão vencida ou não confirmada (cancelar e refazer) | PRs #49, #36 — `R-89_SEM_SEGUNDA_COBRANCA.md`, `R-90_PEDIDO_SEM_SAIDA.md` |
| Orçamento e arrependimento (R-102, R-103, R-73(e)) | valores travados depois da aprovação do cliente; frete 0 mostra R$ 0,00; validade até o fim do dia de Brasília; só se envia orçamento com frete definido; desistir pelo site com o pedido a caminho (estorno quando o produto voltar, F=2) | PRs #43, #37, #48 — `R-102_ORCAMENTO_VALORES_APOS_ACEITE.md`, `R-73E_FRETE_ANTES_DO_ENVIO.md`, `R-103_DESISTENCIA_A_CAMINHO.md` |
| B-10 — aviso de orçamento | e-mail "orçamento pronto/atualizado" e botão "Avisar pelo WhatsApp" (C1: o painel mostra para qual e-mail vai e a mensagem leva o e-mail mascarado; resíduo R-111 aceito pelo dono) | PR #55 — `B-10_AVISO_ORCAMENTO_PRONTO.md` |
| Nota fiscal sob pedido (aviso) | texto no checkout, na página do pedido, no e-mail e em Atendimento (MEI vendendo a pessoa física) | PR #35 — `NOTA_FISCAL_SOB_PEDIDO.md` |
| Baixos (R-91 – R-98, R-101, R-109, R-112 – R-115) | textos do painel sobre dinheiro; cancelar com cobrança retida avisa; texto provisório não chega à loja (títulos, marcas, opções de venda) | PRs #44, #45, #51, #52, #53, #57 — `BAIXOS_*.md`, `R-101_TEXTOS_PAINEL.md`, `TEXTO_PROVISORIO_PUBLICACAO.md` |
| UI/UX | 14 mudanças da prévia (#29); recomendações (#41); fotos nos pedidos do painel e da conta e "próxima ação" no topo do pedido (#40, #54); atalhos de período (#56); datas no dia de Brasília (#42); erro do formulário à vista do botão (#60) | PRs #29, #40, #41, #42, #54, #56, #60 — `UIUX_*.md` |
| "Entrar com o Google" (clientes) | OIDC com PKCE, `state` e `nonce`; chave desligada por padrão; fecha o R-106(c); R-116 | PR #58 — `LOGIN_GOOGLE.md` |
| Painel de impacto (pedido do dono) | toda ação sensível do painel mostra, antes de confirmar, o que muda para o cliente, a operação e o dinheiro; registro único `ADMIN_ACTIONS`/`ACTION_IMPACT` com teste que cobre toda ação nova | PR #59 — `PAINEL_IMPACTO_ACOES.md` |
| Nota fiscal emitida à mão no lançamento (decisão do dono, 15/10) | a trava `FISCAL` da prontidão aceita a declaração (`FISCAL_MANUAL_INVOICE_DECLARED_AT` e `_BY`: data + responsável); R-39 CRITICAL → HIGH; a NF-e automática (Etapa 27) vira pós-lançamento | PR #67 — `NF_EMITIDA_A_MAO.md` |
| Lembrete de pagamento (decisão do dono, 12/10, opção "A") | um e-mail ~10 min antes de a reserva vencer, só sem cobrança em andamento; R-119 | PR #61 — `LEMBRETE_PAGAMENTO.md` |
| CI em runner próprio opcional | `CI_RUNNER`: o CI pode rodar no computador do dono (precisa do Docker aberto) | PR #39 — `CI_LOCAL.md` |

## ABERTO (principais — a lista completa e a severidade estão em `RISK_REGISTER.md` / `BUG_TRIAGE.md`)
| ID | Situação | Próximo passo |
|---|---|---|
| **Fiscal / NF-e** (R-39, HIGH) | **não existe emissão fiscal automática**. Decisão do dono (15/10): lançar com a **nota fiscal emitida à mão**, sob pedido do cliente e sempre para comprador CNPJ; a NF-e automática (Etapa 27) vira pós-lançamento. É decisão do dono, **sem confirmação do Sebrae**. A trava `FISCAL` da prontidão aceita a declaração (data + responsável) e o R-39 foi para HIGH (#67, integrado); o dono acompanha o limite do MEI | o dono declarar a decisão na prontidão antes de lançar ([`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md)); endurecer o formato da declaração (pendente da revisão do #67, PR próprio). A pergunta ao Sebrae sobre o momento do estorno no arrependimento segue aberta (vale F=2: estorno quando o produto voltar) |
| R-06 | Mercado Pago nunca homologado com credenciais reais (readiness `PAYMENT_HOMOLOGATION` BLOCKED); o Checkout Pro é a única forma de pagamento | o dono roda o teste local com contas de TESTE ([`RODAR_LOCAL.md`](RODAR_LOCAL.md)); a homologação real exige domínio público com HTTPS |
| R-37, R-40 | R-37 **corrigido no código e integrado** (pendente só o que depende de R-06, inclusive o tratamento de cobrança `unknown` permanente). R-40: a validade do pagamento é a reserva + 30 min e a reserva não é estendida → pagamento tardio possível (realoca ou abre exceção visível) | homologação (R-06, K2/H-04) |
| R-01 | código pronto; falta configurar o proxy (`CLIENT_IP_SOURCE`) e bloquear acesso direto ao origin em produção | configuração de produção |
| R-02 | MFA do admin: **PR #69 aberto** (login em duas etapas obrigatório para o admin, sessão no servidor com prazo, reautenticação nas ações críticas, aparelho novo; corrigiu o R-125). O **PR #72** (B3) traz o plano de emergência e os comandos que faltavam | revisão completa e "sim" visual (#69); #72 empilhado sobre o #69 |
| R-23 | alertas por e-mail ao dono (login errado, aparelho novo, estorno acima do limite, pagamento, papéis, mudança dos dados da Empresa, 2FA): **PR #70** (R-122 – R-124), empilhado sobre o #68 | depois do #68 e do #69; "sim" visual da tela de Empresa |
| R-04, R-07, R-08, R-09 | backup de arquivos e restore provado; e-mail real (Resend, SPF/DKIM/DMARC); LGPD; configuração de produção | [`NEXT_STEPS.md`](NEXT_STEPS.md) e [`PRODUCTION_ROLLOUT_PLAN.md`](../07-lancamento/PRODUCTION_ROLLOUT_PLAN.md) |
| R-83 – R-86 | **corrigidos no código** (#33): prontidão com `FISCAL`, `BACKUP_RESTORE`, `ALERTS` e `RUNTIME`; produção não sobe com segredo fraco, público ou trivial; cobrança direta religada fica BLOQUEADA na prontidão em produção. Resíduo do R-84 (mitigado): o `server.js` força `NODE_ENV=production`, então a tela Status não denuncia um arquivo de ambiente errado | configurar o destino dos alertas e o backup (itens `ALERTS` e `BACKUP_RESTORE` da prontidão) antes de produção |
| R-87, R-88, R-89, R-90, R-99 – R-104 | **implementados** (ver "CONCLUÍDO"); ficam só os resíduos aceitos pelo dono ou de baixa severidade: R-105 (resíduos do R-87), R-106 (do R-104), R-107, R-108, R-109, R-110 | RISK_REGISTER |
| R-111 – R-119 | R-111 (aviso de orçamento para e-mail digitado errado; mitigado, resíduo aceito pelo dono); R-112 – R-115 (baixos do #54); R-116 (login com o Google); R-117, R-118 (e-mails do estorno e avisos que não saem — painel de impacto); R-119 (lembrete que pode chegar depois do pagamento; o texto diz "se você já pagou, não pague de novo") | RISK_REGISTER |
| R-120 – R-129 | riscos de PRs ainda abertos: R-120 (#62, "Falar com o cliente"), R-121 (#68, contatos de Empresa nos e-mails), R-122 – R-124 (#70, alertas), R-125 (#69, sessão antiga depois da troca de senha — corrigido no PR), R-126 – R-128 (reservados ao 2FA e ao plano de emergência), R-129 (#63, kit sem custo no Financeiro). **Próximo livre: R-130** | entram na `main` com o respectivo PR |
| R-35 | actions do CI por tag, não por SHA | hardening |
| R-36 | traces do E2E contêm cookies/senhas FICTÍCIAS | revisar se o repositório abrir |
| #418 (R-21/B-04) | causa identificada; backport integrado à `main` (PR #16, `c44ec63`); risco do patch em R-41 | rever o patch ao atualizar o Next (R-41) |
| R-10, R-11, R-13 – R-20, R-22, R-24 – R-26, R-28 – R-32, R-34, R-74 – R-80, R-82, R-93 – R-95, R-97 | demais riscos MEDIUM/LOW registrados (o #32 já tratou os itens do acompanhamento do R-82) | ver RISK_REGISTER |

## Fila de PRs abertos (16/10/2026, manhã)
Quem faz os merges é a coordenação, um PR de cada vez (o `RISK_REGISTER.md` é o arquivo que mais conflita; cada merge de um PR que
o toca resolve o conflito antes do seguinte). Trava do merge: a autorização vigente do `START_HERE.md` §10 (fonte única; em
resumo: CI verde no último commit, revisão independente sem achado BLOQUEANTE ou ALTA aberto, "sim" visual do dono registrado no PR
quando houver mudança visual). **SHA, CI e comentários de revisão ficam na página de cada PR** — esta tabela guarda o que é cada
um e o que falta, e envelhece rápido.

Regra de ordem entre os que mexem em e-mail: o **#68** (layout único) entra **antes** do #62 e do #64, que passam a descrever o
conteúdo em blocos do layout (o #68 retirou a porta de HTML cru `extra`); o #70 (alertas) fica empilhado sobre o #68.

| Ordem | PR | O que é | Falta antes do merge |
|---|---|---|---|
| feito | #31 a #61 e #67 | tudo o que está em "CONCLUÍDO" (o #67, nota fiscal à mão, entrou em `830aa77`) | — |
| a definir pela coordenação | #66 | skill `infinity-security-review` (revisão de segurança com cabeça de atacante) | revisão aprovada para avançar; falta o CI |
| | #65 | skills `infinity-secure-change`, `infinity-coordination`, `infinity-windows-dev` | conferência da correção da revisão; CI |
| | #68 | e-mails com a identidade da Infinity: um layout só para todos os e-mails da loja; o lembrete do #61 também migrou; e-mails de estorno sem contatos de Empresa (R-121) | revisão do delta e CI; **"sim" visual do dono** (capturas em galeria) |
| | #62 | "Falar com o cliente" parte 1 (orçamento e pedido): conversa iniciada pela loja, e-mail sem o texto, acesso pelo código (R-120) | CORREÇÃO OBRIGATÓRIA M-1 (conversa presa ao cliente da época), M-2 (rollback expõe conversas), M-3 (equipe iniciando contato é vetor de golpe) → Arquiteto; CI; "sim" visual |
| | #64 | aviso de venda por e-mail para o dono (e de nova solicitação de orçamento/manutenção) | passar o aviso para os blocos do layout do #68; ACTION_IMPACT; revisão; CI; "sim" visual do e-mail |
| | #63 | Financeiro e Custos no visual do painel (período anterior, divisão do faturamento, frete cobrado × pago, margem por produto; R-129) | correção obrigatória da revisão (M-1, M-2, P-1, P-2) → UI/UX; CI; "sim" visual |
| | #69 | B1 (R-02, R-125): 2FA no painel, sessão com prazo, reautenticação nas ações críticas, aparelho novo; trava `ADMIN_MFA` na prontidão; migration `20261028180000` | revisão completa (dinheiro/acesso: Opus + segurança); CI; "sim" visual (capturas do 2FA) |
| | #70 | alertas de segurança por e-mail ao dono (R-23; R-122 – R-124), empilhado sobre o #68 | o #68 entrar; revisão; CI; "sim" visual do campo e da tela de Empresa |
| | #72 | B3: plano de emergência e comandos (derrubar todas as sessões, resumo da auditoria), empilhado sobre o #69 | o #69 entrar; revisão; CI |
| | #71 | "Frete mais fácil": a página na ordem em que as coisas acontecem, com exemplo em cada campo (nenhuma regra de frete muda); o dono disse "pode" | revisão; CI; "sim" visual |
| — | #15 → #17 → #19 → #23 (empilhados) | Infinity AI (consulta só-leitura, arquitetura, propostas; #23 rascunho) | **estacionado** (sequência aprovada pelo dono). Ao retomar: renumerar os riscos do trilho e restaurar o R-41 da `main`; migrations novas |

Em 10/10 já podiam ser apagadas as branches remotas dos PRs #1–#14, #16, #18, #20–#22 e #24–#28; as dos PRs integrados depois
(#29 a #61) também, quando o dono quiser.

## Decisões do dono do projeto
Tomadas em 10/10/2026, pelo dono, na sessão do arquiteto no Claude Code (registradas também no `HANDOFF.md` da branch
`claude/arquiteto-handoff`):
- **Pagamento: só Checkout Pro** (#9; também no `CHECKOUT_PRO.md` do PR #9). Até a homologação real provar os
  contratos K1/K6 (`CHECKOUT_PRO.md`, PR #9), a loja não vende online (sem fallback).
- **R-71**: corrigir (PR #21). **Sequência** do arquiteto aprovada (segurança antes da homologação). **IA**: estacionada.
- **Visual do orçamento** (#12/#13): aprovado pelo dono (registro no PR #12). **Visual do #9**: aprovado (~12:50 UTC).
- **R-72 (resíduo)**: fazer "texto só depois do envio" (PR #26); visual aprovado pelo dono (~14:55 UTC, registro no PR #26).
- **10/10, ~19:45 UTC:** #27 **mantido**; **R-52: em produção, recusar subir** sem a política de IP (PR #30); **R-82
  autorizado**. Bateria final e revisão do sistema valem para a `main` atual; **antes do lançamento, refazê-las depois que o
  #29 (UI/UX) e a Infinity AI entrarem.**
- **10/10, ~20:15 UTC:** nova tarefa — **"Entrar com o Google" para CLIENTES** (painel inalterado; Apple depois), depois de
  R-87 e R-88: OIDC com PKCE, `state` e `nonce`; ID token validado no servidor; vínculo pelo `sub` em tabela própria (e-mail
  existente só com `email_verified`); só nome e e-mail; migration `20261028`+; rito completo, provedor falso nos testes,
  item na prontidão, aprovação visual do botão e guia para criar o cliente OAuth.
- **10/10, ~20:05 UTC (revisão do sistema):** R-87 — o pedido feito sem login com o e-mail de uma conta confirmada aparece
  na conta **marcado, sem endereço, observação nem Pagar**, e a conta nunca é alterada; R-88 — **teto de 10 tentativas
  erradas por e-mail e finalidade em 24 h**; R-90 — **por ora, cancelar e refazer**; ordem de correção autorizada com o
  mesmo critério de merge (mudança visual só com aprovação do dono).
- **Merge autônomo com travas**: a autorização vigente do `START_HERE.md` §10.

### Decisões do dono de 11 a 16/10/2026
Cada "sim" visual (A a O) está registrado como comentário no PR correspondente; a lista completa, com as frases, está em
[`lista-aprovacoes.md`](../08-historico/coordenacao/lista-aprovacoes.md). As decisões de negócio:
- **11/10 — pedido sem conta (R-87):** quem compra sem conta cancela, troca e devolve pelo site (é lei). **C1** no aviso de
  orçamento (#55): o painel mostra para qual e-mail vai e a mensagem do WhatsApp leva o e-mail mascarado; o resíduo (R-111) foi aceito.
  **D sim** (R-106(d)): nome antigo pode ficar na conta num caminho raro; telefone e CPF nunca passam.
- **11/10 — etiqueta de envio (E1):** no lançamento a etiqueta é feita à mão (site do Melhor Envio ou dos Correios, registrando
  transportadora e rastreio na Expedição). A integração futura com vários serviços de frete (Jadlog, Melhor Envio, Loggi,
  SEDEX/Correios) fica no backlog pós-lançamento ([`POS_LANCAMENTO.md`](../07-lancamento/POS_LANCAMENTO.md)).
- **11/10 — arrependimento (F=2):** o estorno do arrependimento sai **quando o produto voltar**; a coordenação recomendou o
  contrário e o dono aceitou o risco legal. A pergunta ao Sebrae sobre o momento do estorno segue aberta.
- **12/10 — lembrete de pagamento:** opção "A" — um e-mail ~10 min antes de vencer a reserva de 30 min, só sem cobrança em
  andamento; não há e-mail final de "reserva venceu". "N sim" no texto (15/10). Entrou no #61.
- **15/10 — aprovações e pedidos novos:** "L sim" (painel de impacto, #59), "M, sim" (#60) e "N sim" (texto do lembrete, #61);
  pedidos novos: e-mails com a identidade visual da loja (#68) e aviso de venda por e-mail para o dono (#64).
- **15/10 — segurança é um dos pilares:** o dono aprovou o plano ("pode criar"): 2FA do painel e reautenticação (B1, #69), plano
  de emergência (B3, #72), alertas por e-mail (B2, #70); depois, se der antes de abrir ao público, backup cifrado fora do servidor
  (R-04) e LGPD (R-08). Toda sessão usa as skills de `.agents/skills` e as bases (CLAUDE, AGENTS, START_HERE, RISK_REGISTER).
- **15/10 — nota fiscal: "NF sim, é uma decisão minha".** Lançar com a nota fiscal **emitida à mão**, sob pedido do cliente e
  sempre para comprador CNPJ; a NF-e automática (Etapa 27) vira pós-lançamento; o dono acompanha o limite do MEI. É decisão do
  dono, **sem confirmação do Sebrae**. A trava fiscal da prontidão e o R-39 foram ajustados pelo Arquiteto no PR #67 (integrado).
- **16/10:** "O sim, Pronto" na tela de Status do #67 (com a declaração, o item aparece "Pronto"). **Frete mais fácil: "pode"**
  (#71). **Contatos de Empresa fora dos e-mails de estorno e reembolso** até haver alerta + reautenticação (R-121; feito no #68).
  **Botão "Ver pedido" nos e-mails de pedido** (respeitando o acesso por código): sim, em PR próprio depois dos alertas.

Pendentes:
1. **Fila de PRs abertos:** levar cada um ao merge pelas travas (tabela acima). A Infinity AI segue estacionada.
2. **Fiscal:** o dono declarar a decisão na prontidão antes de lançar; endurecer o formato da declaração (pendente registrado na
   revisão do #67, PR próprio); a conversa com o Sebrae/contador sobre o momento do estorno no arrependimento continua aberta.
3. **"Falar com o cliente" parte 2** (depois da parte 1, #62).
4. **Homologação real do Mercado Pago (R-06):** exige domínio público com HTTPS; antes disso, o teste local com contas de teste
   (`RODAR_LOCAL.md`). Detalhes em [`NEXT_STEPS.md`](NEXT_STEPS.md).
5. **Bateria final e revisão do sistema inteiro** (Fable 5.1) depois que a fila entrar, e o relatório final ao dono.
6. **Dever de casa do dono** (contas de teste, domínio, e-mail real, dados da Empresa e dos produtos, credenciais do Google,
   2FA nas contas): lista em [`NEXT_STEPS.md`](NEXT_STEPS.md).

## Ambiente de trabalho (o que NÃO está no repositório)
- `.env` / `.env.test` são locais e gitignored; o banco de teste precisa terminar em `_test`.
- Nenhuma credencial real (Mercado Pago, Resend, Melhor Envio, Mercado Livre, S3/R2, IA) foi usada em nenhum teste.
- Não há ambiente de produção nem de homologação publicado.
- CI: o runner próprio do dono é opcional (`CI_RUNNER`, #39; precisa do Docker Desktop aberto — [`CI_LOCAL.md`](CI_LOCAL.md)). Com o
  computador sobrecarregado o E2E estoura os 60 min do job: enquanto a fila de PRs está cheia, as sessões evitam build de produção
  e E2E locais e rodam só os testes das áreas que mudaram.
- A demonstração local (`RODAR_LOCAL.md`) fica desligada até o dono pedir.
- Por sessão de trabalho: banco Postgres de teste próprio (porta e contêiner dedicados), servidores só em `127.0.0.1`.
