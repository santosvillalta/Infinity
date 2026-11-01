# R-188 — kit "estoque pelas peças" sob encomenda: o carrinho segue a mesma regra de peça do checkout

> [Índice da documentação](../README.md) › [Funcionalidades](.) › **R-188**

Escrito **antes** do código (mexe em carrinho, disponibilidade e na regra de reserva do checkout). Base: `main` `769a96ff`. Autor:
Arquiteto 21. Número R-188 já reservado pela coordenação (M-2 da revisão do #188, `coordenacao/r188-revisao.md`; pré-existente, B-2 da
revisão do #78).

## 1. O problema
Kit com estoque **pelas peças** (`bundle_stock_mode = from_components`) marcado "vender sem estoque", com uma peça **sem** a marca e sem
estoque livre:
- o **carrinho** decide pelo `allowBackorder` do **kit** (`cart.service.ts`, `getCart` e `assertAddable`): mostra "Sob encomenda" e
  `checkoutReady = true`;
- o **checkout** decide pela regra da **peça** (`placeOrder`: `itemsBackorder` × `partBackorder`, a mesma do gatilho `stamp_backorder`):
  a peça não pode passar do livre → `InsufficientStockError` ("esta quantidade não está mais disponível").
O cliente volta ao carrinho, o carrinho diz que está tudo certo, e o checkout recusa de novo — **laço**. Nada é gravado (nenhum dinheiro,
nenhuma reserva), mas a venda trava e o cliente não sabe por quê.

A página do produto e o cartão da vitrine têm a mesma origem (`allowBackorder` do kit): mostram "Sob encomenda" e o botão de comprar.

## 2. A regra (uma fonte só)
Um produto **físico** só passa do livre quando o **item** vendido aceita encomenda (o próprio produto, ou o kit que o tem como peça — RG-2)
**e** a **peça** também aceita (a regra do gatilho). É o que o checkout já faz; o que muda é que o carrinho, a página e a vitrine passam a
usar a mesma regra, em vez de olhar só o kit.

## 3. O que muda
No estoque (`inventory.service.ts`), ao lado de `physicalNeeds`:
- `mayExceedStock(itemAceita, peçaAceita)` — a regra acima, numa função só. O `placeOrder` passa a usá-la no laço da reserva (mesmo
  resultado de antes: `itemsBackorder && partBackorder`).
- `sellCeiling(retrato, kitAceita, peçaAceita)` — **pura**: até quantas unidades base do item o checkout aceita (`null` = sem teto).
  Produto próprio (e kit de estoque próprio): o livre, ou sem teto se aceita encomenda. Kit pelas peças: o menor livre entre as peças que
  **não** podem passar do livre (pela `mayExceedStock`); sem teto se todas podem; 0 sem composição (o checkout recusa kit sem composição).
- `getSellableStock(produto)` — `getStock` + `sellCeiling`, lendo o "aceita encomenda" do produto e das peças (uma consulta a mais).

Quem passa a usar:
- **Carrinho** (`getCart`): os **problemas** (sem estoque / quantidade acima do disponível) e o **teto do seletor** saem do teto; os
  **rótulos** continuam saindo do estoque físico ("Sob encomenda" quando o físico está zerado e o teto permite). `assertAddable`: a recusa
  de quantidade sai do teto.
- **Página do produto** (`getPublicProductPage`) e **vitrine** (`publicAvailabilityMany`, ainda com número fixo de consultas — +1 consulta
  das peças): "aceita encomenda" vira "o teto passa do físico".

Nenhum texto novo: as mensagens e rótulos são os que já existem ("Indisponível", "Sem estoque no momento.", "Esta quantidade não está mais
disponível…", "Sob encomenda"). Só muda **qual** aparece, e só para kit pelas peças com a marca no kit e peça sem a marca.

### Comportamento por caso
| Caso | Antes (carrinho / checkout) | Depois (carrinho / checkout) |
|---|---|---|
| Produto simples, com ou sem encomenda | igual | igual (o teto é o livre, ou nenhum) |
| Kit pelas peças **sem** a marca | igual | igual (o teto é o livre do kit = o menor das peças) |
| Kit **com** a marca, todas as peças com a marca | "Sob encomenda" / aceita | igual |
| **R-188**: kit com a marca, peça sem a marca e zerada | "Sob encomenda", pronto / **recusa (laço)** | "Indisponível — Sem estoque no momento." / recusa |
| Kit com a marca; peça A com a marca (zerada) e peça B sem a marca (livre 3) — pedindo 4 | pronto / **recusa (laço)** | "Esta quantidade não está mais disponível. Só temos estoque para 3…" / recusa |
| o mesmo, pedindo 3 | pronto / aceita | "Sob encomenda" / aceita |
| Kit pelas peças sem composição, com a marca | "Sob encomenda", pronto / recusa ("composição não confirmada") | "Indisponível" / recusa |

## 4. Cenários de falha (CLAUDE.md, item 2)
| Cenário | Comportamento |
|---|---|
| A marca do kit ou da peça muda entre o carrinho e o pedido | o carrinho lê sem trava (só orienta); o `placeOrder` decide de novo sob a trava do kit e das peças (R-135), como antes. Pior caso: o mesmo erro claro de hoje, uma vez, e o carrinho já mostra o novo estado na volta |
| Clique duplo / duas abas | o carrinho não reserva nada; o checkout continua idempotente por chave — nada muda |
| Concorrência pela última peça | inalterada: trava das peças + gatilho (R-135) |
| Kit + a mesma peça avulsa no mesmo carrinho (cada linha cabe, a soma não) | **fora do escopo, é laço pré-existente → R-191** (M-1 da r206): o carrinho confere linha a linha e só com a marca do próprio item; o checkout soma por produto físico e exige que TODO item que usa a peça aceite encomenda (RG-2). Ex.: kit sem a marca que cabe no livre + a mesma peça avulsa "Sob encomenda" → as duas linhas aparecem prontas e o checkout recusa sem apontar linha. Ver §7 |
| Provedor fora / resposta perdida / atraso | não se aplica: nenhuma chamada externa, nenhum dinheiro |
| Acesso de outra pessoa | não se aplica: só leitura de disponibilidade pública, já exposta como estado |
| Peça apagada (`deletedAt`) que continua na composição | (corrigido na r206, B-3) lida **como as outras**: nem o checkout (`partBackorder`) nem o teto filtram `deletedAt` — carrinho e checkout leem a mesma marca, então não há laço. `physicalLines` só recusa o **kit** apagado |

Peça que não aparece na leitura das marcas (linha inexistente) conta como **não** aceita encomenda → o carrinho recusa antes, nunca libera o
que o checkout recusaria.

## 5. Impacto
- Para o cliente: o laço some; o kit mal configurado aparece como indisponível (ou com o teto certo) **antes** do checkout.
- Para o dono: um kit marcado "vender sem estoque" só vende sem estoque se as peças também estiverem marcadas — já era assim no checkout;
  agora a vitrine mostra isso. Nenhum produto da produção hoje tem kit pelas peças com a marca (conferir: §8).
- Desempenho: +1 consulta por linha do carrinho e na página do produto; +1 consulta por lista na vitrine. Só leitura, sem trava.
- Sem migration, sem dado alterado, sem texto novo.

## 6. Rollback
Reverter o commit (só código; nenhuma migration nem dado). Volta o comportamento anterior (carrinho pelo kit, laço no caso R-188). Pode ser
feito com qualquer pedido em andamento: o checkout decide a reserva como antes.

## 7. Fora do escopo (anotado para a coordenação)
- **R-191 — conferência entre linhas no carrinho (aberto; M-1 da r206)**: duas linhas que usam o mesmo produto físico (kit + peça avulsa;
  duas ofertas do mesmo produto) são conferidas uma a uma no carrinho e somadas só no checkout, que ainda exige que todo item que usa a peça
  aceite encomenda (RG-2). Quando a soma passa do livre, o checkout recusa ("Esta quantidade não está mais disponível. Ajuste no carrinho.") e
  **nenhuma linha** mostra problema — é laço, do mesmo tipo do R-188, pré-existente desde a RG-2. Correção sugerida pela revisão (PR próprio):
  no `getCart`, calcular por produto físico a necessidade somada e o "todo item aceita" (a mesma conta do `placeOrder`) e passar ao
  `sellCeiling` a marca **efetiva** de cada linha. Sem dinheiro envolvido (o checkout recusa sem gravar nada).
- **Conversão de orçamento** (`placeOrderFromQuote`): decide só pela marca da **peça** (sem a do item). Pedido negociado pela equipe; não é
  o laço do R-188 e não muda aqui.
- **Aviso no formulário do produto** (painel): avaliado — exige ler as peças no formulário e é texto novo do painel (captura com login e
  2FA para o "sim" do dono). Com a vitrine já honesta, fica como sugestão de PR próprio.

## 8. Testes
`tests/db/r188-kit-encomenda-pecas.test.ts` (escrito **antes** da correção, banco `_test`): para cada caso da §3, o carrinho diz "pronto"
**se e só se** o checkout aceita; a página do produto e a vitrine não oferecem compra do kit R-188; `addItem` recusa o kit R-188. Provas:
`docs/evidence/r188/before.log` (falha no código atual pelo motivo certo) e `after.log`.

Suítes vizinhas (`docs/evidence/r188/suites-vizinhas.log`): carrinho, checkout, checkout-ux, estoque, kits (R-135), encomenda (arq13f, arq18-acompanha-188),
teto do visitante, vitrine, página do produto, catálogo, feed, Checkout Pro (sessões), orçamentos e R-37 — 272 testes. Ajuste: o teste B-2 do
`r135-kit-reservation` esperava a recusa só no pedido; com o R-188 o `addItem` já recusa (o teto da peça) e o item que já estava no carrinho
é recusado pelo pedido com mensagem clara, sem reservar. O R-37 deu "Hook timed out" uma vez com os runners do CI rodando no PC e passou 17/17
sozinho (reexecução no fim do log).

Conferência de produção (só leitura, para a coordenação): kits pelas peças com a marca e alguma peça sem a marca —
```sql
SELECT k.sku AS kit, c.sku AS peca FROM products k JOIN bundle_items b ON b.bundle_product_id = k.id JOIN products c ON c.id = b.component_product_id
WHERE k.kind = 'bundle' AND k.bundle_stock_mode = 'from_components' AND k.allow_backorder AND NOT c.allow_backorder AND k.deleted_at IS NULL;
```

## 9. Acompanhamento da revisão do #198 (`coordenacao/r198-revisao.md`) — BAIXAS
| Achado | Decisão |
|---|---|
| B-1 — reserva com marca de encomenda conta contra os outros visitantes | **corrigido**: a soma do teto (`guestShelfHold`) ignora reservas com `allow_backorder = true` (vendidas sob encomenda, não seguram prateleira de quem compra sem conta). Teste em `arq18-reserva-visitante`; provas em `docs/evidence/r188/r198-baixas-*.log` |
| B-2 — mensagem em unidades-base para oferta em pacote | **não feito aqui**: muda texto da loja (precisa de captura e "sim" do dono) e é cosmético; fica para o PR de ajustes do teto, como a revisão sugeriu |
| B-3 — limitador da auditoria em memória do processo | **documentado** (comentário no código e R-180 §9): cada instância grava a sua linha e um reinício zera a janela; não ler "1 recusa = 1 linha" |
| B-4 — consultas extras na revisão do checkout | **documentado** (R-180 §9): só leitura, sem trava; rever se a revisão passar a ser chamada a cada mudança de CEP em carrinhos grandes |
| B-5 — teste da auditoria dependia do rastro de outro teste | **corrigido**: o teste fixa o relógio (`Date.now`) e prova a janela — 1ª recusa grava, a 2ª dentro de 10 min não, a 3ª depois de 10 min grava |

## 10. Revisão do #206 (`coordenacao/r206-revisao.md`, APROVADO COM RESSALVAS 0/0/2/5) — acompanhamento
| Achado | Decisão |
|---|---|
| M-1 — RG-2 entre linhas: o carrinho não reproduz a regra; a doc dizia "sem laço" | **doc corrigida** (§4 e §7: é laço pré-existente) e risco **R-191** registrado como aberto (número reservado pela coordenação). A correção de código vem em PR próprio |
| M-2 — página e cartão decidiam `out_of_stock` pelo físico: oferta em pacote maior que o teto aparecia "Sob encomenda", comprável, com `maxQuantity 0` | **corrigido**: `sellsBeyondStock(retrato, menorCompra)` exige que o teto caiba a menor compra (`minQty × packQty`) — a da oferta na página, a menor das ofertas no cartão (`smallestPurchase`, a mesma conta de `productAvailability`). Teste "M-2 da r206" em `r188-kit-encomenda-pecas` (antes: `r206-m2-before.log`) |
| B-1 — kit misto com "Sob encomenda" e "Em estoque" ao mesmo tempo | **corrigido**: com o físico zerado, `plentyInStock` fica falso (carrinho e página). Sem texto novo |
| B-2 — "Poucas unidades" em linha que passa do físico de uma peça | **mantido** (cosmético; o rótulo sai do físico do kit, decisão da §3) |
| B-3 — "peça apagada" na doc × código sem filtro `deletedAt` | **doc corrigida** (§4): a peça apagada que continua na composição é lida como as outras, igual no carrinho e no checkout — sem laço |
| B-4 — `sellCeiling` sem teste unitário; o laço da reserva sem teste que o alcance | **teste unitário** `src/modules/inventory/__tests__/sell-ceiling.test.ts` (a tabela da §3, `mayExceedStock`, `sellsBeyondStock`). A 2ª barreira (`InsufficientStockError` sob a trava) fica provada em `before.log` (código antigo do carrinho) — com o carrinho certo nenhum caminho normal a alcança; aceito e anotado |
| B-5 — consulta redundante da marca do item | **corrigido**: `getSellableStock(produto, tx, allowBackorder?)` — o carrinho e a página passam a marca que já têm |
| Notas — logs fora do PR | os `*.log` de `docs/evidence/r188/` passam a ir no PR (`git add -f`, como os demais 600+ logs do repositório) |
