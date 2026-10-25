# Roteiro de homologação financeira — R-06 (Mercado Pago)

> [Índice da documentação](../README.md) › **Pagamentos**

> Status: **ROTEIRO PREPARADO, NÃO EXECUTADO.** H-00b (pesquisa na documentação oficial) feito em 02/10/2026 — §0. Nada
> aqui foi rodado contra o Mercado Pago. Base: PR #8, SHA
> `043c302292ff93b7e60e17ecb04b61e33a0b490e` (aprovado tecnicamente pela revisão independente; R-38 fechado no código; **R-06
> pendente**). Fontes reaproveitadas: `LAUNCH_READINESS.md` (G-PAYMENT, failure injection, backup/restore),
> `PRODUCTION_ROLLOUT_PLAN.md` (Fase 0), `HANDOFF_26C.md` (26C.3, R-37, R-38 e o procedimento coordenado de rollout/rollback),
> `RISK_REGISTER.md` (R-03, R-06, R-12, R-37, R-38, R-40).
>
> Regras desta homologação: ambiente ISOLADO, banco PRÓPRIO, **somente credenciais de TESTE** do Mercado Pago, nenhum dado
> real de cliente, nenhuma credencial em repositório, chat, print ou log. Qualquer operação com credencial de PRODUÇÃO (dinheiro
> real) está FORA deste roteiro — ver §7, Trilha B, que depende de decisão explícita do dono.

---

## 0. H-00b — o que a documentação oficial diz (pesquisa de 02/10/2026)

**Como foi feita (limites desta pesquisa):** a leitura direta das páginas de `www.mercadopago.com.br` foi BLOQUEADA pela política
de rede deste ambiente; os trechos abaixo vêm da ferramenta de BUSCA sobre o domínio oficial (títulos, URLs e resumos de
trechos das páginas oficiais). Datas de atualização das páginas **não visíveis** (desconhecidas). Data da consulta:
**02/10/2026**. Antes de executar, uma pessoa deve abrir cada URL, conferir o texto atual e anotar a data exibida
(campo "Verificado em" da tabela). Onde a documentação não esclarece, está marcado **DESCONHECIDO**; onde há trechos
contraditórios, **CONFLITANTE**.

