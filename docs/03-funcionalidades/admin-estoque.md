# Guia — Estoque (Etapa 8, área crítica)

> [Índice da documentação](../README.md) › **Funcionalidades**

## Modelo
- **`inventory_movements` é a fonte da verdade e é imutável** (triggers bloqueiam UPDATE/DELETE). Correção = movimento de estorno (`reverseMovement`), idempotente por referência.
- `on_hand = Σ movimentos`; `reserved = Σ reservas ativas`; **`available = on_hand − reserved`**. Caches em `products` são derivados por trigger e nunca decidem nada.
- Estoque físico **nunca fica negativo** (trigger `inventory_movements_no_negative`). Backorder é promessa comercial (pedidos), não estoque negativo.
- `marketplace_listings.external_stock` é dado externo e **não entra** no estoque físico (tela avisa; testes garantem).

## Ciclo da reserva (`src/modules/inventory/inventory.service.ts`)
| Operação | Garantia |
|---|---|
| `reserve({productId, quantity, orderId?})` | transação + `SELECT … FOR UPDATE` dos produtos (ordem por id) + recálculo do disponível dentro da transação; índice único parcial `(order_id, product_id) WHERE active` + trigger `stock_reservations_within_available` como 2ª barreira. **Idempotente** por (pedido, produto). Bundle `from_components` reserva os componentes; sem BOM → recusa (composição pendente, docs/01-negocio-e-dados/05-DADOS-PENDENTES.md B5–B7) |
| `consume(reservationId)` | `FOR UPDATE` na reserva → 1 movimento `sale` (−qtd) referenciando a reserva; índice único impede 2º `sale`; repetir devolve o mesmo movimento |
| `release(reservationId, reason)` | ativa → liberada (+audit); repetir = no-op; consumida → erro |
| `consumeOrder` / `releaseOrder` | por pedido |
| `cancelOrderStock(orderId)` | ativas liberadas; consumidas devolvidas com movimento `cancellation` (1 por reserva, idempotente) |
| `expireReservations(now)` | job `src/jobs/expire-reservations.ts` (rodar a cada minuto) |

## Mutações administrativas (todas `requirePermission("inventory.write")` + `audit` na transação)
`recordMovement` (entrada/saída/ajuste/perda/devolução; kit derivado não aceita), `recordInventoryCount` (contagem → **um** movimento com a diferença; não pode ficar abaixo do reservado), `reverseMovement` (estorno; `sale`/`cancellation` não estornáveis manualmente — são do domínio de pedidos).

## Bundles
`from_components`: disponível = min(⌊disponível_componente / qtd_por_kit⌋); reservar/consumir age nos componentes. `own`: kit montado, estoque próprio como uma peça. Nenhuma BOM real foi cadastrada — os testes usam uma BOM de teste e a desfazem.

## Painel
`/admin/estoque` (posição de todos os produtos, alerta abaixo do mínimo) e `/admin/estoque/<id>` (posição, componentes do kit, registrar movimento, contagem, histórico imutável com estorno).

## Verificado (17/09/2026) — `tests/db/inventory.test.ts`, 14 cenários
Permissão + auditoria; kit derivado sem movimento direto; saída > disponível rejeitada (negativo); UPDATE/DELETE bloqueados e estorno idempotente; reserva com estoque do ML ignorado; excedente rejeitado; **reserva duplicada idempotente** e índice único; **2 reservas concorrentes (3+3 contra 4) → 1 passa**; **20 concorrentes de 1 contra 1 → 1 passa**; **consumo duplicado** devolve o mesmo movimento e 2º `sale` bloqueado; **release duplicado** no-op e consumida não libera; **expiração** só das vencidas e idempotente; **cancelamento** libera ativas e devolve consumidas (1 `cancellation`, idempotente); contagem física; **bundle from_components** (sem BOM não reserva; com BOM min dos componentes, reserva/consumo nos componentes); **bundle own**; caches = fonte da verdade.
