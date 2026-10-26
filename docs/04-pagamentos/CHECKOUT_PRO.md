# Checkout Pro (Mercado Pago, checkout hospedado) — integração completa, DESLIGADA por padrão

> [Índice da documentação](../README.md) › **Pagamentos**

> **Branch:** `claude/checkout-pro-sessions`. Base: `f83fc48c4b2cfa88b5cb0a2eab91eef5e640685b` (head revisada do PR #8,
> `claude/affectionate-tesla-k1omga`, **não mergeado e não alterado**). 1ª entrega (modelo de sessões):
> `2531b2d8d8c3238be86b3c37ce67a8bd6ea23561`. 2ª entrega (esta: cobranças, adapter, notificações, retorno, jobs, UI) no
> commit seguinte da mesma branch — o SHA exato está no PR.
> **Estado (10/10/2026):** decisão do dono — o Checkout Pro é a **ÚNICA** forma de pagamento; a cobrança direta pela API
> (R-37) fica DESLIGADA por padrão (`PAYMENT_DIRECT_CHARGE_ENABLED=false`, recusada no servidor). O Checkout Pro continua
> desligado até ser configurado (`CHECKOUT_PRO_ENABLED`) e **bloqueado em produção** até K1/K6 serem provados na homologação:
> até lá a loja **não vende online** (sem fallback). Nenhuma operação financeira real; migrations só em bancos `_test`.
> **R-06 continua PENDENTE.** Revisão independente de `51246ca`: §17.

## 1. Decisões e fontes oficiais

| Decisão | Origem |
|---|---|
| Preferences API, `binary_mode=false` | dono do projeto |
| Cartão de crédito (à vista e parcelado até 12x) e Pix; boleto excluído. Preferência exclui `ticket`, `debit_card`, `prepaid_card` e `account_money` (lista curta, A-3 — ampliar só com evidência); banco recusa | dono |
| Estorno de pagamento do Checkout Pro **só no painel do Mercado Pago**; a Infinity lê e reflete (A-10, 02/10/2026) | dono |
| Reserva de estoque de 30 min = vigência da preferência, SEM extensão automática | dono |
| Aprovação tardia pelo tratamento existente (realoca estoque ou `paid_without_stock`; pedido cancelado → `paid_on_cancelled_order`) | dono |
| Prazo vencido não prova "não pagável"; nenhuma substituição automática de sessão incerta | dono |
| **Só Checkout Pro** (10/10/2026): todo pagamento na página do Mercado Pago; a cobrança direta pela API (R-37) fica DESLIGADA (`PAYMENT_DIRECT_CHARGE_ENABLED=false`, recusa no servidor). Checkout Pro mal configurado ⇒ pagamento indisponível, nunca caminho alternativo. Prontidão: `PAYMENT_PATH` | dono |
| Retorno do navegador (`back_urls`/`auto_return`) só com HTTPS: o Mercado Pago não aceita `localhost`; a confirmação vem da consulta periódica e das notificações | arquiteto (10/10/2026) |

**Atenção — suporte da Preferences API (confirmado nas fontes oficiais em 02/10/2026):** o Mercado Pago descreve duas formas
de integrar o Checkout Pro: **Orders API** ("fluxo moderno", recomendada para integrações novas; novos recursos só nela) e
**Preferences API** ("fluxo clássico/legado", **continua suportada**, `init_point`). Esta implementação segue a direção
decidida (Preferences); o adapter fica atrás de uma porta (`ports/checkout-pro-gateway.ts`), então migrar para Orders troca o
adapter e a descoberta, não o modelo de sessão/cobrança. **Decisão do dono:** manter Preferences ou planejar Orders antes da
homologação.

**Fontes (consultadas em 02/10/2026).** A leitura direta de `www.mercadopago.com.br` é BLOQUEADA pela política de rede deste
ambiente (egress negado); foram usados (a) o código-fonte do **SDK oficial `mercadopago` para Node.js, versão 3.6.1**
(npm `latest`, publicada em 09/09/2026; commit `59a1f91e7c072cbda4e394267b24e7383ea3b1f3`) e o SDK oficial Java (branch
`master`, tipos `Preference`, `MerchantOrder`, `PreferenceClient`), e (b) trechos de busca do domínio oficial. Nenhum trecho
abaixo é citação literal integral; datas de atualização das páginas não estavam visíveis.

