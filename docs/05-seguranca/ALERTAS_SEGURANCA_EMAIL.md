# Alertas de segurança por e-mail ao dono (R-23)

> [Índice da documentação](../README.md) › **Segurança**

> Pedido do dono (15/10/2026): "segurança é um dos pilares principais da loja". Fecha uma parte do R-23 / G-OBSERVABILITY
> (`LAUNCH_READINESS.md`): hoje a observabilidade é só log + auditoria; ninguém é avisado quando alguém tenta entrar, estorna
> muito, mexe em papéis ou troca o WhatsApp da loja. Este documento foi escrito **antes** do código (regra do `CLAUDE.md`):
> o alerta é detecção de segurança e lê o que toca acesso, dinheiro e dados da Empresa.

## 1. O que o dono passa a receber
Um e-mail curto, com a identidade da loja, para o **e-mail para alertas de segurança** — campo PRÓPRIO na tela Empresa
(`notifications.alerts_email`, decisão da coordenação, 16/10). Campo vazio, marcador ou inválido ⇒ usa o "E-mail para avisos de
venda" (`notifications.owner_email`, PR #64); os dois vazios ⇒ **nada sai**, exceto o aviso de que o destino mudou ou foi esvaziado
(vai ao destino que valia ANTES — A-1/A-2 da revisão de 17/10), e a prontidão de produção **BLOQUEIA** (`ALERTS_DESTINATION`; fora de
produção, AVISO). A tela **não deixa esvaziar o único destino**: o campo de alertas só pode ficar vazio se o e-mail de avisos de venda estiver preenchido.

