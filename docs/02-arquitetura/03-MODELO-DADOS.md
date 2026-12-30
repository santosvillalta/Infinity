# 03 — Modelo de dados

> [Índice da documentação](../README.md) › **Arquitetura**

> PostgreSQL 16 + Prisma. Convenções: PK `uuid`; dinheiro em **centavos (int)**; `created_at`/`updated_at` em todas; `deleted_at` (soft delete) nas tabelas de catálogo e clientes; **nunca** apagar pedidos/pagamentos/movimentos. Nomes de tabela em `snake_case` plural; enums **persistidos** definidos uma única vez em `schema.prisma`; `config/*.ts` importa os tipos de `@prisma/client` (ver `00-RECONCILIACAO.md` R3).

---

## 1. Mapa de entidades

```
IDENTIDADE      users ─< user_roles >─ roles ─< role_permissions >─ permissions
                customers ─< addresses · customers ─< consents

CATÁLOGO        categories(árvore) ─< products >─ brands
                products ─< product_images · products ─< product_attribute_values >─ attributes
                products ─< product_aliases           (GTIN, códigos antigos, títulos)
                products ─< product_offers            (packs/unidades vendidas no site)
                products ─< bundle_items >─ products  (BOM; o kit é um product com kind=bundle)

PREÇO/CUSTO     product_costs · channel_prices · price_tiers · promotions · promotion_items · coupons · price_history · bulk_operations

ESTOQUE         inventory_movements · stock_reservations  (stock_on_hand/reserved/available derivados)

VENDA           carts ─< cart_items · orders ─< order_items · orders ─< payments ─< payment_transactions
                orders ─< shipments · shipping_methods · shipping_rules · coupon_redemptions

ORÇAMENTO       quotes ─< quote_items

CANAIS          sales_channels ─< marketplace_listings · sales_channels ─< channel_fee_rules
                sales_channels ─< channel_orders ─< channel_order_items

SISTEMA         settings · integrations · audit_logs · jobs · webhook_inbox · imports · import_rows
```

## 2. Identidade e acesso

- **users** `(id, email UQ, password_hash, name, is_active, last_login_at)`
- **roles** `(id, code UQ [admin|financeiro|estoque|atendimento], name)` · **permissions** `(id, code UQ)` · **role_permissions** `(role_id, permission_id)` PK composta · **user_roles** `(user_id, role_id)`. Seed vem de `config/roles.ts`.
- **customers** `(id, email UQ, password_hash null, name, phone, document null, document_type null [cpf|cnpj], company_name null, is_guest)`
- **addresses** `(id, customer_id FK, label, recipient, zip char(8), street, number, complement, district, city, state char(2), is_default)`
- **consents** `(id, customer_id FK, kind [privacy|marketing|cookies], version, accepted_at, ip)` — LGPD.

## 3. Catálogo

### products
| campo | tipo | notas |
|---|---|---|
| id | uuid PK | |
| kind | enum `simple, bundle` | bundle = kit com BOM |
| sku | text UQ | **canônico**, controlado pelo sistema, imutável |
| gtin | text UQ null | |
| name, slug UQ | text | slug para `/p/{slug}` |
| short_description, description_html, technical_html | text | HTML sanitizado |
| category_id FK, brand_id FK null | | |
| base_unit | enum `un, kit, m, kg` | unidade em que o **estoque** é contado (pixel → `un`) |
| status | enum `draft, active, inactive, archived` | só `active` é público |
| sale_mode | enum `direct, quote, both` | |
| weight_grams, height_mm, width_mm, length_mm | int null | por **unidade base**; obrigatórios para ativar venda direta |
| origin | text null | nacional/importado |
| lead_time_days | int null | null → `settings.shipping.default_lead_time_days` |
| warranty_text, return_policy_text | text null | null → textos globais |
| stock_min | int | alerta |
| allow_backorder | bool | |
| is_featured | bool | |
| seo_title, seo_description, seo_keywords, canonical_url | text | |
| search_vector | tsvector gerado | GIN; `pg_trgm` em `name`, `sku` |
| data_completeness | jsonb | cache: `{cost:false,images:false,dimensions:false,title:false}` para alertas no painel |

