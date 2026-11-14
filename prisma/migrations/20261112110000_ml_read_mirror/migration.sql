-- Mercado Livre, Etapa 1 — PR E1-b "Ver anúncios e vendas no painel" (docs/03-funcionalidades/MERCADO_LIVRE_INTEGRACAO.md §6.3 e §20).
-- ADITIVA: 4 tabelas novas e 5 colunas nulas/com padrão em marketplace_listings. Tudo é DADO EXTERNO lido do ML (espelho): nada
-- aqui é estoque físico, preço do site, pedido da loja ou dinheiro registrado no Financeiro. Rollback: docs/rollback/20261112110000_ml_read_mirror.down.sql

-- dado externo do anúncio
ALTER TABLE "marketplace_listings"
  ADD COLUMN "logistic_type" TEXT,
  ADD COLUMN "listing_type" TEXT,
  ADD COLUMN "user_product_id" TEXT,
  ADD COLUMN "family_id" TEXT,
  ADD COLUMN "has_variations" BOOLEAN NOT NULL DEFAULT false;

-- variação (ou a "variação única" do anúncio sem variações: variation_key = ''). Unidade de vínculo e, na Etapa 2, de estoque.
CREATE TABLE "marketplace_listing_variants" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "listing_id" UUID NOT NULL,
  "external_variation_id" TEXT,
  "variation_key" TEXT NOT NULL,
  "user_product_id" TEXT,
  "seller_sku" TEXT,
  "seller_custom_field" TEXT,
  "sku_mismatch" BOOLEAN NOT NULL DEFAULT false,
  "attributes_label" TEXT,
  "external_price_cents" INTEGER,
  "external_stock" INTEGER,
  "external_stock_is_exact" BOOLEAN,
  "logistic_type" TEXT,
  "stock_locations" JSONB,
  "product_id" UUID,
  "offer_id" UUID,
  "needs_review" BOOLEAN NOT NULL DEFAULT true,
  "last_synced_at" TIMESTAMPTZ,
  "raw_min" JSONB,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketplace_listing_variants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketplace_listing_variants_key_shape" CHECK ("variation_key" = '' OR "variation_key" ~ '^[0-9]{1,20}$'),
  CONSTRAINT "marketplace_listing_variants_stock_nonneg" CHECK ("external_stock" IS NULL OR "external_stock" >= 0)
);
CREATE UNIQUE INDEX "marketplace_listing_variants_listing_id_variation_key_key" ON "marketplace_listing_variants"("listing_id", "variation_key");
CREATE INDEX "marketplace_listing_variants_product_id_idx" ON "marketplace_listing_variants"("product_id");
CREATE INDEX "marketplace_listing_variants_seller_sku_idx" ON "marketplace_listing_variants"("seller_sku");
ALTER TABLE "marketplace_listing_variants" ADD CONSTRAINT "marketplace_listing_variants_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "marketplace_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "marketplace_listing_variants" ADD CONSTRAINT "marketplace_listing_variants_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "marketplace_listing_variants" ADD CONSTRAINT "marketplace_listing_variants_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- espelho do PEDIDO do ML (estado atual). Dinheiro em centavos; NULL = DESCONHECIDO, nunca zero (§5.8). O dinheiro das vendas do ML
-- fica no ML: esta tabela não cobra, não estorna e não entra sozinha no Financeiro (autoRegisterSales = false — D-4, PR E1-c).
CREATE TABLE "marketplace_orders" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "channel_id" UUID NOT NULL,
  "external_order_id" TEXT NOT NULL,
  "pack_id" TEXT,
  "status" TEXT NOT NULL,
  "status_detail" TEXT,
  "shipping_id" TEXT,
  "logistic_type" TEXT,
  "buyer_ref" JSONB,
  "items_gross_cents" INTEGER,
  "buyer_shipping_cents" INTEGER,
  "seller_shipping_cents" INTEGER,
  "refunded_cents" INTEGER,
  "discounts" JSONB,
  "settlement_status" TEXT NOT NULL DEFAULT 'unknown',
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "ordered_at" TIMESTAMPTZ NOT NULL,
  "paid_at" TIMESTAMPTZ,
  "external_updated_at" TIMESTAMPTZ NOT NULL,
  "last_fetched_at" TIMESTAMPTZ NOT NULL,
  "channel_order_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketplace_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketplace_orders_external_id_shape" CHECK ("external_order_id" ~ '^[0-9]{1,20}$'),
  CONSTRAINT "marketplace_orders_settlement" CHECK ("settlement_status" IN ('unknown', 'matched', 'mismatch'))
);
CREATE UNIQUE INDEX "marketplace_orders_channel_id_external_order_id_key" ON "marketplace_orders"("channel_id", "external_order_id");
CREATE INDEX "marketplace_orders_pack_id_idx" ON "marketplace_orders"("pack_id");
CREATE INDEX "marketplace_orders_status_ordered_at_idx" ON "marketplace_orders"("status", "ordered_at");
ALTER TABLE "marketplace_orders" ADD CONSTRAINT "marketplace_orders_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "sales_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "marketplace_orders" ADD CONSTRAINT "marketplace_orders_channel_order_id_fkey" FOREIGN KEY ("channel_order_id") REFERENCES "channel_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "marketplace_order_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "marketplace_order_id" UUID NOT NULL,
  "external_item_id" TEXT NOT NULL,
  "external_variation_id" TEXT,
  "seller_sku" TEXT,
  "title" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price_cents" INTEGER NOT NULL,
  "sale_fee_cents" INTEGER,
  "variant_id" UUID,
  "shipment_logistic_type" TEXT,
  CONSTRAINT "marketplace_order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketplace_order_items_qty_pos" CHECK ("quantity" > 0)
);
CREATE INDEX "marketplace_order_items_marketplace_order_id_idx" ON "marketplace_order_items"("marketplace_order_id");
ALTER TABLE "marketplace_order_items" ADD CONSTRAINT "marketplace_order_items_marketplace_order_id_fkey" FOREIGN KEY ("marketplace_order_id") REFERENCES "marketplace_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "marketplace_order_items" ADD CONSTRAINT "marketplace_order_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "marketplace_listing_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- cursores dos ticks do worker-ml (sem sleep: espera é dado — §5.2)
CREATE TABLE "marketplace_sync_state" (
  "channel_id" UUID NOT NULL,
  "orders_cursor" TIMESTAMPTZ,
  "listings_cursor" JSONB,
  "last_scan_at" TIMESTAMPTZ,
  "last_orders_poll_at" TIMESTAMPTZ,
  "last_missed_feeds_at" TIMESTAMPTZ,
  "next_attempt_at" TIMESTAMPTZ,
  "last_error" TEXT,
  -- r228 M-2: busca de pedidos que não terminou num tick (continua no próximo com o mesmo "from" e este offset)
  "orders_from" TIMESTAMPTZ,
  "orders_offset" INTEGER,
  CONSTRAINT "marketplace_sync_state_pkey" PRIMARY KEY ("channel_id")
);
ALTER TABLE "marketplace_sync_state" ADD CONSTRAINT "marketplace_sync_state_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "sales_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