| Alerta | O que dispara (sinal na auditoria) | Janela / limite |
|---|---|---|
| **Tentativas de login erradas no painel** | ≥ 5 `auth.login.failed` para a mesma conta em 15 min, ou ≥ 10 no total, ou qualquer `auth.login.rate_limited` | 1 e-mail por 30 min |
| **Login novo no painel** (aparelho novo) | `auth.login.new_device` (gravado pelo 2FA do Arquiteto; sem esse registro o alerta fica dormente) | 1 e-mail por 5 min |
| **Estornos fora do normal** | um `refund.requested` com valor ≥ limite (padrão R$ 1.000,00; configurável) ou ≥ 3 estornos em 60 min. **Só o estorno PEDIDO pelo painel da Infinity**: no Checkout Pro o estorno é feito no painel do Mercado Pago e o sistema só o observa (sem `refund.requested`) — esse **ainda não alerta** (M-4 da revisão de 17/10; R-122) | 1 e-mail por 30 min |
| **Atenção no dinheiro** (pagamento/webhook) | `payment.webhook.amount_mismatch`, `payment.exception.opened.*`, `checkout_session.failed_but_charged`, `checkout_charge.orphan`, `checkout_session.create.unknown`, `refund.provider_amount_divergence` e, desde a revisão de 17/10 (M-4), `payment.attach.amount_mismatch`, `checkout_session.env_mismatch` (conta/ambiente inesperado), `payment.refunded.without_settlement`, `checkout_charge.dispute_open` (disputa), `checkout_charge.held`, `payment.refund_effects_held` | 1 e-mail por 15 min |
| **Papel de usuário mudou** | `user.roles.changed`, `user.created`, `user.password.reset` (de outra pessoa), `user.deactivated`, `user.activated` | 1 e-mail por 5 min |
| **Dados da Empresa mudaram** | `setting.updated` com chave `store.whatsapp_number`, `store.email`, `store.address`, `store.pickup_address`, `store.origin_zip`, `notifications.owner_email`, `notifications.alerts_email` e, desde 17/10 (M-5), `store.name`, `store.legal_name`, `store.cnpj`. "Salvar" sem mudar o valor não é alerta (B-3) | 1 e-mail por 5 min; vai também ao destino EFETIVO que valia antes da troca (o campo de alertas ou, se estava vazio, o de avisos de venda) |
| **Segundo fator (2FA) do painel** | `auth.mfa.locked` (senha certa, código errado várias vezes — sinal de senha vazada), `auth.mfa.recovery_used`, `auth.mfa.reset` (por administrador), `auth.mfa.reset_breakglass` e, desde 17/10 (M-6), `auth.mfa.enabled`, `auth.mfa.changed`, `auth.mfa.recovery_regenerated`, `auth.stepup.session_revoked`, `auth.sessions.revoked_all` e `auth.login.second_factor_failed` (só a partir de 2 erros na janela) — gravados pelo 2FA do painel (#69/#72); sem esse registro o alerta fica dormente | 1 e-mail por 5 min |

**Agrupar contra enxurrada:** no máximo **um e-mail por tipo por janela**; o e-mail seguinte cobre TODOS os eventos desde o
anterior ("N ocorrências desde o último aviso", lista dos 10 mais recentes). O que caiu dentro da janela entra no e-mail da janela
seguinte; um aviso que **falhou de vez** (sem destinatário, 4 tentativas do provedor) não gasta a janela. **Ressalvas conhecidas
(R-122, não é "nada se perde" absoluto):** o relógio do banco (`created_at` da auditoria) e o do aplicativo (marca do aviso) podem
divergir, e uma auditoria gravada em transação longa pode chegar depois do limite; e um worker parado por mais de 2 h perde os eventos
mais velhos que a janela de leitura. A leitura é **uma consulta por tipo**, cada uma com o teto de 5.000 linhas: uma enxurrada de login
errado não esconde um sinal raro, e quando o teto é atingido o e-mail diz "N **ou mais**".

## 2. Como funciona (e por que não mexe em login, estorno, pagamento nem usuários)
- **Nenhuma chamada nos fluxos.** Um job (`security-alerts`, a cada 60 s, sob trava de sessão como os outros) **lê** as
  linhas recentes de `audit_logs` (últimas 2 h), aplica as regras (funções puras) e, havendo o que avisar, **enfileira** em
  `notification_deliveries` (`event_key` único `alert:<tipo>:<id da auditoria âncora>`, `entityType = "audit_log"`, `entityId` =
  id da linha). O envio e o reenvio são os da fila que já existe (`deliver`, job `retry-notifications`): claim atômico, até 4
  tentativas, nunca duas vezes o mesmo aviso. O e-mail é montado **na hora do envio**, lendo a auditoria (nada de conteúdo na fila).
- **Falha de e-mail, de job ou de leitura nunca afeta a operação:** login, estorno, pagamento, usuários e configurações nem sabem
  que o alerta existe.
- **Limite de estorno** configurável em `alerts.refund_limit_cents` (sem chave = R$ 1.000,00); a tela para editá-lo fica para depois.
- **Sem migration.** Reusa `audit_logs` (leitura) e `notification_deliveries` (que já aceita qualquer `entity_id` uuid).
- **Sem destino** (campo de alertas e e-mail de avisos de venda vazios, marcador `[CONFIGURAR…]` ou inválidos) ⇒ não enfileira
  nada; a prontidão mostra AVISO (`ALERTS_DESTINATION`).
- **Campo na tela Empresa** (seção "Alertas de segurança por e-mail"): `settings.write`, e-mail simples (sem `?bcc=`, `&`, `%`,
  vírgula), vazio permitido, painel de impacto (`store.security_alerts`), auditado por `updateSetting` — então a troca do destino
  também gera o alerta de "dados da Empresa mudaram" para o novo e o anterior. Serviço próprio do módulo
  (`alerts-settings.service.ts`) para não colidir com o aviso de venda (#64) na tela Empresa.

> **Fora da varredura:** a declaração e a revogação da nota fiscal à mão (`pnpm ops:fiscal-declare`) têm o aviso próprio, mandado pelo comando na hora
> ([`ALERTA_NF_A_MAO_EMAIL.md`](ALERTA_NF_A_MAO_EMAIL.md)): mesmo destino e mesma marca, mas sem janela, sem fila e sem retry.

## 3. O que o e-mail leva — e o que NÃO leva
- **Leva:** o tipo, quantas ocorrências, quando (horário de Brasília), de onde só **mascarado** (IP com o final oculto), quem
  (conta mascarada `a***@dominio`; nome do usuário do painel quando o alerta é sobre papéis), o que mudou (papéis; valores da
  Empresa **mascarados**, antigo e novo), valores de estorno (total e maior), no alerta de dinheiro o **número do pedido** de cada
  ocorrência ([`ALERTA_DINHEIRO_QUAL_PEDIDO.md`](ALERTA_DINHEIRO_QUAL_PEDIDO.md)) e um botão para a tela certa do painel (o pedido ou o
  Status da loja no alerta de dinheiro; Usuários; Dados da empresa) — link só do próprio site.
- **NÃO leva:** senha, hash, token, código de acesso ou de 2FA, segredo, CPF/CNPJ, endereço completo, telefone/e-mail de cliente,
  conteúdo de mensagem, número de cartão, IP completo, user-agent cru, texto livre vindo de fora. Tudo escapado (layout único).
- **Rodapé SEM os contatos de Empresa** (R-121, decisão do dono de 16/10, mesma regra dos e-mails do estorno e do código):
  o layout único (#68) leva o WhatsApp e o e-mail de Empresa no rodapé dos e-mails de cliente, mas o alerta de "dados da Empresa
  mudaram" **não pode imprimir o número ou o e-mail que alguém acabou de trocar** (nem como texto, nem como link `wa.me`/`mailto:`).
  Por isso `renderAlertDelivery` carrega a marca com `loadEmailBrand({ contacts: false })` e `buildAlertEmail` ainda aplica
  `withoutContacts` por dentro (defesa em profundidade: um chamador que passe a marca completa continua sem contatos). O rodapé
  fica só com o nome da loja e o endereço do site.
- Valores da Empresa: WhatsApp `(11) 9••••-5678`; e-mail `j***@dominio`; endereço só as 8 primeiras letras + "…". **A máscara não pode
  esconder a troca** (M-1): se os dois valores têm a MESMA máscara mas são diferentes (mesmo DDD e final, mesma inicial e domínio), a
  linha diz "MUDOU — os trechos visíveis coincidem: confira no painel". Nome da loja, razão social e CNPJ são públicos e vão como estão.
- **Texto de fora num e-mail autêntico** (B-1/B-2): o domínio do e-mail digitado no login errado só leva letras, números, ponto e hífen,
  cortado em 24 caracteres; nomes do cadastro da equipe vão em uma linha, sem controle nem direção de texto, até 60 caracteres.
- A **instrução de ação** ("se não foi você, troque a senha…") vem ANTES de "este aviso é só informativo" (B-12).

## 4. Cenários de falha
| Cenário | Resultado |
|---|---|
| Provedor de e-mail fora | entrega `failed` e o job `retry-notifications` tenta de novo (até 4×); nada toca a operação |
| Worker parado | alertas atrasam (os dados continuam na auditoria; ao voltar o job varre as últimas 2 h); a prontidão já cobra o worker |
| Varredura roda duas vezes / dois workers | `event_key` único ⇒ um aviso só; trava de sessão do job |
| Enxurrada (ataque de força bruta, 5.000 falhas) | 1 e-mail por janela com a contagem; nunca uma caixa de entrada inundada |
| Rajada que termina dentro da janela | entra no e-mail da janela seguinte; o PRIMEIRO e-mail já avisou |
| Atacante troca o e-mail de alertas ou de avisos | o alerta de "Dados da Empresa mudaram" vai ao e-mail NOVO e ao destino **efetivo** ANTERIOR (mascarados) — **mesmo quando o campo de alertas estava vazio** e os alertas iam ao e-mail de avisos de venda (A-1) |
| Atacante esvazia o destino (um dos campos ou os dois) | a tela recusa esvaziar o único destino; esvaziado por outro caminho, o aviso da limpeza vai ao destino que valia antes (A-2) e a prontidão de produção BLOQUEIA |
| Atacante troca o WhatsApp para um número de mesmo DDD e final | a linha diz "MUDOU … confira no painel" (M-1) |
| Estorno feito direto no painel do Mercado Pago (Checkout Pro) | **não alerta** hoje (só o pedido pelo painel da Infinity) — R-122 |
| Alguém acerta a senha de um usuário do painel e erra o código do 2FA várias vezes | alerta do 2FA (bloqueio): sinal de senha vazada; o e-mail NÃO leva código nem segredo |
| Atacante troca o WhatsApp da loja | alerta com valor antigo e novo mascarados |
| E-mail do dono removido depois de enfileirar | entrega falha `no_recipient`; não repete |
| Auditoria sem linha (evento não auditado) | sem alerta — por isso as regras só usam ações que o sistema já grava |
| Linha de auditoria com campo estranho/ausente | a regra ignora o campo (nunca lança); o e-mail sai sem aquele detalhe |
| Falso positivo (o próprio dono errou a senha 5 vezes) | um e-mail informativo; sem bloqueio, sem efeito |

## 5. Impacto
- **Código:** módulo novo `src/modules/security-alerts/` (regras puras, montagem do e-mail, serviço de varredura),
  `config/security-alerts.ts` (janelas e limites), `alerts-settings.service.ts` + seção na tela Empresa (`empresa/page.tsx`, `actions.ts`), `prisma/seed/seed.ts` (chave `notifications.alerts_email`), `config/admin-actions.ts` + `admin-action-impact.ts` (painel de impacto `store.security_alerts`), job `src/jobs/security-alerts.ts` + linha em `runner.ts`,
  ramo `alert_*` em `notifications/deliveries.service.ts`, item `ALERTS_DESTINATION` em `ops/readiness.ts`, e
  `scripts/dev/alert-previews.ts` (monta os 8 alertas de exemplo para as capturas). Trava do job: `22_020` (a do `runner`);
  trava da varredura em si: `22_021` (pedida de dentro do job, por isso outra chave).
- **Sem migration, sem mudança em login/estorno/pagamento/usuários/configurações, sem tela nova.**
- **Limite de estorno configurável:** chave opcional `alerts.refund_limit_cents` na tabela `settings` (sem chave = R$ 1.000,00).
  A tela para editar fica para depois que o #64 (que mexe na tela Empresa) entrar.
- **Contrato com o 2FA do Arquiteto (B1):** ele só GRAVA a auditoria (`auth.login.new_device` com `actorType "user"`, `actorId` = `entityId` = usuário,
  `ip`, `userAgent`, `after { method, device }`; e `auth.mfa.locked/recovery_used/reset/reset_breakglass`) — sem segredo, código, token ou hash;
  o e-mail é daqui. Cópia do alerta ao e-mail da própria conta afetada: **não feita** (exigiria filtrar os eventos por pessoa para não
  expor aparelhos de outros usuários; sugestão para depois).
- **Fora do escopo:** o 2FA em si e o e-mail de "aparelho novo" (Arquiteto; aqui só o modelo do e-mail), monitor externo de 5xx/`/api/health`
  (continua pendente em G-OBSERVABILITY), SPF/DKIM/DMARC (checagem de produção à parte).

- **Reautenticação (M-7 da revisão, feita na junção com a `main` `64a0c07`, que já tem o 2FA do #69):** `store.security_alerts` tem `stepUp: true` em `config/admin-actions.ts`, `saveAlertsEmailAction` chama `await requireStepUp(u, fd, "store.security_alerts")` como PRIMEIRA espera, a seção da tela Empresa mostra o campo do código (`<StepUpField id="su-alertas">`) e as duas listas do `admin-step-up.test.ts` incluem a chave e a action (o teste estático reprova toda chave `store.*` sem `stepUp` ou `stepUpExempt`). Sem 2FA ativo na conta, o campo manda ativar em Segurança.

## 6. Rollback
- **Sem deploy:** parar o job `security-alerts` (nada mais é enfileirado). Esvaziar os e-mails de destino **não** é rollback: é o caminho de um atacante (a tela recusa esvaziar o único destino e a limpeza avisa o destino anterior).
- **Com deploy:** reverter o PR (sem migration; linhas de `notification_deliveries` já criadas ficam inertes — template
  desconhecido vira `entity_missing`, sem reenvio).

## 6b. Junção com o #68 (layout único com textos) e o #61 (lembrete de pagamento) — 16/10
O #70 nasceu empilhado no #68 e foi atualizado sobre o head `264a95f` (que já traz a `main` `708181d`, com o #61 e o #62).
Pontos de contato resolvidos, todos aditivos: **jobs** — `payment-reminders` (`22_011`, #61) e `security-alerts` (`22_020`) lado a
lado no `runner.ts` e no teste de jobs de `ops.test.ts`; **entregas** — `deliveries.service.ts` mantém o ramo "Falar com o
cliente" do #62 (`staffTargetForCase`) e o `isAlertTemplate(...) ? renderAlertDelivery(...) : renderSupport(...)` dos alertas;
**painel de impacto** — `store.company` do #68 (com `risk`) e `store.security_alerts` ficam como duas entradas separadas;
**RISK_REGISTER** — R-122…R-124 (LOW) entram depois do R-121; contagem LOW 47 → 50; próximo livre **R-134**. O alerta usa
`renderEmail` com blocos (sem o `extra` removido pelo #68). **Achado da junção** (corrigido neste PR, teste antes e depois em
`docs/evidence/alertas-seguranca/before-rebase-contatos.log`): sem o ajuste do rodapé acima, o alerta herdaria os contatos de Empresa
do layout novo e imprimiria o número trocado por inteiro.

## 7. Testes (escritos antes do código; 2ª rodada em 16/10: campo próprio e 2FA; 3ª: rodapé sem contatos após a junção com o #68)
Puros: cada regra (limiares exatos, janela, grupo), mascaramento (IP, e-mail, telefone, endereço), montagem do e-mail (tudo
escapado, link só do site, sem dado proibido), destinatários (novo + anterior). Banco: varredura enfileira uma vez; repetir não
duplica; throttle por janela e contagem acumulada; sem e-mail do dono nada sai; provedor fora ⇒ `failed` e a operação intacta;
e-mail do dono trocado ⇒ vai aos dois; auditoria com lixo não derruba o job; nenhum dado proibido no e-mail enviado.

## 7b. Revisão independente de 17/10/2026 (sobre `3409a86`) — o que mudou
**Corrigido neste PR (teste antes em `docs/evidence/alertas-seguranca/before-revisao-17-10.log`, depois em `after-revisao-17-10.log`):** A-1 e A-2 (o "anterior" é o destino
EFETIVO; limpar o destino avisa e a prontidão de produção BLOQUEIA; a tela recusa esvaziar o único destino), M-1 (máscara igual com valor
diferente vira "MUDOU"), M-2(c) (falha definitiva não gasta a janela), M-3 (uma consulta por tipo; "N ou mais"), M-4 (mais ações de dinheiro; textos
corrigidos: o estorno feito direto no Mercado Pago não alerta), M-5 (nome da loja, razão social, CNPJ), M-6 (mais eventos do 2FA e de usuário), B-1, B-2, B-3,
B-5 e B-12. **Fica pendente, com dono:** M-2(a/b) (relógios e transação longa; R-122), o alerta do estorno
**observado** no Checkout Pro (R-122), B-4 (o e-mail pode listar evento de mais de 2 h), B-6 (`deviceLabel` duplicado), B-7 (reenvio manual aceita id `alert_*`),
B-8 (`validEmail` mais frouxo que `isSimpleEmail`), B-9 (worker parado > 2 h), B-11 (rito: teste e correção no mesmo commit nas rodadas 2 e 3 — esta rodada separa).

## 8. Capturas e revisão
`coordenacao\capturas\alertas\` (computador/celular, claro/escuro, um por alerta) para o "sim" visual do dono. Revisão
independente obrigatória (segurança/acesso/dinheiro: `infinity-reviewer`, `infinity-financial-review`,
`infinity-visual-accessibility-review`). Riscos residuais registrados no `RISK_REGISTER`: **R-122** (depende do worker e da
auditoria; sem destino nada sai), **R-123** (ataque lento abaixo dos limiares não alerta), **R-124** (destino único; troca fora da tela
não avisa). Além dos e-mails, a tela Empresa ganha a seção "Alertas de segurança por e-mail" (capturas em
`coordenacao\capturas\alertas\10-tela-empresa`).

## 9. R-23 completo: alertas de OPERAÇÃO (Arquiteto 14, 30/10/2026) — desenho ANTES do código

Pedido: fechar o R-23 / G-OBSERVABILITY (`R-83_R-86_BLOQUEIOS_PRODUCAO.md` §R-83, `IMPLANTACAO_SERVIDOR.md` §11: "alertas por e-mail são o
R-23") pelo **mesmo caminho** destes alertas — auditoria → job `security-alerts` (60 s) → fila de avisos → e-mail ao destino dos alertas.
Barato: sem serviço novo, sem custo, sem migration. Loja no ar desde 26/10 só com o UptimeRobot (aceite escrito do dono).

**O que muda.**
1. **Dinheiro** (`payment_anomaly`, janela de 15 min): entram `refund.failed` (o provedor recusou o estorno), `refund.unknown` (resultado
   desconhecido) e `refund.reconciled.failed` (a conferência achou o estorno recusado). Já são gravados pelo `refunds.service`.
2. **Tipo novo `ops_failure`** — "Atenção na operação da loja", janela de **60 min** (no máximo um e-mail por hora; o seguinte cobre tudo):
   | Sinal | De onde vem |
   |---|---|
   | erro 5xx em página, ação ou rota | `onRequestError` do Next (`src/instrumentation.ts`, que importa `src/instrumentation-node.ts` só dentro de `if (process.env.NEXT_RUNTIME === "nodejs")` — senão o sinal entrava no pacote edge e o `next dev` dava 500 em toda página; `config/__tests__/instrumentation-edge.test.ts`) → `ops.http_5xx` com a **rota-padrão** (ex.: `/produto/[slug]`), nunca o endereço real |
   | checkout falhando | `checkout_session.create.failed` (já gravado: o Mercado Pago recusou criar o pagamento); 5xx do checkout entram pelo item acima |
   | webhook recusado ou com falha nossa | rota do webhook: resposta 401 (assinatura) → `ops.webhook_rejected`; exceção (500) → `ops.webhook_error`. Recusa de assinatura só alerta a partir de **3** na janela (um robô isolado não acorda o dono) |
   | `email.failed` | já gravado pelos avisos ao cliente (os alertas usam a fila de avisos e não gravam `email.failed`: sem laço) |
   | tarefa automática (job) com erro | `src/jobs/runner.ts`: `job.error` → `ops.job_failed` com o nome do job |
   | backup fora do servidor | `backup.offsite.failed` e `backup.retention.failed` (já gravados); e, pedido da revisão do #161 (ALTA-1), a **configuração inválida** com `BACKUP_TARGET` já escolhido (`ops.backup_config_invalid`, do serviço `backup`; antes só ia para o log). Sem `BACKUP_TARGET` o backup ainda não foi configurado e nada alerta. Serviço `backup` parado não grava nada (R-122): a olhada semanal na prontidão continua (guia do backup, Parte 6). **Destino sem espaço (12/11/2026):** quando o Google Drive recusa por cota cheia (403 `storageQuotaExceeded`), o serviço grava `cause: "destination_full"` no `backup.offsite.failed` e o e-mail diz "backup fora do servidor falhou: o Google Drive das cópias está sem espaço — libere espaço ou amplie o plano" (lista fechada de causas e destinos; nunca o texto de erro do provedor). Limite de pedidos (429, `userRateLimitExceeded`) e permissão continuam no rótulo genérico |
   | token do Melhor Envio vencido/apagado | resposta 401/403 da cotação → `ops.shipping_auth_failed` (hoje a cotação cai para a tabela/retirada **em silêncio** — pendência do lançamento) |
3. **Contra enxurrada** (`src/modules/ops/ops-signals.ts`): cada sinal `ops.*` grava **uma** linha de auditoria por sinal e chave (job, rota)
   a cada **5 min por processo**, com a contagem do que veio no meio (`after.count`). Um robô martelando o webhook ou um erro em laço nunca
   enche a auditoria; o e-mail soma as contagens. Nunca lança: falha ao gravar (banco fora) só some — o UptimeRobot cobre a loja inteira fora.
   **Nunca é esperado** no caminho do cliente (revisão do #163, M-1): o webhook, a cotação do Melhor Envio e o gancho de erro do Next
   chamam com `void` — com o banco fora, a resposta ao Mercado Pago não espera o timeout do Prisma (teste com a auditoria travada). Só o
   worker (job com erro) e o serviço de backup esperam, fora de qualquer resposta.

**O que o e-mail leva.** Só o resumo "N × motivo", a hora e, por linha, o nome do job ou a rota-padrão e o código HTTP — nada de corpo
de pedido, e-mail, IP, token, mensagem de erro crua (pode ter dado de cliente). Botão: **Status da loja** (`/admin/status`).

**Cenários de falha.** Banco fora → nem o sinal nem o alerta saem (R-122; o monitor externo avisa). Worker parado → nenhum alerta
(R-122, inalterado). Resend fora → o alerta fica na fila e o reenvio tenta de novo (como os outros). Muitos processos → no máximo uma
linha por processo a cada 5 min. Robô com assinatura falsa → até 1 linha/5 min e alerta só com 3+; o 401 continua como antes (nada
muda na resposta ao Mercado Pago). Erro dentro do próprio gravador → engolido; a resposta da loja não muda. Acesso de outra pessoa: o
alerta vai só ao destino já configurado em Empresa (sem campo novo).

**Impacto.** `config/security-alerts.ts` (tipo e janela novos), `alert-rules.ts`, `alerts.service.ts` (filtro), `alert-email.ts`
(textos), `src/instrumentation.ts` (gancho de erro), `src/jobs/runner.ts`, a rota do webhook (só registra; resposta igual) e o provedor
do Melhor Envio (só registra no 401/403; o resultado continua `[]`). Sem migration, sem tela nova. A prontidão (`ALERTS`) continua uma
**declaração**: depois do deploy e de conferir um alerta de teste, o dono grava `ALERTS_CONFIGURED_AT` (passo do técnico, à mão, como o
`MP_HOMOLOGATED_AT`).
**Rollback:** reverter o commit; as linhas `ops.*` já gravadas ficam na auditoria (inofensivas; nenhum tipo antigo as lê).
**Testes primeiro:** `src/modules/security-alerts/__tests__/ops-alerts.test.ts` e `src/modules/ops/__tests__/ops-signals.test.ts`
(antes/depois em `docs/evidence/alertas-seguranca/arq14-*.log`).

**Conferir depois do deploy (antes de gravar `ALERTS_CONFIGURED_AT`).** Com o destino dos alertas preenchido em Empresa: de fora, mandar
avisos falsos ao webhook (sem assinatura: o Mercado Pago não é tocado, a loja responde 401 como sempre), com o comando abaixo — **duas
vezes agora e uma terceira pelo menos 5 minutos CRAVADOS depois da 1ª** (marque no relógio; na dúvida, espere 6 min — com 4 min 59 s a
terceira só conta e não grava, e o e-mail não vem). A 1ª grava a linha; as do meio só contam e entram na linha seguinte, que só sai
depois de 5 min — é a trava contra enxurrada:
`curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "https://<domínio>/api/webhooks/mercadopago?type=payment&data.id=1"`
(cada vez imprime `401`). Em até ~2 min depois da terceira, chega o e-mail "Atenção na operação da loja" com "aviso do Mercado Pago
recusado" (3 na soma). Junto com o UptimeRobot (V-60) e os alertas de segurança, isso cobre a lista do R-23; aí o técnico grava
`ALERTS_CONFIGURED_AT='AAAA-MM-DD'` à mão, com a autorização escrita do dono (usuário `infinity`, sem `sudo`, conferir uma linha e o
600 — mesmo roteiro do `GUIA_BACKUP_GOOGLE_DRIVE.md` Parte 5). Se o e-mail não vier, olhar `infinity-compose logs --tail 50 worker`
(job `security-alerts`). Limite conhecido da trava: as ocorrências contadas no fim de uma rajada só aparecem quando vier uma depois de
5 min (a primeira de cada rajada sempre grava e já alerta, menos o webhook recusado, que precisa de 3).
**Fica de fora (resíduo, R-122):** worker parado não avisa (nem o próprio alerta sai) e falha definitiva de aviso da fila
(`notification_deliveries` com `failed`) não vira `email.failed`.

## 10. Worker parado em silêncio — batimento (RG-10 da revisão geral, R-185; Arquiteto 14, 31/10/2026) — desenho ANTES do código

**Problema** (`coordenacao/revisao-geral-dinheiro-estoque.md`, RG-10; amplia o R-122). Todos os jobs rodam num processo só (`src/jobs/runner.ts`).
Se ele trava (transação presa, R-94) ou para (deploy com falha, disco, volume), ninguém percebe: as reservas não expiram (a prateleira fica
"esgotada"), Pix aprovado cujo webhook se perdeu não é descoberto, estornos desconhecidos não são conciliados e **os próprios alertas por
e-mail param** (saem do worker). O `/api/health` só testa o banco, e o monitor externo (UptimeRobot, V-60) só olha ele.

**O que muda.**
1. **Batimento.** O laço do worker (`loop()`, o serviço `worker` — nunca o `--once` de teste/cron) grava a hora na linha interna
   `settings` `ops.worker_heartbeat` **antes de cada job**, no máximo uma vez por minuto (`src/modules/ops/worker-heartbeat.ts`). Gravar
   entre os jobs (e não num relógio à parte) faz um job **travado** também parar o batimento — é o caso da transação presa. Sem migration
   (a linha é criada na 1ª gravação; nenhuma tela lista essa chave).
2. **Prazo:** `WORKER_HEARTBEAT_MAX_MINUTES` (padrão **20**, aceito de 3 a 120). Revisão do #186, MÉDIA-1: acima do teto da transação de
   um job (10 min, `runner.ts`) — um job lento e legítimo não vira "worker parado". O laço dá a volta a cada ~10 s; o batimento é tentado no
   máximo 1×/min, também quando a gravação falha (BAIXA-2).
3. **`/api/health`** — revisão do #186, ALTA-1, a opção mais segura:
   - **`/api/health` puro** continua **200** com o banco ok (o corpo ganha `worker`: `ok` | `stale` | `unknown`). Ele é a trava do
     `HEALTHCHECK` do Docker, do `infinity-atualizar` (espera o health), do `infinity-pagamento` (confere a loja depois de ligar/desligar) e
     do `05-proxy.sh` (volta o nginx se o health não der 200). Com o 503 do worker ali, esses scripts diriam "loja fora do ar" e
     **voltariam atrás com a loja de pé** — justo na hora de emergência. `config/__tests__/health-gates.test.ts` trava que nenhum deles use
     o endereço estrito.
   - **`/api/health?worker=1`** responde **503** quando o batimento passou do prazo. É o endereço do **UptimeRobot**: ele manda o e-mail ao
     dono **mesmo com o worker morto** (o alerta por e-mail da loja não sairia). Passa pela mesma regra do nginx (`location = /api/health`,
     sem senha de porta; conferido com nginx que o `?worker=1` chega ao app). Não depende de "palavra-chave" no monitor.
   - Sem batimento nenhum ainda (instalação nova, CI, E2E, demonstração — onde o worker não roda) → `worker: "unknown"` e 200 nos dois.
     Banco fora → 503 nos dois, como antes. Falha só ao LER o batimento → `unknown`, nunca "banco fora" (BAIXA-1).
   - **Passo do dono depois do deploy:** no UptimeRobot, trocar o endereço do monitor para `https://<domínio>/api/health?worker=1`
     (`IMPLANTACAO_SERVIDOR.md` §12, item 4). Até lá, o aviso de worker parado vem só da prontidão e do e-mail do item 5.
4. **Prontidão** `WORKER_HEARTBEAT`: em dia → PRONTO; velho → BLOQUEADO em produção (AVISO fora); nenhum batimento → AVISO em produção
   (PRONTO fora: dev e testes não têm worker).
5. **Alerta R-23 depois do fato.** Ao subir, o worker compara o último batimento com o prazo: se passou, grava o sinal
   `ops.worker_stalled` (§9) → e-mail "Atenção na operação da loja" com "o worker ficou parado". É o aviso **dentro** da loja; o aviso
   **durante** a parada é o do UptimeRobot (item 3).
6. **Checklist de deploy** (`IMPLANTACAO_SERVIDOR.md` §9): depois do `infinity-atualizar`, `curl -s https://<domínio>/api/health` tem de
   mostrar `"worker":"ok"` em até ~1 min.

**Cenários de falha.** Worker para → em até 20 min o `/api/health?worker=1` dá 503 → UptimeRobot avisa o dono; quando volta, chega o e-mail
do R-23. Os scripts de deploy e emergência seguem funcionando (o `/api/health` puro continua 200 — ALTA-1 do #186).
Job travado (transação presa) → o laço não chega ao próximo batimento → idem. Banco fora → 503 (como antes) e o batimento não grava. Dois
workers (deploy sobreposto) → os dois gravam a mesma linha; vale o mais recente (correto: há worker vivo). Relógio do contêiner errado → o
app e o worker leem o mesmo relógio do servidor. Gravação do batimento falha → o laço segue (nunca derruba os jobs); se continuar falhando,
o batimento envelhece e acusa — do lado seguro. Parada proposital (`infinity-compose stop worker` em manutenção) → o UptimeRobot avisa: é o
comportamento certo (a loja está sem reservas expirando nem busca de pagamento). Voltar o código para uma versão sem o batimento e depois
vir de novo para esta (rollback + avanço) → na 1ª subida pode chegar o e-mail "o worker ficou parado" mesmo com o worker rodando o tempo todo
(a versão antiga não batia): ignorar se o rollback explicar (BAIXA-3).

**Impacto.** `src/jobs/runner.ts` (grava no laço; sinal ao subir), `src/modules/ops/worker-heartbeat.ts` (novo), `src/app/api/health/route.ts`,
`src/modules/ops/readiness.ts`, `src/modules/ops/ops-signals.ts` + `alert-email.ts` (sinal e texto). Sem migration, sem tela nova, sem dado
pessoal. **Rollback:** reverter o commit; a linha `ops.worker_heartbeat` fica (inofensiva).
**Testes primeiro:** `tests/db/worker-heartbeat.test.ts` (health puro × `?worker=1`, prazo padrão de 20 min, prontidão, batimento no laço
com trava de 1 min também na falha, sinal ao subir) e `config/__tests__/health-gates.test.ts` (Docker, atualizar, pagamento, 05-proxy e o
smoke do CI usam o health puro).