### product_offers (o que o cliente escolhe no site)
| campo | tipo | notas |
|---|---|---|
| id | uuid PK | |
| product_id | uuid FK | |
| label | text | "100 unidades", "1.000 unidades", "Unidade" |
| pack_qty | int | unidades base por oferta (100, 500, 1000, 1) |
| min_qty, qty_step | int | quantidade mínima e passo |
| is_default, is_active, sort_order | | |
| UQ | (product_id, pack_qty) | |

Preço da oferta vem de `channel_prices` (canal `site`), nunca hard-coded na oferta.

### bundle_items (BOM)
`(bundle_product_id FK, component_product_id FK, quantity int)` PK composta. Regras em `bundles.service`: custo do bundle = Σ custo vigente dos componentes × qtd (`NULL` se algum componente sem custo); estoque disponível do bundle = `min(floor(available_componente / qtd))` quando `bundles.stock_mode = 'from_components'`, ou estoque próprio quando `'own'` (campo `products.bundle_stock_mode`).

### product_aliases
`(alias text PK, product_id FK null, offer_id FK null, source enum [spreadsheet, mercado_livre, legacy_sku, gtin, title, manual], status enum [resolved, ambiguous, pending_confirmation], candidate_product_ids uuid[], note)`. Só aliases `resolved` resolvem importações; `ambiguous` exige escolha humana (R6). Um alias pode apontar para uma **oferta** (ex.: `8806096037775` → `PIX-P39-OUT`, pack 100) para que o importador saiba converter quantidade e custo por pacote.

### categories / brands / product_images / attributes / product_attribute_values
Iguais à v1: categorias em árvore com slug, SEO e ordem; marcas com slug; imagens ordenadas com `is_primary`; atributos tipados (`text|number|boolean|select`) com `is_filterable`.

## 4. Preços e custos

- **product_costs** `(id, product_id FK, unit_cost_cents, valid_from, valid_to null, source [spreadsheet|manual|purchase|bundle_calc], note, created_by FK users null, import_id FK null)`. Custo por **unidade base**. Vigente = maior `valid_from ≤ data` com `valid_to` nulo ou futuro. Uma venda antiga sempre usa o custo da sua data (`order_items.unit_cost_snapshot_cents`).
- **channel_prices** `(id, channel_id FK, product_id FK, offer_id FK null, regular_price_cents, promo_price_cents null, promo_starts_at, promo_ends_at, wholesale_price_cents null, wholesale_min_qty null, is_active)`. Unicidade com `offer_id` nulo exige **dois índices únicos parciais** (R2): `(channel_id, product_id) WHERE offer_id IS NULL` e `(channel_id, offer_id) WHERE offer_id IS NOT NULL`; trigger garante que `offer_id` pertence a `product_id`. É aqui que "preço normal / promocional / atacado / por canal" ficam separados.
- **price_tiers** `(id, channel_price_id FK, min_qty, unit_price_cents)` — descontos progressivos.
- **promotions** `(id, name, type [percent|fixed], value, starts_at, ends_at, is_active, scope [all|category|products], category_id null)` + **promotion_items** `(promotion_id, product_id)`. Nunca alteram `channel_prices`; `pricing.service.resolvePrice()` aplica em runtime.
- **coupons** `(id, code UQ, type [percent|fixed|free_shipping], value, min_subtotal_cents, max_uses, max_uses_per_customer, starts_at, ends_at, is_active)` + **coupon_redemptions** `(coupon_id, order_id, customer_id, redeemed_at)`.
- **price_history** `(id, product_id FK, offer_id null, channel_id FK, field [regular|promo|wholesale|tier], old_cents, new_cents, changed_by FK users null, changed_at, reason [manual|bulk|import|promotion|sync], bulk_operation_id null)` — gravado por trigger/serviço em toda alteração de `channel_prices`/`price_tiers`.
- **bulk_operations** (Fase 2) `(id, kind, filter jsonb, preview jsonb, status [previewed|applied|reverted], applied_at, applied_by)`.

