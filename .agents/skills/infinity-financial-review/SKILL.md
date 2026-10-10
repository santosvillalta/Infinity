---
name: infinity-financial-review
description: Use when reviewing Infinity changes involving payments, refunds, Mercado Pago, orders, cancellations, reservations, inventory settlement, webhooks, idempotency or financial reconciliation. Performs read-only adversarial financial review.
---

# infinity-financial-review

Complemento **read-only** de `infinity-reviewer`: carregue as duas juntas sempre que a mudança tocar dinheiro,
pedido, reserva, estoque, webhook, idempotência ou conciliação. Estrutura do relatório, classificação e decisão
seguem `infinity-reviewer`; esta skill acrescenta o que olhar.

**Nunca** execute pagamento, estorno ou chamada real ao Mercado Pago (nem sandbox com credencial real) para
"confirmar" um achado — ver `AGENTS.md` §2.

Invariantes: [`references/financial-invariants.md`](references/financial-invariants.md).

## 1. Contexto

- `docs/08-historico/HANDOFF_26C.md` (pós-venda, estornos, R-37/R-38), o HANDOFF da etapa revisada e `docs/06-riscos-e-bugs/RISK_REGISTER.md`.
- Services: `src/modules/payments/`, `src/modules/orders/`, `src/modules/returns/`, `src/modules/inventory/`,
  `src/modules/checkout/`; adapters em `src/integrations/payments/`; jobs em `src/jobs/`.
- Migrations recentes que criem/alterem CHECK, índice único parcial ou trigger — várias regras vivem no banco.

## 2. Mapa de estados

Para cada operação financeira tocada, reconstrua a máquina de estados (inclusive `unknown`/`processing`) e responda:

- quem pode escrever cada transição (request, webhook, job, admin, reconciliação)?
- cada transição é monotônica, ou pode regredir (ex.: `approved` → `pending` por evento atrasado)?
- o que acontece se o processo morrer **entre** o efeito externo e a gravação local?
- qual é a identidade da operação (idempotency key, `providerRefundId`, id de pagamento) e ela se preserva em
  retry, refresh, timeout, crash, webhook e reconciliação?

## 3. Lista de verificação

Revise explicitamente:

- duplicated charge;
- duplicated refund;
- wrong Payment (estorno/captura no pagamento errado, inclusive cobrança duplicada do mesmo pedido);
- wrong Refund (vincular retorno do provedor à linha local errada);
- `providerRefundId` (origem, unicidade, divergência entre o que enviamos e o que o provedor devolve);
- external refunds (feitos no painel do provedor, fora do sistema);
- legacy data (linhas antigas sem os campos novos);
- concurrency (dois admins, request + job, webhook + job);
- race (check-then-act sem lock ou constraint);
- webhook (assinatura, replay, duplicado, fora de ordem, para recurso que não existe localmente);
- crash windows;
- aggregate calculation (somas de pago/estornado/reservado, arredondamento, status incluídos/excluídos);
- rollback (código antigo com dados novos);
- migration (CHECK/índice único que dados existentes violam);
- state regression.

## 4. Pagamento × estoque

`Payment`, `Order`, `Reservation`, `InventoryMovement` e `Shipment` são domínios separados. Verifique que a mudança
não acopla um ao outro implicitamente (ex.: estorno que devolve estoque sozinho, pagamento que baixa estoque sem
reserva válida).

## 5. Saída

Além do relatório de `infinity-reviewer`, inclua uma **tabela de cenários financeiros**: cenário → estado final
esperado → estado final no código revisado → teste que cobre (ou "sem teste").

Itens que só o provedor real pode provar vão como **DEPENDÊNCIA DE HOMOLOGAÇÃO** — não os transforme em garantia a
partir de trechos de documentação, busca ou comportamento do SDK.
