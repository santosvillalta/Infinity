# 00 — Reconciliação dos documentos 01–05

> [Índice da documentação](../README.md) › **Negócio e dados**

> Feita antes de qualquer código, conforme o briefing final. Cada item diz: onde estava a contradição, qual a decisão e em que documento foi corrigido. Itens marcados **DECISÃO PENDENTE** não foram resolvidos por inferência.

## R1 — Contagem de produtos sem custo (contradição real)

**Onde:** briefing diz "14 − 5 = 9 produtos sem custo, 3 deles bundles"; doc 04 (Etapa 5) dizia "9 produtos + 3 bundles"; doc 05 B9 dizia "9" mas listava 7 nomes.

**Fato verificável no doc 01 §3:** os 5 SKUs da planilha mapeiam para **4** produtos canônicos, porque `8806096037775` (kit 100) e "Kit 1.000 Un-pixel P3.9 Outdoor" são duas ofertas do **mesmo** produto `PIX-P39-OUT` (custo idêntico, R$ 0,10/un).

| Com custo (4) | Sem custo — simples (7) | Sem custo — bundles (3) |
|---|---|---|
| PIX-P39-OUT, PCB-P39, RCV-DH7508, RCV-MRV208N | PIX-P39-IN, PIX-P29, PIX-P5, PCB-P29, RCV-DH7512, RCV-MRV412, CI-PENDENTE | KIT-MANUT-P39, KIT-PCB-P39-PENDENTE, KIT-RCV-10 |

**Decisão:** o número correto é **10 sem custo (7 simples + 3 bundles), não 9**. A conta "14 − 5" está errada porque conta SKUs de planilha, não produtos. O teste da Etapa 5 passa a ser: `v_products_without_cost` = 10 linhas, das quais 3 com `kind = bundle`, e o teste **deriva** o esperado do fixture de seed (não de um número mágico), com um `expect` explícito de 10 para pegar regressão.
**DECISÃO PENDENTE (sua confirmação):** se `PIX-P39-OUT` **não** for um único produto (ex.: o kit de 1.000 for outra peça), a contagem volta a 9 e o catálogo ganha um 15º produto. Registrado em 05 como B15.

## R2 — `UNIQUE (channel_id, product_id, offer_id)` com `offer_id NULL`

**Onde:** doc 03 §4 e §11. No PostgreSQL, `NULL` é distinto de `NULL` em UNIQUE → permitiria vários preços "de produto" no mesmo canal.
**Decisão:** dois índices únicos parciais:
```sql
CREATE UNIQUE INDEX channel_prices_product_uq ON channel_prices (channel_id, product_id) WHERE offer_id IS NULL;
CREATE UNIQUE INDEX channel_prices_offer_uq   ON channel_prices (channel_id, offer_id)   WHERE offer_id IS NOT NULL;
```
Mais `CHECK (offer_id IS NULL OR product_id = (SELECT product_id FROM product_offers WHERE id = offer_id))` implementado como trigger (CHECK não pode ter subquery). Corrigido no doc 03.

## R3 — Enums duplicados (Prisma × `config/*.ts`)

**Onde:** doc 03 (cabeçalho) dizia "enums em `config/*.ts` espelhados no Prisma".
**Decisão:** enums **persistidos** têm uma única fonte: `schema.prisma` (`OrderStatus`, `PaymentStatus`, `ProductStatus`, `MovementType`…). `config/order-status.ts` **importa** `OrderStatus` de `@prisma/client` e só define transições permitidas; um teste (`config/__tests__/enums-coverage.test.ts`) garante que toda transição cobre todos os valores do enum. Constantes não persistidas (limites, papéis × permissões) ficam em `config/`. Corrigido no doc 03 e 02.

## R4 — Ordem Financeiro (17) × Importação (18)

**Onde:** doc 04 dizia que 18 vem antes de 17 porque o teste de regressão depende dos dados importados; o briefing mantém 17 → 18.
**Decisão:** ordem 17 → 18 mantida. O teste de regressão da semana 07/09 usa um **fixture** (`tests/fixtures/vendas-2026-09.json`, as 11 linhas da planilha) inserido pelo próprio teste via serviços de domínio — não depende do importador. Na Etapa 18 um segundo teste importa a planilha real e confere o mesmo resultado. Corrigido no doc 04.

## R5 — Reserva de estoque sem regra de concorrência

**Onde:** doc 03 §5 definia reservas mas não dizia como evitar 4 + 3 > 5.
**Decisão:** `inventory.service.reserve()` roda em transação `SERIALIZABLE`-safe assim: `SELECT ... FROM products WHERE id = $1 FOR UPDATE` (lock de linha) → recalcula `available` a partir de movimentos + reservas ativas dentro da mesma transação → insere reserva ou lança `InsufficientStockError`. Sem depender dos caches. Teste: duas reservas concorrentes contra disponível 5 → exatamente uma falha. Adicionado ao doc 03.

## R6 — Alias ambíguo

