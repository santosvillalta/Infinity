# Arquiteto 15 — ajustes pequenos pós-lançamento (impacto e rollback)

Itens: (1) Políticas: rascunho não vaza entre políticas (cherry-pick do e302e34); (2) texto da caixa "Pagar com Mercado Pago"
inclui débito e saldo MP; (3) pedido com cobrança RETIDA (`held_*`, CP-07) mostra "Ver detalhes" e "Confirmando pagamento" na
conta do cliente; (4) Estoque: item sem movimento sem caminho interno.

## Item 3 (o único que toca pedido/pagamento — só LEITURA e texto)
- **O que muda:** `orderIdsWithHeldCharge` (checkout-sessions.service) usa a MESMA regra do `chargeInProgress === "held"`, em uma consulta
  para os pedidos que aguardam pagamento; `ViewInput.chargeHeld` faz o pedido contar como "confirmando" (headline, nextInfo,
  pendingAction nulo). Nenhuma escrita, nenhum estado de pedido/pagamento/estoque muda.
- **Lado seguro:** cobrança retida nunca convida a pagar de novo (já valia na página do pedido; agora vale também na lista/detalhe da conta).
- **Cenários:** sem cobrança retida → comportamento antigo (teste); retida com situação recusada/cancelada → não conta (mesma regra);
  pedido já pago → não muda (teste); acesso de outra pessoa → a consulta só recebe ids de pedidos já filtrados por `customerId`.
- **Testes:** `order-view.test.ts` (falhava antes), `tests/db/r89-no-second-charge.test.ts` (lista e detalhe, com pedido livre ao lado).
- **Rollback:** reverter o commit; sem migration, sem dado.
