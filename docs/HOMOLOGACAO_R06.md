# Roteiro de homologação financeira — R-06 (Mercado Pago)

> Status: **ROTEIRO PREPARADO, NÃO EXECUTADO.** Nada aqui foi rodado contra o Mercado Pago. Base: PR #8, SHA
> `043c302292ff93b7e60e17ecb04b61e33a0b490e` (aprovado tecnicamente pela revisão independente; R-38 fechado no código; **R-06
> pendente**). Fontes reaproveitadas: `LAUNCH_READINESS.md` (G-PAYMENT, failure injection, backup/restore),
> `PRODUCTION_ROLLOUT_PLAN.md` (Fase 0), `HANDOFF_26C.md` (26C.3, R-37, R-38 e o procedimento coordenado de rollout/rollback),
> `RISK_REGISTER.md` (R-03, R-06, R-12, R-37, R-38, R-40).
>
> Regras desta homologação: ambiente ISOLADO, banco PRÓPRIO, **somente credenciais de TESTE** do Mercado Pago, nenhum dado
> real de cliente, nenhuma credencial em repositório, chat, print ou log. Qualquer operação com credencial de PRODUÇÃO (dinheiro
> real) está FORA deste roteiro — ver §7, Trilha B, que depende de decisão explícita do dono.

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
  Backup antes de começar e ao final (`pnpm ops:backup`).
- Build de produção do SHA `043c302292ff93b7e60e17ecb04b61e33a0b490e` (registrar o SHA no relatório). `pnpm install
  --frozen-lockfile` → `pnpm db:migrate` (30 migrations; `pnpm db:migrate:status` = up to date) → `pnpm build` → `next start`.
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
| `AUTH_SECRET`, `APP_ENCRYPTION_KEY` | gerados SÓ para este ambiente |
| `MP_PUBLIC_KEY`, `MP_ACCESS_TOKEN` | credenciais de **TESTE** da aplicação de homologação no MP (o token começa com `TEST-`) |
| `MP_WEBHOOK_SECRET` | assinatura secreta configurada no painel do MP para a URL de homologação |
| `PAYMENT_GATEWAY_TIMEOUT_MS` | vazio (20 s); só H-08/H-14 usam outro valor, e só durante o cenário |
| `MP_HOMOLOGATED_AT` | **vazio** durante toda a homologação (preenchido só na aprovação, §6) |
| `EMAIL_TRANSPORT` | `outbox` ou Resend com domínio de teste (nenhum e-mail para pessoa real) |
| `PAYMENT_GATEWAY_MODE` | NÃO `fixture` (o gateway tem de ser o MP) |
| `NODE_ENV` / `APP_ENV` | `production` / vazio (comportamento de produção) |

`pnpm ops:readiness` **esperado** neste ambiente: `MP_CREDENTIALS` BLOCKED ("credencial de TESTE em produção" — correto para
homologação), `PAYMENT_HOMOLOGATION` BLOCKED (correto até a aprovação), `MP_WEBHOOK_SECRET`/`MP_WEBHOOK_URL`/`SITE_URL` READY.
Qualquer outro BLOCKED de pagamento = corrigir antes de começar.

### 2.3 Mercado Pago (painel)
- Aplicação de homologação separada, com credenciais de teste; usuários de teste (vendedor e comprador) criados no painel.
- Webhook: URL `https://<host>/api/webhooks/mercadopago`, tópico **Pagamentos**, assinatura secreta gerada e copiada para o
  cofre (`MP_WEBHOOK_SECRET`).
- Dados de pagador fictícios aceitos pelo MP para boleto (CPF de teste).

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
6. **Confirmar com o MP (H-00b)**: as credenciais de teste permitem APROVAR um Pix e um boleto de teste? Se não permitirem,
   os cenários que dependem de aprovação (marcados ⓐ) vão para a Trilha B (§7) — não improvisar com credencial real.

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
Registrar se o MP, ao receber de novo a mesma `X-Idempotency-Key`, devolve o mesmo estorno (Q4) — **só** via ferramenta de
diagnóstico do operador, nunca pelo sistema (o sistema não reenvia por desenho).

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
- H-00 a H-26 executados; os ⓐ executados na trilha possível (A, ou B com decisão do dono) ou registrados como limitação
  ACEITA pelo dono, com justificativa.
- Q1–Q8 respondidas com evidência; Q9 respondida ou limitação aceita.
- Conciliação final MP × banco sem divergência não explicada; nenhum `unknown` sem explicação; nenhuma obrigação de efeitos
  pendente fora das retenções documentadas; `REFUNDS_UNCONFIRMED` e `PAYMENT_EXCEPTIONS_OPEN` READY (ou cada item explicado).
- Nenhum critério de §6.1 ocorrido.
- Relatório assinado pelo dono. **Só então** o dono registra `MP_HOMOLOGATED_AT=<data>` na configuração do ambiente de
  PRODUÇÃO (`PAYMENT_HOMOLOGATION` READY) e o G-PAYMENT de `LAUNCH_READINESS.md` é atualizado com o link do relatório.
  A Fase 1 do rollout continua dependendo de G-FISCAL e dos demais gates.

---

## 7. Trilhas e decisões que dependem do dono

**Trilha A (padrão)**: credenciais de TESTE em ambiente isolado — este roteiro.
**Trilha B (só com decisão explícita)**: se o ambiente de teste do MP não permitir aprovar Pix/boleto ou simular estornos,
os cenários ⓐ exigiriam credenciais de PRODUÇÃO com valores mínimos pagos e estornados pelo próprio dono — isso é operação
financeira REAL, fora desta etapa; precisa de autorização separada, limite de valor e de quantidade definidos por você.

Dependem de você:
1. Conta do Mercado Pago, aplicação de homologação, credenciais de TESTE e usuários de teste (vendedor/comprador) — inseridos
   por você direto no cofre do provedor; nunca enviados em chat.
2. Domínio/subdomínio HTTPS de homologação, hospedagem, proxy e o valor de `CLIENT_IP_SOURCE`.
3. Banco PostgreSQL próprio e o usuário SOMENTE LEITURA para as consultas de evidência.
4. Configuração do webhook e da assinatura secreta no painel do MP.
5. Autorização para semear o banco NOVO de homologação e para criar os produtos/usuários de teste.
6. Método permitido para induzir timeout (H-08, H-14, H-16) — envolve mexer na rede/proxy do host de homologação.
7. Quem opera (2 pessoas para H-16, H-19, H-20), janela de datas e local de guarda das evidências.
8. Decisão sobre Trilha B (se necessária) e aceite de limitações (ex.: chargeback, boleto não pagável em teste).
9. Assinatura do relatório e registro de `MP_HOMOLOGATED_AT`.

---

## 8. Pendências conhecidas que a homologação NÃO resolve sozinha
- Retenções (`unproven_refund`, `ambiguous_identity`) e `identity_unproven` não têm fluxo de encerramento na interface: se
  aparecerem, a decisão é humana e precisa ser registrada (R-38, limites).
- #418 (hidratação no atendimento do painel): causa indeterminada; se ocorrer durante a homologação, preservar trace e artefatos
  ANTES de qualquer nova execução (`docs/evidence/r38-review6/README.md`).
- Cartão de crédito: desligado; homologação própria antes de ligar (Bricks/CSP).
