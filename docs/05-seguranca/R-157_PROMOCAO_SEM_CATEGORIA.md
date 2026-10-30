# R-157 — produto sem categoria recebia todas as promoções de categoria

Escrito **antes** da correção (regra "Segurança e dinheiro vêm antes de prazo" do `CLAUDE.md`). Achado pelo Arquiteto 13 ao fazer o
preço em lote da vitrine (PR #169, `docs/03-funcionalidades/ARQ13C_VITRINE_RAPIDA_PRECO_EM_LOTE.md`). Número reservado pela
Coordenação 6 em 30/10/2026; decisão da coordenação: corrigir num PR separado, em cima do #169.

## Para o dono, em uma linha

Produto **sem categoria** deixa de ganhar o desconto das promoções feitas para uma **categoria** (ex.: "Receptoras −R$ 10"); ele
continua ganhando as promoções "para todos" e as que citam o próprio produto. O preço dele pode **subir** de volta ao normal na
vitrine e no carrinho — é o preço que a prévia da promoção já mostrava.

## Problema

`resolveUnitPrice` (`src/modules/pricing/pricing.service.ts`) — a função que decide o preço do carrinho, do checkout, do orçamento e
da vitrine — buscava as promoções com `{ scope: "category", categoryId: offer.product.categoryId ?? undefined }`. Para produto sem
categoria, o Prisma ignora o `undefined` e a condição vira "**qualquer** promoção de categoria". Resultado:

- o cliente pagava o preço com o desconto de uma categoria que não é a do produto (a loja perde margem sem querer);
- a prévia de impacto da tela de promoções (`promotions.service.ts`, contagem de produtos e sobreposição) já contava só os produtos DA
  categoria: o preço cobrado não batia com o que o dono aprovou;
- categoria não é obrigatória para publicar (`publicationChecklist`: `required: false`), então pode acontecer na loja no ar.

Pedidos já feitos não mudam: o preço de cada item é guardado no pedido.

## Correção

Uma regra só, `promotionApplies(promoção, produto)` em `pricing.service.ts`: "para todos" vale para todos; "de categoria" vale só se o
produto TEM categoria e é a mesma; "por produto" vale se o produto está na lista. `resolveUnitPrice` (carrinho, checkout, orçamento,
página) e `publicOfferPriceMany` (vitrine em lote) buscam as promoções vigentes do mesmo jeito e aplicam essa regra.

## Cenários de falha

| Cenário | Antes | Depois |
|---|---|---|
| Produto sem categoria + promoção de categoria | desconto aplicado | preço normal |
| Produto sem categoria + promoção para todos | desconto | desconto (igual) |
| Produto sem categoria + promoção por produto | desconto | desconto (igual) |
| Produto com categoria + promoção da categoria dele | desconto | desconto (igual) |
| Produto com categoria + promoção de outra categoria | sem desconto | sem desconto (igual) |
| Cliente com o produto no carrinho quando a correção entra | o carrinho recalcula o preço a cada visita (como em qualquer mudança de preço); o pedido grava o preço da hora da compra |
| Pedido já pago | não muda (preço guardado no item) |
| Promoção com sobreposição / clique duplo / concorrência | sem mudança: a correção é só na leitura do preço |

## Impacto

Só produtos publicados **sem categoria** com alguma promoção de categoria ativa. Para eles, o preço mostrado e cobrado volta ao que
seria sem aquela promoção (pode subir). Nenhuma migration, nenhum dado alterado. Antes de publicar, a coordenação pode conferir quantos
produtos estão nesse caso: `SELECT count(*) FROM products WHERE status='active' AND deleted_at IS NULL AND category_id IS NULL;`.

## Rollback

Reverter o commit (volta o comportamento antigo). Sem migration nem dado novo.

## Testes

`tests/db/r157-promo-sem-categoria.test.ts`: escrito antes (falhava: `25370` em vez de `26370`); o mesmo preço pelos três caminhos
(carrinho/checkout, página e vitrine em lote) nos casos sem categoria × com categoria, com e sem promoção geral e por produto.
Evidência: `docs/evidence/r157-promo-sem-categoria/`.