## 5. Estoque

- **inventory_movements** `(id, product_id FK, type enum [in, out, adjustment, sale, cancellation, return, loss, inventory_count, import, bundle_assembly], quantity int (≠ 0, em unidade base), reference_type, reference_id, note, created_by FK users null, created_at)`. **Fonte da verdade.** `stock_on_hand = Σ quantity`.
- **stock_reservations** `(id, product_id FK, order_id FK, quantity, status [active|consumed|released], expires_at)`. `reserved = Σ active`; `available = on_hand − reserved`. Job `expire-reservations` libera pedidos não pagos após `config/checkout.ts: reservationTtlMinutes`.
- **Concorrência (R5):** `inventory.service.reserve()` abre transação, faz `SELECT … FROM products WHERE id = $1 FOR UPDATE`, recalcula `available` com movimentos + reservas ativas **dentro da transação** e só então insere a reserva; caso contrário lança `InsufficientStockError`. Nunca decide pelos caches.
- Cache: `products.stock_on_hand_cached`, `stock_reserved_cached`, recalculados por trigger após insert em `inventory_movements`/`stock_reservations` (nunca editados à mão).
- Preparação multi-canal: `marketplace_listings.stock_policy` (`shared|fixed`) e `stock_offset` definem quanto do `available` o canal pode anunciar; sincronização real só na Etapa 20 e sempre com confirmação.

## 6. Carrinho, pedidos, pagamentos, envios

- **carts** `(id, customer_id FK null, session_token UQ, coupon_code null, shipping_zip null, selected_shipping jsonb null, expires_at, last_order_id null)` (o último pedido feito deste carrinho, sem chave estrangeira: reconhece o mesmo envio repetido — R-231) · **cart_items** `(cart_id, product_id, offer_id, quantity)` PK composta. Sem preço no carrinho.
- **orders** `(id, number bigint UQ seq, channel_id FK, customer_id FK, status enum [awaiting_payment, paid, preparing, shipped, delivered, cancelled, refunded], subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents, coupon_code null, customer_snapshot jsonb, shipping_address jsonb, shipping_selected jsonb, notes_customer, notes_internal, placed_at, paid_at, shipped_at, delivered_at, cancelled_at)`. Check: `total = subtotal − discount + shipping + tax`.
- **order_items** `(id, order_id FK, product_id FK, offer_id FK null, sku_snapshot, name_snapshot, pack_qty_snapshot, quantity, base_units (= quantity × pack_qty), unit_price_cents, discount_cents, total_cents, unit_cost_snapshot_cents null)`.
- **payments** `(id, order_id FK, gateway, method [pix|credit_card|debit_card|boleto], status enum [pending, in_analysis, approved, rejected, cancelled, refunded, partially_refunded, chargeback], amount_cents, installments, external_id UQ, gateway_fee_cents null, net_cents null, pix_qr_code, pix_qr_base64, pix_expires_at, boleto_url, boleto_barcode, card_brand null, card_last4 null)`. **Nunca** número completo de cartão nem CVV — o Brick tokeniza no navegador.
- **payment_transactions** `(id, payment_id FK, kind [create|webhook|poll|refund|cancel], external_event_id UQ null, status_before, status_after, amount_cents null, raw jsonb, occurred_at)` — trilha completa de cada pagamento.
- **shipping_methods** `(id, provider, service_code, display_name, is_active, sort_order, config jsonb)` · **shipping_rules** (Fase 2) `(id, name, type [free_above|free_region|product_override|surcharge], conditions jsonb, effect jsonb, priority, is_active)`.
- **shipments** `(id, order_id FK, provider, service_name, tracking_code, label_url, cost_cents (interno), status [pending, label_created, posted, in_transit, delivered, returned, lost], events jsonb, posted_at, delivered_at)`.

