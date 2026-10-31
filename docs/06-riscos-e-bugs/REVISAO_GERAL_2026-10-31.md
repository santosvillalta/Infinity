# Revisão geral — dinheiro, estoque e site inteiro (Revisor Geral, 31/10/2026)

- **Código revisado:** `main` = `59a31be4` (a que rodava no servidor em 31/10/2026). Este documento só registra; as correções são distribuídas pela coordenação.
- **Provas:** `tests/db/zz-revisor-geral.test.ts` (10 testes; todos PASSAM = o defeito existe), na branch local `claude/revisor-geral-dinheiro-estoque-2c69c2` (fora da `main` de propósito: falhariam no CI depois das correções — os autores reaproveitam como teste "antes"). Rodados num banco de teste próprio (`*_test`). Trechos da saída no **Anexo A**.
- **Não refeito:** R-175 (Arq 13 corrigindo), R-37/R-38, webhook, estorno com ledger, cupom R-146..R-149, kit R-135, LGPD — já provados nas
  revisões `r1*-revisao.md`. Onde um achado novo encosta no R-175, isso está dito.
- **Números de risco:** Parte 1 = R-176 a R-182 (reservados pela coordenação em 31/10, na ordem RG-2, RG-1, RG-7, RG-3, RG-6, RG-4, RG-5). Parte 2 = R-183 a R-187 (RG-8, RG-9, RG-10, RG-11, RG-12; reservados em 31/10). Próximo livre: R-188.

---

## Resumo para o dono (10 linhas)

1. Não achei nenhum caminho em que a loja **perca dinheiro já pago** ou cobre duas vezes: as travas do pagamento estão firmes.
2. **Problema sério 1 (venda perdida):** quem coloca no carrinho **um item da prateleira + um item sob encomenda** não consegue fechar o pedido. O carrinho diz "pronto", e o site responde "quantidade não disponível" sem saída.
3. **Problema sério 2:** se você dá **saída manual no estoque** (venda no balcão, quebra) de uma peça que já está **reservada** para um cliente que está pagando, o pagamento dele "trava": ele paga, e a loja continua mostrando "aguardando pagamento" por até 30 minutos. Depois disso, o pedido aparece como "pago sem estoque". É o mesmo sintoma do defeito de hoje (R-175), só que em produto de prateleira.
4. **Pix de produto sob encomenda pago depois de 30 minutos** aparece para você como "pago **sem estoque**, não envie", mesmo sendo encomenda. Isso confunde a operação, já que quase tudo o que você vende é sob encomenda.
5. **Produto pode sair de graça:** uma promoção "R$ 10 de desconto em tudo" aprovada hoje zera o preço de um produto mais barato cadastrado amanhã, e ninguém é avisado. Preço R$ 0,00 também é aceito no cadastro. O cliente paga só o frete, em qualquer quantidade se for encomenda.
6. Qualquer pessoa, sem conta, consegue **segurar todo o estoque de prateleira** de um produto por 30 minutos sem pagar, e repetir isso.
7. Pedido de R$ 0,00 (retirada na loja + desconto total) fica preso, porque o Mercado Pago não cobra valor zero. Hoje só acontece se alguém criar um cupom direto no banco.
8. Quantidade absurda de um item sob encomenda (ex.: 100 mil peças de R$ 350) dá um erro técnico em vez de uma mensagem clara.
9. Recomendo corrigir primeiro os itens 2 e 3 e conferir o item 4 junto com a correção do R-175. Os demais podem vir depois.
10. A lista do que conferi e está certo está no fim, para ninguém refazer.

---

## Achados

### RG-2 — Carrinho MISTO (prateleira + sob encomenda) nunca vira pedido — **ALTA** — R-176

- **Onde:** `src/modules/checkout/checkout.service.ts:328` e `:335` (`allowBackorderAll`): a reserva acima do saldo só é aceita se **todos** os
  itens do carrinho forem "vender sem estoque". Contradiz o carrinho (`cart.service.ts`, `getCart`), que libera cada linha sozinha e marca
  "Sob encomenda" / `checkoutReady = true`. Também contradiz o orçamento (`placeOrderFromQuote`, `:474-484`), que decide peça por peça e aceita misto.
- **Cenário:** (1) o cliente põe 1 pacote de um produto com estoque; (2) põe 2 un. de um produto sob encomenda com estoque 0; (3) o carrinho mostra
  "Sob encomenda" e libera o botão; (4) "Finalizar" → `InsufficientStockError` → a tela diz "Esta quantidade não está mais disponível. Ajuste no
  carrinho." (`checkout/actions.ts`), mas no carrinho não há nada para ajustar. A única saída é tirar um dos itens.
- **Prova:** teste RG-2 — `RG-2 erro: InsufficientStockError Estoque insuficiente: disponível 0, solicitado 2`. O controle (só o item sob encomenda)
  cria o pedido.
- **Impacto:** venda perdida em todo carrinho misto. É o modelo de negócio do dono (quase tudo sob encomenda, algumas peças na prateleira).
  Nenhum dinheiro errado.
