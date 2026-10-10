# CURRENT STATE — 10/10/2026 (`main` = `e8d483a`)

> Estado REAL do repositório. Fonte de cada item: os documentos citados (não repetidos aqui).
> Atualize este arquivo ao fim de cada bloco; se divergir do código ou dos documentos oficiais, o código e os documentos
> oficiais (RISK_REGISTER, BUG_TRIAGE, LAUNCH_READINESS) vencem — e este arquivo deve ser corrigido.

## Referência
- **10/10/2026: `main` = `e8d483a`** (merge do PR #8 — R-38). CI pós-merge verde (run 38019711792). Migrations na `main`: **30**
  (a última é `20261015120000_r38_provider_status_confirmation`). **8 PRs abertos**, todos fora da `main` — ver
  § "Fila de PRs abertos" abaixo.
- 09/10/2026: `main` = `4026a89` (PR #16 backport do #418 via `patches/next@15.5.25.patch`; PR #18 `postgres:16` do
  ECR Public no CI; PR #14 `requireCurrentUser` nas páginas do painel). A branch `claude/affectionate-tesla-k1omga`
  (PR #8, R-38) incorporou essa `main` por merge commit; migrations: 30 (nenhuma nova na `main`). PR #8 segue em revisão.
- 01/10/2026: `main` = `66800c9` (PR #6 skills do Codex, PR #7 Graphify no CLAUDE.md — só documentação). Trabalho em curso:
  branch `claude/affectionate-tesla-k1omga` (R-38 + 6 revisões do Codex; migrations novas 20261010–20261015: 30 no total).
- `main` = `3f41054` (merge do PR #4 — R-37). Antes: `9055194` (PR #3), `a1992f7` (PR #2), `e85dfe9` (PR #1).
- Migrations: 24 (a última é `20261009120000_payment_exception_guards`). CI pós-merge do `main` verde (run 36648354392): Vitest 95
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

## ABERTO (principais — a lista completa e a severidade estão em `RISK_REGISTER.md` / `BUG_TRIAGE.md`)
| ID | Situação | Próximo passo |
|---|---|---|
| **Fiscal / NF-e** (R-39) | **não existe emissão fiscal**; o site NÃO é operacional para venda real sem ela | Stage 27 ([`NEXT_STEPS.md`](NEXT_STEPS.md)) |
| R-06 | Mercado Pago nunca homologado com credenciais reais (readiness `PAYMENT_HOMOLOGATION` BLOCKED) | roteiro de homologação |
| R-37 | **corrigido no código e incorporado à `main`** (PR #4, merge `3f41054`, CI pós-merge verde run 36648354392). Pendente só o que depende de R-06 (inclusive o tratamento operacional de cobrança `unknown` permanente) | homologação (R-06) |
| R-40 | validade do Pix/boleto (padrão do MP) > reserva de 30 min: pagamento tardio agora é seguro (realoca ou exceção visível), mas gera trabalho operacional | na homologação (R-06) |
| **R-71** (HIGH) | página pública de pedido aceita cookie fabricado: quem tem o link de um pedido vê nome, endereço e pagamento. Existe na `main` (preexistente, 24B.2) | **corrigido no código** na branch `claude/r71-signed-order-access` (empilhada sobre o PR #20; [`R-71_ACESSO_PEDIDO.md`](R-71_ACESSO_PEDIDO.md)) — aguarda CI, revisão e merge |
| R-01 | código pronto; falta configurar proxy (`CLIENT_IP_SOURCE`) e bloquear acesso direto ao origin em produção | configuração de produção |
| R-33 | IP/limites da LOJA ainda usam `X-Forwarded-For` e chave comum sem IP | hardening |
| R-35 | actions do CI por tag, não por SHA | hardening |
| R-36 | traces do E2E contêm cookies/senhas FICTÍCIAS | revisar se o repositório abrir |
| #418 (R-21/B-04) | causa identificada; backport integrado à `main` (PR #16, `c44ec63`); risco do patch em R-41 | rever o patch ao atualizar o Next (R-41) |
| R-02, R-04, R-07, R-08, R-09 | MFA do admin; backup de arquivos; e-mail real; LGPD; configuração de produção | ver RISK_REGISTER / rollout |
| R-10, R-11, R-13–R-20, R-22–R-26, R-28–R-32, R-34 | demais riscos MEDIUM/LOW registrados | ver RISK_REGISTER |

## Fila de PRs abertos (10/10/2026)
Ordem **sugerida** pelo arquiteto (não aprovada; merge é sempre decisão do dono, com CI verde no último commit).
"Atrás" = commits da `main` que a branch ainda não incorporou.

| Ordem | PR | O que é | Base / defasagem | CI | Falta antes do merge |
|---|---|---|---|---|---|
| 1 | #11 | skill de revisão visual e de acessibilidade do Codex (só documentação) | `main` `66800c9` | — | revisão humana; não toca a aplicação |
| 2 | #10 → #12 → #13 (empilhados) | orçamento: acesso por código enviado ao e-mail (SEC-01), consulta só pelo e-mail (SEC-01B, **rascunho**, checkpoint 1 aguardando aprovação visual), pedido guiado e painel protegido contra tela antiga | #10 sobre `main` `66800c9`, **24 atrás** | verde no #10 (`99e58a4`, run 37821482065) | incorporar a `main`; R-50 do trilho → R-71 (regra de IDs); aprovação visual do #12/#13; revisão. Migrations `20261020`–`20261022` |
| 2b | R-71 (empilhado sobre o #20) | permissão assinada no cookie de pedido (HIGH) | branch do #20 | ver o PR | revisão (Codex + financeira/segurança) e merge depois do #20 |
| 3 | #9 | Checkout Pro (pagamento na página do Mercado Pago), **desligado por padrão** | `main` `e8d483a`, em dia | verde (`b9a8cf9`, run 38021922290) | decisão do dono sobre o fluxo de pagamento, junto com a homologação real (R-06). Migrations `20261016`–`20261019`. Composição com o trilho do orçamento testada localmente (relato do PR #10) |
| — | #15 → #17 → #19 (empilhados) | Infinity AI: consulta só-leitura no painel (#15), arquitetura do agente (#17, só docs), propostas sem execução (#19); **desligado por padrão** | #15 sobre `main` `4026a89`, **14 atrás** | verde (#15 run 37999027634, #17 run 38018053373, #19 run 38021927086) | **decisão do dono pendente**: o `NEXT_STEPS.md` classifica IA como "fora da ordem" durante o feature freeze. Antes de qualquer merge: renumerar riscos R-41–R-43 → R-61–R-63 e restaurar o R-41 da `main`; **renomear as migrations `20261010`–`20261013` (ai_*) para depois de `20261022`**, porque hoje se intercalam com as do R-38 já aplicadas (banco novo e banco existente aplicariam em ordens diferentes); provedor real nunca homologado e revisão LGPD |

Branches remotas sem PR aberto e já integradas (podem ser apagadas quando o dono quiser): as dos PRs #1–#8, #14, #16, #18.

## Decisões pendentes do dono do projeto
1. **IA**: estacionar o trilho #15/#17/#19 até depois do lançamento, ou integrar só o #15 (desligado)?
2. ~~**R-71**~~: aprovado pelo dono em 10/10; correção em PR próprio (empilhado sobre o #20).
3. **Pagamento**: lançar com Pix/boleto direto, com o Checkout Pro (#9), ou os dois? Decidir na homologação (R-06).
4. **Fiscal**: conversa com o contador sobre MEI (obrigações de nota por tipo de cliente e limite de faturamento somando
   Mercado Livre + site) **antes** da 27A — define o tamanho do STAGE 27.
5. **Proposta de ordem** em `NEXT_STEPS.md` (fila de PRs de segurança + R-71 antes da homologação).

## Ambiente de trabalho (o que NÃO está no repositório)
- `.env` / `.env.test` são locais e gitignored; o banco de teste precisa terminar em `_test`.
- Nenhuma credencial real (Mercado Pago, Resend, Melhor Envio, Mercado Livre, S3/R2, IA) foi usada em nenhum teste.
- Não há ambiente de produção nem de homologação publicado.
