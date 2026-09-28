-- GERADO por scripts/dev/gen-init-sql.py a partir de prisma/schema.prisma (Etapa 4).
-- Regras de domínio (índices parciais, checks, triggers, views) estão na migration seguinte.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE TYPE "ProductKind" AS ENUM ('simple', 'bundle');
CREATE TYPE "ProductStatus" AS ENUM ('draft', 'active', 'inactive', 'archived');
CREATE TYPE "SaleMode" AS ENUM ('direct', 'quote', 'both');
CREATE TYPE "BaseUnit" AS ENUM ('un', 'kit', 'm', 'kg');
CREATE TYPE "BundleStockMode" AS ENUM ('from_components', 'own');
CREATE TYPE "AliasSource" AS ENUM ('spreadsheet', 'mercado_livre', 'legacy_sku', 'gtin', 'title', 'manual');
CREATE TYPE "AliasStatus" AS ENUM ('resolved', 'ambiguous', 'pending_confirmation');
CREATE TYPE "AttributeType" AS ENUM ('text', 'number', 'boolean', 'select');
CREATE TYPE "CostSource" AS ENUM ('spreadsheet', 'manual', 'purchase', 'bundle_calc');
CREATE TYPE "PriceField" AS ENUM ('regular', 'promo', 'wholesale', 'tier');
CREATE TYPE "PriceChangeReason" AS ENUM ('manual', 'bulk', 'import', 'promotion', 'sync');
CREATE TYPE "PromotionType" AS ENUM ('percent', 'fixed');
CREATE TYPE "PromotionScope" AS ENUM ('all', 'category', 'products');
CREATE TYPE "CouponType" AS ENUM ('percent', 'fixed', 'free_shipping');
CREATE TYPE "MovementType" AS ENUM ('in_', 'out', 'adjustment', 'sale', 'cancellation', 'return_', 'loss', 'inventory_count', 'import', 'bundle_assembly');
CREATE TYPE "ReservationStatus" AS ENUM ('active', 'consumed', 'released');
CREATE TYPE "OrderStatus" AS ENUM ('awaiting_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'refunded');
CREATE TYPE "PaymentMethod" AS ENUM ('pix', 'credit_card', 'debit_card', 'boleto');
CREATE TYPE "PaymentStatus" AS ENUM ('pending', 'in_analysis', 'approved', 'rejected', 'cancelled', 'refunded', 'partially_refunded', 'chargeback');
CREATE TYPE "PaymentTxKind" AS ENUM ('create', 'webhook', 'poll', 'refund', 'cancel');
CREATE TYPE "ShipmentStatus" AS ENUM ('pending', 'label_created', 'posted', 'in_transit', 'delivered', 'returned', 'lost');
CREATE TYPE "QuoteStatus" AS ENUM ('new_', 'in_progress', 'sent', 'accepted', 'rejected', 'expired', 'converted');
CREATE TYPE "QuoteSource" AS ENUM ('site', 'whatsapp', 'manual');
CREATE TYPE "ChannelCode" AS ENUM ('site', 'mercado_livre');
CREATE TYPE "StockPolicy" AS ENUM ('shared', 'fixed');
CREATE TYPE "ImportedFrom" AS ENUM ('spreadsheet', 'api');
CREATE TYPE "ImportKind" AS ENUM ('catalog', 'costs', 'ml_sales', 'products_csv', 'ml_listings');
CREATE TYPE "ImportStatus" AS ENUM ('validating', 'validated', 'applied', 'failed', 'rolled_back');
CREATE TYPE "ImportRowStatus" AS ENUM ('ok', 'warning', 'error');
CREATE TYPE "ActorType" AS ENUM ('user', 'customer', 'system');
CREATE TYPE "JobStatus" AS ENUM ('queued', 'running', 'done', 'failed');
CREATE TYPE "SettingType" AS ENUM ('string', 'number', 'boolean', 'json', 'money');
CREATE TYPE "ConsentKind" AS ENUM ('privacy', 'marketing', 'cookies');
CREATE TYPE "DocumentType" AS ENUM ('cpf', 'cnpj');

CREATE TABLE "users" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "email" text NOT NULL UNIQUE,
  "password_hash" text NOT NULL,
  "name" text NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "last_login_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);

CREATE TABLE "roles" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "code" text NOT NULL UNIQUE,
  "name" text NOT NULL
);

CREATE TABLE "permissions" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "code" text NOT NULL UNIQUE
);