- **Correção sugerida:** decidir **por produto físico** (a regra do orçamento e do gatilho): `quantity > available && !partBackorder` → recusa.
  O "todos" só faz sentido para o kit, entre o kit e as peças dele. Teste: carrinho misto cria o pedido, e a reserva do item de prateleira
  continua limitada ao saldo. **Coordenar com o Arq 13:** depois disso, o pedido misto pago passa a depender da correção do R-175 (a baixa do
  item sob encomenda). Os dois precisam entrar juntos ou nessa ordem: R-175 primeiro.

### RG-1 — Saída manual de estoque tira a unidade RESERVADA; o pagamento aprovado volta atrás — **ALTA** — R-177

- **Onde:** `src/modules/inventory/inventory.service.ts:430` (`adjustStock` "saída" compara com o **físico** `onHand`, não com o livre);
  `:337` `recordMovement` (perda, saída, ajuste negativo pelo formulário de movimento: não confere nada); `:379/388` `reverseMovement`
  ("estornar" uma entrada também não confere). O gatilho `trg_movement_no_negative` só impede físico < 0, e o
  `stock_reservations_within_available` só olha a **reserva** nova. Ninguém impede físico < reservado. Contradiz `recordInventoryCountTx`
  (`:371`), que recusa contagem menor que o reservado.
- **Cenário:** (1) o produto tem exatamente 100 un. (1 pacote); (2) o cliente A faz o pedido (reserva 100, livre 0) e vai pagar no Mercado Pago;
  (3) o dono vende a peça no balcão ou no ML e registra "saída 100" no painel: o painel aceita ("só há 100 em estoque"); (4) o Pix de A é
  aprovado → a liquidação tenta baixar 100 → físico −100 → o gatilho recusa → a transação inteira volta: pagamento `pending`, pedido
  `awaiting_payment`, cliente cobrado; (5) o webhook falha e o Mercado Pago reenvia (cada tentativa falha igual); (6) só quando a reserva vence
  (30 min) a próxima consulta converge para `paid` + exceção `paid_without_stock`.
- **Prova:** teste RG-1 — `onHand: 0, reserved: 100, available: -100`. Erro na aprovação: `Estoque físico ficaria negativo … (atual 0, movimento -100)`.
  Pedido `awaiting_payment`, pagamento `pending`. Depois do job de expiração (+31 min): `paid` + `["paid_without_stock"]`. O 2º caso do teste
  repete o defeito com "perda" e com "estornar movimento".
- **Impacto:** nenhum real some (converge para "pago sem estoque" visível), mas por até 30 min o cliente pagou e a loja diz "aguardando".
  Nesse intervalo, a equipe pode cancelar o pedido (o cancelamento não vê pagamento aprovado local; o dinheiro vira `paid_on_cancelled_order`,
  com estorno manual pelo painel do Mercado Pago). Isso gera ruído de erro no worker/webhook e e-mail de aprovação atrasado. Vale para qualquer
  peça de prateleira vendida também fora do site (balcão, ML), que é exatamente quando o dono registra a saída.
- **Correção sugerida:** (a) as saídas manuais (`adjustStock` saída, `recordMovement` com sinal negativo, `reverseMovementTx` de entrada) recusam
  levar o físico abaixo do **reservado** ("há N unidades reservadas para pedidos em pagamento"). É a mesma regra da contagem. Talvez também um
  gatilho `físico ≥ soma das reservas ativas de produto sem encomenda`. (b) Defesa na liquidação, já pedida pelo R-175: `allocateOrderStock(consume)`
  confere o físico antes de inserir o movimento e, se faltar, cai em `shortfall` (pago sem estoque) em vez de deixar o gatilho derrubar a
  aprovação. **Peço ao Arq 13** que a correção do R-175 cubra (b) também para produto de prateleira. Testes: o cenário acima, os dois caminhos
  do painel, e a corrida "saída × aprovação" com o produto travado.

### RG-7 — Item SOB ENCOMENDA pago depois que a reserva venceu vira "pago SEM estoque — não envie" — **MÉDIA** (reavaliação do R-76 + ponto de atenção para o R-175) — R-178

- **Onde:** `src/modules/inventory/inventory.service.ts:305` (`allocateOrderStock`: ao realocar reserva liberada, compara com o saldo **sem olhar
  `allow_backorder`**), chamado por `settleApprovedPayment` (`payments.service.ts:135`) e por `openCheckoutSession` (`checkout-sessions.service.ts`,
  modo `reserve`). O R-76 (LOW) registrou só o lado "abrir o pagamento". O lado da **aprovação** gera uma exceção financeira falsa.
- **Cenário:** (1) pedido de 2 un. sob encomenda (físico 0); (2) o cliente gera o Pix perto do fim do prazo e paga depois de 30 min (o Pix vale até
  30 min além do prazo da sessão — `checkout-sessions.service.ts`, `pixExpiresAt`); (3) o job já liberou a reserva; (4) a aprovação realoca, acha
  "disponível 0" e abre `paid_without_stock`. O texto para o dono é "Não prepare nem envie… estorne o pagamento"
  (`config/payments.ts`, `PAYMENT_EXCEPTION_LABEL`), e o e-mail de aprovação ao cliente fica segurado.
