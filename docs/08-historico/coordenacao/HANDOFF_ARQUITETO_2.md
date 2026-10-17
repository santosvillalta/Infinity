# Handoff do Arquiteto, parada de 12/10/2026

> [Índice da documentação](../../README.md) › **Histórico** › Coordenação

> **Registro histórico (sanitizado em 16/10/2026).** Estado dos PRs de segurança, lembrete de pagamento e "Falar com o cliente". Cópia de um documento de trabalho da coordenação: ids de sessão, links de artefatos do claude.ai e caminhos locais foram removidos (`<local>`, `<sessão>`); o conteúdo técnico e as decisões ficam. Não se reescreve — o estado vivo está em [`CURRENT_STATE.md`](../../00-comece-aqui/CURRENT_STATE.md) e [`NEXT_STEPS.md`](../../00-comece-aqui/NEXT_STEPS.md).

Ambiente: worktree `.claude/worktrees/dazzling-moore-8209e9` (branch atual `claude/staff-conversation`). Postgres local
`infinity-arqlocal-pg` (porta 5442): `infinity_review_test` (testes de banco) e `infinity_store_test` (capturas). Os dois já
têm a migration `20261028170000_support_staff_conversation` aplicada. Nenhum servidor nem processo meu rodando.

## PR #61 — lembrete de pagamento (`claude/payment-reminder`, head `9096f39`) — PRONTO PARA REVISÃO
- 15/10: falha do CI (run 38206193212) corrigida: a trava do worker subia o worker dentro dos testes no runner do CI
  (`/actions-runner`); `src/jobs/entrypoint.ts` + testes antes/depois. R-117 → R-119 feito. `main` `def5eab` incorporada.
  Testes de banco NÃO rodados localmente (Docker fechado): a prova é o CI de `9096f39`.
- Pronto: plano `docs/04-pagamentos/LEMBRETE_PAGAMENTO.md`, testes antes/depois (unidade 25/25, banco 118/120 — as 2
  falhas são do `ops`, só neste Windows), build ok, capturas do e-mail em `coordenacao/capturas/lembrete-pagamento/`.
- Depois: revisão independente (rito completo, com `infinity-financial-review`) e o "sim" do dono no e-mail.

## "Falar com o cliente", parte 1 — PR #62 (`claude/staff-conversation`, head `8f38317`, com a main `2f7b49b`/#59 e o ACTION_IMPACT) — PRONTO PARA REVISÃO
- 15/10: banco 201/201 e unidade 29/29 (um arquivo por vez), build ok, capturas em `coordenacao/capturas/conversa-orcamento/`
  (LEIA-ME). Falta: revisão independente, "sim" do dono (inclui o ponto do §3: viu e não respondeu → sem e-mail) e, quando o
  #59 entrar, registrar `support.staff_message` no `ACTION_IMPACT`.

## Aviso de venda por e-mail para a loja — PR #64 (`claude/owner-sale-notice`, head `61f2c4f`, com a main `2f7b49b`/#59; ação `store.owner_notices` no ACTION_IMPACT) — PRONTO PARA REVISÃO
- 15/10: plano `03-funcionalidades/AVISO_DE_VENDA.md (arquivo de um PR ainda aberto)`, testes antes/depois (unidade 8/8, banco 149/151 — 2 falhas só do
  `ops` neste Windows), build ok, capturas em `coordenacao/capturas/aviso-venda/`. Falta: revisão (com
  `infinity-financial-review`: ponto do pagamento aprovado) e "sim" do dono. Conflito trivial previsto com o #62 em
  `templates.ts` (`footer` igual nos dois).

## Nota fiscal emitida à mão — PR #67 (`claude/nf-manual-gate`, head `19654fa`) — PRONTO PARA REVISÃO
- Decisão do dono (15/10, "NF sim, é uma decisão minha" — decisão DELE, sem confirmação do Sebrae). Trava FISCAL aceita a
  declaração `FISCAL_MANUAL_INVOICE_DECLARED_AT/BY`; R-39 CRITICAL → HIGH; Etapa 27 pós-lançamento. Bloqueios 15/15, prontidão
  completa sem bloqueio. Capturas em `coordenacao/capturas/nf-manual/`. Falta: revisão e "sim" do dono.

