# R-90 — evidências

- `before.log`: os 2 testes do R-90 (`tests/db/checkout-pro-charges.test.ts`, seção 6), escritos ANTES, rodando com os rótulos
  antigos → **1 falha** (o rótulo de prazo vencido mandava "combine o pagamento manualmente"). O teste do procedimento já
  passava: ele prova que o caminho que o rótulo novo manda (cancelar e o cliente refazer; pagamento tardio vira exceção)
  existe no sistema.
- `after.log`: depois da mudança do texto → `checkout-pro-charges`, `checkout-pro-sessions` e `checkout-pro-a10`: **84/84**.
- Capturas do painel (computador e celular, os dois estados) foram para o dono pela coordenação; não ficam no repositório.

Ambiente: Windows 11 (Git Bash), Node 22, Postgres 16 em container local (banco `infinity_store_test`). O CI Linux é a
referência. Caminhos locais trocados por `<repo>`.

## Revisão independente do PR #36 (MÉDIA-1, MÉDIA-2 e testes pedidos)
- `review-before.log`: os testes do R-90 reforçados rodando no `2e78435` → **3 falhas**: no teste dos textos, a primeira asserção
  que quebra é a constante `VERIFY_SESSION_BUTTON`, que não existia (as expressões dos textos novos nem chegaram a rodar); nos
  outros dois, `checkoutSessionAction` não existia (a orientação aparecia em pedido pago ou cancelado). O teste "Mercado Pago
  fora ao cancelar" passa nos dois: documenta o comportamento que o texto novo manda evitar (conferência do delta, achado E).
- `review-after.log`: depois da correção → `checkout-pro-charges`, `checkout-pro-sessions` e `checkout-pro-a10`: **86/86**.
- `delta-after.log`: depois dos BAIXA A–E da conferência do delta → suítes do Checkout Pro + teste da ligação do painel:
  **88/88**.