CREATE TABLE "role_permissions" (
  "role_id" uuid NOT NULL,
  "permission_id" uuid NOT NULL,
  PRIMARY KEY ("role_id", "permission_id")
);

CREATE TABLE "user_roles" (
  "user_id" uuid NOT NULL,
  "role_id" uuid NOT NULL,
  PRIMARY KEY ("user_id", "role_id")
);

CREATE TABLE "customers" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "email" text NOT NULL UNIQUE,
  "password_hash" text,
  "name" text NOT NULL,
  "phone" text,
  "document" text,
  "document_type" "DocumentType",
  "company_name" text,
  "is_guest" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL,
  "deleted_at" timestamptz
);

CREATE TABLE "addresses" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "customer_id" uuid NOT NULL,
  "label" text,
  "recipient" text NOT NULL,
  "zip" char(8) NOT NULL,
  "street" text NOT NULL,
  "number" text NOT NULL,
  "complement" text,
  "district" text NOT NULL,
  "city" text NOT NULL,
  "state" char(2) NOT NULL,
  "is_default" boolean NOT NULL DEFAULT false
);
CREATE INDEX "addresses_customer_id_idx" ON "addresses" ("customer_id");

CREATE TABLE "consents" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "customer_id" uuid NOT NULL,
  "kind" "ConsentKind" NOT NULL,
  "version" text NOT NULL,
  "accepted_at" timestamptz NOT NULL DEFAULT now(),
  "ip" text
);

CREATE TABLE "categories" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "parent_id" uuid,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "description" text,
  "image_url" text,
  "sort_order" integer NOT NULL DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true,
  "seo_title" text,
  "seo_description" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL,
  "deleted_at" timestamptz
);

CREATE TABLE "brands" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "logo_url" text,
  "is_active" boolean NOT NULL DEFAULT true,
  "needs_review" boolean NOT NULL DEFAULT false
);

CREATE TABLE "products" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "kind" "ProductKind" NOT NULL DEFAULT 'simple',
  "sku" text NOT NULL UNIQUE,
  "gtin" text UNIQUE,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "short_description" text,
  "description_html" text,
  "technical_html" text,
  "category_id" uuid,
  "brand_id" uuid,
  "base_unit" "BaseUnit" NOT NULL DEFAULT 'un',
  "status" "ProductStatus" NOT NULL DEFAULT 'draft',
  "sale_mode" "SaleMode" NOT NULL DEFAULT 'both',
  "weight_grams" integer,
  "height_mm" integer,
  "width_mm" integer,
  "length_mm" integer,
  "origin" text,
  "lead_time_days" integer,
  "warranty_text" text,
  "return_policy_text" text,
  "stock_min" integer NOT NULL DEFAULT 0,
  "allow_backorder" boolean NOT NULL DEFAULT false,
  "bundle_stock_mode" "BundleStockMode" NOT NULL DEFAULT 'from_components',
  "is_featured" boolean NOT NULL DEFAULT false,
  "needs_review" boolean NOT NULL DEFAULT false,
  "seo_title" text,
  "seo_description" text,
  "seo_keywords" text,
  "canonical_url" text,
  "stock_on_hand_cached" integer NOT NULL DEFAULT 0,
  "stock_reserved_cached" integer NOT NULL DEFAULT 0,
  "data_completeness" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL,
  "deleted_at" timestamptz
);
CREATE INDEX "products_status_idx" ON "products" ("status");
CREATE INDEX "products_category_id_idx" ON "products" ("category_id");

CREATE TABLE "product_images" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "product_id" uuid NOT NULL,
  "url" text NOT NULL,
  "alt" text,
  "sort_order" integer NOT NULL DEFAULT 0,
  "is_primary" boolean NOT NULL DEFAULT false
);
CREATE INDEX "product_images_product_id_idx" ON "product_images" ("product_id");

CREATE TABLE "attributes" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "type" "AttributeType" NOT NULL,
  "unit" text,
  "is_filterable" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 0
);

CREATE TABLE "product_attribute_values" (
  "product_id" uuid NOT NULL,
  "attribute_id" uuid NOT NULL,
  "value_text" text,
  "value_number" numeric(18, 6),
  PRIMARY KEY ("product_id", "attribute_id")
);

