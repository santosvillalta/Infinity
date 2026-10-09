# CURRENT STATE — após o merge do PR #2 (29/09/2026)

> Estado REAL do repositório. Fonte de cada item: os documentos citados (não repetidos aqui).
> Atualize este arquivo ao fim de cada bloco; se divergir do código ou dos documentos oficiais, o código e os documentos
> oficiais (RISK_REGISTER, BUG_TRIAGE, LAUNCH_READINESS) vencem — e este arquivo deve ser corrigido.

## Referência
- `main` = `a1992f7` (merge do PR #2). Antes: `e85dfe9` (merge do PR #1).
- Migrations: 21 (a última é `20261006120000_refund_reconciliation`).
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
| Infinity AI R1 (09/10/2026, PR próprio, **não mergeado**) | consulta e análise SOMENTE LEITURA no painel (`/admin/ia`) em chat com histórico de 7 dias, permissão `ai.query`, orçamento no banco compartilhado com a 23D.2, desligada por padrão; **validado com provedor falso/fixture — homologação real PENDENTE** (R-41) | [`HANDOFF_AI_R1.md`](HANDOFF_AI_R1.md) |

## ABERTO (principais — a lista completa e a severidade estão em `RISK_REGISTER.md` / `BUG_TRIAGE.md`)
| ID | Situação | Próximo passo |
|---|---|---|
| **Fiscal / NF-e** (R-39) | **não existe emissão fiscal**; o site NÃO é operacional para venda real sem ela | Stage 27 ([`NEXT_STEPS.md`](NEXT_STEPS.md)) |
| R-06 | Mercado Pago nunca homologado com credenciais reais (readiness `PAYMENT_HOMOLOGATION` BLOCKED) | roteiro de homologação |
| R-37 | **resolvido no código e validado localmente** (branch `claude/hardening-payment-creation`, PR para o `main` — NÃO mergeado): tentativa + conciliação, liquidação atômica da aprovação, exceções `payment_exceptions`, recusa ≠ cancelamento, rollback fail-closed; revisão do PR #4 (2 rodadas): busca vazia nunca encerra a tentativa, exceção só encerra com evidência (ciência não libera envio), migration `20261009` de guardas (`HANDOFF_26C.md` §R-37). PR #4 aberto — fecha com CI verde no último commit + autorização de merge | CI do PR #4 → autorização de merge |
| R-40 | validade do Pix/boleto (padrão do MP) > reserva de 30 min: pagamento tardio agora é seguro (realoca ou exceção visível), mas gera trabalho operacional | na homologação (R-06) |
| R-38 | conciliação de estorno sem `providerRefundId` casa por valor | depois do R-37 |
| R-01 | código pronto; falta configurar proxy (`CLIENT_IP_SOURCE`) e bloquear acesso direto ao origin em produção | configuração de produção |
| R-33 | IP/limites da LOJA ainda usam `X-Forwarded-For` e chave comum sem IP | hardening |
| R-35 | actions do CI por tag, não por SHA | hardening |
| R-36 | traces do E2E contêm cookies/senhas FICTÍCIAS | revisar se o repositório abrir |
| B-08 | admin desativado com sessão viva gera `TypeError` no log (acesso corretamente negado) | hardening |
| #418 (R-21/B-04) | hydration intermitente — **REQUER REVISÃO**; captura persistente ativa | investigar na próxima ocorrência |
| R-02, R-04, R-07, R-08, R-09 | MFA do admin; backup de arquivos; e-mail real; LGPD; configuração de produção | ver RISK_REGISTER / rollout |
| R-10, R-11, R-13–R-20, R-22–R-26, R-28–R-32, R-34 | demais riscos MEDIUM/LOW registrados | ver RISK_REGISTER |

## Ambiente de trabalho (o que NÃO está no repositório)
- `.env` / `.env.test` são locais e gitignored; o banco de teste precisa terminar em `_test`.
- Nenhuma credencial real (Mercado Pago, Resend, Melhor Envio, Mercado Livre, S3/R2, IA) foi usada em nenhum teste.
- Não há ambiente de produção nem de homologação publicado.