## 7. Orçamentos

- **quotes** `(id, number bigint UQ, customer_id FK null, name, email, phone, company, document null, zip, message, status enum [new, in_progress, sent, accepted, rejected, expired, converted], source [site|whatsapp|manual], discount_cents, shipping_cents null, total_cents null, valid_until, admin_notes, sent_at, converted_order_id FK null)`.
- **quote_items** `(id, quote_id FK, product_id FK null, offer_id null, description, quantity, unit_price_cents null, total_cents null)`.
Conversão em pedido (`quotes.service.convertToOrder`) cria `orders` com canal `site` e origem `quote`.
- **portfolio_cases** `(id, slug UQ, panel_type, kind [repair|preventive], problem, solution, status [draft|published], sort_order, published_at (só quando publicado), version, created_by, updated_by)` + **portfolio_media** `(id, case_id FK RESTRICT, phase [before|after], content_type [image/jpeg|image/png|image/webp|video/mp4], storage_key UQ, poster_key UQ (só vídeo), bytes, poster_bytes, width, height, duration_ms (só vídeo, ≤ 60 s), alt, sort_order)` — Trabalhos (portfólio de manutenção, migration `20261029090000_portfolio`): sem dado de cliente; arquivos no armazenamento PRIVADO; tetos repetidos em CHECK. Desenho e rollback: [`TRABALHOS_E_MANUTENCAO.md`](../03-funcionalidades/TRABALHOS_E_MANUTENCAO.md).
- **product_videos** `(id, product_id FK RESTRICT, storage_key UQ [product-videos/<produto>/<uuid>.mp4], poster_key UQ, bytes ≤ 20 MB, poster_bytes ≤ 2 MB, width, height, duration_ms 1..60000, alt ≤ 160, sort_order, created_at)` — vídeos da galeria da página do produto (Arq 52, migration `20261222120000_product_videos`, só aditiva). **À parte de `product_images`** de propósito: foto de produto alimenta feed/JSON-LD/vitrines/Mercado Livre e o vídeo não entra em nenhum. Arquivo e capa no armazenamento privado; ver [`VIDEO_NO_PRODUTO.md`](../03-funcionalidades/VIDEO_NO_PRODUTO.md).

## 8. Canais de venda

- **sales_channels** `(id, code UQ [site|mercado_livre], name, is_active, adapter, config jsonb (não-sensível), sync_price_enabled, sync_stock_enabled)`.
- **channel_fee_rules** `(id, channel_id FK, name, fee_percent, fee_fixed_cents, min_order_cents null, valid_from)` — estimativa; o valor real vem do canal e prevalece.
- **marketplace_listings** `(id, channel_id FK, product_id FK, offer_id FK null, external_id UQ por canal, external_sku, external_title, external_price_cents, external_promo_price_cents, external_stock, external_status, sku_mismatch bool, title_incomplete bool, stock_policy [shared|fixed], stock_offset, last_synced_at, last_error, raw jsonb)`.
- **channel_orders** `(id, channel_id FK, external_order_id, ordered_at, buyer_snapshot jsonb, status, gross_cents, imported_from [spreadsheet|api], import_id FK null)` UQ `(channel_id, external_order_id)`.
- **channel_order_items** `(id, channel_order_id FK, product_id FK null, offer_id null, external_sku, external_line_ref ("-A"), quantity, base_units, unit_price_cents, marketplace_fee_cents, shipping_cost_cents **(pode ser negativo)**, tax_cents, unit_cost_snapshot_cents null)`.

## 9. Financeiro — views (sem tabelas próprias)

