# Guia — Carrinho (Etapa 11)

> [Índice da documentação](../README.md) › **Funcionalidades**

## O que o carrinho é
Guarda **intenção de compra**: `(carrinho, oferta) → quantidade`. Não guarda preço, desconto nem subtotal, e **não reserva estoque** — a reserva transacional é do checkout (Etapa 12; `inventory.reserve`).

## O que o servidor recalcula a cada leitura (`cart.service.getCart`)
Preço unitário (via `pricing.resolveUnitPrice`, canal `site`, quantidade e data atuais), total da linha, subtotal, cupom e desconto, disponibilidade e regras de quantidade. O navegador envia **apenas** oferta e quantidade (o token do carrinho vai em cookie `httpOnly`); qualquer preço, subtotal, desconto ou custo enviado é ignorado — a tabela `cart_items` sequer tem coluna de valor.

## Item que deixa de ser comprável
Nunca é removido em silêncio. Ganha `problems[]` com código, mensagem em português e, quando faz sentido, `suggestedQuantity` com botão "ajustar para N":

| Código | Situação |
|---|---|
| `product_inactive` / `offer_inactive` | produto ou embalagem saiu da loja |
| `no_price` | ficou sob consulta (sem preço ativo no site) |
| `out_of_stock` / `insufficient_stock` | sem estoque ou estoque menor que o pedido |
| `below_min` / `step_mismatch` | regra de quantidade da oferta mudou |

Linha com problema não entra no subtotal e bloqueia `checkoutReady`.

## Regras de entrada (`assertAddable`)
Oferta existe · oferta ativa · produto ativo · quantidade inteira positiva · `minQty` · `qtyStep` · preço resolvível · estoque suficiente (`packQty × quantidade`, salvo `allowBackorder`). Mesma oferta é **consolidada** em uma linha (soma validada); ofertas diferentes do mesmo produto são linhas separadas.

## Sessão e mesclagem
Visitante compra sem cadastro (cookie `infinity_cart`). `mergeGuestCart(guestToken, customerId)` é determinística: item repetido fica com a **maior quantidade**, item exclusivo do visitante é preservado, cupom do visitante só entra se o carrinho do cliente não tiver um, e o carrinho do visitante é removido. Sessão inexistente ou expirada devolve carrinho vazio, sem erro.

## Concorrência
`addItem` roda em transação com `upsert` do carrinho pela chave única e `SELECT … FOR UPDATE` na linha do carrinho: duas adições simultâneas somam corretamente e não duplicam linha.

## "Comprar agora" (R-210/R-211, 06/11/2026)
`setItemForBuyNow` (botão "Comprar agora" da página do produto) usa o **mesmo** caminho interno de `addItem` (`writeLine`: trava, limite
de linhas, `assertAddable` sobre a quantidade final), mas **define** a quantidade da linha como a escolhida em vez de somar —
idempotente contra clique duplo e reenvio — e não mexe nas outras linhas. A ação leva ao checkout de sempre (`/checkout?via=comprar-agora`,
que avisa quando o pedido inclui outros itens do carrinho). Detalhes, cenários de falha e rollback:
[R-210_COMPRAR_AGORA.md](R-210_COMPRAR_AGORA.md); testes em `tests/db/buy-now.test.ts` e `tests/e2e/comprar-agora.spec.ts`.

## Cupom
Só o código vem do cliente; `validateCoupon` roda no servidor a cada leitura (janela, mínimo, limite de uso). É desconto de **pedido** (R11), aplicado sobre o subtotal já resolvido. Cupom que deixa de valer vira aviso (`couponProblem`), sem desconto fantasma. Com o link de parceiro (Arq 51, [`LINK_PARCEIRO.md`](LINK_PARCEIRO.md)), a MESMA função `resolveOrderDiscount` escolhe o desconto: o maior entre o cupom digitado e o do parceiro do cookie (um desconto por pedido; empate = parceiro). O pedido mínimo do carrinho usa a mesma conta do pedido (o cupom digitado conta, o desconto do parceiro não). Com o desconto do parceiro valendo, cada linha mostra o preço cortado e o valor da parceria: o desconto já calculado, repartido entre as linhas (`LINK_PARCEIRO.md` §17).
A caixa do cupom (`src/components/store/coupon-box.tsx`) é a MESMA no carrinho e no checkout (resumo do pedido e, no celular, quadro
Valores da revisão), com as mesmas actions e frases; no checkout, aplicar ou remover refaz a revisão no servidor
([`CUPOM_NO_CHECKOUT.md`](CUPOM_NO_CHECKOUT.md)).

## Telas
`/carrinho`: item (foto, nome, embalagem, disponibilidade), quantidade, preço unitário e total, avisos com correção em um clique; resumo com subtotal, cupom, total e aviso de que o frete vem depois. Cabeçalho mostra "Carrinho (n)". Nenhum id interno aparece; "Finalizar compra" fica desabilitado até a Etapa 12.

## Verificado (17/09/2026) — `tests/db/cart.test.ts`, 13 cenários
Vazio/sessão expirada; adicionar/aumentar/diminuir/remover com subtotal recalculado; consolidação e linhas distintas; manipulação de preço/subtotal/desconto ignorada; validações (oferta inexistente, uuid inválido, quantidade 0/fracionária, `minQty`, `qtyStep`); estoque insuficiente com sugestão e **sem reserva** (dois carrinhos podem conter as mesmas 5 unidades); item que piora depois (estoque, produto inativo, oferta inativa, preço removido, regra de quantidade) com aviso e correção; preço alterado depois vale o atual, inclusive promoção; faixa por quantidade; cupom aplicado, recalculado, removido e invalidado; visitante → logado nos dois sentidos; concorrência; ausência de conceitos internos no retorno.
