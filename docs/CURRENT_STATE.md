# CURRENT STATE — 10/10/2026

> Estado REAL do repositório. Fonte de cada item: os documentos citados (não repetidos aqui).
> Atualize este arquivo ao fim de cada bloco; se divergir do código ou dos documentos oficiais, o código e os documentos
> oficiais (RISK_REGISTER, BUG_TRIAGE, LAUNCH_READINESS) vencem — e este arquivo deve ser corrigido.

## Referência
> SHA e CI de cada PR aberto ficam na página do PR (envelhecem rápido aqui); este arquivo guarda decisões, ordem e ações.
- **10/10/2026 (tarde): `main` = `2e85f6c`** — PR #9 (Checkout Pro, a ÚNICA forma de pagamento; migrations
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
- Veredito de lançamento: **NÃO PRONTO PARA PRODUÇÃO** ([`LAUNCH_READINESS.md`](LAUNCH_READINESS.md)): fluxo fiscal
  inexistente (gate `G-FISCAL`, R-39) + `pnpm ops:readiness` BLOCKED (configuração de produção e `PAYMENT_HOMOLOGATION`).
  Observação: a readiness ainda NÃO tem checagem fiscal automática — incluir no STAGE 27.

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
| Infinity AI (AI-00 → AI-10; branch `claude/infinity-ai-integration`, **não mergeada**) | consulta/análise, propostas com prévia e execução só por botão de confirmação, alertas proativos; **desligada por padrão** (`AI_CHAT_ENABLED`/`AI_PROPOSALS_ENABLED`/`AI_ACTIONS_ENABLED` = false); validada com provedor falso/simulador — **homologação real PENDENTE** (R-61) | [`AI_OVERNIGHT_PROGRESS.md`](AI_OVERNIGHT_PROGRESS.md), [`AI_ROLLOUT.md`](AI_ROLLOUT.md) |

