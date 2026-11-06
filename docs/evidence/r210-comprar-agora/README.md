# R-210 / R-211 / R-212 — evidências (Arq 28, 06/11/2026)

Banco `_test` próprio (Postgres 16 em contêiner), `main` 0ae90d44 + este PR. Caminhos locais trocados por marcadores.

- `before.log` — `tests/db/buy-now.test.ts` ANTES do código: 14 de 14 falham (`setItemForBuyNow is not a function`).
- `after.log` — depois: `buy-now.test.ts` (14), `cart.test.ts` (antigo) e o unitário do aviso: 29 de 29.
- `regressao.log` — suítes vizinhas: `checkout`, `r188-kit-encomenda-pecas`, `arq18-reserva-visitante`, `checkout-ux`, `analytics`: 65 de 65.
- `e2e.log` — `tests/e2e/comprar-agora.spec.ts` contra o build de produção local: 7 passam, 1 pulado (página de exemplo, só em dev).
  Também passaram, na mesma rodada local, `fluxos-criticos`, `lgpd-estatistica` e `produto` (os que tocam a caixa de compra).
- Capturas antes/depois (fora do repositório): `coordenacao/portfolio/2026-11-06-comprar-agora/`.