- **Prova:** teste RG-7 — pedido `paid` + `paid_without_stock {sku PIX-P39-IN, quantity 2, available 0}` para um produto `allowBackorder = true`.
- **Impacto:** em encomenda (a maior parte das vendas), todo pagamento tardio vira alarme de "não envie / estorne", e o cliente não recebe a
  confirmação. Risco de o dono estornar uma venda boa. Hoje, com o R-175 aberto, até o pagamento **no prazo** falha. Quando o R-175 for corrigido
  só para reserva ATIVA, este caminho continua.
- **Correção sugerida:** na realocação (`reserve` e `consume`), produto com `allow_backorder` realoca sem conferir saldo, como o `placeOrder`.
  **Para o Arq 13 conferir na correção do R-175:** (i) reserva ativa **e** liberada; (ii) estoque parcial (físico 1, pedido 3); (iii) pedido misto
  (prateleira + encomenda: a baixa da prateleira não pode voltar junto); (iv) decidir pelo `allow_backorder` vigente **na reserva**, não no da
  aprovação. Se o dono desligar "vender sem estoque" depois de vender, as aprovações pendentes não podem voltar a falhar.

### RG-3 — Preço final R$ 0,00 é aceito e vendido — **MÉDIA** — R-179

- **Onde:** `src/modules/pricing/pricing.service.ts:100` (promoção fixa = `Math.max(0, regular − valor)`, zera em silêncio); `:175`
  (`regularPriceCents … min(0)`: preço regular 0 passa); `validatePriceRules` e `writeChannelPriceTx` não olham promoções vigentes. A trava
  `price_zero` existe só na **prévia** da promoção (`promotions.service.ts:185`), que vale para os produtos e preços de **quando** foi aprovada.
- **Cenário:** (1) o dono publica "R$ 10 OFF em tudo" quando o mais barato custa R$ 30 (a prévia passa); (2) semanas depois, baixa um preço para
  R$ 9,90 ou cadastra um acessório barato (a promoção "para todos/categoria" pega na hora); (3) o preço resolvido vira R$ 0,00, na vitrine e no
  checkout; (4) o cliente fecha o pedido pagando só o frete. Se o produto for sob encomenda, em qualquer quantidade. Com retirada na loja, o total
  fica R$ 0 e o pedido fica preso (ver RG-4).
- **Prova:** teste RG-3 — preço R$ 20,00 → depois do novo preço R$ 9,90: `preço resolvido: 0 promotion`. Pedido de 50 un.:
  `{ subtotal: 0, frete: 2500, total: 2500 }`. `setChannelPrice(regularPriceCents: 0)` aceito.
- **Impacto:** mercadoria entregue de graça (preço cheio de cada unidade vendida). Exige a combinação "promoção fixa ampla + preço novo menor".
  O caminho é plausível e sem aviso nenhum.
- **Correção sugerida:** (a) o preço resolvido ≤ 0 é tratado como "sem preço" (`PriceUnavailableError` → "sob consulta"), uma regra só para
  vitrine, carrinho e checkout; (b) recusar preço regular 0 no painel e na planilha, ou exigir confirmação explícita "brinde"; (c) ao salvar
  preço, ou publicar produto, com promoção vigente que o zere ou o deixe abaixo do custo, mostrar o mesmo aviso da prévia. Testes: os três caminhos.

### RG-6 — Qualquer visitante segura TODO o estoque de prateleira por 30 min, sem pagar — **MÉDIA** — R-180

- **Onde:** `checkout.service.ts` (`placeOrder`, sem conta) + `checkoutConfig.reservationTtlMinutes = 30`. O único limite é
  `orderLimiter` (10 pedidos/10 min **por IP confiável**, `checkout/actions.ts:26`), que **não vale sem `CLIENT_IP_SOURCE`** (R-52) e não limita
  por produto/e-mail.
- **Cenário:** um robô (ou concorrente) faz um pedido sem conta com todas as unidades de um produto de prateleira e não paga; repete a cada
  30 min, de vários IPs, com e-mails inventados. Cada pedido também manda "pedido recebido" e o lembrete de pagamento ao e-mail digitado
  (pode ser o de outra pessoa).
- **Prova:** teste RG-6 — depois do pedido sem conta de 3 pacotes, `available = 0`. O cliente real recebe "Esta quantidade não está disponível no
  momento." A repetição é só o mesmo passo em laço (não rodei carga).
- **Impacto:** prateleira "esgotada" sem venda. Não afeta produto sob encomenda (a reserva não bloqueia). Pode espalhar e-mails da loja para
  terceiros (reputação do domínio no Resend).
- **Correção sugerida:** teto de unidades reservadas por pedido sem conta e por e-mail/IP em janela; ou reservar só ao abrir o pagamento.
  Conferir `CLIENT_IP_SOURCE` no servidor (R-52). Registrar como MÉDIA; subir se a prateleira crescer.

### RG-4 — Pedido de R$ 0,00 (retirada + desconto total) nasce e não pode ser pago — **BAIXA (latente)** — R-181

- **Onde:** `coupons.service.ts:67` (cupom fixo limitado ao subtotal) + retirada (`pickup-provider.ts`, frete 0) → `placeOrder` aceita total 0;
  `checkout-sessions.service.ts:271` recusa ("não tem valor a pagar online"). Não existe caminho de "pedido de valor zero = pago".