CREATE TABLE "product_aliases" (
  "alias" text NOT NULL PRIMARY KEY,
  "product_id" uuid,
  "offer_id" uuid,
  "source" "AliasSource" NOT NULL,
  "status" "AliasStatus" NOT NULL DEFAULT 'resolved',
  "candidate_product_ids" uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  "note" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "product_offers" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "product_id" uuid NOT NULL,
  "label" text NOT NULL,
  "pack_qty" integer NOT NULL,
  "min_qty" integer NOT NULL DEFAULT 1,
  "qty_step" integer NOT NULL DEFAULT 1,
  "is_default" boolean NOT NULL DEFAULT false,
  "is_active" boolean NOT NULL DEFAULT true,
  "needs_review" boolean NOT NULL DEFAULT false,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL,
  UNIQUE ("product_id", "pack_qty")
);

CREATE TABLE "bundle_items" (
  "bundle_product_id" uuid NOT NULL,
  "component_product_id" uuid NOT NULL,
  "quantity" integer NOT NULL,
  PRIMARY KEY ("bundle_product_id", "component_product_id")
);

CREATE TABLE "product_costs" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "product_id" uuid NOT NULL,
  "unit_cost_cents" integer NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "source" "CostSource" NOT NULL,
  "note" text,
  "created_by" uuid,
  "import_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "product_costs_product_id_valid_from_idx" ON "product_costs" ("product_id", "valid_from");

CREATE TABLE "channel_prices" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "channel_id" uuid NOT NULL,
  "product_id" uuid NOT NULL,
  "offer_id" uuid,
  "regular_price_cents" integer NOT NULL,
  "promo_price_cents" integer,
  "promo_starts_at" timestamptz,
  "promo_ends_at" timestamptz,
  "wholesale_price_cents" integer,
  "wholesale_min_qty" integer,
  "is_active" boolean NOT NULL DEFAULT true,
  "needs_review" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);
CREATE INDEX "channel_prices_channel_id_product_id_idx" ON "channel_prices" ("channel_id", "product_id");

CREATE TABLE "price_tiers" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "channel_price_id" uuid NOT NULL,
  "min_qty" integer NOT NULL,
  "unit_price_cents" integer NOT NULL,
  UNIQUE ("channel_price_id", "min_qty")
);

CREATE TABLE "promotions" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "name" text NOT NULL,
  "type" "PromotionType" NOT NULL,
  "value" integer NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz,
  "is_active" boolean NOT NULL DEFAULT true,
  "scope" "PromotionScope" NOT NULL DEFAULT 'products',
  "category_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);

CREATE TABLE "promotion_items" (
  "promotion_id" uuid NOT NULL,
  "product_id" uuid NOT NULL,
  PRIMARY KEY ("promotion_id", "product_id")
);

CREATE TABLE "coupons" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "code" text NOT NULL UNIQUE,
  "type" "CouponType" NOT NULL,
  "value" integer NOT NULL,
  "min_subtotal_cents" integer NOT NULL DEFAULT 0,
  "max_uses" integer,
  "max_uses_per_customer" integer,
  "starts_at" timestamptz,
  "ends_at" timestamptz,
  "is_active" boolean NOT NULL DEFAULT true
);

CREATE TABLE "coupon_redemptions" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "coupon_id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "customer_id" uuid,
  "redeemed_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("coupon_id", "order_id")
);

CREATE TABLE "price_history" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "product_id" uuid NOT NULL,
  "offer_id" uuid,
  "channel_id" uuid NOT NULL,
  "field" "PriceField" NOT NULL,
  "old_cents" integer,
  "new_cents" integer,
  "changed_by" uuid,
  "changed_at" timestamptz NOT NULL DEFAULT now(),
  "reason" "PriceChangeReason" NOT NULL,
  "bulk_operation_id" uuid
);
CREATE INDEX "price_history_product_id_changed_at_idx" ON "price_history" ("product_id", "changed_at");

CREATE TABLE "inventory_movements" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "product_id" uuid NOT NULL,
  "type" "MovementType" NOT NULL,
  "quantity" integer NOT NULL,
  "reference_type" text,
  "reference_id" uuid,
  "note" text,
  "created_by" uuid,
  "import_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "inventory_movements_product_id_created_at_idx" ON "inventory_movements" ("product_id", "created_at");

CREATE TABLE "stock_reservations" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "product_id" uuid NOT NULL,
  "order_id" uuid,
  "customer_id" uuid,
  "quantity" integer NOT NULL,
  "status" "ReservationStatus" NOT NULL DEFAULT 'active',
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);
CREATE INDEX "stock_reservations_product_id_status_idx" ON "stock_reservations" ("product_id", "status");
CREATE INDEX "stock_reservations_status_expires_at_idx" ON "stock_reservations" ("status", "expires_at");