| Fato usado no código | Fonte |
|---|---|
| `POST/GET/PUT /checkout/preferences[/{id}]`; campos `external_reference`, `items`, `payer`, `payment_methods` (`excluded_payment_types`, `installments`), `binary_mode`, `expires`, `expiration_date_from/_to`, `date_of_expiration`, `back_urls`, `auto_return`, `notification_url`; resposta com `id`, `init_point`, `sandbox_init_point`, `collector_id`, `site_id` — **sem `live_mode`** | SDK Node 3.6.1 `src/clients/preference/commonTypes.ts`; SDK Java `resources/preference/Preference.java` |
| `GET /checkout/preferences/search` (filtro `external_reference`, `limit`/`offset`, `elements`, `total`, `next_offset`); elementos trazem `live_mode` ("criada com token de produção") | SDK Node `preference/search/types.ts` |
| `GET /v1/payments/{id}` e `/v1/payments/search` (`external_reference`, `sort`, `criteria`, `limit`, `offset`; `paging.total`); pagamento traz `live_mode`, `collector_id`, `currency_id`, `transaction_amount`, `order {id,type}`, `payment_type_id`, `installments` | SDK Node `payment/commonTypes.ts`, `payment/search/types.ts` |
| `GET /merchant_orders/{id}` e `/merchant_orders/search` (`preference_id`, `external_reference`, paginação); `is_test` ("criada em modo sandbox"), `payments[]`, `collector` | SDK Node `merchantOrder/commonTypes.ts`, `merchantOrder/search/types.ts` |
| `GET /users/me` → `id`, `site_id`, `tags` | SDK Node `user/get/types.ts` |
| SDK repete 429/500/502/503/504 e erro de rede (3×, timeout 60 s) — **este código NÃO usa o SDK** | SDK Node `utils/restClient`, `utils/config` |
| Busca de preferências e merchant orders limitada aos últimos 90 dias (desde 04/03/2025); para dados antigos, consulta por id | [Novidade 04/03/2025](https://www.mercadopago.com.br/developers/en/news/2025/03/04/Updates-on-the-Preferences-and-Merchant-Orders-APIs) |
| Orders × Preferences (Preferences = legado suportado) | [Checkout Pro — visão geral](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-pro-orders/overview) · [Checkout Pro (Preferences)](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/overview) |
| Retorno: `payment_id`, `status`, `external_reference`, `merchant_order_id`, `preference_id` na URL; `auto_return` | [URLs de retorno](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/configure-back-urls) |
| Excluir meios: `excluded_payment_types` (`ticket` = boleto), `installments` | [Excluir meios de pagamento](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/additional-settings/payment-methods) |
| Vigência (`expires`, `expiration_date_from/_to`) e `date_of_expiration` (Pix/offline) | [Vigência](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/additional-settings/term-of-preference) · [Vencimento](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/checkout-customization/preferences/expiration-date) |
| Notificações: `x-signature` (HMAC-SHA256), tópicos de pagamento e merchant order | [Webhooks](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/additional-content/notifications/webhooks) · [Notificações de pagamento](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/payment-notifications) |
| Contas de teste: vendedor + comprador; preferência com o token do VENDEDOR de teste e uso do `init_point` | [Contas de teste](https://www.mercadopago.com.br/developers/pt/guides/online-payments/checkout-pro/test-integration) |
| Contestação: `charged_back` + `status_detail` (`in_process` → `settled`/`reimbursed`), `coverage_applied` | [Gerenciar contestações](https://www.mercadopago.com.br/developers/en/docs/checkout-pro/chargebacks/manage) |
| `X-Idempotency-Key` recomendado nos POST — **sem garantia documentada de deduplicação de preferência** | [Criar preferência](https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-pro/preferences/create-preference/post) |

## 2. Arquitetura — sessão ≠ cobrança

```
pedido ──1:N── checkout_sessions (uma preferência por sessão; no máximo UMA que bloqueia por pedido)
                    │ 1:N
                    ├── payments (checkout_session_id)  ← cobrança VALIDADA = pagamento; toda a máquina do PR #8
                    └── checkout_charge_observations     ← toda cobrança vista (linked ou held_*), uma linha por id externo
```

| Arquivo | Papel |
|---|---|
| `prisma/migrations/20261016120000_checkout_pro_sessions` | sessões, máquina de estados, exclusão mútua com a cobrança direta |
| `prisma/migrations/20261017120000_checkout_pro_charges` | `payments.checkout_session_id`, observações, índice da R-37 restrito à cobrança direta, transições `→ env_mismatch`, colunas de descoberta, barreira de expedição por disputa |
| `docs/rollback/20261017…down.sql`, `docs/rollback/20261016…down.sql` | rollback fail-closed (17 → 16 → 15 …) |
| `config/checkout-pro.ts` | estados, meios, prazos, hosts aceitos, paginação, agenda de descoberta, contratos K1–K8, valores observados por ambiente (K6), rótulos do painel |
| `src/integrations/payments/mercadopago/mercadopago-checkout-pro.ts` | adapter REAL (preferência: criar/buscar/expirar; pagamento: consultar/buscar/cancelar; merchant order: consultar/buscar; conta) |
| `src/modules/payments/checkout-sessions.service.ts` | abrir/reaproveitar sessão, conferência de conta/ambiente, descoberta da preferência, prazo, expiração no cancelamento, estado público |
| `src/modules/payments/checkout-charges.service.ts` | validação e registro de cobranças, descoberta periódica, webhook/merchant order/retorno, painel, job |
| `src/modules/payments/payments.service.ts` | guarda monotônica para cobranças da sessão; webhook roteia cobrança de sessão; polling direto não toca cobrança de sessão; cobrança direta indisponível com o Checkout Pro ligado; cancelamento acompanha sessões |
| `src/modules/orders/orders.service.ts` | barreira de expedição por disputa/revalidação (serviço) |
| `src/app/(storefront)/pedido/[id]/retorno-mp/route.ts`, `actions.ts`, `components/store/checkout-pro-box.tsx` | retorno do navegador (só consulta), "Pagar com Mercado Pago", "Verificar agora" |
| `src/app/(admin)/admin/pedidos/[id]/page.tsx` | painel: sessões, cobranças observadas/retidas, "Verificar no Mercado Pago" |
| `src/jobs/checkout-pro.ts` + `runner.ts` | job `checkout-pro` (120 s, trava 22009) |
| `src/modules/ops/readiness.ts` | `CHECKOUT_PRO` (configuração) e `CHECKOUT_PRO_PENDING` (pendências) |

## 3. Sessão (preferência)

| Estado | Significa | Bloqueia outra sessão e a cobrança direta | Link |
|---|---|---|---|
| `creating` | gravada ANTES do POST (POST único, sem reenvio) | sim | não |
| `open` | preferência criada; conta (`collector_id`) e site conferidos | sim | só antes do fim do prazo, com host aceito e **sem cobrança em andamento** (R-89) |
| `term_elapsed` | prazo passou — fato de RELÓGIO; ainda pode receber pagamento (K2) | sim | não |
| `unknown` | resultado da criação desconhecido | sim | não |
| `env_mismatch` | preferência criada, mas conta/site/ambiente/link divergente ou não verificável (na criação OU observado depois numa busca/cobrança). Não é falha definitiva | sim | nunca |
| `failed` | prova de que nada foi criado (requisição não saiu, ou conta conferida ANTES do POST e POST não enviado) | não | não |
| `closed_proven` | encerramento comprovado — inalcançável até K2 + política de substituição | não | não |

Transições (trigger `checkout_session_guard`, versão da 17): `creating → open|unknown|failed|env_mismatch`;
`unknown → open|env_mismatch`; `open → term_elapsed|env_mismatch|closed_proven`; `term_elapsed → env_mismatch|closed_proven`;
`env_mismatch → closed_proven`. Proibido: `unknown → failed`, voltar a `open`, mudar identidade/valor/chave/referência/
ambiente esperado/prazo, trocar a preferência, apagar.

**Abertura** (`openCheckoutSession`): sob `FOR UPDATE` do pedido — sessão que bloqueia → devolve ESSA (sem POST; sem link
se houver cobrança em andamento, R-89); cobrança em andamento (pagamento vivo ou cobrança retida não recusada/cancelada) →
recusa; estoque revalidado (reserva ativa ou realocada, sem extensão); grava `creating` com
`idempotency_key = cps-<id>` e `external_reference = INFS-<nº>-<id>`. Depois: `GET /users/me` = conta esperada (senão
`failed`, nada enviado) → UM `POST /checkout/preferences` → conferência. Timeout/5xx/qualquer HTTP de erro/2xx ilegível =
`unknown`; só `not_sent_*` (DNS, conexão recusada/não estabelecida, TLS) = `failed`.

**Substituição de sessão incerta: NÃO EXISTE.** Enquanto houver sessão `creating`/`open`/`term_elapsed`/`unknown`/
`env_mismatch`, o cliente vê "estamos confirmando — não é preciso pagar de novo" e o caminho é o atendimento (§9).

## 4. Cobranças: validação, tradução e efeitos

Fonte de verdade: `GET /v1/payments/{id}` autenticado. Corpo de webhook, parâmetros do retorno (inclusive `status`) e
resultados de busca só apontam candidatos.

**Validação (pura, `validateCharge`; ordem):**
1. **Identidade** — `external_reference` EXATA da sessão, ou merchant order da MESMA preferência. A merchant order da
   cobrança é sempre consultada por id; se aponta OUTRA preferência, ou se a referência diverge → `held_identity`. Nada é
   associado por valor ou data.
2. **Conta** — `collector_id` (e `collector.id` da merchant order) = conta esperada da sessão → senão `held_account`.
3. **Ambiente** — `live_mode` da cobrança e `is_test` da merchant order × valor homologado (K6) → senão `held_environment`.
4. **Moeda** — `BRL` → senão `held_currency`.
5. **Valor** — `transaction_amount` em centavos exatos = valor da sessão (K7) → senão `held_amount`.
6. **Meio** — cartão de crédito, cartão de débito, saldo do Mercado Pago ou Pix (K8, CP-07) → senão `held_method` (pré-pago, Linha de Crédito, desconhecido). `held_method` já gravado é persistente.
7. Id externo já ligado a outra sessão/cobrança direta → `held_conflict`.

`linked` → UMA linha em `payments` por id externo (índice único + lock do pedido; webhook × retorno × job × cliente
concorrentes convergem), `creation_status = created`, sem chave/referência própria, `card_last4` não é gravado. A situação vai
para `applyPaymentStatus` com a confirmação da consulta — **toda** a proteção do PR #8 vale: primeira aprovação liquida
(`settled_payment_id`), aprovação adicional → exceção `unmatched_provider_payment/order_already_paid` sem estorno automático,
pedido cancelado → `paid_on_cancelled_order`, estorno pelo ledger com teto/prova/obrigação versionada.
`held_*` → só observação: nenhum pagamento, nenhum efeito, pendência no painel do pedido e no readiness. Conta/ambiente
divergente numa cobrança também tira o link da sessão (`env_mismatch`). Se uma cobrança JÁ ligada deixar de passar numa
consulta posterior, ela não recebe mais efeitos e a expedição do pedido fica bloqueada (`charge_revalidation_failed`).

**Tradução do status (`translateProviderStatus`):** `pending → pending`; `authorized|in_process → in_analysis`;
`approved`; `rejected`; `cancelled`; `refunded` (com a confirmação real, que é a prova do PR #8); **`in_mediation` e
`charged_back` → disputa**: o status NÃO muda (K4), `dispute_open = true` (+ `dispute_kind`) e a expedição é bloqueada
(serviço + triggers em `orders` e `shipments`). A disputa é **pegajosa** (§15): status desconhecido/ausente a mantém; só uma
consulta `approved`/`refunded` com `date_last_updated` POSTERIOR à da disputa, sobre cobrança VALIDADA (observação anterior e
nova `linked`), encerra uma `in_mediation` — resposta divergente (`held_*`) ou retenção persistente mantêm a disputa; `charged_back` nunca
se encerra sozinha (K4) nem é rebaixada para `in_mediation`. Com disputa registrada no pagamento-alvo, nenhum estorno NOVO.
**Guarda monotônica** (só cobranças da sessão, em `applyPaymentStatus`): aprovado/estornado/contestado nunca volta para
pendente/análise/recusado/cancelado por webhook/consulta, e `chargeback` nunca é aplicado sem K4 (auditado como
`payment.status.regression_ignored`). A cobrança direta mantém a regra histórica — ver §11 (achado sobre ela).

## 5. Ambiente ESPERADO × `live_mode` × `is_test`

- **Configuração (dono, antes da operação):** `CHECKOUT_PRO_ENABLED`, `MP_EXPECTED_ENVIRONMENT` (`homologation` | `production`),
  `MP_EXPECTED_ACCOUNT_ID` (id numérico da conta vendedora). Site esperado: `MLB` (constante).
- **Observado:** `/users/me` (`id`, `site_id`) antes de cada POST; `collector_id`/`site_id` da preferência; `live_mode` da
  BUSCA de preferências e de cada cobrança; `is_test` da merchant order. São campos DIFERENTES; nenhum é deduzido de outro nem do
  ambiente esperado. Observação nunca altera a configuração.
- **Valores homologados (K6)** ficam em `checkoutProConfig.observedByEnvironment` (desde 25/10/2026: `production` = `live_mode` true / `is_test` false, observados com a credencial de produção nas compras-teste reais — [`K1_K6_COMPROVADOS.md`](K1_K6_COMPROVADOS.md); `homologation` continua `null`) e só mudam por
  código revisado com a evidência da homologação.
- **Homologação** (`homologation`): K1 e K6 são o que a homologação existe para comprovar → o adapter real roda; sem valor
  homologado, `live_mode`/`is_test` observados são REGISTRADOS (`ok_homologation_…`) e não bloqueiam. Readiness `WARNING`;
  em runtime de produção = `BLOCKED`. Em runtime de produção, a sessão só ABRE e só é OFERECIDA no servidor que se declara
  `APP_ENV=homologation` (R-84: senão `production_blocked:homologation_outside_homologation_server`); a observação de sessões e
  cobranças já existentes não passa por essa trava.
- **Produção** (`production`): abrir sessão exige K1 e K6 comprovados e os valores de K6 preenchidos; sem isso
  `production_blocked` (readiness `BLOCKED`) e o adapter real nem é construído.

## 6. Contratos externos (K1 e K6 COMPROVADOS em 25/10/2026 — [`K1_K6_COMPROVADOS.md`](K1_K6_COMPROVADOS.md); os demais ainda NÃO)

| # | Contrato | Comportamento até comprovar |
|---|---|---|
| K1 | **Comprovado (25/10/2026).** Pagamento herda o `external_reference` exato; buscas por referência/preferência consistentes | Homologação e produção: roda (produção desde a prova de 25/10/2026). Ausência na busca nunca encerra nada; descoberta usa também a merchant order da preferência |
| K2 | Prazo vencido / `PUT` de expiração impedem pagamento novo (inclusive Pix gerado); efeito do `date_of_expiration` | `term_elapsed` continua bloqueando; `closeCheckoutSessionProven` lança K2; o cancelamento só PEDE o fim da vigência (`expire_requested_at`) |
| K3 | Assinatura de notificações sem `x-request-id`; se `merchant_order`/contestação vêm assinadas | Notificação sem assinatura válida continua recusada (401); `merchant_order` assinada → consulta controlada; descoberta periódica cobre o resto. **Não** se usa `notification_url` (notificações vêm da configuração de Webhooks da aplicação) |
| K4 | `charged_back` × `status_detail`/`coverage_applied` | Disputa: sem mudança de status, expedição bloqueada, revisão humana |
| K5 | Relatórios "Dinheiro em conta"/"Liberações": campos (id, `external_reference`), cobertura | Conciliação por relatório NÃO implementada (nenhum relatório lista pendentes/recusados) |
| K6 | **Comprovado para `production` (25/10/2026).** `live_mode`/`is_test` observados com a conta esperada em cada ambiente | §5 |
| K7 | `transaction_amount` = valor da preferência, inclusive parcelado com juros do comprador | Divergência = `held_amount` |
| K8 | Meios exibidos com `excluded_payment_types` (a lista longa `[ticket, debit_card, prepaid_card, account_money]` deu **HTTP 400** na compra-teste real de 25/10/2026; voltou a `["ticket"]` pelo CP-06 — [`CP06_PREFERENCIA_400.md`](CP06_PREFERENCIA_400.md)). Com só `ticket`, o MP real ofereceu saldo (compra-teste de 25/10/2026, pedido nº 2). Desde o CP-07 ([`CP07_SALDO_E_DEBITO.md`](CP07_SALDO_E_DEBITO.md)) saldo e débito pagam o pedido | Pré-pago, Linha de Crédito ou meio desconhecido = `held_method` |

Outras incógnitas registradas: idempotência de `POST /checkout/preferences` pela chave (por isso não há reenvio); qual link
vale em homologação (`init_point` × `sandbox_init_point` — usa-se `init_point`, conforme as contas de teste); formato do id de
preferência (aceito `[A-Za-z0-9-]`); se `collector_id` sempre vem (ausente = não verificável → sem link).

## 7. Notificações, retorno, CSP e abuso

- **Webhook** (`/api/webhooks/mercadopago`, assinatura e deduplicação inalteradas): cobrança já ligada a sessão → caminho da
  sessão; cobrança desconhecida com o Checkout Pro configurado → tenta o caminho da sessão (referência `INFS-…` ou merchant
  order da preferência) e, se não for do Checkout Pro **ou se não houver gateway de Checkout Pro utilizável**, segue o fluxo da
  cobrança direta exatamente como antes. `merchant_order` assinado → consulta a MO por id e descobre a sessão. Falha de
  consulta → 500 e evento não processado (o reenvio do gateway reprocessa; efeito único). R-92: recurso que a loja JÁ conhece
  (cobrança ligada ou observada, merchant order observada) com o gateway do Checkout Pro indisponível, ou merchant order com
  consulta incompleta (alguma cobrança não consultada) → também 500 e não processado, nunca 200 sem efeito.
- **Retorno** (`/pedido/<id>/retorno-mp`): só para quem acessa o pedido (navegador que criou/comprovou, ou conta dona), com
  limite por pedido; ignora `status`/`external_reference`; `payment_id`/`preference_id` só como dicas de CONSULTA validada
  contra a sessão DESTE pedido; redireciona sempre para `/pedido/<id>?retorno=mp` (destino fixo).
- **CSP:** inalterada (`form-action 'self'`). O link do Mercado Pago é aberto por NAVEGAÇÃO (`<a href>` / `location.assign`),
  não por envio de formulário; o link só sai do servidor com HTTPS, host `www.mercadopago.com.br`/`mercadopago.com.br`, sem
  porta/credencial.
- **Limite:** abrir/verificar/retorno — 6 por minuto por pedido (em memória; várias instâncias exigem armazenamento
  compartilhado, como o restante dos limitadores do projeto).
- **Dados de cartão:** digitados na página do Mercado Pago; a loja não recebe PAN/CVV/token e não grava `card_last4` destas
  cobranças. Enquadramento PCI **não** é declarado garantido (a documentação do MP cita SAQ-A para checkout hospedado — a
  confirmar com o adquirente/QSA).

## 8. Estoque, pagamento tardio e cancelamento

- Reserva de 30 min = vigência; nenhuma extensão de reserva no prazo (o job de reservas não conhece sessões). O prazo do link
  é o MENOR entre abertura + 30 min e a reserva ATIVA do pedido (revisão do PR #9, §17): o link nunca vale além da reserva e
  a tela mostra um só horário. Reserva terminando em menos de `minTermSeconds` (5 min) → a sessão nem abre e a mensagem diz o
  horário (link curto demais viraria sessão vencida, que só o atendimento resolve — K2); reserva já VENCIDA é liberada na
  hora da abertura (sem esperar o job) e o pedido realoca 30 min inteiros se houver saldo. A vigência começa na abertura
  (`expiration_date_from` = abertura). Pix gerado no fim do prazo pode ser
  pago até `date_of_expiration` (prazo + 30 min, K2) → aprovação tardia: realoca se houver saldo, senão `paid_without_stock`
  (expedição bloqueada). Mercadoria expedida nunca volta sozinha ao estoque (estorno ≠ devolução física — máquina do PR #8).
- **Cancelamento** (painel ou solicitação aprovada): recusado com sessão `creating`/`unknown` ("verifique antes"). Com sessão
  com preferência: pede o fim da vigência (`PUT`), pede o cancelamento das cobranças pendentes (`PUT status=cancelled`) e
  CONSULTA de volta — status só pela consulta; o pedido é cancelado; a sessão NÃO é declarada encerrada; pagamento posterior
  → `paid_on_cancelled_order` visível.

## 9. Descoberta periódica, limites e atendimento operacional

- **Job `checkout-pro`** (a cada 120 s): prazo vencido; preferências `unknown` (busca por referência, backoff até 6 h, nunca
  desiste); descoberta das cobranças das sessões devidas (busca de pagamentos por referência + merchant orders da preferência,
  todas as páginas até 20×50; cada candidato consultado por id). Agenda por idade da sessão: 5 min (até 2 h) → 30 min (até 24 h)
  → 6 h (até 31 dias) → 24 h (até 85 dias) → **para** (janela de busca de preferências/merchant orders = 90 dias; pagamentos =
  12 meses). Lista incompleta ou consulta falha = inconclusiva (nada concluído da ausência).
- **Depois da janela** (ou com o Mercado Pago indisponível por muito tempo): a sessão segue pendente e visível; cobranças
  posteriores só chegam por webhook ou pela verificação manual. Conciliação por relatório depende de K5.
- **Atendimento (procedimentos):**
  1. *Sessão "Criação não confirmada" / "Prazo vencido" com cliente querendo pagar:* "Verificar no Mercado Pago" no painel; se
     nada aparecer, conferir no painel do Mercado Pago pela referência `INFS-…`; NÃO gerar outro link (não existe botão para
     isso). **Não existe registro de pagamento manual no pedido** (o único caminho para "pago" é a cobrança aprovada e
     consultada por id; a expedição exige pedido pago). Procedimento real (decisão do dono, 10/10; R-90): *prazo vencido* →
     cancelar o pedido e o cliente refaz; *criação não confirmada* (`unknown` sem preferência) → hoje o pedido NÃO pode ser
     cancelado: o cliente refaz o pedido e o antigo fica parado e visível. Ação humana com prova e substituição automática
     só depois da homologação (K2) e de política aprovada para pagamentos tardios e cobranças adicionais.
  2. *Cobrança RETIDA:* o painel do pedido diz o motivo (conta, ambiente, moeda, valor, meio, identidade, conflito). A cobrança
     retida **nunca paga o pedido** e não há como "aceitá-la" no sistema (revisão do PR #53). Conferir no Mercado Pago: **se
     estiver aprovada**, devolver por lá e anotar o que foi feito na "Observação interna" do pedido (sem a devolução, o dinheiro
     fica retido); se estiver pendente ou em análise, conferir de novo depois com "Verificar no Mercado Pago". Nada é aplicado
     automaticamente.
  3. *Disputa aberta:* não preparar/enviar (bloqueado); acompanhar e responder no painel do Mercado Pago, dentro do prazo de lá
     (o painel do pedido mostra essa orientação na cobrança e não diz "não exige ação"). Antes de devolver por fora, conferir se
     a disputa já devolve o valor ao comprador — **não devolver duas vezes**. Efeitos financeiros só com K4.
  4. *Segunda aprovação:* exceção "Cobrança no Mercado Pago sem vínculo" já existente — estornar **no painel do Mercado Pago**
     (A-10: o servidor recusa estorno de Checkout Pro); no pedido, "Verificar devolução no Mercado Pago" consulta e reflete o
     estorno. Estorno externo total e a notificação real ainda não foram provados (R-45).
- **Readiness:** `CHECKOUT_PRO` (configuração) e `CHECKOUT_PRO_PENDING` (sessões incertas, cobranças retidas/sem sessão,
  disputas). Alerta ativo (e-mail/observabilidade) continua em R-23.

## 10. Retries (SDK, proxy, infraestrutura)

- Este código não usa o SDK (que repete 3× 429/5xx/rede). `mercadoPagoRequest` faz UMA requisição com timeout
  (`PAYMENT_GATEWAY_TIMEOUT_MS`), sem retry; a criação de preferência não é reenviada em nenhum caminho (abrir de novo
  reaproveita a sessão).
- Proxy de saída / balanceador / service mesh com retry automático de POST **não pode existir** no caminho
  `api.mercadopago.com` em produção (pré-requisito de infraestrutura, §13). Retry de cliente HTTP do Next/undici: não há.
- A Infinity responde 500 ao webhook só em falha própria; o reenvio do Mercado Pago é absorvido pela deduplicação.

## 11. Migrations, consumidores e rollback

- **20261017 (aditiva):** `payments.checkout_session_id` (NULL em todas as linhas existentes) + CHECK + trigger de vínculo
  imutável e coerente; `payments_one_live_attempt_uq` recriado com `checkout_session_id IS NULL AND (predicado original)` —
  idêntico para as linhas existentes; `payment_blocked_by_checkout_session` deixa passar só cobranças da própria sessão;
  colunas de descoberta/expiração na sessão; observações (sem DELETE, identidade imutável); barreira de expedição nova
  (`checkout_charge_fulfillment_block` + triggers em `orders` e `shipments`, independentes das da R-38).
- **Locks/deadlocks:** registro de cobrança trava `orders` → `payments` → observações (mesma ordem de `applyPaymentStatus` e
  `payOrder`); o trigger de `payments` repete a trava do pedido (no-op na mesma transação); `DROP/CREATE INDEX` trava escrita
  em `payments` durante a migration (tabela pequena; aplicar drenado). Corridas cobertas por testes (abaixo).
- **Consumidores indiretos:** `payOrder` (recusa com Checkout Pro ligado; sem sessões: inalterado), `handleWebhook` (só
  muda com o Checkout Pro configurado e para cobranças desconhecidas/de sessão), `pollPendingPayments` (exclui cobranças de
  sessão), `cancelOrderPayment` (sessões), `changeOrderStatus`/`registerShipment` (barreira nova, nula sem cobranças de
  sessão), `getPublicPaymentState`/`customerFacingPayment` (cobranças de sessão aparecem como pagamentos), refunds/exceções/
  obrigação (inalterados, valem para cobranças de sessão), readiness (2 itens), worker (1 job), rollbacks 15…06 (não dependem).
- **Achado (fora do escopo, NÃO alterado):** na cobrança DIRETA, `mapStatus` converte `in_mediation` em `in_analysis` e status
  desconhecido em `pending`, e `applyPaymentStatus` aplica regressões como `approved → in_analysis/pending` vindas de
  webhook/polling. Para o Checkout Pro isso está bloqueado (§4). Corrigir no fluxo direto muda o checkout ativo — proposta:
  aplicar `checkoutChargeRegression` também quando `checkout_session_id IS NULL` (decisão do dono).
- **20261018 (aditiva, revisão da 2ª entrega):** observações ganham `queried_at`, `provider_updated_at`, `version`
  (incrementada pelo trigger a cada escrita), `dispute_kind`, `dispute_opened_at`, `dispute_provider_updated_at` (backfill de
  `dispute_kind` das disputas abertas antes do CHECK `dispute_open ⇒ dispute_kind`); `checkout_charge_obs_guard` recriado com
  as barreiras de §15 (consulta antiga, encerramento sem prova, rebaixar contestação, religar retida); trigger novo
  `payment_refunds_block_disputed` (BEFORE INSERT em `payment_refunds`). Sem observações (Checkout Pro desligado), nada muda
  para os fluxos existentes: o trigger de estorno só encontra disputa em cobrança de sessão.
- **20261019 (aditiva, revisão sobre `b800162`):** só recria `checkout_charge_obs_guard`: encerrar disputa exige também
  `OLD.verdict = NEW.verdict = 'linked'`. Sem colunas nem dados novos; sem observações, nada muda.
- **Rollback:** desligar a flag, reverter o código, drenar, backup; `20261019…down.sql` (recusa com qualquer disputa aberta;
  restaura literalmente a função da 18), depois `20261018…down.sql`, `20261017…down.sql` e `20261016…down.sql`. Todos recusam (sem alterar nada) com qualquer sessão não `failed`/com preferência, cobrança de sessão ou
  observação; cada um recusa com a migration seguinte aplicada; o de 18 restaura a função-guarda da 17 literalmente. Provado em
  `tests/db/checkout-pro-rollback.test.ts` (banco descartável; 19 → 18 → 17 → 16 e reaplicação das quatro).

## 12. Testes e cobertura

| Arquivo | Cobre |
|---|---|
| `tests/db/checkout-pro-sessions.test.ts` (27) | desligado por padrão; produção sem K1/K6; POST único; reaproveitamento; corridas (POST lento, lock do pedido, cobrança direta × sessão no banco); `not_sent` × `unknown`; descoberta da preferência (atraso, múltiplas, busca fora do ar, `creating` antigo, resposta tardia); conta/site/host/`live_mode`; prazo; barreiras do banco; fonte única dos estados |
| `tests/db/checkout-pro-charges.test.ts` (36) | cartão parcelado/Pix; N cobranças; duas aprovações; concorrência webhook × retorno × job × cliente; retenção por conta/moeda/valor/meio/ambiente/identidade/MO de outra preferência/órfã; K6 em homologação × produção; retorno forjado/pendente/malformado; limite; timeout em cada fronteira (busca, lista incompleta, consulta por id, webhook, queda entre gravar e aplicar, sessão `unknown`); tardio sem estoque; cancelamento (expiração, cancelamento confirmado por consulta, não confirmado, recusa com `unknown`); disputa (in_mediation/charged_back/resolvida); regressão/desconhecido; estorno parcial/total; prova insuficiente; trabalhador antigo × observação nova; merchant_order; readiness; job; webhook direto preservado sem K1 |
| `tests/db/checkout-pro-review1.test.ts` (13) | §15: disputa × status desconhecido; trabalhador antigo × disputa nova; observação válida × retenção nova entre gravar e aplicar; encerramento só com prova atual; estorno novo bloqueado (painel, pedido, manual, concorrência no lock) com controles (sem disputa; estorno existente: replay e conciliação; disputa na cobrança adicional não bloqueia o pagamento legítimo); barreiras do banco; queda entre gravar e aplicar; reparo do polling × retenção |
| `tests/db/checkout-pro-review2.test.ts` (7) | §15 (2ª rodada): aprovação mais recente com valor/conta/ambiente/identidade divergente não encerra a disputa nem libera estorno (zero linha, zero POST); retenção anterior não é desfeita por resposta posterior; SQL direto não encerra disputa retida; controle: resolução válida libera |
| `tests/db/checkout-pro-actions.test.ts` (12) | server actions e rota de retorno: dono × outro cliente × sem sessão, ids forjados, limite, destino fixo (`next` ignorado), `status` da URL ignorado, mensagem incerta sem "nada foi cobrado", falha do analytics, reaproveitamento, "Verificar agora" dentro do intervalo da descoberta |
| `tests/db/checkout-pro-rollback.test.ts` (3) | 19 → 18 → 17 → 16 fail-closed (19 recusa com disputa aberta) e reaplicação |
| `tests/e2e/checkout-pro.spec.ts` (4, suíte `checkout-pro`) | Checkout Pro LIGADO com gateway de TESTE: jornada desktop e celular (abrir, navegação ao Mercado Pago interceptada, retorno `approved` forjado com cobrança pendente não confirma, aprovação real confirma uma vez, replay); sessão incerta sem nova tentativa nem POST novo; painel |
| `src/integrations/payments/mercadopago/__tests__/mp-checkout-pro.test.ts` (28) | corpo da preferência, sem retry, classificação, paginação/teto/lista incompleta, parsing estrito, minimização, hosts |
| `src/components/store/__tests__/checkout-pro-box.test.ts` (12) | cliente nunca recebe "pagar de novo" com sessão incerta ou cobrança em andamento (R-89: viva × retida); link só quando entregue |
| `tests/db/r89-no-second-charge.test.ts` (8) | R-89: com Pix pendente, cartão em análise ou cobrança retida, nem a página nem a reabertura entregam o link; sessão nova recusada; com viva e retida juntas, vale a retida |

**Mutações verificadas** (cada uma derruba ao menos um teste): guarda de regressão desligada; `charged_back → chargeback`;
sem conferência de valor; sem conferência de conta; cobrança direta liberada com o Checkout Pro ligado; correlação ignorada;
merchant order de outra preferência aceita; barreira de disputa do serviço removida; registro sem lock do pedido; meio não
aceito tratado como cartão.

**Gateway de TESTE (`CHECKOUT_PRO_GATEWAY_MODE=fixture`, `src/integrations/payments/fixture/fixture-checkout-pro.ts`):** o
"lado do Mercado Pago" em arquivos (`FIXTURE_CHECKOUT_PRO_DIR`), usado só pela suíte E2E `checkout-pro` (servidor próprio,
homologação, conta `100200300`). `checkoutProGatewayFor` o RECUSA em produção (`fixture_refused_in_production`, testado) e o
readiness o acusa como adapter de teste. O link usa o host real do Mercado Pago; o Playwright intercepta a navegação — nada sai
da máquina. Não substitui a homologação.

**Lacunas conhecidas:** testes simulados não comprovam K1–K8 (homologação/R-06 pendentes); não há ambiente de prévia (as
capturas da suíte E2E são a evidência visual, fora do git). O visual foi aprovado pelo dono em 10/10/2026, por volta das
12:50 UTC, com registro no PR #9.

## 13. Pré-requisitos externos (agrupados)

1. **Acesso de rede** a `www.mercadopago.com.br` neste ambiente (ou o conteúdo integral das páginas) para fechar K1–K8 na
   documentação completa.
2. **Decisão:** manter Preferences (legado suportado) ou migrar para Orders antes da homologação (§1).
3. **Homologação** (`docs/04-pagamentos/HOMOLOGACAO_R06.md` §11): host HTTPS isolado, banco próprio, aplicação + usuários de teste no painel,
   Webhooks com tópicos Pagamentos e Ordens comerciais, credenciais de TESTE inseridas pelo dono no cofre, `MP_EXPECTED_*`.
4. **Infraestrutura de produção:** sem retry automático de POST no caminho de saída; URL pública HTTPS; segredo do webhook.
5. **Evidência para produção:** K1 e K6 comprovados (valores de K6 por código revisado), compra real controlada (Trilha B)
   autorizada separadamente; K2/K4/K5/K7/K8 conforme cada funcionalidade.
6. **Decisões de política:** substituição de sessão (só depois de K2), achado da cobrança direta (§11), alerta ativo (R-23).

## 14. Revisão da 1ª entrega (`2531b2d`) — achados corrigidos nesta

1. A conferência dependia de `live_mode` na resposta de criação — o recurso da preferência não traz o campo (SDK 3.6.1) ⇒ o
   link nunca seria entregue. Agora: `collector_id` + `site_id` na criação; `live_mode` na busca e nas cobranças.
2. Busca de preferências só da 1ª página ⇒ paginação com teto e lista incompleta inconclusiva.
3. Link entregue sem validar host ⇒ HTTPS + hosts aceitos.
4. `payments_one_live_attempt_uq` impediria N cobranças por sessão ⇒ restrito à cobrança direta.
5. `payment_blocked_by_checkout_session` barraria as cobranças da própria sessão ⇒ liberadas com vínculo coerente.
6. Sem caminho para divergência de ambiente observada depois de aberta ⇒ `open|term_elapsed → env_mismatch`.
7. Gateway simulado da 1ª entrega devolvia `live_mode` na criação (irreal) ⇒ segue o contrato do SDK.

## 15. Revisão independente da 2ª entrega (`60fe798`) — correções

**Estratégia de concorrência (escolhida): atualidade otimista + versão, sem lock durante chamada externa.**
- Cada consulta captura `queried_at` ANTES do `GET` e grava `provider_updated_at` (`date_last_updated`). Sob o lock do pedido,
  uma consulta mais antiga que a gravada (por `queried_at`, ou com data do provedor anterior) é IGNORADA
  (`checkout_charge.stale_observation_ignored`) — o trabalhador antigo não sobrescreve a observação nova.
- Toda escrita incrementa `version`. Depois do commit, `applyPaymentStatus` relê a observação `FOR UPDATE` dentro da sua
  transação (lock pedido → pagamento → observação) e só aplica se ela continua `linked` e na MESMA versão; senão devolve
  `superseded` e não aplica nada (`payment.status.superseded_observation`) — nem liquidação, nem confirmação. O polling de
  reparo usa a mesma regra.
- **Recuperação após queda:** se o processo cai entre gravar e aplicar, a próxima consulta (webhook, retorno, job, cliente)
  grava versão nova e aplica uma vez. Nenhum lock é mantido durante chamadas ao Mercado Pago.
- Alternativas descartadas: lock pessimista durante o `GET` (prende o pedido por segundos e trava o checkout em falha de rede);
  fila única por cobrança (infraestrutura nova).

**Disputa:** pegajosa (status desconhecido não a encerra); encerramento só com resolução válida e atual (§4); `charged_back`
permanece (K4); retida nunca volta a `linked` automaticamente. O banco repete as regras (`checkout_charge_observation_stale`,
`checkout_charge_dispute_close_unproven`, `checkout_charge_dispute_downgrade`, `checkout_charge_hold_sticky`).

**Estorno com disputa:** `requestRefund` verifica `dispute_open` da observação do PAGAMENTO-ALVO dentro da transação de decisão,
depois de travar pedido e pagamento e depois do replay idempotente — sem reserva, sem POST, em todos os caminhos (painel,
pedido, pós-venda, modalidade manual). Replay e conciliação por consulta de operações EXISTENTES seguem. Disputa numa cobrança
adicional não bloqueia o estorno do pagamento legítimo. Segunda barreira: trigger `payment_refunds_block_disputed`.

**Mensagens:** `openCheckoutProAction` não diz mais "Nada foi cobrado". Erro de domínio → a mensagem dele; erro inesperado →
mensagem incerta ("não pague de novo… atualize ou use Verificar agora"), sessão preservada. Falha do analytics é isolada e
nunca vira erro da abertura.

**"Verificar agora" logo depois do retorno:** dentro do intervalo mínimo da descoberta ampla, a ação do cliente/painel/retorno
reconsulta por id as cobranças conhecidas ainda pendentes (limitada pelo limite por pedido) — achado do E2E.

**Reproduções no SHA revisado:** `docs/evidence/checkout-pro-review1/` (14 de 25 falham em `60fe798`: 11 financeiras, 3 do
mecanismo/schema novo).

**2ª rodada (sobre `b800162`) — encerramento de disputa só com cobrança VALIDADA.** O encerramento automático aceitava
`approved`/`refunded` atual mesmo quando a cobrança ficava retida (`held_*` por valor, conta, ambiente, identidade…) —
`dispute_open` era limpo e o estorno novo, liberado. Agora `nextDispute` recebe `validated` (veredito FINAL desta escrita, já com
a retenção persistente aplicada) e exige também a observação anterior `linked`; o trigger (20261019) exige
`OLD.verdict = NEW.verdict = 'linked'`. Consequência deliberada: disputa registrada numa cobrança retida (ou que só foi ligada
nesta mesma escrita) fica aberta até uma consulta posterior sobre a cobrança ligada — ou revisão humana; atrasos só mantêm o
bloqueio. Reproduções: 6 de 7 falham em `b800162`, todas financeiras (`rev2-b800162/`).

## 16. Correções da homologação local (`docs/04-pagamentos/HOMOLOGACAO_LOCAL_RESULTADOS.md` §6) — sobre `0aa479d`

Commits na mesma branch, um por achado; evidência de falha antes/passa depois em `docs/evidence/checkout-pro-homolog-fixes/`.
**Nada disto comprova contrato do Mercado Pago real:** R-06 e K1–K8 continuam pendentes e `MP_HOMOLOGATED_AT` vazio.

| Achado | O que mudou | Commit |
|---|---|---|
| A-1 | Retorno do Mercado Pago redireciona para `NEXT_PUBLIC_SITE_URL` (mesmo helper da `back_url`), nunca para a URL interna atrás de proxy/túnel; nenhum cabeçalho de proxy é confiável | `885386b` |
| A-2 | Com o Checkout Pro oferecido (`checkoutProOffered()`, regra única também da página do pedido), a etapa "Pagamento" só informa: "cartão de crédito … ou Pix, conforme disponível", no Mercado Pago depois de finalizar; nenhum meio é enviado. Desligado = nada muda | `34730f5`, `0c8f5ff` |
| A-3 | Preferência exclui `ticket`, `debit_card`, `prepaid_card`, `account_money` (decisão do dono). `held_method` continua a defesa. K8 aberto | `cc0bee1` |
| A-5 | ~~Ação "Encerrar como não executado"~~ — **revertida na revisão do PR #9** (liberava saldo por ausência/tempo): hoje só "Registrar análise (não libera o valor)" (ver "Estorno `unknown`: análise humana") | `fb0f652`, `6011423`; correção `32b77fe` |
| A-6 | Sessão do banco da aplicação em UTC (`-c TimeZone=UTC`); `options` na própria `DATABASE_URL` prevalece (comportamento do `pg`, verificado) → readiness `DATABASE_TIMEZONE` confere o fuso efetivo | `4020c92` |
| A-7 | Readiness: `APP_USR-` não prova conta de produção; com `MP_EXPECTED_ENVIRONMENT=homologation` o item é WARNING (BLOCKED em runtime de produção); `TEST-` segue BLOCKED | `3510d36` |
| A-8 | Webhook cujo recurso o gateway E a loja não conhecem (404) → 200 sem efeito, evento reprocessável; limite: 2 consultas por evento e 5 por id em 24 h, contando SÓ consultas que deram 404. Recurso que a loja JÁ conhece (cobrança local/observação): nenhum limite e 404 continua 500 (revisão de `a89c0e1`). 401/403/5xx/timeout seguem 500 | `93d1813`, `8225d37`, `93ba8a2`, revisão de `a89c0e1` |
| A-10 | Estorno do Checkout Pro só no painel do Mercado Pago (abaixo) | `0421f04`, `b75c748` |
| A-4 | **Não alterado** — análise abaixo, para decisão do dono | — |

### Estorno do Checkout Pro só no painel do Mercado Pago (A-10)
- **Padrão:** `checkoutProConfig.refundChannel = "provider_panel"`. Voltar a `"infinity"` exige mudança de código revisada (nunca
  variável de ambiente). O código de estorno não foi apagado; cobrança direta e outros meios não mudam.
- **Servidor:** `requestRefund` (caminho único de pedido, pagamento, cancelamento do pós-venda, devolução e modo manual) recusa estorno
  NOVO de cobrança de sessão do Checkout Pro antes de consultar o gateway e de novo sob o lock do pagamento. Replay de chave já usada
  e conciliação de estornos existentes seguem. Mensagem: "o estorno é feito só no painel do Mercado Pago. A Infinity atualiza sozinha".
- **Telas:** pedido e pós-venda não têm botão de estorno para essas cobranças — só a orientação "Estorne no painel do Mercado Pago;
  a Infinity atualiza sozinha".
- **Estornos feitos no Mercado Pago:** uma linha por estorno ("Estorno de R$ X feito no Mercado Pago", situação, identificação no
  Mercado Pago, "visto pela Infinity em"), na seção Pagamento do pedido e no Reembolso do pós-venda. Fonte: `provider_refund_observations`,
  alimentada pela leitura que já existia (notificação de pagamento e job de convergência). Nada depende de ação humana. A data do
  estorno **no Mercado Pago** não é guardada hoje (exigiria migration — não feita); a tela mostra quando a Infinity o viu.
- **Motivo (opcional):** por estorno observado, com `refunds.execute`; guardado como evento de auditoria `provider_refund.note`
  (o último vale; vazio apaga) — **sem migration**, sem alterar valor, situação nem o limite.
- **Cancelamento depois do estorno total no painel (SIMULADO, NÃO provado):** em teste, o pagamento vira estornado, o pedido vira
  estornado e a venda volta ao estoque (pedido não expedido). A solicitação de cancelamento aprovada **não se conclui sozinha** —
  a regra do R-38 exige estorno do ledger ligado à solicitação (nenhuma associação externa é inventada); a equipe a conclui
  ("Concluída"), auditado. **Ainda não provado com o Mercado Pago real: estorno total externo e notificação real de estorno.**
- **Estornos `unknown` antigos** (criados antes do A-10, como o da homologação) continuam reservados; só a conciliação (id do gateway) os resolve.

### Estorno `unknown`: análise humana (A-5) — nunca liberação
Um POST de estorno recusado com status HTTP (ex.: 401), ou executado com a resposta perdida, vira `unknown` sem id do gateway; a
conciliação nunca o resolve por valor/data (R-38) e o valor fica reservado no teto (`payment_refund_exposure`).

**Revisão do PR #9 (achado A-5, corrigido em `32b77fe`):** a ação anterior "Encerrar como não executado (com prova)" mudava a linha
para `failed` (liberando o valor) após 60 min + consulta sem estorno sem vínculo de mesmo valor + justificativa. **Nada disso prova
não execução:** a listagem do Mercado Pago pode ainda não mostrar um estorno executado, e o painel mostra o mesmo. Reprodução com o
gateway simulado (POST executado, resposta perdida, estorno oculto na listagem, 61 min, justificativa válida): a linha virava `failed`,
a exposição caía de R$ 40 para 0 e um estorno MANUAL de R$ 100 era aceito — R$ 140 devolvíveis para R$ 100 pagos, também em
cobrança DIRETA com o Checkout Pro desligado. Evidência antes/depois: `docs/evidence/a5-unknown-no-release/`.

**Regra atual:** sem prova POSITIVA e correlacionada de não execução, a linha continua `unknown`, reservada e conciliável. Não há,
hoje, contrato do Mercado Pago que forneça essa prova (nenhum fluxo novo foi inventado). A ação "Registrar análise (não libera o
valor)" (painel do pedido/pós-venda, `refunds.execute`) só grava na auditoria (`refund.unknown_review_noted`) a análise
(≥ 20 caracteres) e o que foi conferido; a consulta feita nela grava os estornos listados como observação (origem `unknown_review`),
que passam a contar no teto. Nunca muda status, teto, agenda da conciliação ou efeitos; nunca chama POST. `closeUnknownRefund` e
`closeUnknownMinAgeMinutes` foram removidos. Linhas antigas `failed` com `operator_closed_not_executed` (se existirem) mantêm o rótulo.

**Liberação de um `unknown` preso:** depende de decisão do dono do projeto, fora do sistema (limite do R-38, `HANDOFF_26C.md`).
Procedimento: 1) no painel do Mercado Pago, confira o pagamento e os estornos (data, hora, origem); 2) registre a análise na tela;
3) não faça outro estorno — o valor continua reservado (o lado seguro); 4) leve o caso ao responsável técnico.

### Revisão independente de `a89c0e1` — correções e riscos registrados
Evidência (falha antes/passa depois e mutações): `docs/evidence/checkout-pro-homolog-fixes/review-a89c0e1/`. Tudo com Mercado Pago
SIMULADO; nada aqui comprova contrato real (R-06 e K1–K8 pendentes).

| Item | O que mudou |
|---|---|
| A-8 (média) | O `catch` do 404 respondia 200 e, no 2º 404 do mesmo evento, ENCERRAVA o evento para qualquer recurso: estorno/disputa de pagamento já conhecido notificado durante um 404 transitório se perdia (o reenvio virava "duplicado"). Agora 200/encerramento só para recurso que a loja não conhece (`knownResource`; falha na conferência = conhecido); conhecido → 500 sem a marca de 404, o gateway reenvia |
| A-5 (média) | Testes para as três guardas de `closeUnknownRefund` que sobreviviam a mutação: recusa com id do gateway (`provider_refund_id`/`legacy`), revalidação do id externo, gravação da evidência `close_unknown`. *(Superado: a ação de encerramento foi removida na revisão do PR #9 — ver "Estorno `unknown`: análise humana"; os mesmos cenários hoje provam que nada é liberado.)* |
| A-10 (baixa) | Teste da corrida no modo manual (cobrança do Checkout Pro aprovada entre a pré-checagem e a transação — ponto de teste `setRefundPrecheckBarrierForTests`) e contagem de `listRefunds` (a pré-checagem recusa ANTES de consultar o gateway) |
| Ganchos de teste | `setCheckoutProRefundChannelForTests` e `setRefundPrecheckBarrierForTests` lançam erro com `NODE_ENV=production` |

Riscos registrados SEM mudança de código (RISK_REGISTER):
- **R-46 — exclusões da preferência recusadas (400) travam o pagamento.** O adaptador trata 400 da criação como `unknown`
  (R-38); com o Checkout Pro ligado a etapa de pagamento não oferece a cobrança direta (A-2), então o cliente fica sem como pagar.
  Não verificado no Mercado Pago real (K8). **O CP-06 é o primeiro passo da próxima homologação**; 400 = parar e voltar a
  `["ticket"]` por mudança de código revisada.
- **R-47 — contagem do limite do webhook sem índice e `webhook_inbox` sem retenção.** A contagem (`body->dataId`, `error`,
  `received_at`) percorre as linhas do provedor a cada notificação de id ainda desconhecido; nada apaga a inbox. Índice e
  retenção exigem migration — decisão futura.
- **R-48 — parâmetro `options` (`-c TimeZone=UTC`) pode ser recusado por poolers** (PgBouncer e similares: "unsupported startup
  parameter"), derrubando a conexão. Não testado; conferir no provedor escolhido antes de produção.
- **R-49 — A-7 só bloqueia com a homologação declarada.** Credencial `APP_USR-` de conta de teste sem
  `MP_EXPECTED_ENVIRONMENT=homologation` aparece READY (o prefixo não distingue; a conta é conferida pelo id só com o Checkout Pro).

### Análise do A-4 (`live_mode` não separa teste de produção) — sem mudança, para decisão
- **Observado:** pagamento de conta de TESTE com `live_mode = true`; merchant order com `is_test = true`.
- **Proteções do PR #8 NÃO usam `live_mode`.** No código-base do PR #8 (`f83fc48`) o campo só aparece na lista de campos guardados
  como evidência bruta do pagamento (`safeRaw`, `mercadopago-gateway.ts`); nenhuma decisão de estorno, teto, identidade, expedição ou conciliação o lê
  (conferível com `git grep -n "live_mode\|liveMode\|is_test" f83fc48 -- src config prisma`).
- **Quem usa é o Checkout Pro (K6):** `evaluateObservedEnvironment` compara o observado com `observedByEnvironment` (hoje `null`
  nos dois ambientes): homologação aceita `unverified`; produção bloqueia sessão até K6 comprovado e valores gravados por código.
- **Risco:** gravar `liveMode: true` nos dois ambientes tornaria o campo inútil para separar teste de produção.
- **Proposta (não implementada):** 1) separar ambiente pela CONTA esperada (`collector_id` = `MP_EXPECTED_ACCOUNT_ID`, conferência que
  já existe; contas de teste têm ids próprios) e pelo `is_test` da merchant order (`true` em teste; `false` esperado em produção —
  confirmar na Trilha B); 2) em produção, exigir merchant order com `is_test = false` antes de ligar cobrança; 3) `live_mode` passa a
  ser só registro; 4) homologação = `{ liveMode: true, isTest: true }` gravado só por mudança de código revisada com a evidência.
  Impacto: só o Checkout Pro (desligado); rollback = reverter o commit (valores voltam a `null`, produção volta a bloquear).

