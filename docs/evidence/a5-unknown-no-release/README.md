# A-5 — estorno `unknown` não é liberado por ausência/tempo (revisão do PR #9)

Mercado Pago SIMULADO (`tests/db/helpers/fake-mp-refunds.ts`, `RefundMP` com o recurso `hidden`), banco `_test` isolado.
Nenhuma credencial ou operação real.

| Arquivo | O que é |
|---|---|
| `before-b9a8cf9.vitest.log` | `tests/db/a5-unknown-refund-no-release.test.ts` no SHA `b9a8cf9` + `shim.diff` (1 linha: `recordUnknownRefundReview = closeUnknownRefund`) → **4/4 falham**: a linha vira `failed` (e a consulta indisponível bloqueava o registro) |
| `after.vitest.log` | o mesmo arquivo e o bloco A-5 de `checkout-pro-homolog-fixes.test.ts` com a correção (`32b77fe`) → **23/23 passam** |
| `probe.test.ts.txt` / `probe-before-b9a8cf9.log` | sonda (não versionada como teste) no SHA `b9a8cf9`, cobrança DIRETA com Checkout Pro desligado: POST executado (R$ 40) com resposta perdida e oculto na listagem → `closeUnknownRefund` após 61 min libera R$ 40 → estorno MANUAL de R$ 100 aceito (R$ 140 devolvíveis para R$ 100 pagos) |
| `probe-after.test.ts.txt` / `probe-after.log` | a mesma sonda com `recordUnknownRefundReview`: a linha continua `unknown`, exposição R$ 40, estorno manual de R$ 100 RECUSADO ("máximo permitido (60,00)") |
