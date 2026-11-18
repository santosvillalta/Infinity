# Correções do painel de produtos (Arquiteto 41, 18/11/2026)

> [Índice da documentação](../README.md) › **Funcionalidades**

Escrito **antes** do código (regra "Segurança e dinheiro vêm antes de prazo"). Origem: auditoria dos anúncios
(`coordenacao\auditoria-anuncios-2026-11-18.md`, `aplicacao-auditoria-2026-11-18.md`), autorizada pelo dono ("pode arrumar tudo").
Quatro itens: **1, 2 e 4 implementados; o 3 (trocar o SKU) virou PROPOSTA** (explicação abaixo). Nenhum mexe em cobrança, estorno,
estoque, reserva ou acesso.

## 1. Garantia (e prazo) vazios não voltavam ao padrão — BUG corrigido

- **Causa (lida no código):** `formToObject` (`src/lib/admin-action.ts`) transforma texto vazio em `undefined`; o schema
  parcial do produto trata `undefined` como "campo ausente" e o Prisma ignora `undefined`. O formulário promete "Vazio = texto padrão
  da loja" (Garantia) e "Vazio = padrão da loja" (Prazo de despacho), mas o valor antigo ficava.
- **Correção:** só `warrantyText` e `leadTimeDays` — os dois campos que prometem "vazio = padrão" — viram `null` quando o campo
  chega vazio (`CLEAR_WHEN_EMPTY`, `src/modules/products/clearable-fields.ts`, usado em `updateProductAction`). Os demais `optionalText`
  (descrição, SEO, política de troca…) **continuam como estão**: esvaziar um deles não apaga nada por acidente (decisão consciente;
  se o dono quiser limpá-los, é uma lista a ampliar, com teste). O slug ("vazio = gerado do nome") também fica de fora: não pode virar nulo.
