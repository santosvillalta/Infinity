# CURRENT STATE — 10/10/2026 (tarde)

> [Índice da documentação](../README.md) › **Comece aqui**

> Estado REAL do repositório. Fonte de cada item: os documentos citados (não repetidos aqui).
> Atualize este arquivo ao fim de cada bloco; se divergir do código ou dos documentos oficiais, o código e os documentos
> oficiais (RISK_REGISTER, BUG_TRIAGE, LAUNCH_READINESS) vencem — e este arquivo deve ser corrigido.

## Referência
> SHA e CI de cada PR aberto ficam na página do PR (envelhecem rápido aqui); este arquivo guarda decisões, ordem e ações.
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

## ABERTO (principais — a lista completa e a severidade estão em `RISK_REGISTER.md` / `BUG_TRIAGE.md`)
| ID | Situação | Próximo passo |
|---|---|---|
| **Fiscal / NF-e** (R-39, HIGH) | no lançamento a nota é **emitida à mão**, sob pedido e sempre para comprador CNPJ (decisão do dono, 15/10/2026, sem confirmação do Sebrae); a trava `FISCAL` exige a declaração | declarar na prontidão ([`NF_EMITIDA_A_MAO.md`](../07-lancamento/NF_EMITIDA_A_MAO.md)); NF-e automática (Stage 27) pós-lançamento |
| R-06 | Mercado Pago nunca homologado com credenciais reais (readiness `PAYMENT_HOMOLOGATION` BLOCKED) | roteiro de homologação |
| R-37 | **corrigido no código e incorporado à `main`** (PR #4, merge `3f41054`, CI pós-merge verde run 36648354392). Pendente só o que depende de R-06 (inclusive o tratamento operacional de cobrança `unknown` permanente) | homologação (R-06) |
| R-40 | Checkout Pro: validade do pagamento = reserva + 30 min e a reserva não é estendida → pagamento tardio possível (realoca ou exceção visível); se o MP respeita a validade é K2 | homologação (K2/H-04) |
| R-01 | código pronto; falta configurar proxy (`CLIENT_IP_SOURCE`) e bloquear acesso direto ao origin em produção | configuração de produção |
| R-83, R-85, R-86 | **corrigidos no código** (PR dos bloqueios de produção): prontidão com `FISCAL`, `BACKUP_RESTORE` e `ALERTS`; produção não sobe com segredo fraco, público ou trivial; cobrança direta religada BLOQUEADA na prontidão em produção (resíduo: a flag ainda liga a cobrança no app — R-86) | `FISCAL` só com a declaração da nota emitida à mão (R-39); datas de backup e alertas só depois de fazer |
| R-84 | **mitigado** (mesmo PR): `RUNTIME` na prontidão; Checkout Pro `homologation` só no servidor `APP_ENV=homologation`; scripts só em banco `_test` | resíduo: o `server.js` força `NODE_ENV=production`, então a tela Status não denuncia um arquivo de ambiente com `NODE_ENV=development` (que deixa worker e scripts como "não produção"); só o `pnpm ops:readiness` rodado com o MESMO arquivo do worker denuncia |
| R-87 | checkout sem login altera conta confirmada | decidido pelo dono (~20:05); implementado no PR #38 (decisões de 11/10: troca como motivo da devolução, fotos pelo WhatsApp ou e-mail, pedidos antigos marcados; cancelamento, troca e devolução pelo site sem conta — lei) |
| R-88 | sem teto de tentativas de código | **corrigido** no PR #34 (teto de 10 erradas por e-mail e finalidade em 24 h, sem oráculo, também nos logins seguintes; teto diário de 20 códigos, com códigos de conta e de consulta em grupos separados); resíduo de bloqueio por terceiros aceito e reconfirmado pelo dono ("sim, com o botão no painel") |
| R-89, R-90 | convite a pagar de novo com cobrança em andamento; pedido sem saída com sessão vencida/desconhecida | R-89 com aprovação visual; R-90: cancelar e refazer (decisão) — texto do painel no PR do R-90 (aprovação visual) |
| R-91 – R-98 | baixos da revisão do sistema | depois dos anteriores |
| R-82 | acompanhamento da revisão do #25: ligação do R-57 em `auth.ts` sem teste, guarda estático heurístico, rótulo da auditoria, testes de pedido/frete do checkout | PR de acompanhamento (toca autenticação: revisão independente) |
| R-35 | actions do CI por tag, não por SHA | hardening |
| R-36 | traces do E2E contêm cookies/senhas FICTÍCIAS | revisar se o repositório abrir |
| #418 (R-21/B-04) | causa identificada; backport integrado à `main` (PR #16, `c44ec63`); risco do patch em R-41 | rever o patch ao atualizar o Next (R-41) |
| R-02, R-04, R-07, R-08, R-09 | MFA do admin; backup de arquivos; e-mail real; LGPD; configuração de produção | ver RISK_REGISTER / rollout |
| R-10, R-11, R-13–R-20, R-22–R-26, R-28–R-32, R-34 | demais riscos MEDIUM/LOW registrados | ver RISK_REGISTER |

## Fila de PRs abertos (10/10/2026, tarde)
Ordem aprovada pelo dono em 10/10 (sequência do arquiteto; "continue a fila", ~14:40 UTC). Trava do merge: a autorização
vigente do `START_HERE.md` §10 (fonte única; em resumo: fila aprovada, na ordem, CI verde no último commit, revisão
independente sem achado BLOQUEANTE ou ALTA aberto, aprovação visual do dono registrada no PR quando houver mudança visual).
Situação detalhada, SHA e CI: página de cada PR.

| Ordem | PR | O que é | Falta antes do merge |
|---|---|---|---|
| feito | #20, #21, #22, #11, #9, #10, #12, #13, #24, #26, #27, #25, #28, #29, #30, #31, #32, #33 | estado e regras; R-71; Dockerfile; skill visual; Checkout Pro; trilho do orçamento; acompanhamento do R-71; R-72 (texto só depois do envio); demonstração local; IP confiável (R-33/R-57); documentação por categoria; UI/UX; R-52; registro R-83 – R-98; R-82; bloqueios de produção (R-83 – R-86) | integrados em 10/10 (o #27 antes do #25 — ver § Referência) |
| 5 | este PR (#34) | R-88: teto de tentativas erradas de código por e-mail e finalidade (24 h) e teto diário de códigos | conferência do delta sem BLOQUEANTE/ALTA; CI (texto aprovado e risco reconfirmado pelo dono, 10/10) |
| 6 | #35 | aviso "nota fiscal sob pedido" na loja (pedido do dono, 10/10: MEI vendendo a pessoa física; só texto e tela, a trava FISCAL da prontidão não muda) | conferência do delta; aprovação visual |
| 7 | (a abrir) | R-87: pedidos sem conta marcados; na conta, sem endereço, observação, nota fiscal e Pagar; **cancelamento, troca e devolução pelo site para quem comprou sem conta** (lei; decisão do dono, 10/10) | avaliação de esforço e risco ao dono; rito completo; aprovação visual |
| 8 | (a abrir) | R-90 (texto do painel: cancelar e refazer); R-89 (aprovação visual) | aprovação visual |
| 9 | (a abrir) | acompanhamento do R-73 (a–d) + R-73(e): não ENVIAR orçamento sem frete definido (decisão do dono, 10/10) | rito completo; aprovação visual |
| 10 | (a abrir) | "Entrar com o Google" para clientes (pedido do dono, ~20:15; depois de R-87 e R-88) | rito completo; aprovação visual do botão |
| 11 | (a abrir) | baixos R-91 – R-98; R-99/R-100 (conferência do #34; o R-99 com rito completo); botão "Liberar códigos deste e-mail" no painel (condição do dono no R-88); acabamento do #35 (título "Contato" × "Atendimento", espaçamento dos links no celular, teste do bloco da página de Atendimento, aviso no log quando a leitura do contato falha, corpo do e-mail em módulo puro); acompanhamentos das revisões | aprovação visual onde mudar a tela |
| — | #15 → #17 → #19 → #23 (empilhados) | Infinity AI (consulta só-leitura, arquitetura, propostas; #23 rascunho) | **estacionado** (sequência aprovada pelo dono). Ao retomar: renumerar R-41–R-43 → R-61–R-63 e restaurar o R-41 da `main`; migrations `ai_*` nas datas reservadas `20261023`–`20261027` (`START_HERE.md` §10). Trabalho em curso na branch `claude/infinity-ai-integration` (sessão IA IMPLEMENTAÇÃO, sem merge; entra depois da fila e com autorização do dono) |

Branches remotas sem PR aberto e já integradas (podem ser apagadas quando o dono quiser): as dos PRs #1–#14, #16, #18, #20–#22, #24, #25, #26, #27 e #28.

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

Pendentes:
1. **Fiscal**: conversa com o contador sobre MEI (obrigações de nota por tipo de cliente e limite de faturamento somando
   Mercado Livre + site) **antes** da 27A — define o tamanho do STAGE 27.
2. ~~**R-73 — frete antes do envio**~~ — **decidido (10/10, ~22:00 UTC): "sim exigir o frete antes de enviar o orçamento"**;
   implementado no PR do R-73(e) ([`R-73E_FRETE_ANTES_DO_ENVIO.md`](../03-funcionalidades/R-73E_FRETE_ANTES_DO_ENVIO.md)).
3. **B-10 — e-mail de "orçamento pronto":** criar o e-mail automático no envio, ou mudar o texto da tela que o promete.
4. **Homologação real do Mercado Pago (R-06):** exige domínio público com HTTPS; antes disso, o teste local com contas de
   teste (`RODAR_LOCAL.md`, integrado no PR #27).
5. **Redação da regra permanente** de segurança no `CLAUDE.md` (escrita pelo arquiteto a partir das falas do dono):
   confirmar quando puder. Vale desde o merge do #20 (é a forma mais estrita); qualquer ajuste entra em PR próprio.

## Ambiente de trabalho (o que NÃO está no repositório)
- `.env` / `.env.test` são locais e gitignored; o banco de teste precisa terminar em `_test`.
- Nenhuma credencial real (Mercado Pago, Resend, Melhor Envio, Mercado Livre, S3/R2, IA) foi usada em nenhum teste.
- Não há ambiente de produção nem de homologação publicado.
