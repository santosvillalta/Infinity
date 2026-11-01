# Feed de produtos para o Google Merchant Center (PR-C, Arquiteto 20)

> Plano e motivos: [`SEO_PLANO.md`](SEO_PLANO.md) §3.11 e §7-B (guia do dono). Este documento é o **desenho, o impacto, os cenários de falha e o rollback** do arquivo
> `GET /feeds/google-merchant.xml`, escrito antes do código (regra "dinheiro e segurança antes de prazo"). Risco: **R-189** (reserva pedida à coordenação; a linha entra no
> `RISK_REGISTER.md` só com o número reservado).

## 1. O que é

Um arquivo XML (RSS 2.0 com o espaço `g:` do Google) que lista os produtos **publicados e compráveis** da loja, para o Merchant Center buscar sozinho todo dia ("busca programada").
Com ele a loja pode aparecer nas listagens gratuitas do Google (aba Shopping, Imagens). O arquivo **só lê**: não grava nada, não mexe em preço, estoque, carrinho, checkout, pedido ou acesso.

## 2. Regra de ouro: o preço e a disponibilidade do feed são os da página

O feed **não tem conta própria**. Para cada produto publicado ele chama `getPublicProductPage(slug)` — **a mesma função que monta a página do produto** (preço de `publicOfferPrice`, disponibilidade
de `offerAvailability`, produto publicado = `status active` e não excluído). A oferta escolhida segue a mesma regra do painel de compra da página (`purchase-panel.tsx`):
oferta padrão com preço, senão a primeira com preço. Assim o feed nunca "inventa" um valor.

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

## 3. O que o arquivo NUNCA contém
Custo, margem, quantidade em estoque, reserva, fornecedor, SKU interno de canal, notas, `needsReview`, dados de cliente, preço de custo de kit. O item só leva: `id` (SKU público), título (nome), descrição (do cadastro), link canônico,
fotos públicas, disponibilidade em faixa (`in_stock`/`out_of_stock`), preço em BRL, condição `new`, marca (se houver e não for placeholder), GTIN (se cadastrado e válido), categoria (`product_type`), peso (se cadastrado).
O teste de banco compara o XML inteiro com uma lista de campos permitidos.

## 4. Identificadores (GTIN/MPN/marca) — decisões do dono
- **GTIN:** só o cadastrado e **válido** (8/12/13/14 dígitos com dígito verificador). Sem GTIN → `identifier_exists = no` (aceito pelo Google para peça sem código de barras). Nunca inventado.
- **MPN:** não existe no cadastro → não é enviado.
- **Marca:** a do cadastro (marca placeholder `[CONFIRMAR_…]` não conta). Produto sem marca: `config/seo-feed.ts` → `brandFallback`. **Padrão `"none"` (não envia marca) até o dono confirmar** que o nome da loja pode servir de marca nos 4 produtos sem marca; ao confirmar, troca-se para `"store"` num commit de uma linha. Resposta do dono: **a confirmar**.
- **Frete e devolução NÃO vão no arquivo:** "frete grátis acima de R$ 150" e "devolução em 7 dias" são configurados **na conta** do Merchant Center (guia `SEO_PLANO.md` §7-B). O valor do frete abaixo de R$ 150 também: **a confirmar** com o dono.

## 5. Cenários de falha (todos têm teste)
| Cenário | Comportamento |
|---|---|
| Banco ou leitura de algum produto falha | resposta **503** (nunca um arquivo vazio ou parcial: o Merchant Center mantém o último arquivo bom e não despublica a loja) |
| Loja fechada ao Google (`SEARCH_INDEXING` ≠ `on`, domínio provisório ou http) | arquivo **vazio** (só o cabeçalho), igual ao sitemap, sem consultar o banco |
| Nome/descrição com `&`, `<`, aspas, caractere de controle | escapados/removidos: o XML continua válido |
| Duas leituras seguidas (clique duplo do Merchant Center, robô curioso) | a segunda sai do cache de 60 s; a carga no banco é limitada |
| Produto muda de preço entre duas leituras | vale o novo na leitura seguinte (≤ 60 s de cache) |
| Produto despublicado durante a montagem | sai do arquivo (a leitura da página devolve `null`) |
| Catálogo grande | teto de 2.000 itens por arquivo (`maxItems`); acima disso, passar a usar leitura em lote (anotado) |
| Acesso de outra pessoa | o conteúdo é público (é o que a loja já mostra); nenhuma rota de painel é exposta |

## 6. Rollback
- **Rápido (sem deploy):** no Merchant Center, *Produtos → Pausar* (ou desativar *Listagens sem custo*), ou `SEARCH_INDEXING=off` no servidor (o arquivo passa a vir vazio **e a loja inteira volta a `noindex`** — só em emergência).
- **Código:** reverter o commit do PR remove a rota; nada a desfazer no banco (sem migration, sem dado gravado).

## 7. Como o dono liga (depois do merge e do deploy)
`SEO_PLANO.md` §7-B. A URL do arquivo é `https://infinityled.com.br/feeds/google-merchant.xml`; confira no navegador antes de cadastrar no Merchant Center.