CREATE TABLE "carts" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "customer_id" uuid,
  "session_token" text NOT NULL UNIQUE,
  "coupon_code" text,
  "shipping_zip" char(8),
  "selected_shipping" jsonb,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);

CREATE TABLE "cart_items" (
  "cart_id" uuid NOT NULL,
  "product_id" uuid NOT NULL,
  "offer_id" uuid NOT NULL,
  "quantity" integer NOT NULL,
  PRIMARY KEY ("cart_id", "offer_id")
);

CREATE TABLE "orders" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "number" bigserial NOT NULL UNIQUE,
  "channel_id" uuid NOT NULL,
  "customer_id" uuid NOT NULL,
  "status" "OrderStatus" NOT NULL DEFAULT 'awaiting_payment',
  "subtotal_cents" integer NOT NULL,
  "discount_cents" integer NOT NULL DEFAULT 0,
  "shipping_cents" integer NOT NULL DEFAULT 0,
  "tax_cents" integer NOT NULL DEFAULT 0,
  "total_cents" integer NOT NULL,
  "coupon_code" text,
  "customer_snapshot" jsonb NOT NULL,
  "shipping_address" jsonb NOT NULL,
  "shipping_selected" jsonb,
  "quote_id" uuid UNIQUE,
  "notes_customer" text,
  "notes_internal" text,
  "placed_at" timestamptz NOT NULL DEFAULT now(),
  "paid_at" timestamptz,
  "shipped_at" timestamptz,
  "delivered_at" timestamptz,
  "cancelled_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);
CREATE INDEX "orders_status_placed_at_idx" ON "orders" ("status", "placed_at");
CREATE INDEX "orders_customer_id_idx" ON "orders" ("customer_id");

CREATE TABLE "order_items" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "order_id" uuid NOT NULL,
  "product_id" uuid NOT NULL,
  "offer_id" uuid,
  "sku_snapshot" text NOT NULL,
  "name_snapshot" text NOT NULL,
  "offer_label_snapshot" text,
  "pack_qty_snapshot" integer NOT NULL DEFAULT 1,
  "quantity" integer NOT NULL,
  "base_units" integer NOT NULL,
  "unit_price_cents" integer NOT NULL,
  "discount_cents" integer NOT NULL DEFAULT 0,
  "total_cents" integer NOT NULL,
  "unit_cost_snapshot_cents" integer
);
CREATE INDEX "order_items_order_id_idx" ON "order_items" ("order_id");
CREATE INDEX "order_items_product_id_idx" ON "order_items" ("product_id");

CREATE TABLE "payments" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "order_id" uuid NOT NULL,
  "gateway" text NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'pending',
  "amount_cents" integer NOT NULL,
  "installments" integer NOT NULL DEFAULT 1,
  "external_id" text UNIQUE,
  "gateway_fee_cents" integer,
  "net_cents" integer,
  "pix_qr_code" text,
  "pix_qr_base64" text,
  "pix_expires_at" timestamptz,
  "boleto_url" text,
  "boleto_barcode" text,
  "card_brand" text,
  "card_last4" char(4),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);
CREATE INDEX "payments_order_id_idx" ON "payments" ("order_id");

CREATE TABLE "payment_transactions" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "payment_id" uuid NOT NULL,
  "kind" "PaymentTxKind" NOT NULL,
  "external_event_id" text UNIQUE,
  "status_before" "PaymentStatus",
  "status_after" "PaymentStatus",
  "amount_cents" integer,
  "raw" jsonb,
  "occurred_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "payment_transactions_payment_id_idx" ON "payment_transactions" ("payment_id");

CREATE TABLE "shipping_methods" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "provider" text NOT NULL,
  "service_code" text NOT NULL,
  "display_name" text NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "sort_order" integer NOT NULL DEFAULT 0,
  "config" jsonb,
  UNIQUE ("provider", "service_code")
);

CREATE TABLE "shipping_rules" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "name" text NOT NULL,
  "type" text NOT NULL,
  "conditions" jsonb NOT NULL,
  "effect" jsonb NOT NULL,
  "priority" integer NOT NULL DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true
);