## Fila depois
1. "Falar com o cliente", parte 2 (pós-venda e devolução) — próximo da fila: mesmo serviço e componente; os índices únicos já estão na migration.
2. Baixos, rodada 2: resíduos do #51 (c6ef173), BAIXA 1–5 do #52, R-110, BAIXA-5 do #57 — quando a coordenação chamar.
3. Bateria final: regressão e revisão do sistema; Fable 5.1 só para dinheiro e segurança; relatório final à coordenação.
4. MANUAL DO DONO (docs/, PR próprio), depois o relatório final.

## 2026-10-15 ~23:30 — PARADA POR LIMITE DE USO (Arquiteto)
- **#62** (`claude/staff-conversation`): correção do E2E feita em commit LOCAL `caf490f` (NÃO enviado). Causa: o e-mail do cliente aparece 2x de propósito (dados do cliente + "O aviso vai para" do bloco da conversa); o spec passa a conferir cada um pela região (`getByRole("definition")` e `getByTestId("conversa-destino")`). Os erros "Invalid Server Actions request" e "TypeError: Invalid URL (input 'null')" do log vêm dos testes de CSRF que forjam Origin (conta.spec:281 e orcamento-acesso.spec:120 com `origin: "null"`) — preexistentes, não do #62. FALTA: build (estava rodando) + `e2e-reset-local.sh` + rodar SÓ `tests/e2e/orcamento-admin.spec.ts` contra a 3241, depois push.
- **#67**: revisão pediu M-1 (fontes de verdade: PROJECT_CONTEXT:345, NEXT_STEPS:19/36-39/69, PRODUCTION_ROLLOUT_PLAN:11/19, infinity-reviewer project-invariants:99 e SKILL:107, RISK_REGISTER R-83:174 + BAIXAS) e M-2 (gatilho de reabertura no R-39 e no §4 do NF_EMITIDA_A_MAO). Só docs. NÃO iniciado.
- **B1** (`claude/admin-2fa`, commits locais d2f017e doc, 6237727 testes antes, 56f6f22 WIP): sessão no servidor, 2FA, login em 2 passos, reautenticação, telas — typecheck limpo; unitários 35/35; admin-sessions 12/12; admin-step-up 7/7; admin-2fa 20/22 (faltam 2: "redefinir 2FA de outro" e "ADMIN_MFA" — `sessionUser` recusa a sessão do admin2 depois do `enroll`; investigar). PENDENTE: renumerar R-121→R-125 (coordenação: B1/B3 = R-125–R-128); combinado com a sessão de E-mails: B1 NÃO manda e-mail de aparelho novo, só grava auditoria `auth.login.new_device` (actor/entity = usuário, ip confiável, userAgent, after {method, device}) → remover `admin-security-notices.ts`, o ramo em `deliveries.service.ts` e o `footer` do renderEmail, e ajustar os testes (auditoria em vez de entregas); E2E (ajudante de login com TOTP, prepare-db ativa o 2FA do admin, admin-2fa.spec); script break-glass `ops:admin-reset-2fa`; ops.test (trava ADMIN_MFA); capturas; PR. Sem build/E2E local até a fila do CI baixar.

## 2026-10-16 — retomada (Arquiteto)
- #62: push 77bf0ca (spec orcamento-admin 2/2 local; erros de "Server Actions"/"Invalid URL" são dos testes de CSRF, preexistentes).
- #64: sem falha de código — o runner perdeu a conexão no passo do Vitest (run 38828378370); precisa só de re-execução.
- #67: push 632a9b4 (só docs: M-1 fontes de verdade, M-2 gatilho de reabertura do R-39, B-6/B-7/B-8). Ficaram B-1/B-2/B-3 para os baixos e B-5 com o dono.
- **B1 → PR #69, head 1dcc6f5** (aguarda CI, revisão independente e "sim" nas capturas `capturas/2fa-painel/`). R-125 corrigido. Aparelho novo/bloqueio/recuperação/redefinição = auditoria (`auth.login.new_device`, `auth.mfa.*`) para os alertas da sessão de E-mails.
- Ambiente local de E2E: `scratchpad/arq/e2e.key` (chave fixa de TESTE) usada por e2e-reset-local.sh e start-status-server.sh — o prepare-db cifra o segredo TOTP do admin de teste com ela.
- Próximo: B3 (plano de emergência em docs/07-lancamento/, com o comando "derrubar todas as sessões" sobre admin_sessions + teste; R-126–R-128 reservados).