- **Cenário:** cupom R$ 50 (uso único), item de R$ 30, "Retirar na loja" → total R$ 0 → o pedido fica `awaiting_payment` para sempre (classe do
  R-90), o único uso do cupom é gasto e a reserva segura o estoque por 30 min. O mesmo acontece com RG-3 + retirada.
- **Prova:** teste RG-4 — `{ subtotal: 3000, desconto: 3000, frete: 0, total: 0, status: 'awaiting_payment' }`, `couponRedemption = 1`.
- **Impacto hoje:** **não há tela de cupom no painel** (só `upsertCoupon` sem chamador). O cupom só existe se alguém o gravar no banco. Vira real no
  dia em que a tela de cupons existir.
- **Correção sugerida:** recusar no checkout total ≤ 0 (ou um valor mínimo de cobrança), com mensagem; e a futura tela de cupom avisar que o
  desconto fixo pode cobrir o pedido inteiro.

### RG-5 — Quantidade enorme de item sob encomenda estoura o inteiro do banco — **BAIXA** — R-182

- **Onde:** `cart.service.ts:45` (até 100.000 por linha, sem teto de valor); `order_items.total_cents`/`orders.*_cents` são `int4` (máx. R$ 21,4 mi).
- **Cenário:** item sob encomenda de R$ 350 × 100.000 → o carrinho mostra R$ 35 mi, "pronto" → no pedido, erro cru do banco → "Não foi possível
  concluir o pedido agora" (genérico).
- **Prova:** teste RG-5 — `Value out of range for the type: value "3500000000" is out of range for type integer`.
- **Impacto:** nenhum dinheiro. Mensagem errada, e pedidos absurdos abaixo do limite (ex.: R$ 20 mi) são aceitos e mandados ao Mercado Pago.
- **Correção sugerida:** teto de quantidade por linha de encomenda (ou valor máximo do pedido em `settings`), conferido no carrinho e no checkout,
  com mensagem.

### Observações menores (sem prova própria, sem número)

- **Frete grátis da tabela usa o subtotal ANTES do cupom** (`internal-table-provider.ts:25`, `packagesForCart` → `getCart`): pedido de R$ 300 com
  cupom de 10% paga R$ 270 e ganha o frete grátis "a partir de R$ 300". É uma decisão comercial do dono. Também lembrar que essa regra só vale
  quando a tabela é usada (o painel já avisa).
- **`updateOffer` aceita trocar `packQty`** de uma oferta existente (`products.service.ts`, schema `offerInputSchema.partial()`). Hoje nenhuma
  tela chama isso (o painel só ativa/desativa), mas se um dia chamar, o preço por pacote fica e a quantidade muda; o orçamento aceito converteria
  com o `packQty` novo (`placeOrderFromQuote` lê `offer.packQty` atual, e a impressão digital não inclui o pack). Travar `packQty` no service.
- **Gatilho de reserva também roda em UPDATE:** `stock_reservations_within_available` dispara em `UPDATE` de reserva ativa. Hoje o código só muda
  status (`released`/`consumed`), que o gatilho ignora. Mas qualquer código futuro que mexa no prazo de uma reserva ativa de produto com
  físico < reservado (RG-1) vai falhar. Achado ao montar o teste do RG-1.

---

---

# Parte 2 — site inteiro (escopo ampliado pelo dono, 31/10 à tarde)

Método: as mesmas provas no `_test` (RG-8, RG-9 no mesmo arquivo de testes), mais uma **bateria ao vivo** com a loja
rodando no PC do dono (`next dev`, banco descartável `*_test` com o seed e 3.000 produtos fictícios; nada de produção). Saída no **Anexo B**.

## Resumo para o dono (parte 2, em linguagem simples)

- O site aguentou bem as tentativas de quebrar pela URL: endereços estranhos, emoji, acentos, caracteres de ataque, páginas inexistentes e
  métodos errados. Deu **zero erro 500** em 55 endereços.
- **Prazo enganoso:** para produto sob encomenda, a página diz "envio em até 15 dias úteis", mas o checkout promete só o prazo da
  transportadora ("até 3 dias úteis"). Isso gera reclamação e Procon.
- **Trocar o endereço de um produto** quebra todos os links antigos (Google, WhatsApp, e-mail de avaliação), sem redirecionar.
- **Lentidão quando o catálogo crescer:** com 3.000 produtos, a vitrine ordenada por preço leva ~4 s, e 10 pessoas ao mesmo tempo levam
  16 s. A tela de Estoque do painel leva 23 s.
- **Worker parado em silêncio:** se o processo de fundo parar, o estoque reservado nunca volta e os pagamentos perdidos não são
  procurados, e ninguém é avisado.

## Achados da parte 2

### RG-8 — Checkout promete o prazo da TRANSPORTADORA para item sob encomenda — **MÉDIA** (lei/consumidor) — R-183

- **Onde:** `checkout.service.ts` (`getCheckoutReview`/`placeOrder` usam `chosen.etaDays`, só o frete) +
  `components/store/checkout/checkout-flow.tsx:324/382` (`etaLabel`). O `leadTimeDays` ("Prazo para despachar") aparece na página do produto
  (`purchase-panel.tsx:155`) e no e-mail "pedido recebido" (`notifications.service.ts:98`), mas **não** no checkout nem no pedido. O Melhor Envio
  devolve `estimated: false` (`melhorenvio-provider.ts:73`), e aí a tela mostra o prazo sem "(estimativa)".