| # | Pergunta | Resposta encontrada | Situação | Fonte oficial (consulta 02/10/2026) | Verificado em |
|---|---|---|---|---|---|
| D1 | Credencial de teste permite **criar** Pix? | Sim pela API (cria a cobrança). | Confirmado (trecho) | [Pix — Checkout API (orders)](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/pix) | |
| D2 | Credencial de teste permite **pagar/aprovar** Pix? | "Pagamentos com Pix não podem ser feitos em ambientes de teste." Na API **Orders** (`/v1/orders`) há um teste com valores pré-definidos (`payer.first_name = APRO`) que passa a `approved` sozinho. A Infinity usa a API **Payments** (`/v1/payments`), à qual esse atalho NÃO se aplica pela documentação. | Confirmado: NÃO dá para pagar. Aprovação simulada via `/v1/payments`: **DESCONHECIDO** | [Ajuda: Posso pagar com Pix em ambiente de teste?](https://www.mercadopago.com.br/ajuda/pagar-pix-ambiente-de-teste_36545) · [Pix — teste (orders)](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/pix) | |
| D3 | Credencial de teste permite criar e **aprovar boleto**? | Cria (`bolbradesco`, `/v1/payments`), mas o teste "só verifica a criação"; o status fica `pending` (`pending_waiting_payment`) — o pagamento real é que o conclui. Na API Orders o e-mail do pagador precisa ser `test_user_br@testuser.com`. | Confirmado: cria, NÃO aprova | [Boleto — teste (orders)](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/boleto) · [Outros meios — Checkout API (payments)](https://www.mercadopago.com.br/developers/en/docs/checkout-api-payments/integration-configuration/other-payment-methods) | |
| D4 | Dá para **estornar** com credencial de teste? | Sim: `POST /v1/payments/{id}/refunds` com o Access Token de teste; parcial com `amount`, total sem. Exige um pagamento **aprovado** — em teste, só cartão de teste aprova (D2/D3). | Confirmado (trecho) — só sobre pagamento de cartão de teste | [Criar reembolso (API Reference)](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api-payments/create-refund/post) · [Reembolsos e cancelamentos](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/refunds-cancellations) | |
| D5 | `X-Idempotency-Key` no estorno | Cabeçalho obrigatório; "permite repetir requisições com segurança, sem o risco de realizar a mesma ação mais de uma vez" (ex.: dois estornos idênticos); sem ele → 400 `empty_required_header`. **Retenção da chave** e comportamento com a MESMA chave e corpo DIFERENTE: **DESCONHECIDO** | Parcial | [Criar reembolso](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api-payments/create-refund/post) · [Notícia: uso obrigatório da idempotency key](https://www.mercadopago.com.br/developers/pt/news/2023/01/04/Idempotency-key-usage-will-be-mandatory) | |
| D6 | **Webhook assinado** em teste | A assinatura vem no cabeçalho `x-signature`; o segredo fica em *Suas integrações → aplicação → Webhooks → Configurar notificações*. Há URL de **modo teste** separada da de produção e o botão **Simular** (escolhe a URL, o evento e o `data.id`). Um trecho diz que **pagamentos de teste NÃO geram notificação** (só a simulação); um artigo de blog sugere o contrário. | Assinatura e simulação: confirmadas. Notificação REAL de pagamento de teste: **CONFLITANTE** | [Webhooks — notificações](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/additional-content/notifications/webhooks) · [Configurar notificações de pagamento](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/payment-notifications) · [Blog: testar no sandbox](https://www.mercadopago.com.br/blog/testar-checkout-mercado-pago-ambiente-testes) | |
| D7 | **Contestação (chargeback)** em teste | Nenhuma documentação encontrada. | **DESCONHECIDO** | — | |
| D8 | Contas e credenciais necessárias | Aplicação em *Suas integrações*; **contas de teste** vendedor e comprador (distintas; até 15; não podem ser excluídas); credenciais de teste em *Dados da integração → Testes → Credenciais de teste*; o Access Token de teste **começa com `APP_USR`** (não existe domínio de sandbox: os testes usam os endpoints produtivos com credencial de teste). | Confirmado (trechos) | [Contas de teste](https://www.mercadopago.com.br/developers/pt/docs/your-integrations/test/accounts) · [Cartões de teste (orders)](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/cards) · [Criar aplicação](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/create-application) | |
| D9 | Cartões de teste | Resultado decidido pelo **nome do titular** (`APRO` aprovado, `OTHE` erro, `CONT` pendente, `FUND` saldo insuficiente…), CPF de teste `12345678909`; só funcionam com credencial de teste. **Cartão está DESLIGADO na interface da Infinity.** | Confirmado (trecho) | [Cartões de teste](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/cards) | |

### 0.1 Consequências para este roteiro
1. **Pix e boleto não podem ser aprovados com credencial de teste** (D2, D3). Todo cenário que depende de pagamento APROVADO
   de Pix/boleto (marcados ⓐ) **não é executável na Trilha A**. Estornos em teste (D4) só existem sobre pagamento de cartão de
   teste — e o cartão não está ligado na loja.
2. **Notificação real de pagamento de teste: conflitante** (D6) — a Trilha A garante só a simulação assinada (H-03/H-06 via
   *Simular*); a entrega real de webhook de pagamento só fica provada na Trilha B.
3. **Sondagem de API isolada (Trilha A-API, §9)**: sem passar pela loja, com credencial de teste, um pagamento de cartão de
   teste aprovado permite verificar as perguntas de **API** do MP (Q4 idempotência do estorno, Q5 listagem, Q6 parcial/total e
   saldo) — isso NÃO prova o fluxo da loja nem Pix/boleto.
4. **Achado no código (não corrigido nesta etapa):** `readiness.ts` identifica credencial de teste pelo prefixo `TEST-`; pela
   documentação (D8) o token de teste começa com `APP_USR`, igual ao de produção. Com credencial de teste, `MP_CREDENTIALS`
   aparecerá **READY** ("definidas") — o readiness NÃO detecta credencial de teste em produção. Registrar como risco e corrigir
   antes de produção (ex.: conferir a conta por `GET /users/me` e o marcador de usuário de teste — critério exato DESCONHECIDO).
5. **R-06 continua PENDENTE** enquanto qualquer cenário financeiro essencial do §7.1 não tiver sido executado com evidência —
   limitação do ambiente de teste não é comprovação (§7).

---

## 1. O que a homologação precisa provar (e o que não precisa)

A lógica da Infinity já está provada com gateway simulado e com o adapter real sobre `fetch` falso (1.236 testes de banco/unidade,
E2E, CI). A homologação prova **o que só o Mercado Pago real pode responder** (`HANDOFF_26C.md` §"Mercado Pago — o que é
documentação, simulação e homologação"):

| # | Pergunta aberta | Onde aparece no roteiro |
|---|---|---|
| Q1 | O webhook chega no domínio HTTPS, com assinatura válida, e o GET do pagamento devolve status/valor/referência coerentes? | H-03, H-05, H-06 |
| Q2 | Pix e boleto criados com a referência exclusiva `INF-<nº>-<id>` e a `X-Idempotency-Key` `pay-<id>`: repetição com a mesma chave devolve a MESMA cobrança? | H-01, H-02, H-09 |
| Q3 | A busca por `external_reference` encontra a cobrança cuja resposta se perdeu (conciliação da criação, R-37)? | H-08 |
| Q4 | `POST /v1/payments/{id}/refunds` com `X-Idempotency-Key` `refund-<id>`: repetição após resposta perdida devolve o MESMO estorno (mesmo `id`)? | H-12, H-14 |
| Q5 | `GET /v1/payments/{id}/refunds` lista estornos do painel e do sistema, com `id`/`amount`/`status` consistentes e completos? | H-11, H-13, H-15 |
| Q6 | Estorno parcial mantém o pagamento `approved` no MP; o total o leva a `refunded`? Estorno acima do saldo é recusado — com que status HTTP? | H-10, H-11, H-16 |
| Q7 | Cobrança adicional com a mesma `external_reference` (tentativa encerrada paga depois) chega como evento distinto? | H-09 |
| Q8 | Validade real do Pix/boleto × reserva de 30 min (R-40): o que chega depois do vencimento da reserva? | H-04 |
| Q9 | Contestação (`chargeback`) — dá para simular no ambiente de teste? | H-17 (pode ficar como limitação) |

**Não é objetivo**: cartão (desligado na interface — exige revisão própria antes de ligar), NF-e (STAGE 27, G-FISCAL), carga.

---

## 2. Pré-requisitos do ambiente isolado

### 2.1 Infraestrutura (tudo novo, nada compartilhado com dev/produção)
- Host próprio de homologação com **HTTPS e domínio público** (ex.: um subdomínio exclusivo de homologação) — o MP precisa
  alcançar `https://<host>/api/webhooks/mercadopago`. Proxy na frente com `CLIENT_IP_SOURCE` coerente (`x-real-ip` se o proxy
  SOBRESCREVE; ver `.env.example`).
- **Banco PostgreSQL 16 próprio** (ex.: `infinity_homolog`), sem nenhum dado de produção. Usuário de banco só deste ambiente.
  Backup antes de começar e ao final (`pnpm ops:backup-offsite`, cifrado — o `pnpm ops:backup` é só de desenvolvimento e recusa homologação).
- Build de produção do SHA `043c302292ff93b7e60e17ecb04b61e33a0b490e` (registrar o SHA no relatório). `pnpm install
  --frozen-lockfile` → `pnpm db:migrate` (30 migrations no PR #8; 34 com o Checkout Pro do PR #9; `pnpm db:migrate:status` = up to date) → `pnpm build` → `next start`.
- **Worker rodando** (`pnpm jobs:run`): `poll-payments` (5 min), `reconcile-refunds` (2 min), `expire-reservations` (1 min) e
  os demais. Sem worker, os cenários de recuperação não fecham.
- Relógio do host sincronizado (NTP): os cenários de prazo dependem dele.
- Logs da aplicação e do worker persistidos (arquivo/coletor) com retenção ≥ 30 dias; nenhum log com token/cabeçalho de
  autorização (a aplicação já não registra; conferir o proxy).

### 2.2 Configuração (valores só no cofre do provedor; nunca no repositório)
| Variável | Valor na homologação |
|---|---|
| `DATABASE_URL` | o banco próprio de homologação |
| `NEXT_PUBLIC_SITE_URL`, `AUTH_URL` | `https://<host-de-homologação>` (mesma origem) |
| `AUTH_SECRET`, `APP_ENCRYPTION_KEY` | gerados SÓ para este ambiente (`openssl rand -base64 32`, um para cada); segredo ausente, curto, de exemplo ou trivial (menos de 10 caracteres diferentes) **não sobe** (R-85) |
| `MP_PUBLIC_KEY`, `MP_ACCESS_TOKEN` | credenciais de **TESTE** da aplicação de homologação no MP (*Dados da integração → Testes → Credenciais de teste*; o token de teste começa com `APP_USR`, como o de produção — D8) |
| `MP_WEBHOOK_SECRET` | assinatura secreta configurada no painel do MP para a URL de homologação |
| `PAYMENT_GATEWAY_TIMEOUT_MS` | vazio (20 s); só H-08/H-14 usam outro valor, e só durante o cenário |
| `MP_HOMOLOGATED_AT` | **vazio** durante toda a homologação (preenchido só na aprovação, §6) |
| `EMAIL_TRANSPORT` | Resend com domínio de teste (nenhum e-mail para pessoa real); `outbox` é recusado em runtime de produção, e este servidor é produção para as guardas |
| `PAYMENT_GATEWAY_MODE` | NÃO `fixture` (o gateway tem de ser o MP) |
| `NODE_ENV` / `APP_ENV` | `production` / **`homologation`** (R-84): continua produção para todas as guardas; sem esse valor, o Checkout Pro com `MP_EXPECTED_ENVIRONMENT=homologation` **não abre sessão** em runtime de produção (contas de teste num servidor de produção). **Nunca** `staging-demo`/`e2e`/`test`/`development` aqui: desligam as guardas de produção |
| `CLIENT_IP_SOURCE` / `TRUSTED_PROXY_HOPS` | conforme o proxy (`x-real-ip`, ou `x-forwarded-for` com o número de proxies confiáveis); **sem isso o servidor não sobe** (R-52) |

`pnpm ops:readiness` **esperado** neste ambiente (o servidor de homologação nunca é go-live): BLOCKED **corretos** em `RUNTIME`
(`APP_ENV=homologation`), `MP_CREDENTIALS` e `CHECKOUT_PRO` (conta de TESTE em runtime de produção; conferir MANUALMENTE que o
token é o de teste da conta vendedora de teste — o prefixo `APP_USR-` não distingue), `PAYMENT_HOMOLOGATION` (até a aprovação),
`FISCAL`, `BACKUP_RESTORE` e `ALERTS` (go-live, R-83); `MP_WEBHOOK_SECRET`/`MP_WEBHOOK_URL`/`SITE_URL`/`AUTH_SECRET`/
`APP_ENCRYPTION_KEY` READY. Qualquer outro BLOCKED de pagamento ou de segurança = corrigir antes de começar.

### 2.3 Mercado Pago (painel)
Passo a passo simples no §10. Resumo: aplicação de homologação (Checkout Transparente/API), contas de teste vendedor e comprador
(distintas), credenciais de teste da aplicação, webhook em **modo teste** apontando para `https://<host>/api/webhooks/mercadopago`
(evento **Pagamentos**) com a assinatura secreta copiada para o cofre (`MP_WEBHOOK_SECRET`). Pagador de boleto: dados fictícios
(CPF de teste `12345678909`, D9; e-mail de teste exigido pelo MP — confirmar se `/v1/payments` exige `test_user_br@testuser.com`
como a API Orders: DESCONHECIDO).

### 2.4 Dados da loja
- Catálogo mínimo: 2 produtos publicados com estoque CONTROLADO e baixo (ex.: 3 unidades) — os cenários verificam baixa/retorno.
  Produtos de teste, identificados como tal; nada copiado da produção.
- Equipe: 1 administrador (`refunds.execute`, `orders.status`) e 1 atendente (para conferir permissões), senhas pela política.
- Seed só em banco NOVO e só com confirmação do dono (CLAUDE.md: nenhum seed destrutivo sem confirmação).

### 2.5 Checagens antes do 1º cenário (H-00)
1. `curl -fsS https://<host>/api/health` → `"db":"ok"`; `BASE_URL=https://<host> pnpm ops:smoke` verde.
2. `pnpm ops:readiness` no estado da §2.2.
3. Worker com log `started` e os jobs listados.
4. Webhook de teste do painel do MP chega e é RECUSADO sem assinatura válida (H-06) e ACEITO com ela.
5. Planilha de evidências aberta (§5) e backup inicial feito.
6. **H-00b (feito por pesquisa, §0)**: Pix e boleto NÃO são aprováveis com credencial de teste. Os cenários ⓐ ficam para a
   Trilha B (§7) e a sondagem de API (§9) cobre só as perguntas de API do MP. Confirmar no painel, na execução, que nada mudou
   na documentação (coluna "Verificado em" do §0).

---

## 3. Consultas de evidência (SOMENTE LEITURA)

Rodar com um usuário de banco **somente leitura**. Substituir `:pedido` pelo número do pedido.

```sql
-- Q-PED: pedido, pagamento que liquidou e situação
SELECT o.number, o.status, o.settled_payment_id, o.paid_at, o.shipped_at FROM orders o WHERE o.number = :pedido;
-- Q-PAG: tentativas/cobranças do pedido
SELECT p.id, p.status, p.creation_status, p.external_id, p.external_reference, p.amount_cents, p.refund_effects_due_at,
       p.refund_effects_version, p.refund_effects_hold, payment_refunded_out(p.id) AS saida_confirmada,
       payment_refund_exposure(p.id) AS exposicao, payment_refund_effects_proven(p.id) AS efeitos_provados
  FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.number = :pedido ORDER BY p.created_at;
-- Q-TX: transições de status
SELECT t.payment_id, t.kind, t.status_before, t.status_after, t.external_event_id, t.occurred_at FROM payment_transactions t
  JOIN payments p ON p.id = t.payment_id JOIN orders o ON o.id = p.order_id WHERE o.number = :pedido ORDER BY t.occurred_at;
-- Q-EST: ledger de estornos + evidência externa + confirmações
SELECT r.id, r.status, r.amount_cents, r.provider_amount_cents, r.provider_refund_id, r.provider_refund_id_source, r.review_reason,
       r.last_reconcile_code, r.effects_applied_at FROM payment_refunds r JOIN orders o ON o.id = r.order_id WHERE o.number = :pedido;
SELECT b.payment_id, b.provider_refund_id, b.amount_cents, b.status, b.source, b.previous FROM provider_refund_observations b
  JOIN payments p ON p.id = b.payment_id JOIN orders o ON o.id = p.order_id WHERE o.number = :pedido;
SELECT c.payment_id, c.external_id, c.status, c.amount_cents, c.via FROM payment_provider_confirmations c
  JOIN payments p ON p.id = c.payment_id JOIN orders o ON o.id = p.order_id WHERE o.number = :pedido;
-- Q-ESTQ: reservas e movimentos do pedido
SELECT r.id, r.status, r.quantity, r.expires_at, (SELECT string_agg(m.type::text, ',' ORDER BY m.created_at) FROM inventory_movements m
  WHERE m.reference_type = 'stock_reservation' AND m.reference_id = r.id) AS movimentos FROM stock_reservations r
  JOIN orders o ON o.id = r.order_id WHERE o.number = :pedido;
-- Q-EXC: exceções financeiras do pedido
SELECT e.kind, e.status, e.resolution, e.detail->>'reason' AS motivo, e.detail->>'externalId' AS cobranca FROM payment_exceptions e
  JOIN orders o ON o.id = e.order_id WHERE o.number = :pedido;
-- Q-AUD: trilha de auditoria (pedido e pagamentos dele)
SELECT a.created_at, a.action, a.entity_type, a.after FROM audit_logs a WHERE a.entity_id IN (
  SELECT o.id::text FROM orders o WHERE o.number = :pedido UNION SELECT p.id::text FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.number = :pedido)
  ORDER BY a.created_at;
-- Q-HOOK: inbox de webhooks do pagamento (dedupe por evento)
SELECT w.external_id, w.signature_valid, w.received_at, w.processed_at, w.error FROM webhook_inbox w
  WHERE w.provider = 'mercadopago' AND w.external_id LIKE :mp_payment_id || '%' ORDER BY w.received_at;
```

Conferir colunas exatas no schema do SHA homologado antes de usar (`prisma/schema.prisma`); as consultas não alteram nada.

---

## 4. Cenários

Convenções: **GW** = painel/API do MP; **PAG** = `payments`; **PED** = `orders`; **EST** = reservas/movimentos; **AUD** =
`audit_logs`. ⓐ = depende de aprovar pagamento com credencial de teste (H-00b). Cada cenário: executar UMA vez, registrar,
e só repetir se o roteiro mandar (repetição é parte do teste, nunca "tentar até passar").

### Bloco A — criação e confirmação

**H-01 Pix — criação e pagamento ⓐ**
Passos: checkout com 1 unidade → "Pagar com PIX" → QR exibido → pagar com o comprador de teste.
| | Esperado |
|---|---|
| GW | 1 pagamento `pending` → `approved`; `external_reference` = `INF-<nº>-<id da tentativa>`; valor = total do pedido |
| PAG | 1 linha: `creation_status=created`, `external_id` = id do MP, `pending` → `approved`; Q-TX: 1 transição `webhook` pending→approved |
| PED | `awaiting_payment` → `paid`; `settled_payment_id` = esta tentativa |
| EST | reserva `active` → `consumed` + 1 movimento `sale`; disponível −1 |
| AUD | `payment.create.requested`, `payment.created`, `order.status.paid` (1 cada); e-mail "pagamento aprovado" 1× |
Cliente: página do pedido sem QR depois de pago; "Recebemos seu pagamento".

**H-02 Boleto — criação, link e pagamento ⓐ**
Igual ao H-01 com boleto (link e linha digitável exibidos enquanto pendente). Registrar o prazo real de compensação no teste.
Se o boleto de teste não puder ser pago: registrar só a criação (GW `pending`, PAG `pending`, PED `awaiting_payment`, reserva
ativa) e marcar a confirmação como limitação.

**H-03 Webhook entregue e consulta coerente (Q1)**
No H-01: conferir em Q-HOOK o evento com `signature_valid` verdadeiro, `processed_at` preenchido e `error` vazio; GET do MP com o mesmo status/valor;
log sem "webhook mercadopago recusado". Tempo entre pagamento e `order.status.paid` registrado.

**H-04 Pagamento depois de a reserva vencer (R-40) ⓐ**
Criar Pix, aguardar > 30 min (reserva expira — `inventory.reservation.released.expired`), então pagar.
- Com estoque disponível: PED `paid`, AUD `order.paid.stock_reacquired`, EST nova baixa `sale` (1×).
- Sem estoque (zerar antes pela operação normal de estoque): PED `paid` SEM baixa, exceção `paid_without_stock` aberta,
  AUD `order.paid.stock_unavailable`; preparar/enviar BLOQUEADO; e-mail de "aprovado" NÃO enviado. Registrar a validade real
  que o MP aplicou ao Pix/boleto (Q8).

### Bloco B — webhook repetido, fora de ordem, inválido

**H-05 Webhook repetido**
Reenviar pelo painel do MP o mesmo evento do H-01 (≥ 3×) e, se possível, dois quase simultâneos.
| | Esperado |
|---|---|
| GW | nenhuma mudança |
| PAG | nenhuma transição nova (Q-TX igual ao H-01) |
| PED/EST | inalterados; 1 movimento `sale` |
| AUD | nenhum `order.status.paid` adicional; Q-HOOK com eventos novos marcados processados (o corpo nunca decide; status relido do MP) |

**H-06 Webhook inválido**
`POST` manual para `/api/webhooks/mercadopago` sem assinatura, com assinatura errada e com corpo alterado.
Esperado: 401/400, nada gravado em PAG/PED/EST, log "webhook mercadopago recusado"; nenhum dado do corpo usado.

**H-07 Webhook fora de ordem / atrasado ⓐ**
Num pedido pago com estorno parcial concluído (após H-10), reenviar um evento ANTIGO do pagamento (do momento `approved`).
Esperado: o sistema relê o MP; PAG continua `partially_refunded` (nunca regride a `approved`); PED inalterado; nenhum efeito
duplicado. Repetir com o evento antigo de um pedido totalmente estornado: continua `refunded`.

### Bloco C — timeout, resposta perdida e cobrança duplicada

**H-08 Timeout na criação da cobrança (R-37)**
Durante o cenário, impedir a RESPOSTA do MP (ex.: bloquear a saída para a API do MP no host por alguns segundos logo após o
envio, ou `PAYMENT_GATEWAY_TIMEOUT_MS` mínimo de 3000 com latência induzida no proxy — escolha do operador de infraestrutura;
registrar o método). Restaurar a rede.
| | Esperado |
|---|---|
| GW | 0 ou 1 cobrança com a referência da tentativa (nunca 2) |
| PAG | tentativa `creation_status=unknown`; cliente vê "Estamos confirmando seu pagamento" (sem "pague de novo"); clicar "Pagar" de novo devolve a MESMA tentativa |
| Depois | job/polling consulta por `external_reference`: se existe → `payment.reconciled.created` e a tentativa ganha o `external_id`; se não existe → continua consultada (ausência nunca vira "falhou") |
| PED/EST | `awaiting_payment`; reserva mantida durante o hold (`reservationHoldMaxMinutes`) |
| AUD | `payment.create.unknown`, `payment.reconcile.checked`/`payment.reconciled.created` |

**H-09 Cobrança duplicada / adicional (Q2, Q7) ⓐ**
(a) Duas abas, "Pagar" quase simultâneo → GW 1 cobrança; PAG 1 tentativa viva (a 2ª aba recebe a mesma).
(b) Tentativa A criada (Pix), A encerrada (cancelada/expirada no MP), tentativa B criada e PAGA; depois pagar a cobrança de A
(se o MP permitir pagar uma cobrança encerrada; senão, registrar como limitação).
Esperado em (b): PED `paid` por B (`settled_payment_id` = B); A gera exceção `unmatched_provider_payment` (`order_already_paid`)
visível em "exigem ação"; nada de estorno automático. Estornar A pelo pagamento específico → exceção resolvida, PED/EST de B
intocados, AUD `payment.refund_effects_discarded` (`additional_charge`).

### Bloco D — estornos

**H-10 Estorno parcial pelo painel da Infinity ⓐ**
Pedido pago de R$ X → estornar 40% pelo admin.
| | Esperado |
|---|---|
| GW | 1 estorno `approved` de 40%; pagamento continua `approved` no MP (Q6) |
| PAG | `partially_refunded`; ledger: 1 linha `succeeded`, `provider_refund_id` = id do MP, `provider_refund_id_source=post_response`; `saida_confirmada` = 40% |
| PED/EST | `paid`; estoque inalterado (estorno é dinheiro, não estoque) |
| AUD | `refund.requested`, `refund.succeeded`, `payment.refunded` (`partial: true`) — 1 cada; e-mails "iniciado" e "concluído" |
Teto: tentar estornar 61% → recusado com "máximo permitido (60,00)" e nada enviado ao MP.

**H-11 Estorno total pelo sistema (pedido NÃO enviado) ⓐ**
| | Esperado |
|---|---|
| GW | estornos somam 100%; pagamento `refunded` |
| PAG | `refunded`; `efeitos_provados = true`; `refund_effects_due_at` vazio ao final |
| PED | `refunded` |
| EST | movimento `cancellation` por reserva (1×); disponível volta |
| AUD | `refund.succeeded`, `payment.refunded`, `order.status.refunded` (1 cada) |
Cancelamento: repetir partindo de uma solicitação de cancelamento APROVADA → solicitação vira `completed` automaticamente.

**H-12 Estorno total de pedido JÁ ENVIADO ⓐ**
Pedido pago → preparar → enviar (com rastreio) → estornar 100%.
Esperado: PED `refunded`, EST **sem** `cancellation` (mercadoria saiu), AUD `order.refunded.stock_not_restored` 1×.

**H-13 Estorno feito no PAINEL do MP (fora da Infinity) ⓐ**
(a) parcial no painel → webhook → Q-EST: observação com o `id` do MP; PAG `partially_refunded`; teto do admin já desconta.
(b) painel 60% + sistema 40% → PAG `refunded`, PED `refunded`, estoque 1×, sem estorno local inventado (ledger só com a parte
do sistema). (c) painel 100% sem nada no sistema → mesmo resultado de (b), com confirmação registrada (Q-EST
`payment_provider_confirmations` via `webhook_query`).

**H-14 Timeout no ESTORNO (resposta perdida, Q4) ⓐ**
Mesmo método do H-08 durante o "Estornar".
| | Esperado |
|---|---|
| GW | 0 ou 1 estorno (nunca 2) |
| PAG/ledger | linha `unknown` (ou `processing`), valor RESERVADO; admin mostra "Resultado ainda não confirmado — não faça outro estorno"; sem botão de tentar de novo |
| Teto | o valor fica reservado: um novo estorno do mesmo valor é recusado |
| Depois | "Verificar situação no Mercado Pago" e o job `reconcile-refunds` só CONSULTAM (Q-AUD: nenhum `refund.requested` novo; GW: nenhum POST novo) |
| Resolução | com id do MP conhecido → `succeeded`/`failed` pelo id; sem id → continua `unknown` reservado com `identity_unproven` (revisão humana — comportamento CORRETO, não falha) |
| PED/EST | inalterados enquanto `unknown` |
A pergunta "a mesma `X-Idempotency-Key` devolve o mesmo estorno?" (Q4) é respondida SÓ pela sondagem controlada do §9, fora da
loja e com credencial de teste — nunca pelo sistema (o sistema não reenvia por desenho).

**H-15 Conciliação e listagem (Q5) ⓐ**
Depois de H-10 a H-14: para cada pagamento, comparar a lista de estornos do MP (painel/relatório) com Q-EST (ledger +
observações). Esperado: todo estorno do MP aparece por `id` exatamente uma vez; nenhum valor associado por valor/data;
`exposicao` ≥ dinheiro realmente devolvido; `saida_confirmada` ≤ dinheiro realmente devolvido.

**H-16 Estorno acima do saldo no MP (Q6) ⓐ**
Com o painel do MP estornando entre a consulta e o POST (dois operadores combinados), forçar o POST do sistema acima do saldo.
Esperado: o MP recusa; o sistema grava `unknown` (HTTP de erro não prova nada) e reserva; registrar o status HTTP e o corpo
(sem dados pessoais) que o MP devolveu.

**H-17 Contestação (chargeback) (Q9)**
Se o ambiente de teste permitir simular: PAG `chargeback`, confirmação `via=webhook_query`, PED `refunded`, estoque conforme
envio, AUD 1×. Se não permitir: registrar como LIMITAÇÃO conhecida (a lógica está coberta por testes com gateway simulado).

### Bloco E — concorrência

**H-18 Clique duplo / duas abas no estorno ⓐ**: mesmo formulário enviado 2× → 1 estorno (mesma chave idempotente).
**H-19 Dois administradores ao mesmo tempo ⓐ**: A estorna 70% e B 50% simultaneamente num pagamento de 100% → um conclui, o
outro é recusado pelo teto (nunca 120% no MP).
**H-20 Estorno × expedição ⓐ**: um operador estorna 100% enquanto outro tenta "preparar/enviar" → se a reserva do estorno vem
antes, a expedição é RECUSADA ("expedição bloqueada"); se a expedição vem antes, o estorno pós-envio segue (H-12). Nunca os dois.
**H-21 Webhook × resposta da criação ⓐ**: pagar o Pix muito rápido (o webhook pode chegar antes da resposta da criação) →
1 cobrança ligada à tentativa, nenhuma exceção indevida, 1 `order.status.paid`.

### Bloco F — recuperação após falha

**H-22 Queda do worker**: parar o worker por 15 min com um estorno `unknown` e um pagamento pendente; religar.
Esperado: os jobs retomam sozinhos; nada duplicado; `pnpm ops:readiness` mostra `REFUNDS_UNCONFIRMED` e volta a READY quando
resolvido.
**H-23 Queda da aplicação no meio do fluxo ⓐ**: reiniciar o processo da aplicação logo depois de confirmar um estorno total
no MP (antes de a tela responder). Esperado: estado `processing`/`succeeded` coerente; obrigação de efeitos cumprida pelo job
(PED `refunded`, estoque 1×, `refund_effects_due_at` vazio ao final); AUD sem duplicação.
**H-24 Webhook perdido**: desativar temporariamente o webhook no painel do MP, pagar um Pix ⓐ, reativar. Esperado: o job
`poll-payments` confirma em ≤ 5–10 min; mesmo estado do H-01.
**H-25 Restore**: backup → restore em banco NOVO (procedimento de `LAUNCH_READINESS.md` "Prova de restore") → conciliar contra
o MP o que aconteceu depois do backup (`HANDOFF_26C.md` §"Rollback e recuperação"): nada reaparece como "falhou"; estornos do MP
sem linha no ledger entram no teto como evidência.

### Bloco G — permissões e cliente
**H-26** Atendente não vê "Estornar" nem "Verificar no Mercado Pago"; cliente nunca vê QR/boleto de cobrança encerrada
(estornada/contestada/aprovada) e nunca vê "estorno concluído" antes da confirmação.

---

## 5. Evidências a preservar

Por cenário (planilha + pasta `homologacao-r06/<cenário>/`, fora do repositório, com acesso restrito):
1. Data/hora (com fuso), operador, SHA, número do pedido, ids internos (pedido, tentativa, estorno) e ids do MP (pagamento,
   estorno) — ids do MP não são segredo, mas a pasta é restrita.
2. Saída das consultas Q-PED, Q-PAG, Q-TX, Q-EST, Q-ESTQ, Q-EXC, Q-AUD, Q-HOOK (§3) ANTES e DEPOIS.
3. Capturas do painel do MP (pagamento e estornos) e das telas do admin/cliente — **sem** token, e-mail ou CPF visíveis
   (recortar/mascarar).
4. Trechos de log da aplicação e do worker do intervalo do cenário (sanitizados: sem cabeçalhos de autorização).
5. `pnpm ops:readiness` no início, depois do Bloco D e no final.
6. Para H-08/H-14/H-16: método usado para induzir a falha, horário de início/fim, status HTTP recebido.
7. Ao final: relatório do MP (pagamentos e estornos do período) × Q-PAG/Q-EST de TODOS os pedidos — planilha de conciliação com
   divergência ZERO ou cada divergência explicada.
8. Backup do banco de homologação no fim (prova do estado), guardado com a mesma restrição.
Nunca guardar: `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `AUTH_SECRET`, `APP_ENCRYPTION_KEY`, senha de usuário, dados de cartão.

---

## 6. Critérios

### 6.1 Interromper IMEDIATAMENTE (e não retomar sem análise)
- Cobrança ou estorno DUPLICADO no MP para a mesma operação lógica.
- Estorno no MP acima do valor pago, ou sistema permitindo reservar acima do teto.
- Divergência de dinheiro MP × banco que não se explica por item em revisão (`unknown`, `identity_unproven`, retido).
- Pedido preparado/enviado com pagamento estornado/possivelmente estornado; estoque negativo, baixa ou retorno em dobro.
- Pagamento regredindo de estado (`refunded` → `approved`, etc.) ou efeito desfeito automaticamente.
- Webhook com assinatura inválida produzindo qualquer efeito.
- Qualquer sinal de credencial de PRODUÇÃO no ambiente, uso do banco de produção, ou credencial/dado pessoal em log, print ou chat.
- Falha que só "passa" repetindo (nada de retry para obter verde).
Ação: congelar o ambiente (não limpar nada), exportar as evidências do momento, abrir registro no `RISK_REGISTER`/`BUG_TRIAGE`
com o cenário e voltar para correção no código antes de qualquer nova rodada.

### 6.2 Aprovação (todos)
- H-00 a H-26 executados. Os ⓐ (dependem de Pix/boleto APROVADO, impossível com credencial de teste — §0) só contam se
  executados na Trilha B; **não executados = R-06 PENDENTE para o meio correspondente** (§7.1). Aceite de limitação só vale
  para o que não é essencial à liberação do meio (ex.: contestação), nunca para Pix/boleto aprovado, webhook real ou estorno.
- Q1–Q8 respondidas com evidência; Q9 respondida ou limitação aceita.
- Conciliação final MP × banco sem divergência não explicada; nenhum `unknown` sem explicação; nenhuma obrigação de efeitos
  pendente fora das retenções documentadas; `REFUNDS_UNCONFIRMED` e `PAYMENT_EXCEPTIONS_OPEN` READY (ou cada item explicado).
- Nenhum critério de §6.1 ocorrido.
- Relatório assinado pelo dono. **Só então** o dono registra `MP_HOMOLOGATED_AT=<data>` na configuração do ambiente de
  PRODUÇÃO (`PAYMENT_HOMOLOGATION` READY) e o G-PAYMENT de `LAUNCH_READINESS.md` é atualizado com o link do relatório.
  A Fase 1 do rollout continua dependendo de G-FISCAL e dos demais gates.

---

## 7. Limitações do teste × comprovação necessária — e decisões do dono

### 7.1 Por meio de pagamento
Limitação do ambiente de teste **não é** comprovação. Um meio de pagamento só pode ser LIBERADO com a comprovação da coluna da
direita; o que não for executado mantém o R-06 PENDENTE para aquele meio (e, portanto, `MP_HOMOLOGATED_AT` vazio).

| Meio | O que a Trilha A (credencial de teste) prova | Limitação do teste (D#) | Comprovação necessária para LIBERAR |
|---|---|---|---|
| **Pix** | criação pela loja (QR, referência, chave idempotente), tentativa viva/duplicada, timeout da criação (H-08), webhook SIMULADO assinado e recusa do inválido (H-03/H-06), busca por referência | não paga/aprova (D2); notificação real de pagamento de teste conflitante (D6); sem aprovação não há estorno (D4) | Trilha B: H-01, H-03 (webhook REAL), H-05, H-07, H-10, H-11, H-12, H-13, H-14, H-15, H-21, H-23, H-24 com Pix — pagamento real de baixo valor, pago e estornado pelo dono |
| **Boleto** | criação (link/linha digitável), status `pending`, referência, timeout da criação | não paga/aprova (D3); compensação real em até horas úteis | Trilha B: H-02 completo (pagamento compensado, webhook REAL) + ao menos H-10/H-11 (estorno parcial e total) sobre boleto pago |
| **Estorno (API do MP)** | sondagem isolada §9: idempotência, listagem, parcial/total, saldo — sobre pagamento de cartão de teste, FORA da loja | não exercita a loja nem Pix/boleto (D4, D9) | Trilha B: H-10 a H-16 pelo painel da Infinity sobre Pix (e boleto) reais |
| **Contestação** | — | não documentada em teste (D7) | aceite formal do dono como limitação conhecida OU ocorrência real acompanhada; enquanto isso, coberta só pelos testes simulados |
| **Cartão** | — (desligado na loja) | — | fora do escopo do R-06 atual: homologação própria antes de ligar |

**Regra de pendência:** R-06 só pode ser fechado com TODOS os cenários essenciais do meio liberado executados com evidência.
Hoje, sem Trilha B, o resultado máximo possível é **"R-06 pendente — Trilha A concluída"**; nenhum meio de pagamento fica liberado.

### 7.2 Trilhas
**Trilha A (padrão, credencial de teste)**: §2–§6 nos cenários executáveis + sondagem de API (§9).
**Trilha B (só com decisão explícita do dono)**: credenciais de PRODUÇÃO num ambiente isolado de homologação, valores mínimos,
pagos e estornados pelo próprio dono. É operação financeira REAL: exige autorização separada com limite de valor por operação,
limite de quantidade, conta pagadora do dono, janela de datas e quem opera — fora desta etapa.
**Variante da Trilha B no servidor de produção FECHADO (24/10/2026):** em vez de um ambiente isolado, o servidor de produção da
fase 0 (sem cliente, com a senha de porta) se declara de homologação durante a janela autorizada (`infinity-pagamento
homologacao`, que confere a senha de porta e deixa um ALERTA), com a conta real. Os pedidos de teste ficam no banco de produção.
Só vale com a autorização escrita do dono que **cita essa variante**. Passo a passo, travas e o que fica sem trava técnica:
[`GUIA_MERCADO_PAGO_PRODUCAO.md`](../07-lancamento/GUIA_MERCADO_PAGO_PRODUCAO.md) §1.1 e §12.4.

### 7.3 Dependem de você
1. Conta do Mercado Pago, aplicação de homologação, credenciais de teste e contas de teste (vendedor/comprador) — §10; valores
   inseridos por você direto no cofre do provedor, nunca enviados em chat.
2. Domínio/subdomínio HTTPS de homologação, hospedagem, proxy e o valor de `CLIENT_IP_SOURCE`.
3. Banco PostgreSQL próprio e o usuário SOMENTE LEITURA para as consultas de evidência.
4. Webhook (modo teste) e assinatura secreta configurados no painel do MP.
5. Autorização para semear o banco NOVO de homologação e criar produtos/usuários de teste.
6. Método permitido para induzir timeout (H-08, H-14, H-16) — envolve rede/proxy do host de homologação.
7. Quem opera (2 pessoas para H-16, H-19, H-20 e para a sondagem do §9), datas e local das evidências.
8. Decisão sobre a Trilha B e aceite formal de limitações (ex.: contestação).
9. Assinatura do relatório e registro de `MP_HOMOLOGATED_AT`.

## 8. Pendências conhecidas que a homologação NÃO resolve sozinha
- Retenções (`unproven_refund`, `ambiguous_identity`) e `identity_unproven` não têm fluxo de encerramento na interface: se
  aparecerem, a decisão é humana e precisa ser registrada (R-38, limites).
- #418 (hidratação no atendimento do painel): causa indeterminada; se ocorrer durante a homologação, preservar trace e artefatos
  ANTES de qualquer nova execução (`docs/evidence/r38-review6/README.md`).
- Cartão de crédito: desligado; homologação própria antes de ligar (Bricks/CSP).

---

## 9. Sondagem controlada de idempotência de estorno (Trilha A-API, credencial de TESTE)

**Objetivo:** responder Q4/Q5/Q6 sobre a API do MP sem nenhuma possibilidade de operação nova inadvertida e sem tocar a loja.
**Não** prova o fluxo da Infinity (que nunca reenvia um POST de estorno por desenho — só consulta). Executar só depois de
autorização para a Trilha A.

**Travas (todas obrigatórias):**
1. **Só credencial de TESTE** da conta VENDEDORA de teste. Antes de qualquer POST, conferir no painel, logado na conta de teste,
   que o token copiado é o de *Credenciais de teste* (prefixo `APP_USR` é igual ao de produção — o prefixo NÃO basta).
   Na dúvida, parar. Nunca usar o token do ambiente da loja nem de produção.
2. **Duas pessoas**: uma executa, outra lê cada comando antes do Enter e anota a resposta. Nada automatizado: sem laço,
   sem script de retry, sem `--retry` do curl.
3. **Lista fechada de requisições** escrita ANTES (tabela abaixo): cada linha tem a chave e o valor fixos; nenhuma requisição
   fora da lista. Chaves únicas desta sondagem: `homolog-r06-idem-<data>-A`, `...-B` (nunca o formato `refund-<uuid>` da loja).
4. **Pagamento alvo exclusivo**: 1 pagamento de cartão de teste aprovado (titular `APRO`, CPF `12345678909`), criado pela API
   com a mesma credencial de teste, valor R$ 10,00, comprador = conta compradora de teste. Ele não existe no banco da loja.
5. Token só em variável de ambiente da sessão (`read -s MP_TEST_TOKEN`), nunca na linha de comando visível, em arquivo ou em
   print; histórico do shell desligado (`set +o history`) durante a sondagem; apagar a variável no fim.
6. Antes de cada POST: `GET /v1/payments/<id>/refunds` e anotar a lista; depois de cada POST: repetir o GET. Qualquer estorno
   NOVO fora do esperado → **parar** e registrar.

**Sequência (cada linha é UMA requisição, nada além):**

| # | Requisição | Chave | Corpo | Esperado / registrar |
|---|---|---|---|---|
| S0 | `GET /v1/payments/<id>` | — | — | `status=approved`, `transaction_amount=10` |
| S1 | `GET /v1/payments/<id>/refunds` | — | — | lista vazia |
| S2 | `POST /v1/payments/<id>/refunds` | `…-A` | `{"amount": 1.00}` | estorno R1 (anotar `id`, `status`, `amount`, HTTP) |
| S3 | `POST` idêntico a S2 | `…-A` | `{"amount": 1.00}` | **pergunta Q4**: mesmo `id` R1? Lista do S4 continua com 1 item? |
| S4 | `GET …/refunds` | — | — | 1 estorno (se 2 → PARAR: a chave NÃO protege) |
| S5 | `POST` com a MESMA chave e corpo DIFERENTE | `…-A` | `{"amount": 2.00}` | registrar resposta (erro? devolve R1? cria outro? — DESCONHECIDO) |
| S6 | `GET …/refunds` | — | — | conferir se S5 criou algo; se criou, PARAR |
| S7 | `POST` chave nova, valor acima do saldo | `…-B` | `{"amount": 50.00}` | **Q6**: recusado — anotar status HTTP e código |
| S8 | `GET /v1/payments/<id>` e `…/refunds` | — | — | pagamento continua `approved` com estorno parcial (Q6); lista coerente (Q5) |

Resposta perdida (Q4, segunda metade): só se S3 confirmar a mesma operação, repetir UMA vez o padrão com a chave `…-C` e
`curl --max-time 1` no primeiro envio (o cliente desiste; o MP pode ter executado), seguido do MESMO comando sem `--max-time`
— esperado: o mesmo estorno, nunca dois. Se a primeira resposta chegar normalmente, não insistir.

**Resultado:** respostas anotadas (sem token), capturas do painel do vendedor de teste mostrando os estornos, conclusão por
pergunta (confirmado / refutado / desconhecido). Isso alimenta Q4–Q6; a liberação de Pix/boleto continua dependendo do §7.1.

---

## 10. Instruções simples: criar a aplicação e os usuários de teste no painel

Faça logado na SUA conta do Mercado Pago, no site de desenvolvedores (Mercado Pago Developers). Nomes de menu conforme a
documentação consultada em 02/10/2026 — se a tela estiver diferente, siga o equivalente e anote.

1. **Criar a aplicação de homologação**
   - Abra *Suas integrações* → **Criar aplicação**.
   - Nome: algo como "Infinity — homologação" (não use o nome da aplicação de produção).
   - Tipo de solução: pagamentos online, **Checkout Transparente / API** (a Infinity usa a API de pagamentos `/v1/payments`).
   - Conclua e abra a aplicação criada.
2. **Criar as contas de teste**
   - Dentro da aplicação: **Contas de teste** → **+ Criar conta de teste**.
   - Crie **uma conta Vendedor** e **uma conta Comprador** (país Brasil). Elas precisam ser diferentes.
   - Anote usuário e senha de cada uma num gerenciador de senhas (não em chat ou planilha aberta). Atenção: contas de teste
     não podem ser excluídas e há limite de 15.
3. **Copiar as credenciais de teste**
   - Na aplicação: *Dados da integração* → **Testes** → **Credenciais de teste**: *Public Key* e *Access Token*.
   - Cole direto no cofre do provedor de hospedagem do ambiente de homologação como `MP_PUBLIC_KEY` e `MP_ACCESS_TOKEN`.
   - Não envie esses valores a ninguém (nem a mim). O token de teste começa com `APP_USR`, como o de produção: guarde-os com
     o nome "TESTE" no cofre para não confundir.
4. **Configurar o webhook (modo teste)**
   - Na aplicação: **Webhooks** → **Configurar notificações**.
   - Em **URL de modo teste**, informe `https://<seu-host-de-homologação>/api/webhooks/mercadopago`.
   - Eventos: marque **Pagamentos**. Salve.
   - Revele a **assinatura secreta** gerada e cole no cofre como `MP_WEBHOOK_SECRET`.
   - Depois que o ambiente estiver no ar, use **Simular** (URL de teste, evento de pagamento) para o H-03/H-06.
5. **Não fazer agora**: não ativar credenciais de produção, não configurar a URL de produção do webhook, não fazer nenhum
   pagamento. Avise quando os itens 1–4 estiverem prontos (sem me mandar os valores) para seguirmos com o H-00.


---

## 11. Checkout Pro (hospedado) — roteiro por meio de pagamento

> Vale para a `main` desde 10/10/2026 (PR #9, `2e85f6c`: o Checkout Pro é a ÚNICA forma de pagamento; a cobrança direta
> fica desligada). Para um teste no computador do dono, com as contas de TESTE e sem webhooks, veja `RODAR_LOCAL.md`. Arquitetura, estados, contratos K1–K8 e
> procedimentos de atendimento: [`CHECKOUT_PRO.md`](CHECKOUT_PRO.md). Mesmas regras deste roteiro: ambiente isolado, banco próprio,
> credenciais só no cofre, nenhuma credencial em repositório/chat/print/log. **R-06 continua PENDENTE** até cada meio ter a
> comprovação da coluna "operação real" da §11.4.

### 11.1 Já provado com Mercado Pago SIMULADO (CI, sem credencial)
`tests/db/checkout-pro-{sessions,charges,rollback}.test.ts`, `mp-checkout-pro.test.ts`, `checkout-pro-box.test.ts` (102 testes,
lista em `CHECKOUT_PRO.md` §12): POST único; reaproveitamento; corridas; `unknown` nunca vira `failed`; N cobranças; duas
aprovações → exceção; webhook × retorno × job → 1 linha; retenção por conta/moeda/valor/meio/ambiente/identidade; retorno
forjado; timeout por fronteira; tardio sem estoque; cancelamento; disputa; estorno parcial/total; prova insuficiente;
trabalhador antigo; rollback 17 → 16. **Não prova nenhum contrato do Mercado Pago real** — só o comportamento da Infinity dado
cada resposta possível.

### 11.2 Pré-requisitos (além da §2)
- `CHECKOUT_PRO_ENABLED=true`, `MP_EXPECTED_ENVIRONMENT=homologation`, `MP_EXPECTED_ACCOUNT_ID=<id da conta VENDEDORA de teste>`
  (inseridos pelo dono no cofre do ambiente isolado; o token é o da conta vendedora de teste).
- Painel do MP → Webhooks: tópicos **Pagamentos** e **Ordens comerciais**, URL `https://<host>/api/webhooks/mercadopago`, segredo no
  cofre. A Infinity NÃO envia `notification_url` na preferência.
- Retorno: `https://<host>/pedido/<id>/retorno-mp` (montado pela loja). Compras em janela anônima logada como **comprador de teste**.
- Worker rodando (job `checkout-pro`). `pnpm ops:readiness` NO SERVIDOR DE HOMOLOGAÇÃO (`APP_ENV=homologation`, §2.2):
  `CHECKOUT_PRO` e `MP_CREDENTIALS` = **BLOCKED, e isso é o correto** (conta de TESTE em runtime de produção; o token de conta
  de teste também é `APP_USR-`, A-7) — o que importa é a sessão abrir, e ela abre porque o servidor se declara
  `APP_ENV=homologation` (R-84). WARNING só aparece fora do runtime de produção (máquina local).
  **Nunca** use `APP_ENV=staging-demo`, `e2e`, `test` ou `development` no servidor de homologação para "limpar" esses
  BLOCKED: esses valores desligam TODAS as guardas de produção num servidor exposto à internet.
- **Banco em UTC (A-6):** `DATABASE_TIMEZONE` = READY no readiness. A aplicação fixa a sessão em UTC; não ponha `options` de fuso na
  `DATABASE_URL` (prevalece sobre a aplicação). Na homologação local o banco estava em America/Sao_Paulo e deslocava horários.
- **`NEXT_PUBLIC_SITE_URL` = o host público do túnel/proxy (A-1):** retorno do Mercado Pago e redirecionamento usam esse valor.
- **`.env` sem aspas em volta do token** (ou remova-as nos comandos de apoio: `tr -d "'\""`): com aspas, `curl` recebe 403 vazio e
  parece bloqueio de rede (diagnóstico errado da homologação local). A Infinity lê sem as aspas.

### 11.3 Cenários com credenciais de TESTE (Trilha A) — o que cada um prova
Consultas de evidência (somente leitura):
```sql
SELECT id, state, preference_id, external_reference, env_check, env_check_detail, observed_live_mode, term_ends_at,
       last_discovery_code, expire_requested_at FROM checkout_sessions s WHERE s.order_id = (SELECT id FROM orders WHERE number = :pedido);
SELECT external_id, verdict, verdict_detail, provider_status, status_detail, amount_cents, live_mode, is_test, payment_type_id,
       installments, dispute_open, payment_id FROM checkout_charge_observations WHERE order_id = (SELECT id FROM orders WHERE number = :pedido);
SELECT id, external_id, checkout_session_id, method, status, amount_cents FROM payments WHERE order_id = (SELECT id FROM orders WHERE number = :pedido);
```
| # | Cenário | Esperado na Infinity | Contrato que fecha |
|---|---|---|---|
| CP-01 | Cartão APRO à vista | 1 observação `linked`, 1 pagamento `approved`, pedido pago 1×; a página do retorno só diz "estamos confirmando" até a consulta | K1 (referência herdada), K6 (anotar `live_mode`/`is_test` observados) |
| CP-02 | Cartão APRO parcelado 6× (e 12×) | `installments` gravado; `amount_cents` = pedido — anotar `transaction_amount` e o total pago | **K7** |
| CP-03 | Cartão recusado (OTHE/FUND) e depois aprovado na MESMA preferência | 2 cobranças na sessão; pedido pago pela aprovada | N cobranças |
| CP-04 | Cartão CONT (`in_process`) | `in_analysis`; retorno "pending" não confirma | — |
| CP-05 | Pix gerado (fica pendente em teste) e abandono | cobrança `pending`; nenhum efeito; sessão vira `term_elapsed` no prazo | K2 parcial (anotar se o link/Pix continuam pagáveis) |
| CP-06 (substituído em 25/10/2026 — ver a linha seguinte: a lista longa deu 400; hoje só `ticket`) | **PRIMEIRO passo da rodada** (antes de qualquer outro CP): meios exibidos na página do MP | a preferência exclui `ticket`, `debit_card`, `prepaid_card`, `account_money` (A-3): conferir que é CRIADA (sem 400 → senão sessão `unknown`) e anotar todos os meios oferecidos (saldo e pré-pago apareceram com só `ticket`). Se a criação der 400: PARAR a rodada — com o Checkout Pro ligado a etapa de pagamento não oferece mais a cobrança direta e o cliente fica sem como pagar (R-46); voltar a `["ticket"]` só por mudança de código revisada | **K8** |
| CP-06 (25/10/2026) | compra-teste real no servidor de produção fechado | **Aconteceu**: a lista longa deu HTTP 400 → sessão `unknown`, rodada parada, homologação desligada; lista de volta a `["ticket"]` e motivo do 400 agora gravado na auditoria ([`CP06_PREFERENCIA_400.md`](CP06_PREFERENCIA_400.md)) | K8 |
| CP-07 | Pagamento com saldo/carteira (se exibido) | desde o CP-07 (`CP07_SALDO_E_DEBITO.md`): ligada, pedido **pago**, estoque baixado uma vez; pré-pago ou Linha de Crédito = `held_method`, nenhum efeito, pendência no painel | K8 |
| CP-08 | Resposta perdida na criação (bloquear a saída no proxy do ambiente isolado só durante o POST) | sessão `unknown`; reabrir não faz POST; descoberta acha a preferência | K1 (busca de preferências), idempotência anotada |
| CP-09 | Duas abas / duplo clique | 1 sessão; a 2ª aba recebe o mesmo link | — |
| CP-10 | Duas aprovações na mesma preferência (2 abas pagando) | 2ª vira exceção "sem vínculo" visível; sem estorno automático | — |
| CP-11 | Webhook: reenvio, fora de ordem, `merchant_order`, assinatura inválida | 1 efeito; `merchant_order` assinado → descoberta; inválido → 401 | **K3** (anotar se `merchant_order` vem assinado e com `x-request-id`) |
| CP-12 | Fechar o navegador antes do retorno; webhook desativado | confirmação pelo job (≤ 5 min na primeira hora) | K1 (busca de pagamentos) |
| CP-13 | **Infinity NÃO estorna Checkout Pro (A-10):** pedido e pós-venda sem botão de estorno, só a orientação; tentar pelo servidor (ex.: cancelamento aprovado de pedido pago) é recusado sem POST | nenhum estorno criado no ledger nem no MP | — |
| CP-14 | **Estorno PARCIAL no painel do MP** (cartão à vista e parcelado) | linha "Estorno de R$ X feito no Mercado Pago" sem ação humana; pagamento `partially_refunded`; pedido continua pago; teto correto; motivo opcional registrável (auditoria) | (R-38) — parcial já observado na homologação local |
| CP-14b | **Estorno TOTAL no painel do MP** (ainda NÃO provado) | pagamento e pedido estornados 1×; estoque volta (pedido não expedido); `unknown` antigo segue reservado; cancelamento aprovado NÃO se conclui sozinho — a equipe conclui | (R-38); notificação real de estorno: anotar se chega e com qual tópico |
| CP-19 | Notificação simulada do painel (id inexistente) e reenvios | id que a loja NÃO conhece: 200 sem efeito; no máximo 2 consultas por evento e 5 por id/24 h (só 404 contam). Id que a loja JÁ conhece (cobrança/observação): o limite nunca se aplica e um 404 continua **500** (o gateway reenvia; o evento não é encerrado) | — (A-8) |
| CP-15 | Cancelar o pedido com Pix pendente | expiração pedida; cancelamento do Pix lido de volta; pagamento depois → `paid_on_cancelled_order` | **K2** (anotar se a preferência expirada ainda aceita pagamento) |
| CP-16 | Conta errada (token de OUTRA conta de teste) | `/users/me` diverge → nenhum POST; sessão `failed` (`account_mismatch`) | — |
| CP-17 | Contestação | se simulável; senão limitação registrada | **K4** |
| CP-18 | Relatórios "Dinheiro em conta"/"Liberações" da conta de teste | anotar colunas (id do pagamento? `external_reference`?), atraso e cobertura | **K5** |
| CP-20 | **Tempo real de pagamento**: cronometrar 5 compras (login no MP + cartão + 3DS, e Pix) do clique em "Pagar" até a aprovação | anotar o maior tempo. Se passar de ~4 min, subir `minTermSeconds` (hoje 5 min, `config/checkout-pro.ts`) para 10 min por mudança revisada: abaixo desse prazo a sessão nem abre | calibração (não é contrato) |

### 11.4 Liberação por meio de pagamento
| Meio | Trilha A (teste) prova | Exige operação REAL (Trilha B, autorização separada do dono) |
|---|---|---|
| Cartão à vista | CP-01, 03, 04, 09–16, 14b, 19 | 1 compra real de baixo valor aprovada + estorno total **pelo painel do MP** (A-10); registrar `live_mode`/`is_test` de PRODUÇÃO (K6 produção) |
| Cartão parcelado | CP-02 (K7), CP-13 | 1 compra real parcelada com juros do comprador (K7 em produção) + estorno |
| Pix | geração, abandono, cancelamento (CP-05, CP-15) | Pix real pago (webhook real), pago depois do prazo da preferência (K2), estorno total e parcial **pelo painel do MP**. Até lá a loja diz "Pix, conforme disponível" |
| Contestação | — | aceite formal do dono como limitação (K4) |
Boleto: excluído da preferência (não homologar). Produção só abre sessão com K1 e K6 comprovados e os valores de K6 gravados
por código revisado (`CHECKOUT_PRO.md` §5). `MP_HOMOLOGATED_AT` só com o dono assinando quais meios foram liberados.

### 11.5 Interromper imediatamente
Além da §6.1: pedido confirmado a partir do retorno sem consulta; cobrança ligada a outra sessão/pedido; segunda aprovação sem
exceção visível; link oferecido para sessão `unknown`/`term_elapsed`/`env_mismatch`; qualquer POST de preferência repetido para a
mesma sessão.

### 11.6 Divergências da homologação local (02/10/2026, `HOMOLOGACAO_LOCAL_RESULTADOS.md`) — o que muda neste roteiro (A-9)

| Observado | Consequência / correção | Situação |
|---|---|---|
| **Estorno por API recusado em teste** (401 "Unauthorized use of live credentials", código 7) — D4 | Pela decisão A-10 o estorno do Checkout Pro é feito **só no painel do Mercado Pago**; a Infinity não chama a API de estorno para essas cobranças. CP-13/CP-14/CP-14b acima | Estorno parcial pelo painel observado; **total externo e notificação real de estorno: NÃO provados** |
| **`live_mode = true` em conta de teste**; merchant order `is_test = true` — A-4/K6 | `live_mode` não separa teste de produção. Nada foi alterado: análise e proposta em `CHECKOUT_PRO.md` §16 (as proteções do PR #8 não usam `live_mode`). Anotar sempre os dois campos | Decisão do dono pendente; K6 aberto |
| **Página do MP ofereceu saldo e pré-pago** — A-3/K8 | Preferência passou a excluir `debit_card`, `prepaid_card`, `account_money` além de `ticket`; a lista longa deu HTTP 400 no MP real e voltou a só `ticket` (`CP06_PREFERENCIA_400.md`). Desde o CP-07 saldo e débito pagam o pedido (`CP07_SALDO_E_DEBITO.md`) | K8 aberto (pré-pago e Linha de Crédito seguem retidos) |
| **Retorno caiu em `https://localhost:3000`** atrás do túnel — A-1 | Redirecionamento usa `NEXT_PUBLIC_SITE_URL` (§11.2) | Corrigido no código; conferir na próxima rodada |
| **Banco em America/Sao_Paulo deslocou horários** — A-6 | Sessão da aplicação em UTC + readiness `DATABASE_TIMEZONE` (§11.2) | Corrigido no código |
| **Webhook de id desconhecido → 500** (simulação do painel) — A-8 | 200 sem efeito, com limite de consultas (CP-19) | Corrigido no código |
| **Readiness só reconhecia `TEST-`** — A-7 | `APP_USR-` de teste com homologação declarada = WARNING (§11.2) | Corrigido no código |
| **Estorno `unknown` preso** (401 sem id) — A-5 | Continua reservado (R-38). A ação de encerramento foi **removida** na revisão do PR #9 (liberava saldo por ausência/tempo); hoje só "Registrar análise (não libera o valor)"; a liberação depende de decisão do dono, fora do sistema (`CHECKOUT_PRO.md` §16) | Reservado; sem liberação automática |
| Aspas no `.env` → 403 vazio no `curl` | §11.2 | Diagnóstico corrigido |

Continuam **abertos, sem explicação** (não afirmar como provado): `merchant_order` real chegou com 502 e nunca apareceu no túnel nem
no app; nenhuma notificação real de `payment` foi vista; simulador acusou timeout com o app respondendo 500 em 741 ms. **Não testados:**
estorno total externo, Pix (geração e abandono), parcelamento com totais maiores (K7), cancelamento com cobrança pendente (K2),
segunda aprovação como exceção, concorrência, disputa (K4), relatórios (K5).