## 17. Revisão independente de `51246ca` (10/10/2026) — "só Checkout Pro"

Revisão financeira e de segurança do PR inteiro (Fable, skills `infinity-financial-review` + `infinity-reviewer`):
**aprovado com ressalvas**, nenhum achado bloqueante ou alto. Nenhum caminho marca pedido como pago sem `approved` confirmado
por consulta por id com valor, moeda e conta conferidos; a cobrança direta desligada é recusada no servidor. Tratado aqui
(testes falham no código antigo — `docs/evidence/checkout-pro-review/`):

| # | Achado | Tratamento |
|---|---|---|
| 1 (média) | O link valia 30 min a partir da ABERTURA da sessão, a reserva 30 min a partir do CHECKOUT: até 30 min de link válido sem estoque reservado (venda dupla tratada como exceção) e dois horários diferentes na tela | prazo = menor entre abertura + 30 min e a reserva ativa; Pix = prazo + 30 min. Re-conferência (`30dbafb`): link curto demais vira sessão vencida (só o atendimento resolve) e reserva vencida dependia do job → mínimo de 5 min com o horário na mensagem (`ReservationEndingError`, nada gravado, nada chamado); reserva vencida liberada e realocada na abertura; `expiration_date_from` = abertura; página do pedido mostra a reserva mais curta |
| 2 (baixa) | Sessão `creating` antiga (processo caiu no POST) virava `unknown` sem entrar na descoberta de cobranças | o job agenda a descoberta ao sair de `creating` |
| 3 (baixa, K3) | Notificação assinada no formato LEGADO (`{resource, topic}`) de merchant order era consultada como pagamento | `topic` faz o papel de `type` no parser |
| 7 (baixa) | Ganchos de teste sem trava de produção | recusam em produção, como os demais |
| 4 (baixa) | Merchant order indisponível de forma persistente → a cobrança não é observada (visibilidade; nenhum efeito automático) | registrado como **R-74** no `RISK_REGISTER`; tratar na homologação (K1/K3) |
| 5 (baixa) | Com o Checkout Pro ligado, pedido com cobrança DIRETA viva perde o QR/boleto na tela | registrado como **R-75** no `RISK_REGISTER`; só acontece se a cobrança direta for religada |
| 6 (doc) | Cabeçalhos desatualizados; R-42 latente com a cobrança direta desligada; R-46 vale para qualquer falha | este documento, `config/checkout-pro.ts`, R-42 e R-46 atualizados |

**3ª conferência (`eab562e`, 10/10/2026): APROVADO** — liberação da reserva vencida na abertura sem dupla liberação, dupla
baixa nem deadlock (mesma ordem de travas: pedido → produtos → reservas); nunca com sessão incerta nem cobrança viva.
Baixos: o teste do adapter não distinguia `opensAt` da fórmula antiga (prazo − 30 min) → o fixture usa prazo de 10 min
(a fórmula antiga daria 11:40; `docs/evidence/checkout-pro-review/adapter-opensAt.log`); pedido **sob encomenda**
(`allowBackorder`) perde o caminho de pagamento quando a reserva vence (`allocateOrderStock(reserve)` ignora
`allow_backorder`; preexistente, também em `payOrder`) → registrado como **R-76** no `RISK_REGISTER`. Calibrar
`minTermSeconds` (5 min) com o tempo real de pagamento medido na homologação (talvez 10 min): item da lista da
homologação (`HOMOLOGACAO_R06.md`).