## ABERTO (principais — a lista completa e a severidade estão em `RISK_REGISTER.md` / `BUG_TRIAGE.md`)
| ID | Situação | Próximo passo |
|---|---|---|
| **Fiscal / NF-e** (R-39) | **não existe emissão fiscal**; o site NÃO é operacional para venda real sem ela | Stage 27 ([`NEXT_STEPS.md`](NEXT_STEPS.md)) |
| R-06 | Mercado Pago nunca homologado com credenciais reais (readiness `PAYMENT_HOMOLOGATION` BLOCKED) | roteiro de homologação |
| R-37 | **corrigido no código e incorporado à `main`** (PR #4, merge `3f41054`, CI pós-merge verde run 36648354392). Pendente só o que depende de R-06 (inclusive o tratamento operacional de cobrança `unknown` permanente) | homologação (R-06) |
| R-40 | validade do Pix/boleto (padrão do MP) > reserva de 30 min: pagamento tardio agora é seguro (realoca ou exceção visível), mas gera trabalho operacional | na homologação (R-06) |
| R-01 | código pronto; falta configurar proxy (`CLIENT_IP_SOURCE`) e bloquear acesso direto ao origin em produção | configuração de produção |
| R-33 | IP/limites da LOJA ainda usam `X-Forwarded-For` e chave comum sem IP | hardening |
| R-35 | actions do CI por tag, não por SHA | hardening |
| R-36 | traces do E2E contêm cookies/senhas FICTÍCIAS | revisar se o repositório abrir |
| #418 (R-21/B-04) | causa identificada; backport integrado à `main` (PR #16, `c44ec63`); risco do patch em R-41 | rever o patch ao atualizar o Next (R-41) |
| R-02, R-04, R-07, R-08, R-09 | MFA do admin; backup de arquivos; e-mail real; LGPD; configuração de produção | ver RISK_REGISTER / rollout |
| R-10, R-11, R-13–R-20, R-22–R-26, R-28–R-32, R-34 | demais riscos MEDIUM/LOW registrados | ver RISK_REGISTER |

## Fila de PRs abertos (10/10/2026)
Ordem aprovada pelo dono em 10/10 (sequência do arquiteto). Trava do merge: a autorização vigente do `START_HERE.md` §10
(fonte única; em resumo: fila aprovada, na ordem, CI verde no último commit, revisão independente sem achado BLOQUEANTE
ou ALTA aberto, aprovação visual do dono registrada no PR quando houver mudança visual). Situação detalhada, SHA e CI:
página de cada PR.

| Ordem | PR | O que é | Falta antes do merge |
|---|---|---|---|
| feito | #20, #21 | estado e regras de coordenação; R-71 (permissão ASSINADA e com prazo no cookie de pedido) | integrados em 10/10 (`a373155`, `afb71df`) |
| feito | #9 | Checkout Pro — a **ÚNICA** forma de pagamento (decisão do dono, 10/10); cobrança direta desligada | integrado em 10/10 (`2e85f6c`); aprovação visual do dono registrada no PR |
| 4 | #10 → #12 → #13 (empilhados) | orçamento: código no e-mail (SEC-01), consulta só pelo e-mail (SEC-01B; #12 é rascunho, visual aprovado pelo dono), pedido guiado, painel protegido contra tela antiga, correções da revisão de 10/10 | incorporar a `main` **depois** do #9 (migrations `20261020`–`20261022` entram depois das `20261016`–`20261019`); manter `import { env }` em `customer-auth.service.ts` e usar `@/lib/access-grant` em `quote-access.ts` (conflito semântico com o R-71); CI |
| — | #15 → #17 → #19 → #23 (empilhados) | Infinity AI (consulta só-leitura, arquitetura, propostas; #23 rascunho) | **estacionado** (sequência aprovada pelo dono). Ao retomar: renumerar R-41–R-43 → R-61–R-63 e restaurar o R-41 da `main`; renomear as migrations `ai_*` (`20261010`–`20261013`) para depois da última da `main` |
| feito | #22, #11 | Dockerfile de produção; skill de revisão visual | integrados em 10/10 |

Branches remotas sem PR aberto e já integradas (podem ser apagadas quando o dono quiser): as dos PRs #1–#8, #11, #14, #16, #18, #22.

## Decisões do dono do projeto
Tomadas em 10/10/2026, pelo dono, na sessão do arquiteto no Claude Code (registradas também no `HANDOFF.md` da branch
`claude/arquiteto-handoff`):
- **Pagamento: só Checkout Pro** (#9; também no `CHECKOUT_PRO.md` do PR #9). Até a homologação real provar os
  contratos K1/K6 (`CHECKOUT_PRO.md`, PR #9), a loja não vende online (sem fallback).
- **R-71**: corrigir (PR #21). **Sequência** do arquiteto aprovada (segurança antes da homologação). **IA**: estacionada.
- **Visual do orçamento** (#12/#13): aprovado pelo dono (registro no PR #12).
- **Merge autônomo com travas**: a autorização vigente do `START_HERE.md` §10.

Pendentes:
1. **Fiscal**: conversa com o contador sobre MEI (obrigações de nota por tipo de cliente e limite de faturamento somando
   Mercado Livre + site) **antes** da 27A — define o tamanho do STAGE 27.
2. **Redação da regra permanente** de segurança no `CLAUDE.md` (escrita pelo arquiteto a partir das falas do dono):
   confirmar quando puder. Vale desde o merge do #20 (é a forma mais estrita); qualquer ajuste entra em PR próprio.

## Ambiente de trabalho (o que NÃO está no repositório)
- `.env` / `.env.test` são locais e gitignored; o banco de teste precisa terminar em `_test`.
- Nenhuma credencial real (Mercado Pago, Resend, Melhor Envio, Mercado Livre, S3/R2, IA) foi usada em nenhum teste.
- Não há ambiente de produção nem de homologação publicado.
