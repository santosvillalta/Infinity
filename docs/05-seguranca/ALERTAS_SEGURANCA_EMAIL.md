# Alertas de segurança por e-mail ao dono (R-23)

> [Índice da documentação](../README.md) › **Segurança**

> Pedido do dono (15/10/2026): "segurança é um dos pilares principais da loja". Fecha uma parte do R-23 / G-OBSERVABILITY
> (`LAUNCH_READINESS.md`): hoje a observabilidade é só log + auditoria; ninguém é avisado quando alguém tenta entrar, estorna
> muito, mexe em papéis ou troca o WhatsApp da loja. Este documento foi escrito **antes** do código (regra do `CLAUDE.md`):
> o alerta é detecção de segurança e lê o que toca acesso, dinheiro e dados da Empresa.

## 1. O que o dono passa a receber
Um e-mail curto, com a identidade da loja, para o **e-mail para alertas de segurança** — campo PRÓPRIO na tela Empresa
(`notifications.alerts_email`, decisão da coordenação, 16/10). Campo vazio, marcador ou inválido ⇒ usa o "E-mail para avisos de
venda" (`notifications.owner_email`, PR #64); os dois vazios ⇒ nada sai e a prontidão avisa (`ALERTS_DESTINATION`, AVISO).

| Alerta | O que dispara (sinal na auditoria) | Janela / limite |
|---|---|---|
| **Tentativas de login erradas no painel** | ≥ 5 `auth.login.failed` para a mesma conta em 15 min, ou ≥ 10 no total, ou qualquer `auth.login.rate_limited` | 1 e-mail por 30 min |
| **Login novo no painel** (aparelho novo) | `auth.login.new_device` (gravado pelo 2FA do Arquiteto; sem esse registro o alerta fica dormente) | 1 e-mail por 5 min |
| **Estornos fora do normal** | um `refund.requested` com valor ≥ limite (padrão R$ 1.000,00; configurável) ou ≥ 3 estornos em 60 min | 1 e-mail por 30 min |
| **Atenção no dinheiro** (pagamento/webhook) | `payment.webhook.amount_mismatch`, `payment.exception.opened.*`, `checkout_session.failed_but_charged`, `checkout_charge.orphan`, `checkout_session.create.unknown`, `refund.provider_amount_divergence` | 1 e-mail por 15 min |
| **Papel de usuário mudou** | `user.roles.changed`, `user.created`, `user.password.reset` (de outra pessoa) | 1 e-mail por 5 min |
| **Dados da Empresa mudaram** | `setting.updated` com chave `store.whatsapp_number`, `store.email`, `store.address`, `store.pickup_address`, `store.origin_zip`, `notifications.owner_email`, `notifications.alerts_email` | 1 e-mail por 5 min; vai também ao e-mail ANTERIOR (de alertas ou de avisos de venda) |
| **Segundo fator (2FA) do painel** | `auth.mfa.locked` (senha certa, código errado várias vezes — sinal de senha vazada), `auth.mfa.recovery_used`, `auth.mfa.reset` (por administrador), `auth.mfa.reset_breakglass` — gravados pelo B1 do Arquiteto; sem esse registro o alerta fica dormente | 1 e-mail por 5 min |

**Agrupar contra enxurrada:** no máximo **um e-mail por tipo por janela**; o e-mail seguinte cobre TODOS os eventos desde o
anterior ("N ocorrências desde o último aviso", lista dos 10 mais recentes). Nada é descartado em silêncio: o que caiu dentro
da janela entra no e-mail da janela seguinte.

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

## 3. O que o e-mail leva — e o que NÃO leva
- **Leva:** o tipo, quantas ocorrências, quando (horário de Brasília), de onde só **mascarado** (IP com o final oculto), quem
  (conta mascarada `a***@dominio`; nome do usuário do painel quando o alerta é sobre papéis), o que mudou (papéis; valores da
  Empresa **mascarados**, antigo e novo), valores de estorno (total e maior) e um botão para a tela certa do painel (Centro
  de atenção, Usuários, Dados da empresa) — link só do próprio site.
- **NÃO leva:** senha, hash, token, código de acesso ou de 2FA, segredo, CPF/CNPJ, endereço completo, telefone/e-mail de cliente,
  conteúdo de mensagem, número de cartão, IP completo, user-agent cru, texto livre vindo de fora. Tudo escapado (layout único).
- **Rodapé SEM os contatos de Empresa** (R-121, decisão do dono de 16/10, mesma regra dos e-mails do estorno e do código):
  o layout único (#68) leva o WhatsApp e o e-mail de Empresa no rodapé dos e-mails de cliente, mas o alerta de "dados da Empresa
  mudaram" **não pode imprimir o número ou o e-mail que alguém acabou de trocar** (nem como texto, nem como link `wa.me`/`mailto:`).
  Por isso `renderAlertDelivery` carrega a marca com `loadEmailBrand({ contacts: false })` e `buildAlertEmail` ainda aplica
  `withoutContacts` por dentro (defesa em profundidade: um chamador que passe a marca completa continua sem contatos). O rodapé
  fica só com o nome da loja e o endereço do site.
- Valores da Empresa: WhatsApp `(11) 9••••-5678`; e-mail `j***@dominio`; endereço só as 8 primeiras letras + "…".

## 4. Cenários de falha
| Cenário | Resultado |
|---|---|
| Provedor de e-mail fora | entrega `failed` e o job `retry-notifications` tenta de novo (até 4×); nada toca a operação |
| Worker parado | alertas atrasam (os dados continuam na auditoria; ao voltar o job varre as últimas 2 h); a prontidão já cobra o worker |
| Varredura roda duas vezes / dois workers | `event_key` único ⇒ um aviso só; trava de sessão do job |
| Enxurrada (ataque de força bruta, 5.000 falhas) | 1 e-mail por janela com a contagem; nunca uma caixa de entrada inundada |
| Rajada que termina dentro da janela | entra no e-mail da janela seguinte; o PRIMEIRO e-mail já avisou |
| Atacante troca o e-mail de alertas ou de avisos | o alerta de "Dados da Empresa mudaram" vai ao e-mail NOVO e ao ANTERIOR (mascarados) |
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

## 6. Rollback
- **Sem deploy:** esvaziar "E-mail para avisos de venda" (nada mais é enfileirado) ou parar o job `security-alerts`.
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

## 8. Capturas e revisão
`coordenacao\capturas\alertas\` (computador/celular, claro/escuro, um por alerta) para o "sim" visual do dono. Revisão
independente obrigatória (segurança/acesso/dinheiro: `infinity-reviewer`, `infinity-financial-review`,
`infinity-visual-accessibility-review`). Riscos residuais registrados no `RISK_REGISTER`: **R-122** (depende do worker e da
auditoria; sem destino nada sai), **R-123** (ataque lento abaixo dos limiares não alerta), **R-124** (destino único; troca fora da tela
não avisa). Além dos e-mails, a tela Empresa ganha a seção "Alertas de segurança por e-mail" (capturas em
`coordenacao\capturas\alertas\10-tela-empresa`).