CREATE TABLE "shipments" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "order_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "service_name" text NOT NULL,
  "tracking_code" text,
  "label_url" text,
  "cost_cents" integer,
  "status" "ShipmentStatus" NOT NULL DEFAULT 'pending',
  "events" jsonb,
  "posted_at" timestamptz,
  "delivered_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);
CREATE INDEX "shipments_order_id_idx" ON "shipments" ("order_id");

CREATE TABLE "quotes" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "number" bigserial NOT NULL UNIQUE,
  "customer_id" uuid,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "phone" text NOT NULL,
  "company" text,
  "document" text,
  "zip" char(8),
  "message" text,
  "status" "QuoteStatus" NOT NULL DEFAULT 'new_',
  "source" "QuoteSource" NOT NULL DEFAULT 'site',
  "discount_cents" integer NOT NULL DEFAULT 0,
  "shipping_cents" integer,
  "total_cents" integer,
  "valid_until" timestamptz,
  "admin_notes" text,
  "sent_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL
);

CREATE TABLE "quote_items" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "quote_id" uuid NOT NULL,
  "product_id" uuid,
  "offer_id" uuid,
  "description" text NOT NULL,
  "quantity" integer NOT NULL,
  "unit_price_cents" integer,
  "total_cents" integer
);

CREATE TABLE "sales_channels" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "code" "ChannelCode" NOT NULL UNIQUE,
  "name" text NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "adapter" text,
  "config" jsonb,
  "sync_price_enabled" boolean NOT NULL DEFAULT false,
  "sync_stock_enabled" boolean NOT NULL DEFAULT false
);

CREATE TABLE "channel_fee_rules" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "channel_id" uuid NOT NULL,
  "name" text NOT NULL,
  "fee_percent" numeric(6, 3) NOT NULL,
  "fee_fixed_cents" integer NOT NULL DEFAULT 0,
  "min_order_cents" integer,
  "valid_from" timestamptz NOT NULL
);

CREATE TABLE "marketplace_listings" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "channel_id" uuid NOT NULL,
  "product_id" uuid,
  "offer_id" uuid,
  "external_id" text,
  "external_sku" text,
  "external_title" text NOT NULL,
  "external_price_cents" integer,
  "external_promo_price_cents" integer,
  "external_stock" integer,
  "external_status" text,
  "sku_mismatch" boolean NOT NULL DEFAULT false,
  "title_incomplete" boolean NOT NULL DEFAULT false,
  "needs_review" boolean NOT NULL DEFAULT false,
  "stock_policy" "StockPolicy" NOT NULL DEFAULT 'shared',
  "stock_offset" integer NOT NULL DEFAULT 0,
  "last_synced_at" timestamptz,
  "last_error" text,
  "raw" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL,
  UNIQUE ("channel_id", "external_id")
);
CREATE INDEX "marketplace_listings_product_id_idx" ON "marketplace_listings" ("product_id");

CREATE TABLE "channel_orders" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "channel_id" uuid NOT NULL,
  "external_order_id" text NOT NULL,
  "ordered_at" timestamptz NOT NULL,
  "buyer_snapshot" jsonb,
  "status" text,
  "gross_cents" integer NOT NULL,
  "imported_from" "ImportedFrom" NOT NULL,
  "import_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("channel_id", "external_order_id")
);
CREATE INDEX "channel_orders_ordered_at_idx" ON "channel_orders" ("ordered_at");

CREATE TABLE "channel_order_items" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "channel_order_id" uuid NOT NULL,
  "product_id" uuid,
  "offer_id" uuid,
  "external_sku" text NOT NULL,
  "external_line_ref" text,
  "quantity" integer NOT NULL,
  "base_units" integer NOT NULL,
  "unit_price_cents" integer NOT NULL,
  "marketplace_fee_cents" integer NOT NULL DEFAULT 0,
  "shipping_cost_cents" integer NOT NULL DEFAULT 0,
  "tax_cents" integer NOT NULL DEFAULT 0,
  "unit_cost_snapshot_cents" integer
);
CREATE INDEX "channel_order_items_channel_order_id_idx" ON "channel_order_items" ("channel_order_id");
CREATE INDEX "channel_order_items_product_id_idx" ON "channel_order_items" ("product_id");

CREATE TABLE "settings" (
  "key" text NOT NULL PRIMARY KEY,
  "value" jsonb NOT NULL,
  "type" "SettingType" NOT NULL,
  "group" text NOT NULL,
  "label" text NOT NULL,
  "description" text,
  "is_secret" boolean NOT NULL DEFAULT false,
  "updated_by" uuid,
  "updated_at" timestamptz NOT NULL
);