**Onde:** doc 03 `product_aliases` só tinha `alias → product_id`; briefing exige marcar ambiguidade.
**Decisão:** `product_aliases` ganha `status [resolved|ambiguous|pending_confirmation]` e `candidate_product_ids uuid[]`; o resolvedor só usa aliases `resolved`; os outros geram linha de erro na importação. Adicionado ao doc 03.

## R7 — Rollback de importação

**Decisão:** `imports.status` ganha `rolled_back`; toda aplicação registra os IDs criados em `imports.summary.created` (produtos, custos, pedidos de canal, movimentos), e `imports.service.rollback()` remove/estorna quando **nada** posterior referenciou esses registros (senão, recusa e explica). Adicionado ao doc 03.

## R8 — Classificação de pendências

Doc 05 ganha coluna **Classe**: `DEV` (necessária para desenvolver), `ATIVAÇÃO` (para ativar produto), `CHECKOUT`, `PRODUÇÃO`, `FUTURA`. Nenhuma pendência é classe `DEV` — a implementação pode começar.

## R9 — Verificações sem contradição (confirmadas)

- Fórmula financeira: doc 03 view inclui `gateway_fee` (site) e `channel_fee` (ML) como colunas distintas; para vendas ML `gateway_fee = 0`, reproduzindo a planilha. OK.
- `channel_order_items.shipping_cost_cents` sem check `>= 0`. OK.
- `payments` não tem campos de número de cartão/CVV; só `external_id`, bandeira/últimos 4 se o gateway devolver (`card_last4`, `card_brand`) — adicionados como opcionais. OK.
- Público × interno: `*.public-repo.ts` com `select` explícito; teste snapshot das chaves retornadas. OK.
- Snapshots de pedido (SKU, nome, oferta, pack, preço, desconto, custo, endereço, cliente). OK.
- Estoque externo (`marketplace_listings.external_stock`) nunca vira movimento. OK.

## R10 — Decisões pendentes que **não** serão inferidas

P2.9 × P3.9 (sku_mismatch), DH = Dahua/Novastar, pixel indoor × outdoor, BOM dos 3 kits, part number do CI, títulos cortados, marcas, custos, estoque físico, dimensões, fotos, especificações. Todos permanecem `draft` / `PENDING_CONFIRMATION` / `NEEDS_REVIEW` / `[CONFIGURAR_*]`.

## R11 — Precedência de preços: onde havia ambiguidade (validação da Etapa 9)

A lista "cupom > promoção > tier > atacado > promo > regular" misturava dois níveis:

| Nível | Regras | Como o serviço trata |
|---|---|---|
| **Preço unitário** (por oferta, canal, quantidade, data) | `promotion` (entidade com escopo/período), `tier` (`price_tiers` por quantidade), `wholesale` (`channel_prices.wholesale_*`), `promo` (`channel_prices.promo_price_cents` com janela), `regular` | **Primeira regra aplicável vence** (`pricing.service.resolveUnitPrice`). A resposta traz `candidates` com todas as regras avaliadas, para o painel mostrar por que aquele preço saiu. |
| **Pedido** | `coupon` | Não é preço unitário: desconto sobre o subtotal já resolvido (ou frete grátis). "Cupom > tudo" significa que ele se aplica **por cima** do preço resolvido, nunca que substitui. `coupons.service.validateCoupon`. |

Consequência documentada (não é bug): uma promoção vigente de 5 % vence um tier de 30 % — precedência estrita, como definido. Se a Infinity preferir "menor preço vence", é uma troca de uma linha em `config/pricing.ts` (`strategy: "strict_precedence" | "lowest_price"`), **decisão pendente D-9 em docs/01-negocio-e-dados/05-DADOS-PENDENTES.md**. Regras não se acumulam entre si no preço unitário (promoção nunca é aplicada sobre tier/atacado/promo — sempre sobre o regular).

## R12 — Seed copiava preço do ML para o site (contradiz item 10 do briefing da Etapa 9)

O seed da Etapa 5 criava `channel_prices(site)` a partir do preço do anúncio ML (inativo + `needs_review`). O briefing da Etapa 9 proíbe copiar preço entre canais automaticamente. **Decisão:** o seed **não cria mais preço de site**; o preço do ML continua visível só em `marketplace_listings.external_price_cents` (dado externo) e o administrador define o preço do site no painel *Preços*, onde o preço do ML aparece como referência lateral. Teste do seed ajustado (`channel_prices` = 0).

## R13 — Vigência inicial dos custos

O seed usava `valid_from = 2026-09-17` (data da análise), o que deixaria as vendas de 30/08–11/09 **sem custo** e quebraria a regressão financeira. A planilha aplicou esses custos a todas as 11 vendas, então eles são comprovadamente válidos desde **30/08/2026** (primeira venda registrada). O seed passa a usar essa data com nota explícita. A data real de início continua **pendente (C8 em docs/01-negocio-e-dados/05-DADOS-PENDENTES.md)** — não é um custo inventado, é a vigência mínima evidenciada pela própria planilha.
