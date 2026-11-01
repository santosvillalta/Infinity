# Seletor de quantidade limitado ao estoque (Arquiteto 15, 30/10/2026)

**Pedido do dono:** "se eu só coloco 3 unidades de um material e o cliente tenta colocar 7, só depois fala que não pode… ele nem deveria
conseguir escolher a quantidade que não há em estoque, pois como vai saber até quantos itens pode colocar?"

## O que muda
- `maxOrderableQuantity` (`offer-availability.ts`): o teto do seletor = `floor(disponível ÷ pacote)`, arredondado para baixo ao último valor
  válido no mínimo/passo da oferta. É a MESMA conta do servidor (`assertAddable`), com a MESMA fonte (`getStock`: reservas descontadas, kit
  pelas peças). Encomenda permitida = sem teto (`null`).
- Página do produto: cada oferta traz `maxQuantity`; o seletor não passa dele (o "+" para; digitar mais volta ao máximo com aviso) e mostra
  "N unidades/pacotes disponíveis".
- Carrinho: cada linha traz `maxQuantity`; mesmo limite e mesmo texto. Se o estoque cair com o item já no carrinho, a linha se ajusta ao
  máximo (pela mesma ação que o "+/−" usa, revalidada pelo servidor) e avisa — o aviso fica no `sessionStorage` por até 10 min porque a
  linha é remontada quando a quantidade muda.
- **O servidor não mudou:** `addItem`/`setQuantity`/checkout continuam recusando acima do estoque (defesa final).

## Decisão que muda uma regra anterior (precisa do "sim" do dono)
O teste da 24A.3B garantia "nenhuma quantidade exata de estoque sai no DTO público". Para limitar o seletor, o DTO passa a trazer UM número
por oferta (`maxQuantity`, em ofertas — nunca o estoque bruto em unidade base nem custo/reserva). Consequência: qualquer visitante pode
descobrir quantas unidades a loja pode vender de cada item (também de itens com muito estoque). O pedido do dono é exatamente mostrar isso;
se ele preferir esconder números grandes, dá para mostrar só "Em estoque" acima de um limite sem mudar o teto do seletor.

## Impacto e lado seguro
- Só leitura e apresentação: nenhuma escrita nova, nenhum estado de pedido/pagamento/estoque muda, sem migration.
- Lado seguro: se a tela e o servidor divergirem (estoque mudou entre a leitura e o clique), vale o servidor (recusa com a mensagem de hoje).
- Item já no carrinho + mais unidades na página do produto: o servidor soma e recusa o que passa do estoque (a página não sabe o que há no
  carrinho; limitação aceita, mensagem clara do servidor).
- Concorrência/clique duplo: o ajuste automático usa a mesma ação do "+/−" (idempotente: define a quantidade exata).

## Limites conhecidos (revisão do #173)
- **Defasagem de até 60 s na página do produto:** a página é regenerada a cada 60 s (`revalidate`) e movimentos de estoque/reserva não a
  invalidam. O "N disponíveis" e o teto do "+" podem mostrar um número já vendido por até 1 min; o servidor recusa o excesso com a mensagem
  de hoje (lado seguro). O carrinho não tem esse atraso (lido na hora).
- **Ajuste automático é permanente:** uma reserva transitória de outro checkout (expira em minutos) pode baixar o disponível e o carrinho grava a
  quantidade menor sem clique. É o comportamento pedido; a alternativa sem gravação automática seria só o botão "Ajustar para N" que já existia.
- O aviso "ajustamos…" só é gravado depois que o servidor confirma o ajuste; se recusar, fica só a mensagem de erro.
- O número só sai onde há compra: oferta sob consulta, sem preço ou inativa não expõe `maxQuantity` (página) nem "N disponíveis" (carrinho).

## Rollback
Reverter o commit (nenhum dado persistido). O campo extra some do DTO; o carrinho volta a avisar só depois, como hoje.

## Testes
`offer-availability.test.ts` (teto = servidor, mínimo/passo, encomenda), `purchase-model.test.ts` (seletor limitado, texto),
`cart-model.test.ts` (ajuste), `tests/db/qtd-limite-estoque.test.ts` (limite entra / limite+1 recusado, reservas, kit, encomenda, estoque que
cai), `tests/db/product-page.test.ts` (único número no DTO).

## Atualização (01/11/2026) — número só quando é pouco
O `maxQuantity` do DTO público/carrinho agora só traz o número quando o estoque é pequeno (≤ `store.stock_display_threshold`, padrão 20); acima, `plentyInStock` e "Em estoque".
Ver [`../estoque-teto/IMPACTO_E_ROLLBACK.md`](../estoque-teto/IMPACTO_E_ROLLBACK.md). O parágrafo "Decisão que muda uma regra anterior" acima fica valendo só para estoque pequeno.