- **Cenário:** produto sob encomenda com despacho em 15 dias úteis → a revisão do checkout diz "Envio · até 3 dias úteis" → o cliente paga
  contando com 3 dias → o pedido chega em ~18 dias úteis.
- **Prova:** teste RG-8 — página `leadTimeDays: 15`; checkout `etaDays: 3`.
- **Impacto:** a oferta vincula (CDC arts. 30/35). Atraso "prometido" vira reclamação, arrependimento, contestação no Mercado Pago (que bloqueia
  o dinheiro, R-43) e Procon. Pesa mais porque quase tudo é sob encomenda.
- **Correção sugerida:** prazo exibido = maior prazo de despacho do carrinho + prazo do frete ("despacho em até 15 dias úteis + entrega em até
  3 dias úteis"), na revisão, no pedido e no e-mail; marcar como estimativa. Teste de serviço com um carrinho com encomenda.

### RG-9 — Trocar o endereço (slug) de produto publicado quebra todo link antigo — **BAIXA** (SEO/venda) — R-184

- **Onde:** `products.service.ts:113` (slug editável no painel: `admin/produtos/[id]/page.tsx:170`); a página pública só procura pelo slug
  atual (`findPublicProductBySlug`). Não há histórico de slug nem redirecionamento 301. `/p/SLUG-EM-MAIÚSCULAS` também dá 404 (bateria).
- **Prova:** teste RG-9 — slug antigo → `null` (404); 0 apelidos de slug.
- **Impacto:** o Google perde a página (posição conquistada), links no WhatsApp/ML/Instagram e o convite de avaliação (que leva o slug) param
  de funcionar.
- **Correção sugerida:** guardar slugs antigos e responder 301 para o atual. Ou: avisar no painel que mudar o endereço quebra links e travar
  depois de publicado.

### RG-10 — Worker parado em silêncio prende estoque e para a busca de pagamentos — **MÉDIA** (operação; amplia o R-122) — R-185

- **Onde:** `src/jobs/runner.ts` (todos os jobs num processo só). O `/api/health` (`app/api/health/route.ts`) só testa o banco, e o monitor
  externo (UptimeRobot, V-60) olha só ele. A única checagem de "worker parado" é a da limpeza LGPD (`readiness.ts:494`, 24 h, e só quando
  alguém roda a prontidão). Os alertas por e-mail também saem do worker (R-122: "nada avisa que o worker parou").
- **Cenário:** o worker trava (transação presa, R-94) ou para (deploy com falha, volume, disco). Por horas, ninguém percebe: reservas não
  expiram (prateleira fica "esgotada"); Pix aprovado cujo webhook se perdeu não é descoberto (pedido "aguardando", cliente cobrado); estornos
  desconhecidos não são conciliados; lembretes e alertas não saem.
- **Prova:** não provado por teste (é ausência de monitoramento). Leitura do código.
- **Impacto:** o mesmo dos achados de pagamento, multiplicado pelo tempo até alguém notar.
- **Correção sugerida:** o worker grava a "última rodada" de cada job, e o `/api/health` (ou uma rota própria olhada pelo UptimeRobot) responde
  503 se o `expire-reservations` ou o `checkout-pro` não rodou nos últimos ~10 min.

### RG-11 — Vitrine ordenada por preço / "só disponíveis" carrega o catálogo INTEIRO a cada acesso — **MÉDIA** (desempenho; vira derrubada com catálogo grande) — R-186

- **Onde:** `src/modules/catalog/catalog.service.ts:103` e `:119` (`needsAllPrices` → `findMany` sem limite + `toCards` de todos + filtro e
  ordenação em memória). Isso acontece com `?sort=price_asc|price_desc`, `?disp=1` e faixa de preço. É uma página pública, sem login e sem
  limite de acessos.
- **Prova (medida, 3.014 produtos, serviço direto):** preço crescente 3,8 s; **10 em paralelo 16,0 s**; "só disponíveis" + preço 3,5 s. A
  ordenação padrão fica em 0,1–0,2 s.
- **Impacto:** hoje, com poucos produtos, não pesa. Com a importação do Mercado Livre ou da planilha (milhares de itens), um robô (ou o
  próprio Google seguindo filtros) satura o VPS de 2 núcleos, e a loja fica lenta para todos.
- **Correção sugerida:** preço "a partir de" e disponibilidade materializados (coluna/visão atualizada por gatilho ou job), com ordenação e
  paginação no SQL; limite por IP em `/c` e `/buscar` com filtros; ou, no mínimo, teto de produtos nesse modo.

### RG-12 — Tela "Estoque" do painel faz 3 consultas por produto — **BAIXA** (desempenho do painel) — R-187

- **Onde:** `inventory.service.ts:398-402` (`listStockOverview`: `Promise.all(products.map(getStock))`; o lote `getStockMany` já existe e não
  é usado aqui).
- **Prova (medida):** 3.014 produtos → **23,2 s** (o filtro "só baixos" → 12,9 s). Estimado: ~0,5 s a cada 100 produtos.
- **Correção sugerida:** usar `getStockMany` (já testado contra `getStock` em `arq13b-stock-many.test.ts`) e paginar.

## O que conferi no site inteiro e está OK (parte 2)

- **URLs estranhas (55, bateria ao vivo):** página inexistente → 404; `%E0%A4%A` → 400; tentativa de `../` em `/c` e `/uploads` → 404/400;
  slug de 200 caracteres, emoji, `%00`, aspas e SQL na busca → 200 sem erro; `?page=999999`, `-1`, `1e9`, parâmetros repetidos → tratados
  (`parseCatalogQuery`, `first()`, teto de página). `?voltar=https://evil.com` e `//evil.com` → ignorados (`safeBack`). Pedido de outra
  pessoa → redireciona para entrar. Webhook com corpo inválido → 400; PUT/DELETE/PATCH → 405. **Zero erros 500.**
- **Rotas de desenvolvimento:** `/dev/caixa-de-saida` e `/p/exemplo/*` só existem em desenvolvimento (`isProductionRuntime`/`NODE_ENV`).
- **Cabeçalhos:** CSP com `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`; `X-Frame-Options DENY`,
  `nosniff`, `Referrer-Policy`, `Permissions-Policy`. `unsafe-inline` é o R-17, já conhecido. O `unsafe-eval` visto é do modo dev.
- **Uploads:** limite declarado antes de ler o corpo (`api/suporte`, `pos-venda/fotos`), conteúdo conferido (R-10), nginx 30 MB, `/uploads`
  sem travessia e só extensões de imagem.
- **Datas/fuso:** relatórios agrupam por dia em `America/Sao_Paulo` (SQL); atalhos do painel pelo dia da loja (`toCivilDate`); promoções em
  horário de SP (`spLocalInput`). O Brasil não tem horário de verão desde 2019. O fuso do banco é conferido na prontidão.
- **E-mail:** escapado em todos os campos (`escapeHtml`); a fila de atendimento/alertas tem `event_key` único + claim atômico (sem duplicado).
  Pedido/pagamento sem fila de reenvio: R-11, já conhecido.
- **Perguntas/avaliações desligadas:** criar pergunta/avaliação, convites e dados do Google conferem o interruptor no **servidor**
  (`askProductQuestion`, `createReview`, `sendReviewInvites`, `reviewsForJsonLd`).
- **Sessão do cliente:** a troca de senha encerra as outras sessões; a redefinição encerra todas; "Sair" apaga a permissão de pedidos (R-96).
- **SEO:** loja fechada → robots bloqueia tudo e sitemap vazio; aberta → bloqueia URLs com `?` e as áreas privadas.
- **Celular sem hover:** nenhum conteúdo escondido só por `group-hover` (busca no código).
- **Já registrados e não refeitos:** R-13/R-51/R-52 (limites em memória/IP), R-17 (CSP), R-11/R-53 (e-mail sem fila), V-66 (duas vigências de
  custo na planilha), V-67/R-134 (ações sem 2º fator), R-94 (trava de 10 min do worker), R-122 (alertas dependem do worker).
- **Sugestão de próxima rodada — não cobri a fundo (por limite de tempo, e já revisados por PR):** login com Google (Arq 16/r178), 2FA do painel (6 revisões),
  anonimização/LGPD (L1–L4), backup e restauração (R-04), importação por planilha (#115), acessibilidade com leitor de tela.

---

## Pedido à coordenação

- Parte 1 numerada: RG-2 = R-176, RG-1 = R-177, RG-7 = R-178, RG-3 = R-179, RG-6 = R-180, RG-4 = R-181, RG-5 = R-182. Parte 2 numerada: RG-8 = R-183, RG-9 = R-184, RG-10 = R-185, RG-11 = R-186, RG-12 = R-187.
- Para dimensionar o RG-11/RG-12: `SELECT count(*) FILTER (WHERE status = 'active') AS publicados, count(*) AS total FROM products WHERE deleted_at IS NULL;`
- Repassar ao **Arq 13** os quatro pontos do RG-7 (ativa+liberada, parcial, misto, flag na reserva) e a defesa (b) do RG-1. É a mesma função
  (`allocateOrderStock`) da correção do R-175.
- Consulta **só de leitura** para produção (o dono/Arq 14 roda), para saber se RG-1/RG-7 já aconteceram:
  ```sql
  -- produtos com físico abaixo do reservado (RG-1) e exceções "pago sem estoque" em produto sob encomenda (RG-7)
  SELECT p.sku, p.allow_backorder, p.stock_on_hand_cached AS fisico, p.stock_reserved_cached AS reservado
    FROM products p WHERE p.stock_on_hand_cached < p.stock_reserved_cached AND NOT p.allow_backorder;
  SELECT e.created_at, o.number, e.status, e.detail
    FROM payment_exceptions e JOIN orders o ON o.id = e.order_id
   WHERE e.kind = 'paid_without_stock' ORDER BY e.created_at DESC LIMIT 20;
  ```

---

## O que conferi e está OK (não refazer)

- **Preço sempre do servidor:** `placeOrder` recalcula preço (`resolveUnitPrice` dentro da transação), cupom (`lockCoupon` + `validateCoupon` com a
  transação) e frete (recotado por id). O `expected` da revisão só serve para recusar divergência (preço, frete, carrinho, total). Mudança de
  preço ou promoção no meio do checkout → recusa, nunca cobra diferente.
- **Arredondamento:** dinheiro inteiro em centavos em todo o caminho; `percentOf` meio-para-cima; cupom fixo limitado ao subtotal; promoção
  percentual limitada a 1–90%; CHECKs `orders_total_consistent`/`orders_nonnegative` no banco.
- **Duplicidade do pedido:** chave de idempotência (busca antecipada + P2002 + carrinho já consumido → mesmo pedido).
- **Duas compras na última unidade:** trava de produto em ordem de id + recálculo + gatilho (já testado em `checkout.test.ts`; revisto).
- **Valor cobrado = valor do pedido:** a sessão grava `amountCents` do pedido; a cobrança com valor diferente fica `held_amount`; webhook com valor
  divergente não muda nada. Não há tela que altere o total do pedido depois de criado (só o orçamento antes da conversão, com impressão digital).
- **Cancelamento × pagamento:** `cancelOrderPayment` revalida sob trava (sessões, pagamento aprovado, criação desconhecida); a aprovação depois do
  cancelamento vira `paid_on_cancelled_order`, nunca reabre. Inclusive no meio do RG-1 o dinheiro converge para uma exceção visível.
- **Expiração × aprovação:** o hold do R-37 (60 min) para cobrança desconhecida; reserva decidida sob trava; a reserva já consumida é ignorada.
- **Liquidação idempotente:** reaplicar `approved` não baixa duas vezes (índice único `sale` por reserva + checagem de status).
- **Estorno × estoque:** mercadoria ainda na loja volta por `cancellation` (um por reserva); a expedida nunca volta sozinha (só pela inspeção da
  devolução, `return_` idempotente por decisão; kit pelas peças recusado com mensagem).
- **Anonimização com pedido aberto:** `anonymizationBlockers` cobre pago-não-entregue, prazo de arrependimento, cobrança em andamento, sessão,
  retida, disputa e efeitos de estorno; o pagamento de pedido com lápide é recusado sob trava.
- **Jobs:** cada um sob `pg_try_advisory_xact_lock`. Expiração por reserva em transação própria; descoberta do Checkout Pro com `catch` por
  sessão/cobrança (uma cobrança com erro não para as outras). Riscos conhecidos: R-94 (trava de 10 min) e A-1 do r182 (worker sequencial).
- **Promoções:** fuso de São Paulo nas datas (`spLocalInput`); R-157 (sem categoria) corrigido; prévia bloqueia preço zero **na aprovação**
  (o buraco é depois — RG-3).
- **Cupom:** sem tela no painel hoje (não há como o dono criar cupom pela loja). Por isso, fuso e limites de cupom ficam latentes.
- **Frete:** ausência de cotação nunca vira grátis (bloqueia ou "a combinar"); "a combinar" não abre pagamento online (R-73); cupom de frete
  grátis só zera frete cotado (R-148).
- **Quantidade e pacote:** passo/mínimo conferidos no carrinho, no preço e no pedido; `baseUnits = quantidade × pack` gravado no pedido; duas ofertas
  do mesmo produto somam numa reserva (a recusa por soma acima do saldo é limpa).

---

## Anexo A — trechos da saída dos testes (`pnpm exec vitest run tests/db/zz-revisor-geral.test.ts`, banco `*_test`)

```text
RG-1 depois da saída: {
  onHand: 0,
  reserved: 100,
  available: -100,
RG-1 erro na aprovação: Estoque físico ficaria negativo para o produto <id> (atual 0, movimento -100)  [código 23514]
RG-1b saldo: {
  onHand: 40,
  reserved: 100,
  available: -60,
RG-2 carrinho: [
RG-2 erro: InsufficientStockError Estoque insuficiente: disponível 0, solicitado 2
RG-3 preço resolvido: 0 promotion
RG-3 pedido: { subtotal: 0, frete: 2500, total: 2500 }
RG-5 carrinho: { subtotal: 3500000000, pronto: true }
RG-5 erro: PrismaClientKnownRequestError  Value out of range for the type: value "3500000000" is out of range for type integer
RG-6 cliente real: DomainError Esta quantidade não está disponível no momento.
RG-7 pedido: paid exceções: [{"kind":"paid_without_stock","detail":{"items":[{"sku":"PIX-P39-IN","name":"Pixel LED P3.9 indoor","quantity":2,"available":0}]}}]
RG-8 página: { leadTimeDays: 15 } checkout: { etaDays: 3, estimated: true }
RG-9 antigo: pixel-led-p3-9-indoor → null | aliases de slug: 0
RG-4 pedido: {
  subtotal: 3000,
  desconto: 3000,
  frete: 0,
  total: 0,
  status: 'awaiting_payment'
 ✓ tests/db/zz-revisor-geral.test.ts (10 tests)
   ✓ RG-1 — saída manual de estoque ignora a unidade RESERVADA para um pedido aguardando pagamento > adjustStock 'saída' tira a unidade reservada; o pagamento aprovado depois é RECUSADO pelo gatilho (mesmo sintoma do R-175, em produto de prateleira)
   ✓ RG-1 — saída manual de estoque ignora a unidade RESERVADA para um pedido aguardando pagamento > o mesmo pelo formulário de movimento ('perda') e por 'estornar movimento' de uma entrada
   ✓ RG-2 — carrinho MISTO (prateleira + sob encomenda) não fecha o pedido > 1 item com estoque + 1 item sob encomenda sem estoque → placeOrder recusa (InsufficientStockError); só-encomenda passa
   ✓ RG-3 — preço final R$ 0,00 é aceito e vendido > promoção 'R$ X de desconto' aprovada na prévia zera o preço de oferta cadastrada/barateada DEPOIS; preço regular 0 também é aceito
   ✓ RG-5 — quantidade enorme de item sob encomenda estoura o tipo inteiro do banco > R$ 350,00 × 100.000 un. (o carrinho aceita) → erro cru de banco no pedido, não uma mensagem
   ✓ RG-6 — qualquer visitante segura TODO o estoque de prateleira por 30 min, sem pagar > pedido sem conta com todas as unidades → estoque livre 0; o próximo cliente é recusado; repetir a cada 30 min mantém o bloqueio
   ✓ RG-7 — item SOB ENCOMENDA pago depois que a reserva venceu vira 'pago SEM estoque — não envie' (R-76 no lado da aprovação) > encomenda, reserva vence (Pix ainda vale), aprovação → paid_without_stock; reabrir o pagamento também é recusado
   ✓ RG-8 — checkout promete o prazo da TRANSPORTADORA para item sob encomenda (sem o prazo de despacho) > produto com 'Envio em até 15 dias úteis' na página → revisão do checkout diz 'até 3 dias úteis'
   ✓ RG-4 — cupom de valor fixo ≥ subtotal + retirada na loja = pedido de R$ 0,00 que não pode ser pago > o pedido nasce com total 0, gasta o uso do cupom e segura o estoque; o Checkout Pro recusa valor 0
      Tests  10 passed (10)
```

## Anexo B — bateria ao vivo e medidas de desempenho

```text
# Bateria de URLs (next dev local, banco descartável, 31/10) — código HTTP, segundos, URL
000 90.014852 /
200 18.665485 /c
200 1.283291 /c?page=999999
200 1.629153 /c?page=-1&sort=xxx&disp=1&marca=%00
200 2.080466 /c?page=1e9
200 1.769864 /c?marca=a&marca=b&page=2&page=3
404 20.732098 /c/nao-existe
400 14.082338 /c/%E0%A4%A
404 5.739623 /c/..%2f..%2fetc%2fpasswd
404 5.149672 /c/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
200 28.844665 /p/pixel-led-p3-9-outdoor
404 1.206271 /p/PIXEL-LED-P3-9-OUTDOOR
404 1.492963 /p/pixel-led-p3-9-outdoor%20
404 1.520984 /p/%F0%9F%92%A1
404 2.146491 /p/nao-existe
404 2.382632 /p/pixel-led-p5
200 12.002174 /buscar?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E
200 2.596945 /buscar?q=%F0%9F%92%A1%F0%9F%92%A1
200 1.568654 /buscar?q=%25%25%25_
200 2.026675 /buscar?q=a&q=b
200 1.639495 /buscar?q=%00
200 1.164769 /buscar?q=pixel%27%3B%20DROP%20TABLE%20products%3B--
200 3.635055 /api/busca/sugestoes?q=pix
200 0.202638 /api/busca/sugestoes?q=%00%00
200 0.164027 /api/busca/sugestoes
200 14.283912 /carrinho
200 10.774216 /checkout
200 1.195933 /checkout?cep=abc&cep=def
404 26.630631 /pedido/nao-uuid
307 2.133164 /pedido/00000000-0000-4000-8000-000000000000
307 18.830845 /pedido/00000000-0000-4000-8000-000000000000/retorno-mp?payment_id=1&preference_id=x
307 17.438558 /minha-conta/pedidos/abc
200 6.694208 /meus-pedidos?numero=%27%22
404 12.245825 /institucional/nao-existe
404 1.386653 /institucional/politica-de-privacidade
200 1.412701 /institucional/sobre
200 12.965884 /orcamento?numero=1
404 17.563776 /manutencao/trabalhos/nao-existe
404 14.949267 /manutencao/trabalhos/midia/nao-uuid
400 3.799959 /uploads/..%2f..%2f.env
404 8.078362 /uploads/x.png
404 8.520255 /minha-conta/anexos/nao-uuid
200 4.536246 /sitemap.xml
200 6.072919 /robots.txt
307 7.898153 /admin
307 0.087123 /admin/pedidos?from=2026-13-45&to=xx
200 2.808898 /api/health
200 14.316427 /entrar?voltar=https://evil.com
200 1.942025 /entrar?voltar=//evil.com
200 15.280099 /conta/cancelar-exclusao?t=x&t=y
404 32.901745 /p/exemplo/x
200 28.097795 /dev/caixa-de-saida

# Desempenho com 3.014 produtos (serviço direto, tsx)
catalogListing destaques p1: 226 ms (aquecido) | busca: 502 ms | só disponíveis + preço p50: 3534 ms
catalogListing preço crescente 1x: 3800 ms | 10 em paralelo: 15989 ms
listStockOverview (tela Estoque): 23175 ms | só baixos: 12932 ms
```
