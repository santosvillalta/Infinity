# CURRENT STATE — após o merge do PR #4 (30/09/2026)

> Estado REAL do repositório. Fonte de cada item: os documentos citados (não repetidos aqui).
> Atualize este arquivo ao fim de cada bloco; se divergir do código ou dos documentos oficiais, o código e os documentos
> oficiais (RISK_REGISTER, BUG_TRIAGE, LAUNCH_READINESS) vencem — e este arquivo deve ser corrigido.

## Referência
- 10/10/2026: `main` = `e8d483a` (PR #8 — R-38 — integrado; CI pós-merge 38019711792 verde). A branch
  `claude/checkout-pro-sessions` (PR #9, Checkout Pro DESLIGADO por padrão) incorporou essa `main` por merge commit;
  base do PR #9 = `main`; migrations: 34 (as 4 do Checkout Pro, `20261016`–`20261019`, só na branch). PR #9 NÃO mergeado;
  R-06 incompleto. O risco "Preferences API" do PR #9 passou de R-41 para R-50 (R-41 = patch do Next, da `main`).
  Revisão do PR #9, achado A-5 (10/10, `32b77fe`): o encerramento de estorno `unknown` por ausência/tempo foi REMOVIDO (liberava
  saldo sem prova de não execução); só a análise humana é registrada — `docs/CHECKOUT_PRO.md` §16.
- 09/10/2026: `main` = `4026a89` (PR #16 backport do #418 via `patches/next@15.5.25.patch`; PR #18 `postgres:16` do
  ECR Public no CI; PR #14 `requireCurrentUser` nas páginas do painel). A branch `claude/affectionate-tesla-k1omga`
  (PR #8, R-38) incorporou essa `main` por merge commit; migrations: 30 (nenhuma nova na `main`). PR #8 integrado depois (`e8d483a`).
- 01/10/2026: `main` = `66800c9` (PR #6 skills do Codex, PR #7 Graphify no CLAUDE.md — só documentação). Trabalho em curso:
  branch `claude/affectionate-tesla-k1omga` (R-38 + 6 revisões do Codex; migrations novas 20261010–20261015: 30 no total).
- 02/10/2026: branch `claude/checkout-pro-sessions` a partir de `f83fc48` (head do PR #8, não mergeado): Checkout Pro
  completo (sessões, cobranças, adapter real, webhook/merchant order, retorno, job, painel, UI), DESLIGADO por padrão;
  migrations `20261016`/`20261017` (32 no total). Contratos K1–K8 pendentes; R-06 pendente: `docs/CHECKOUT_PRO.md`.
  Revisão independente do PR #9 (`60fe798`) tratada: disputa pegajosa e atualidade das observações (versão, sem lock em chamada
  externa), estorno novo bloqueado com disputa, mensagens financeiras, testes de actions/rota e E2E com gateway de TESTE;
  migration aditiva `20261018` (33 no total) — `docs/CHECKOUT_PRO.md` §15. NÃO mergeado; Checkout Pro segue DESLIGADO.
  2ª rodada (sobre `b800162`): disputa só se encerra sobre cobrança VALIDADA (serviço + migration aditiva `20261019`, 34 no total).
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

## ABERTO (principais — a lista completa e a severidade estão em `RISK_REGISTER.md` / `BUG_TRIAGE.md`)
| ID | Situação | Próximo passo |
|---|---|---|
| **Fiscal / NF-e** (R-39) | **não existe emissão fiscal**; o site NÃO é operacional para venda real sem ela | Stage 27 ([`NEXT_STEPS.md`](NEXT_STEPS.md)) |
| R-06 | Mercado Pago nunca homologado com credenciais reais (readiness `PAYMENT_HOMOLOGATION` BLOCKED) | roteiro de homologação |
| R-37 | **corrigido no código e incorporado à `main`** (PR #4, merge `3f41054`, CI pós-merge verde run 36648354392). Pendente só o que depende de R-06 (inclusive o tratamento operacional de cobrança `unknown` permanente) | homologação (R-06) |
| R-40 | validade do Pix/boleto (padrão do MP) > reserva de 30 min: pagamento tardio agora é seguro (realoca ou exceção visível), mas gera trabalho operacional | na homologação (R-06) |
| R-38 | **corrigido no código** (PR #5, `9ed89f4`) **+ revisão do Codex sobre `3f41054` tratada em 01/10/2026** na branch `claude/affectionate-tesla-k1omga` (incorpora o PR #5; migration `20261010120000_r38_financial_identity`): identidade do pagamento que liquidou, conclusão recuperável, agregado sob lock, colisão de id, legado conservador, rollback fail-closed. **2ª (`2d47634`), 3ª (`b39a997`), 4ª (`1cea344`), 5ª (`4988802`) e 6ª (`75e1dc1`) revisões tratadas** (migrations corretivas `20261011`–`20261014` e `20261015120000_r38_provider_status_confirmation`; rollback 15 → … → 06). VALIDADO LOCALMENTE; CI no PR #8; NÃO mergeado (`HANDOFF_26C.md` §R-38) | nova revisão do Codex → CI verde → autorização de merge |
| R-01 | código pronto; falta configurar proxy (`CLIENT_IP_SOURCE`) e bloquear acesso direto ao origin em produção | configuração de produção |
| R-33 | IP/limites da LOJA ainda usam `X-Forwarded-For` e chave comum sem IP | hardening |
| R-35 | actions do CI por tag, não por SHA | hardening |
| R-36 | traces do E2E contêm cookies/senhas FICTÍCIAS | revisar se o repositório abrir |
| B-08 | admin desativado com sessão viva gera `TypeError` no log (acesso corretamente negado) | hardening |
| #418 (R-21/B-04) | causa identificada; backport integrado à `main` (PR #16, `c44ec63`); risco do patch em R-41 | rever o patch ao atualizar o Next (R-41) |
| R-02, R-04, R-07, R-08, R-09 | MFA do admin; backup de arquivos; e-mail real; LGPD; configuração de produção | ver RISK_REGISTER / rollout |
| R-10, R-11, R-13–R-20, R-22–R-26, R-28–R-32, R-34 | demais riscos MEDIUM/LOW registrados | ver RISK_REGISTER |

## Ambiente de trabalho (o que NÃO está no repositório)
- `.env` / `.env.test` são locais e gitignored; o banco de teste precisa terminar em `_test`.
- Nenhuma credencial real (Mercado Pago, Resend, Melhor Envio, Mercado Livre, S3/R2, IA) foi usada em nenhum teste.
- Não há ambiente de produção nem de homologação publicado.
