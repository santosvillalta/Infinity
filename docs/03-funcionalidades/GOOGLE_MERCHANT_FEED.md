# Feed de produtos para o Google Merchant Center (PR-C, Arquiteto 20)

> Plano e motivos: `SEO_PLANO.md` §3.11 (no PR #191 até entrar na `main`); guia do dono: [`GUIA_MERCHANT_CENTER.md`](GUIA_MERCHANT_CENTER.md). Este documento é o **desenho, o impacto, os cenários de falha e o rollback** do arquivo
> `GET /feeds/google-merchant.xml`, escrito antes do código (regra "dinheiro e segurança antes de prazo"). Risco: **R-189** (reserva pedida à coordenação; a linha entra no
> `RISK_REGISTER.md` só com o número reservado).

## 1. O que é

Um arquivo XML (RSS 2.0 com o espaço `g:` do Google) que lista os produtos **publicados e compráveis** da loja, para o Merchant Center buscar sozinho todo dia ("busca programada").
Com ele a loja pode aparecer nas listagens gratuitas do Google (aba Shopping, Imagens). O arquivo **só lê**: não grava nada, não mexe em preço, estoque, carrinho, checkout, pedido ou acesso.

## 2. Regra de ouro: o preço e a disponibilidade do feed são os da página

O feed **não tem conta própria**. Para cada produto publicado ele chama `getPublicProductPage(slug)` — **a mesma função que monta a página do produto** (preço de `publicOfferPrice`, disponibilidade
de `offerAvailability`, produto publicado = `status active` e não excluído). A oferta enviada é a MESMA que a página declara ao Google no JSON-LD: `offerForGoogle` (`src/modules/seo/google-offer.ts`) = a regra do painel de compra (`purchase-panel.tsx`),
**oferta padrão com preço, senão a primeira com preço** — o preço que o cliente vê quando a página abre. Feed e JSON-LD (`jsonLdOffer`, usado por `p/[slug]/page.tsx`) leem a mesma função, então
**preço e disponibilidade nunca divergem** (revisão do #202, ALTA-1: antes o JSON-LD usava o menor preço entre as ofertas e o feed, a oferta padrão — produto com vários pacotes aparecia com dois preços).
Assim o feed nunca "inventa" um valor.

| Situação do produto | No feed |
|---|---|
| publicado, com preço, quantidade mínima 1, com foto, em estoque | `availability = in_stock`, `price = <preço da página> BRL` |
| publicado, com preço, sem estoque, sem encomenda | `availability = out_of_stock` (continua listado, com o mesmo preço) |
| só sob orçamento (`saleMode quote`, sem preço, ou oferta `quote_only`) | **fora** |
| aceita encomenda (`backorder`) | **fora** (o Google exige data de disponibilidade; não inventamos) |
| quantidade mínima da oferta ≠ 1 (o preço da página é "a partir de N unidades") | **fora** (um preço de 1 unidade não existiria) |
| sem foto | **fora** (o Google exige imagem) |
| rascunho, inativo, arquivado, excluído | **fora** (nem chega à lista) |

Promoção: vale o preço efetivo de agora (o mesmo que a página mostra); o arquivo é refeito a cada leitura (cache máximo de 60 s), então uma promoção que acabou sai na próxima busca do Merchant Center (diária).
Se o Google ler um preço antigo por até ~24 h, ele só reprova o item por "preço divergente" — a página é a fonte da verdade e o cliente sempre paga o da página/carrinho.

### Produto vendido em pacotes (100, 500, 1.000 unidades)
O preço é o do **pacote**. Quando a oferta enviada tem `packQty > 1` o item diz isso (revisão do #202, ALTA-2):
- `g:title` = "<nome> — <rótulo da oferta>" (ex.: "Pixel LED P3.9 — 100 unidades");
- `g:id` = "<SKU>-<packQty>" (ex.: `PIX-P39-OUT-100`), para não trocar de preço sem o Google saber quando o dono mudar a opção de cima pelas setas da aba Venda (`OPCAO_PADRAO_PAINEL.md`);
- `g:multipack` = `packQty`;
- `g:shipping_weight` = peso do **pacote** quando preenchido no painel (aba Venda; R-216, `PESO_DO_PACOTE.md`), senão peso da unidade × `packQty` (`offerShippingWeightGrams`, a mesma precedência do frete da loja);
- o GTIN cadastrado (da unidade) **não** é enviado para o pacote (`identifier_exists = no`).
Os outros pacotes do produto **não** viram item (um item por produto, o que a tela mostra ao abrir). **Aviso operacional:** se a opção de cima estiver sem estoque e outra tiver, o Google verá "sem estoque" — ponha em cima, pelas setas da aba Venda (selo "Aparece primeiro"), o pacote que a loja quer vender.

## 3. O que o arquivo NUNCA contém
Custo, margem, quantidade em estoque, reserva, fornecedor, SKU interno de canal, notas, `needsReview`, dados de cliente, preço de custo de kit. O item só leva: `id` (SKU público), título (nome), descrição (do cadastro), link canônico,
fotos públicas, disponibilidade em faixa (`in_stock`/`out_of_stock`), preço em BRL, condição `new`, marca (se houver e não for placeholder), GTIN (se cadastrado, válido e o item **não** for pacote),
`mpn` (Arq 41, 18/11/2026: só receivers NovaStar, modelo lido do nome — `PAINEL_CORRECOES_PRODUTO.md` §4; com marca + `mpn` o item não manda `identifier_exists`), `identifier_exists = no` (sem GTIN nem `mpn`), `multipack` (só pacote), categoria (`product_type`), peso (se cadastrado; no pacote, vezes o tamanho do pacote). São exatamente as 16 tags `g:` da lista fechada
(`id, title, description, link, image_link, additional_image_link, availability, price, condition, brand, gtin, mpn, identifier_exists, multipack, product_type, shipping_weight`): o teste unitário e o de banco
comparam o XML inteiro com essa lista. A única informação extra é um comentário XML com o **endereço (slug) e o código do motivo** dos itens omitidos (`quote_only`, `no_price`, `backorder`, `min_qty`, `no_image`) —
sem preço, sem estoque, sem dado de cliente.

## 4. Identificadores (GTIN/MPN/marca) — decisões do dono
- **GTIN:** só o cadastrado e **válido** (8/12/13/14 dígitos com dígito verificador). Sem GTIN → `identifier_exists = no` (aceito pelo Google para peça sem código de barras). Nunca inventado.
- **MPN:** não existe no cadastro → não é enviado.
- **Marca:** a do cadastro (marca placeholder `[CONFIRMAR_…]` não conta). Produto sem marca: `config/seo-feed.ts` → `brandFallback`. **Padrão `"store"`** (decisão do dono no chat, 01/11/2026): os produtos sem marca saem com o nome da loja (`store.name`, só se for texto real, cortado em 70 caracteres) como marca (o Google exige marca; peça sem fabricante é produto da própria loja). O cadastro não muda e o JSON-LD da página só leva `brand` quando o cadastro tem marca (produto sem marca fica sem `brand` na página e no JSON-LD, e com a marca da loja só no arquivo — o Merchant Center não cruza marca com a página como cruza preço e disponibilidade; se um dia quisermos coerência total, é decisão visual do dono). Para voltar atrás: `"none"` numa linha.
- **Frete e devolução NÃO vão no arquivo:** "frete grátis acima de R$ 150" e "devolução em 7 dias" são configurados **na conta** do Merchant Center (guia [`GUIA_MERCHANT_CENTER.md`](GUIA_MERCHANT_CENTER.md)). O valor do frete abaixo de R$ 150 também: **a confirmar** com o dono. **Atenção (R-190):** desde 01/11 o frete "grátis" a partir de R$ 150 tem teto (a loja paga até R$ 30,00; acima, o cliente paga a diferença) — a conta do Merchant Center não pode prometer frete grátis sem limite.

## 5. Cenários de falha (todos têm teste)
| Cenário | Comportamento |
|---|---|
| Banco ou leitura de algum produto falha | serve o **último arquivo bom** se tiver até 15 min (`FEED_STALE_MAX_MS`); sem ele, ou mais velho, resposta **503** (nunca um arquivo vazio ou parcial: o Merchant Center mantém o último arquivo bom e não despublica a loja; um preço velho não fica no ar por horas) |
| Loja fechada ao Google (`SEARCH_INDEXING` ≠ `on`, domínio provisório ou http) | arquivo **vazio** (só o cabeçalho), igual ao sitemap, sem consultar o banco |
| Nome/descrição com `&`, `<`, aspas, caractere de controle | escapados/removidos: o XML continua válido |
| Duas leituras seguidas (clique duplo do Merchant Center, robô curioso) | a segunda sai do cache de 60 s; a carga no banco é limitada |
| Produto muda de preço entre duas leituras | vale o novo na leitura seguinte (≤ 60 s de cache) |
| Produto despublicado durante a montagem | sai do arquivo (a leitura da página devolve `null`) |
| Catálogo grande | teto de **300** itens por arquivo (`maxItems`): cada produto usa a leitura completa da página (~30 consultas com 3 pacotes); acima disso, trocar por leitura em lote (`publicOfferPriceMany`/`publicAvailabilityMany`) — pendência pós-lançamento |
| Slug do painel com hífens seguidos (`a--b`) | o comentário "omitidos" só leva letras, números e hífen simples (`--` quebraria o XML todo) |
| Canonical do painel apontando para a página de OUTRO produto | o link do item é sempre a página do próprio produto (outro preço seria divergência) |
| Descrição com `&amp;`, `&nbsp;` | decodificada uma vez e escapada no XML (nunca `&amp;amp;`) |
| Loja fechada ao Google | arquivo **vazio** com 200: um deploy que esqueça `SEARCH_INDEXING=on` despublica os itens na próxima busca diária (a loja inteira também fica `noindex`, então se nota). Conferir no roteiro de deploy |
| Acesso de outra pessoa | o conteúdo é público (é o que a loja já mostra); nenhuma rota de painel é exposta |

## 6. Rollback
- **Rápido (sem deploy):** no Merchant Center, *Produtos → Pausar* (ou desativar *Listagens sem custo*), ou `SEARCH_INDEXING=off` no servidor (o arquivo passa a vir vazio **e a loja inteira volta a `noindex`** — só em emergência).
- **Código:** reverter o commit do PR remove a rota; nada a desfazer no banco (sem migration, sem dado gravado).

## 7. Como o dono liga (depois do merge e do deploy)
Passo a passo clique a clique: [`GUIA_MERCHANT_CENTER.md`](GUIA_MERCHANT_CENTER.md). A URL do arquivo é `https://infinityled.com.br/feeds/google-merchant.xml`; confira no navegador (preços iguais aos da loja) antes de cadastrar no Merchant Center.

## 8. Evidências e testes
- Unitários (sem banco): `src/modules/seo/__tests__/merchant-feed.test.ts` — falhavam antes (módulo inexistente): `docs/evidence/merchant-feed/before.vitest.log`; depois: `after.vitest.log`.
- Com banco (CI): `tests/db/merchant-feed.test.ts` — preço do feed = carrinho (`quoteOfferPrice`); **dois pacotes precificados com padrão ≠ mais barato**: feed = JSON-LD = carrinho, título/id/multipack/peso do pacote; rascunho/inativo/arquivado fora; XML sem dado interno; loja fechada vazia.
- A conta do Merchant Center (frete grátis ≥ R$ 150, devolução 7 dias, frete abaixo de R$ 150) **não** é feita por este arquivo: [`GUIA_MERCHANT_CENTER.md`](GUIA_MERCHANT_CENTER.md).