```sql
-- linha unificada de venda (site ∪ marketplace)
v_sale_lines: channel_code, order_ref, ordered_at, week_start (segunda), product_id,
              quantity, base_units, revenue_cents, cost_cents (NULL se sem custo),
              channel_fee_cents (ML) , gateway_fee_cents (site), shipping_cost_cents, tax_cents
-- lucro = revenue − cost − channel_fee − gateway_fee − shipping_cost − tax ; margem = lucro/revenue (NULL se cost NULL)
v_orders_summary   (1 linha por pedido distinto)      → nº de pedidos, ticket médio correto
v_weekly_kpis      (por canal × semana)               → reproduz a aba KPI, com pedidos ≠ itens
v_product_performance, v_low_stock, v_products_without_cost, v_channel_comparison
```
`week_start` é sempre calculado por `lib/dates.ts: weekStart()` e, no SQL, `date_trunc('week', ts AT TIME ZONE 'America/Sao_Paulo')` (Postgres já inicia na segunda).

## 10. Sistema

- **settings** `(key PK, value jsonb, type, group, label, description, is_secret=false, updated_by, updated_at)`. Chaves iniciais: `store.name, store.cnpj, store.address, store.origin_zip, store.phone, store.whatsapp_number, store.email, finance.tax_regime, finance.tax_rate, finance.currency, shipping.default_lead_time_days, shipping.fallback_enabled, checkout.min_order_cents, policies.warranty_html, policies.returns_html, seo.default_title, analytics.ga4_id`. Valores provisórios seguem o padrão `[CONFIGURAR_*]`.
- **integrations** `(id, provider UQ, kind, is_enabled, config_encrypted bytea, status, last_checked_at, last_error)` — tokens OAuth (Melhor Envio, ML) cifrados com `APP_ENCRYPTION_KEY`.
- **audit_logs** `(id, actor_type [user|customer|system], actor_id, action, entity_type, entity_id, before jsonb, after jsonb, ip, user_agent, created_at)`.
- **jobs** `(id, type, payload jsonb, status, attempts, run_at, locked_at, last_error)` · **webhook_inbox** `(id, provider, external_id UQ, headers jsonb, body jsonb, signature_valid, received_at, processed_at, error)`.
- **imports** `(id, kind [catalog|costs|ml_sales|products_csv|ml_listings], file_name, mapping jsonb, status [validating|validated|applied|failed|rolled_back], summary jsonb (inclui `created: {products[], costs[], channel_orders[], movements[]}` para rollback — R7), applied_at, rolled_back_at, created_by)` + **import_rows** `(import_id, row_number, status [ok|warning|error], field, problem, suggestion, resolved_product_id null, alias_used null, payload jsonb)` — o relatório pedido no item 39 é uma consulta nesta tabela.

## 11. Integridade e índices

UQ: `products.sku/slug/gtin`, `(product_id, pack_qty)`, `channel_prices` (dois índices parciais, R2), `(channel_id, external_id)`, `(channel_id, external_order_id)`, `orders.number`, `payments.external_id`, `coupons.code`, `product_aliases.alias`.
FKs `RESTRICT` em tudo com histórico financeiro. Checks: `quantity <> 0` em movimentos; `pack_qty >= 1`; totais do pedido; **nenhum check** `shipping_cost >= 0` em `channel_order_items`. Triggers: caches de estoque; `price_history`; `data_completeness`.

## 12. Seed (Etapa 5)

Papéis/permissões; usuário `admin` (senha via `SEED_ADMIN_PASSWORD`); categorias (Painéis LED, Módulos/PCB, Pixels/Lâmpadas, Placas receptoras, Controladoras, Processadoras, Fontes, Cabos, Conectores, Componentes eletrônicos, Kits de manutenção, Insumos de manutenção, Acessórios, Instalação, Outros); atributos (pitch, indoor/outdoor, tensão, compatibilidade); marcas (`Novastar`, `[CONFIRMAR_MARCA_DH]`); canais `site` e `mercado_livre`; `channel_fee_rules` ML ≈ 16 % (estimativa das linhas da planilha); `settings` com placeholders; os 14 produtos canônicos de `01-ANALISE-DADOS.md` em `draft`, suas ofertas, aliases e anúncios (`marketplace_listings`) com preço/estoque **externos** conforme os prints; custos dos 5 SKUs via `import-costs.ts`.
