# Arquiteto 13-c — vitrine mais rápida: preço dos cartões em lote

Pedido do dono (30/10/2026): "vitrine mais rápida". Fecha também as BAIXAs da revisão do #166 (`coordenacao/r13b-revisao.md`, B-1 a B-6).
Toca PREÇO (só o que a loja MOSTRA), por isso segue o rito de dinheiro do `CLAUDE.md`.

## O que muda

- **Preço em lote (B-1).** Cada cartão de início, catálogo, categoria, busca e relacionados pedia o preço oferta por oferta
  (`publicOfferPrice` → `resolveUnitPrice`: oferta, canal, preço do canal, promoções ≈ 5 consultas por oferta). Na ordenação por preço,
  nos filtros de faixa de preço e em "só disponíveis" isso valia para TODOS os produtos ativos, a cada visita. Agora a lista pede todos
  os preços de uma vez: `publicOfferPriceMany` (`src/modules/pricing/pricing.service.ts`), um número fixo de consultas por lista (~7: o Prisma busca cada
  relação — produto, faixas, itens da promoção — numa consulta à parte; B-1 da revisão do #169). Junto com o estoque
  em lote do 13-b, uma lista custa ~14 consultas (~7 de preço + ~7 de estoque), um número FIXO, que não cresce com o número de
  cartões (B-1 da revisão do #170).
- **Uma regra só.** A escolha do preço (precedência de `config/pricing.ts`: promoção > faixa > atacado > preço promocional > regular)
  saiu de dentro de `resolveUnitPrice` para a função pura `pickUnitPrice`, com o mesmo texto. `resolveUnitPrice` (carrinho, checkout,
  orçamento) continua lendo do banco do mesmo jeito e chama a mesma função. Nada do que o cliente PAGA passou a usar o lote.
- **B-2:** as 4 páginas da loja trocam o `revalidate = 60` (que não guardava nada: o layout lê cookies) por `dynamic = "force-dynamic"`.
- **B-3:** Preços, Promoções (publicar, pausar, encerrar, desagendar, reativar), Categorias e Marcas chamam `revalidateStore()` quando
  salvam com sucesso. Empresa continua renovando o layout raiz (nome, contato e WhatsApp aparecem no site inteiro), agora só no sucesso.
- **B-4:** o teste `arq13b-stock-many` tem valores esperados escritos à mão.
- **B-5:** a ação rápida da lista com `op` desconhecido volta com "Ação desconhecida." (antes: nada acontecia e o painel dizia
  "Destaque atualizado").
- **B-6:** este documento e o do #159 dizem que o lote do 13-b era só de estoque; o de preço é este.

## Cenários de falha

| Cenário | Comportamento |
|---|---|
| Promoção por produto, por categoria, para todos; percentual ou valor fixo | igual a antes (teste: valor à mão = lote = individual) |
| Promoção rascunho, futura ou vencida | não vale (igual) |
| Faixa (tier) alcançada na menor compra; faixa não alcançada | igual; promoção vence faixa (precedência) |
| Atacado com mínimo acima da menor compra | não vale na vitrine (igual) |
| Preço promocional manual vigente / vencido | igual |
| Kit | igual (mesma regra; kit é oferta comum para preço) |
| Oferta inativa, produto excluído, sem preço no site, preço desativado, oferta inexistente | sem preço no cartão (null), igual |
| Preço por cliente | não existe no sistema hoje |
| Banco lento | número fixo de consultas por lista (~7) em vez de ~5 por oferta |
| Promoção muda entre a vitrine e o carrinho | o carrinho recalcula por `resolveUnitPrice` (como antes); o lote só mostra |

## Achado (pré-existente) — virou o R-157, corrigido no PR seguinte

Correção e decisão: `docs/05-seguranca/R-157_PROMOCAO_SEM_CATEGORIA.md`. O texto abaixo descreve o estado do #169, que preservou o
comportamento de propósito.

**Produto sem categoria recebe TODAS as promoções de categoria.** Em `resolveUnitPrice`, o filtro é
`{ scope: "category", categoryId: offer.product.categoryId ?? undefined }`; com a categoria vazia, o Prisma ignora o `undefined` e a
condição vira "qualquer promoção de categoria". Vale para a vitrine E para o carrinho/checkout: o cliente paga o preço com o desconto de
uma categoria que não é a do produto. Categoria não é obrigatória para publicar (`publicationChecklist`: `required: false`). O lote
preserva o comportamento de hoje de propósito (o pedido era preço idêntico), e o teste `arq13c-price-many` trava o valor atual. A
correção muda preço cobrado: virou o **R-157** (decisão da coordenação: corrigir num PR separado).

## Arq. 13-d (acompanhamento das revisões do #169 e do #170)

- **M-1 do #170:** a prévia de impacto da tela de promoções usa `promotionApplies` (a regra do preço cobrado), não uma cópia.
- **B-4 do #169:** o painel de Preços e a lista de produtos do painel pedem preço (e a lista, também estoque) em lote; teste de
  equivalência com a conta antiga em `tests/db/arq13d-painel-lote.test.ts`.
- **B-3 do #170:** promoções vigentes vêm em ordem estável (início mais recente, depois menor id). O VALOR cobrado nunca dependeu disso
  (vence o menor preço); com duas promoções de mesmo início e mesmo preço final, agora fica definido qual vai para o item do pedido.

## Rollback

Reverter o commit. Sem migration nem dado novo. `resolveUnitPrice` volta a ter a regra dentro dele (o texto é o mesmo).

## Testes

- `tests/db/arq13c-price-many.test.ts`: escrito antes (falhava: `publicOfferPriceMany is not a function`); cada caso tem o valor
  escrito à mão e a igualdade com `publicOfferPrice`. Evidência: `docs/evidence/arq13c-preco-lote/`.
- `tests/regression/arq13c-store-revalidate.test.ts` (B-3, B-5): escrito junto com a mudança, não antes.
- Suítes que protegem o refatoramento de `resolveUnitPrice`: `pricing`, `stage26a-promotions`, `cart`, `checkout`, `catalog*`,
  `product-page`, `arq13*`.