- **Atenção — o "padrão" da garantia (achado da revisão Opus do #236):** o **Prazo de despacho** tem padrão de verdade (`shipping.default_lead_time_days`) e volta a ele. Já a **Garantia** NÃO tem texto padrão por produto: a página do produto só mostra a linha "Garantia: …" quando o campo tem texto (`product-view.tsx`, `catalog.service.ts`); a política de garantia da loja vive na página de políticas. Por isso, esvaziar a garantia **tira a linha da página do produto** (vale a política da loja) — o rótulo da tela foi corrigido para dizer isso. **Pergunta ao dono:** se ele quer um texto padrão que apareça em todo produto sem garantia própria, é um item novo (configuração `products.default_warranty_text` aplicada em `getPublicProductPage`, com teste).
- **Falhas:** envio que não traz o campo (outra aba) não limpa; produto na loja continua passando por `product.edit_live` (step-up
  e checagem de texto provisório). A auditoria já registra o antes/depois (`product.updated`).
- **Rollback:** reverter o commit; o valor limpo é recuperável pelo histórico de auditoria (antes/depois).

## 2. Editar o rótulo de uma opção de venda (aba Venda) — implementado

- Em cada opção, "Renomear" (um `<details>`, abre por clique/toque/teclado — nada de hover) → `renameOfferAction` →
  `updateOffer(u, offerId, { label })`. O serviço já aceitava só o rótulo: checa texto provisório em produto na loja e audita
  `product.offer.updated` com antes/depois.
- **Não mexe** em preço, unidades, mínimo, estoque, ordem nem ativação (o patch só leva `label`; teste compara a linha inteira antes/depois).
- Anti-IDOR: a opção tem de pertencer ao produto da tela. RBAC: `products.write` (sem escrita, recusado). Sem step-up, no mesmo nível de
  criar/desativar/mover opção (`offer.add`, `offer.toggle`, `offer.order`): é texto de exibição; chave nova `offer.rename` no catálogo de
  ações (painel de impacto na aba Venda).
- **Impacto:** o rótulo aparece na página do produto, no carrinho e no título do item do Google Shopping ("Nome — rótulo"); pedidos já
  feitos guardam o rótulo da época (`offerLabelSnapshot`).
- **Rollback:** renomear de volta (o histórico guarda o rótulo antigo) ou reverter o commit.

## 3. Editar o código (SKU) — NÃO implementado; proposta

**Por que não:** o SKU é imutável **por decisão de arquitetura e por regra do banco**: o trigger `products_sku_immutable`
(`prisma/migrations/20260917180001_domain_rules`) recusa qualquer `UPDATE` que mude `products.sku` ("SKU canônico é imutável. Use
product_aliases."), o schema de edição não aceita `sku` e `docs/03-funcionalidades/admin-produtos.md` registra "SKU só na criação".
Soltar isso exige **migration que enfraquece uma trava de integridade** (timestamp coordenado, rollback ensaiado, revisão independente
forte) — e o SKU é: o `id` do item no Google Shopping (`SKU` ou `SKU-pacote`, `merchant-feed.ts`), o elo com os anúncios do Mercado
Livre (`externalSku` × `sku`, `skuMismatch`), a chave de cada linha da planilha de produtos e o `skuSnapshot` dos pedidos. Para produto
**publicado** o risco é alto (o Google trata o item como novo e perde histórico; o vínculo com o ML quebra). Pela orientação da
coordenação ("se o risco for alto, proponha"), **proponho em vez de implementar**.

- **Caminho sem migration para o caso real do dono ("KIT-PCB-P39-PENDENTE", rascunho):** o item 2 da fila aprovada, **"Criar produto
  parecido"**, já exige SKU novo. Ele resolve o caso: cria o rascunho com o SKU certo, copiando textos, forma de venda, medidas e opções,
  e o rascunho antigo é arquivado. Nada externo conhecia o código antigo (rascunho).
- **Caminho com migration (só se o dono insistir):** trigger passa a permitir a troca **somente** quando `status = 'draft'` e não existe
  `order_items`, `quote_items`, `marketplace_listings`, `marketplace_listing_variants` nem `channel_order_items` ligados ao produto; ação
  com step-up (`product.sku_change`), formato `skuSchema`, UNIQUE do banco como rede de segurança, auditoria antes/depois. Para produto
  publicado: SKU antigo como alias redirecionado, item novo no Google e antigo retirado, anúncios do ML revinculados por `productId`,
  aviso na planilha — um item próprio, com revisão forte. **Numero de migration e risco novo (R-xx): pedir reserva à coordenação.**
- Um teste (`tests/db/painel-correcoes-produto.test.ts`) fixa o estado atual: a tela não oferece troca e o banco a recusa.

## 4. `mpn` no feed do Merchant para os receivers NovaStar — implementado

- O modelo está no **nome** do produto ("… DH7508-S …"); não existe campo próprio. Para não criar coluna/migration, o feed extrai o modelo do nome
  **só** quando a marca é NovaStar, o nome indica a placa receptora ("receiv…"/"receptora") e casa `DHnnnn` ou `MRVnnn` (com sufixo `-X` opcional, modelo
  inteiro: "DH7508-SX" não vira "DH7508"): DH7508-S, DH7512-S, MRV208-N, MRV412 (`novastarMpn`, `src/modules/seo/merchant-feed.ts`). Em maiúsculas.
  Com marca + `mpn`, o item deixa de mandar `identifier_exists=no` (o Google passa a ter um identificador). Sem casar, nada muda. **Kit/pacote não leva `mpn`**
  (um produto-kit com oferta de 1 pacote iria como se fosse a placa avulsa pelo preço de várias, sem `is_bundle`) e produto que só cita o modelo ("cabo compatível com DH7508-S") também não.
- **Risco:** só o XML do feed; sem dinheiro, sem página. **Rollback:** reverter o commit; o feed volta a mandar `identifier_exists=no`.
- Limite conhecido: renomear o produto tirando o modelo do nome também tira o `mpn`. A solução definitiva é um campo "Modelo (MPN)" no
  cadastro (migration aditiva) — proposta para o item de SEO/feed.

## Testes
`src/modules/products/__tests__/clearable-fields.test.ts` (reproduz o bug) · `tests/db/painel-correcoes-produto.test.ts` ·
`src/modules/seo/__tests__/merchant-feed.test.ts` · `config/__tests__/admin-action-impact.test.ts` (chave `offer.rename` com tela) ·
`tests/e2e/painel-correcoes.spec.ts` (telas, 1440 e 390).