CREATE TABLE "integrations" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "provider" text NOT NULL UNIQUE,
  "kind" text NOT NULL,
  "is_enabled" boolean NOT NULL DEFAULT false,
  "config_encrypted" bytea,
  "status" text,
  "last_checked_at" timestamptz,
  "last_error" text,
  "updated_at" timestamptz NOT NULL
);

CREATE TABLE "audit_logs" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "actor_type" "ActorType" NOT NULL,
  "actor_id" uuid,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text,
  "before" jsonb,
  "after" jsonb,
  "ip" text,
  "user_agent" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs" ("entity_type", "entity_id");
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs" ("created_at");

CREATE TABLE "jobs" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "type" text NOT NULL,
  "payload" jsonb NOT NULL,
  "status" "JobStatus" NOT NULL DEFAULT 'queued',
  "attempts" integer NOT NULL DEFAULT 0,
  "run_at" timestamptz NOT NULL DEFAULT now(),
  "locked_at" timestamptz,
  "last_error" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "jobs_status_run_at_idx" ON "jobs" ("status", "run_at");

CREATE TABLE "webhook_inbox" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "provider" text NOT NULL,
  "external_id" text NOT NULL,
  "headers" jsonb NOT NULL,
  "body" jsonb NOT NULL,
  "signature_valid" boolean NOT NULL,
  "received_at" timestamptz NOT NULL DEFAULT now(),
  "processed_at" timestamptz,
  "error" text,
  UNIQUE ("provider", "external_id")
);

CREATE TABLE "imports" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "kind" "ImportKind" NOT NULL,
  "file_name" text NOT NULL,
  "mapping" jsonb,
  "status" "ImportStatus" NOT NULL DEFAULT 'validating',
  "summary" jsonb,
  "applied_at" timestamptz,
  "rolled_back_at" timestamptz,
  "created_by" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "import_rows" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  "import_id" uuid NOT NULL,
  "row_number" integer NOT NULL,
  "status" "ImportRowStatus" NOT NULL,
  "field" text,
  "problem" text,
  "suggestion" text,
  "resolved_product_id" uuid,
  "alias_used" text,
  "payload" jsonb NOT NULL
);
CREATE INDEX "import_rows_import_id_status_idx" ON "import_rows" ("import_id", "status");

ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "consents" ADD CONSTRAINT "consents_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_attribute_values" ADD CONSTRAINT "product_attribute_values_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_attribute_values" ADD CONSTRAINT "product_attribute_values_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "attributes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_aliases" ADD CONSTRAINT "product_aliases_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_aliases" ADD CONSTRAINT "product_aliases_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_offers" ADD CONSTRAINT "product_offers_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bundle_items" ADD CONSTRAINT "bundle_items_bundle_product_id_fkey" FOREIGN KEY ("bundle_product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bundle_items" ADD CONSTRAINT "bundle_items_component_product_id_fkey" FOREIGN KEY ("component_product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_costs" ADD CONSTRAINT "product_costs_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "channel_prices" ADD CONSTRAINT "channel_prices_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "sales_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "channel_prices" ADD CONSTRAINT "channel_prices_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "channel_prices" ADD CONSTRAINT "channel_prices_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "price_tiers" ADD CONSTRAINT "price_tiers_channel_price_id_fkey" FOREIGN KEY ("channel_price_id") REFERENCES "channel_prices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "price_history" ADD CONSTRAINT "price_history_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "sales_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "carts" ADD CONSTRAINT "carts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "sales_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "channel_fee_rules" ADD CONSTRAINT "channel_fee_rules_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "sales_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "marketplace_listings" ADD CONSTRAINT "marketplace_listings_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "sales_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "marketplace_listings" ADD CONSTRAINT "marketplace_listings_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "marketplace_listings" ADD CONSTRAINT "marketplace_listings_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "channel_orders" ADD CONSTRAINT "channel_orders_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "sales_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "channel_orders" ADD CONSTRAINT "channel_orders_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "channel_order_items" ADD CONSTRAINT "channel_order_items_channel_order_id_fkey" FOREIGN KEY ("channel_order_id") REFERENCES "channel_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "channel_order_items" ADD CONSTRAINT "channel_order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "channel_order_items" ADD CONSTRAINT "channel_order_items_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "product_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
