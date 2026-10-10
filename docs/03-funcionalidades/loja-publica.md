# Guia — Catálogo público (Etapa 10)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Primeira etapa com contato do cliente final. "Simples para o cliente, robusto no backend" (`docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md`).

## Páginas
| Rota | Conteúdo |
|---|---|
| `/` | proposta, categorias com produto ativo, destaques, catálogo recente |
| `/c` e `/c/<categoria>` | grade de produtos, 2 filtros (ordenar, só disponíveis) |
| `/p/<produto>` | fotos, descrição, especificações **existentes**, seletor de oferta + quantidade, preço, disponibilidade, prazo/garantia quando houver, orçamento por WhatsApp |
| `/buscar?q=` | resultados (não indexada) |
| `/institucional/<sobre\|contato\|privacidade\|trocas\|envio\|termos>` | texto de `settings`; placeholder → "em elaboração", nada inventado |

## Como o preço chega ao cliente
Somente `catalog.service` → `pricing.service.resolveUnitPrice(oferta, canal **site**, quantidade, agora)`. Trocar de oferta ou quantidade dispara a Server Action `priceForAction`, que **recalcula no servidor** (o navegador envia só `offerId` e `quantity`, validados). Sem preço ativo no site → "Sob consulta", sem botão de compra. O preço do Mercado Livre nunca entra nessa conta.

Páginas da loja usam `revalidate = 60` — preço/estoque nunca ficam congelados em HTML estático.

## O que é público (e o que nunca é)
`products.public-repo.PUBLIC_PRODUCT_SELECT` (select explícito) + `catalog.service`. **Nunca** saem: custo, margem, lucro, tarifas, frete da empresa, estoque numérico, `needs_review`, aliases, anúncios/canal, auditoria, configurações.
Disponibilidade sai como **faixa**: `Disponível · Poucas unidades · Indisponível · Sob encomenda · Sob consulta` (regra já definida no domínio na Etapa 7 — nenhum threshold novo foi inventado).

## Ofertas
O cliente vê rótulos ("100 unidades", "1.000 unidades"); `pack_qty`, `base_unit`, `channel_price` ficam no backend. Oferta sem preço aparece desabilitada como "sob consulta".

## Busca
Ranking: identificador exato (SKU/GTIN/alias) → prefixo de SKU → texto (`tsvector` + `unaccent`) → similaridade trigram (tolera erro de digitação). Aliases **resolvidos** ajudam a encontrar, mas nunca são exibidos; aliases `pending_confirmation` (ex.: o GTIN em B15) **não** resolvem busca pública. Consultas são parametrizadas (injeção testada).

## Verificado (17/09/2026) — `tests/db/catalog.test.ts`, 12 cenários
Ativo aparece / draft, inactive e sem preço não são compráveis; ofertas e troca de oferta mudando o preço; quantidade com faixa; promoção sobre o regular com riscado; nenhum dado interno na resposta (varredura do JSON); produto sem custo continua público; preço do ML (R$ 338,87) não vira preço do site (R$ 349,35); busca por nome, SKU, alias (sem expor) e injeção; filtros e ordenação; disponibilidade em faixa; produto sem imagem/specs sem invenção; WhatsApp só quando configurado; home. HTTP em build de produção: home, `/c`, `/c/pixels-lampadas`, `/p/...`, `/buscar`, institucional = 200; produto em draft = 404; nenhum termo interno no HTML.

## Ainda não é desta etapa
Carrinho, checkout, frete e pagamento (Etapas 11–14). O botão de carrinho aparece desabilitado com aviso; o caminho ativo hoje é o orçamento por WhatsApp.
