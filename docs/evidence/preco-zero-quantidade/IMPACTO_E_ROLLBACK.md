# RG-3 (preço R$ 0,00) e RG-5 (quantidade enorme) — impacto e rollback (Arquiteto 15, 31/10/2026)

Origem: Revisor Geral de dinheiro e estoque (`coordenacao/revisao-geral-dinheiro-estoque.md`, R-PROVISÓRIO-4 e -7). Provas do problema no
commit `9648dc76` do Revisor (`tests/db/zz-revisor-geral.test.ts`): preço resolvido `0 promotion`; pedido de 50 un. com subtotal 0; `Value out of range for the type: value "3500000000"`.

## RG-3 — o que muda
- **Piso na regra única de preço** (`pickUnitPrice`, usada por `resolveUnitPrice` = carrinho, checkout, página e orçamento, e por
  `publicOfferPriceMany` = cartões da vitrine): preço final ≤ 0 → `ZeroPriceError` (um `PriceUnavailableError`) → a opção fica **sob consulta**
  — a mesma resposta nos quatro lugares. Não escolhe "outro preço" em silêncio: lado seguro = não vender.
- **O painel não grava mais preço R$ 0,00** (regular, promocional, atacado, faixa): `validatePriceRules` e `tierInputSchema`, com mensagem
  "O preço precisa ser maior que R$ 0,00. Para tirar o item da venda, desative a opção de venda." A planilha já recusava; agora o painel também.
- **Aviso ao salvar preço** (`zeroPriceWarning`): se a promoção vigente zera o preço salvo, as telas Preços (simples e "mais opções") e Produto →
  Venda mostram um aviso ("Atenção: com a promoção "X" vigente este preço fica R$ 0,00 e a opção sai da venda (sob consulta)…"). Não bloqueia
  (o piso já protege a venda); evita a opção sumir "em silêncio". A publicação de **promoção** já bloqueava preço zero na prévia (`price_zero`).
- O desconto percentual não zera (o banco só aceita 1–90%); só o desconto **fixo** ("R$ X off") zerava.

## RG-5 — o que muda
- `config/quantity-limits.ts`: por linha, até 100.000 unidades/pacotes e **R$ 400.000,00** (`maxLineTotalCents`); pacote da oferta até 1.000.000 un.;
  mínimo e passo até 100.000. 50 linhas cheias (= `maxItemsPerCart`) somam R$ 20 milhões, abaixo do inteiro do banco (R$ 21,4 mi).
- **Carrinho** (`addItem`/`setQuantity`): recusa linha acima do teto de valor com a mensagem "Esta compra passa do valor máximo para uma linha do
  pedido online (R$ 400.000,00). Para quantidades assim, peça um orçamento." Item que passa do teto depois (preço subiu): problema `over_limit` na
  linha, fora do total e `checkoutReady = false` (em vez de erro cru de banco no pedido).
- **Painel e planilha**: pacote/mínimo/passo da oferta com teto (`offerInputSchema`); `qtd_por_pacote` da planilha idem.
- **Fora do alcance (pedido da coordenação: não mexer em checkout/estoque/reservas):** `checkout.service` não recebeu a trava; ela depende da
  linha ter sido barrada no carrinho (e `getCart` marca `over_limit`). Quantidade em movimentos de estoque (inventário) continua sem teto próprio —
  fica para o Arquiteto 13. Hoje, se algo furar o carrinho, o resultado é o mesmo de antes (erro genérico; nenhum dinheiro move).

## Impacto e lado seguro
- Cliente: itens cujo preço final seria R$ 0,00 passam a aparecer "sob consulta" (antes: vendidos de graça). Compras acima de R$ 400 mil por linha
  pedem orçamento.
- Dono: a promoção "R$ X off" ampla que zera um preço barato agora tira só essa opção da venda e avisa no painel. Nenhum dado é alterado; sem migration.
- Nenhuma escrita nova no banco; nenhum pedido/pagamento existente muda. Pedidos antigos a R$ 0 já criados não são tocados.

## Cenários de falha cobertos (`tests/db/arq15-preco-piso-quantidade.test.ts`)
promoção fixa + preço novo menor (resolvedor, página, vitrine em lote e carrinho dizem a mesma coisa); desconto legítimo continua valendo;
preço 0 recusado em quatro campos sem gravar nada; aviso ao salvar; teto de linha entra / um passo acima recusado (adicionar e alterar) / caso
R$ 350 × 100.000; preço sobe com item no carrinho; tetos da oferta.

## Revisão do #184 (aprovado com ressalvas) — o que foi acrescentado
- **A-1 (orçamento):** a MESMA conta (`src/modules/pricing/line-limits.ts`: preço > 0, teto de valor, teto de unidades) vale na criação e na edição do item
  do orçamento (`quotes.service`) e na conversão em pedido (`placeOrderFromQuote`, **uma chamada** no laço dos itens, antes da conferência de estoque —
  `checkout.service.ts`, área do Arq 13/R-175). Item **vazio** continua "a precificar" (não é R$ 0,00); brinde = desconto no total.
- **M-2 (unidades):** `maxBaseUnitsPerLine = 10.000.000` (quantidade × pacote) no carrinho, no orçamento e na conversão: `order_items.base_units`, reservas e
  movimentos são `int4`. Teto de quantidade em MOVIMENTO de estoque (inventário) segue com o Arq 13.
- **M-1:** a página do produto mostra "Este item está sob consulta. Fale conosco para um orçamento." (nunca o nome da promoção).
- **M-3 (inventário do que sai do ar no deploy):** `listZeroedOffers()` (mesma regra de preço, em lote) alimenta (a) a prontidão (`CATALOG_ZERO_PRICES`, WARNING,
  lista os SKUs) e (b) as telas de Preços ("zerado pela promoção X" / "preço em R$ 0,00", em vez de "sem preço" com R$ 9,90 gravado). **Antes do deploy**, para o dono
  saber o que sai da venda, rode no banco de produção (só leitura):
  `SELECT p.sku, o.label, c.regular_price_cents, c.promo_price_cents, c.wholesale_price_cents FROM channel_prices c JOIN product_offers o ON o.id=c.offer_id JOIN products p ON p.id=o.product_id WHERE c.is_active AND (c.regular_price_cents<=0 OR c.promo_price_cents<=0 OR c.wholesale_price_cents<=0);` e
  `SELECT t.* FROM price_tiers t WHERE t.unit_price_cents<=0;` — os zerados por promoção aparecem em Prontidão depois do deploy.
- **B-1:** o aviso ao salvar preço também pega promoção **agendada** que zera ("a partir de DD/MM"). **B-2:** Produto → Venda mantém "Preço salvo, mas atenção: …".
  **B-3:** faixa a R$ 0,00 com mensagem limpa. **B-4:** o aviso nunca derruba a tela (falha de leitura vira "sem aviso"). **B-7:** preço unitário acima de R$ 1.000.000,00
  recusado com mensagem. **B-6** (trava própria no checkout do site) segue com o Arq 13: `placeOrder` já recusa pelo `getCart` (problema `over_limit`).

## Rollback
Reverter o commit: o piso, os tetos e os avisos somem; nenhum dado persistido foi criado nem alterado. Preços/ofertas gravados dentro dos novos
limites continuam válidos.
