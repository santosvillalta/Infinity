-- Etapa 23C.2 — eventos de analytics do SITE.
-- Mínimo necessário (LGPD): sem IP, sem User-Agent bruto, sem query string, sem dados pessoais.
-- session_id = sessão pseudônima de 30 min (cookie próprio, sem vínculo com cliente).
-- Eventos de compra/pagamento/carrinho só são gravados pelo servidor; o navegador envia apenas navegação.
CREATE TABLE "analytics_events" (
  "id"          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "event_id"    TEXT NOT NULL,
  "type"        TEXT NOT NULL CHECK ("type" IN ('product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
                                               'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed')),
  "origin"      TEXT NOT NULL CHECK ("origin" IN ('browser','server')),
  "occurred_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "session_id"  UUID,
  "product_id"  UUID REFERENCES "products"("id") ON DELETE SET NULL,
  "offer_id"    UUID REFERENCES "product_offers"("id") ON DELETE SET NULL,
  "order_id"    UUID REFERENCES "orders"("id") ON DELETE SET NULL,
  "quantity"    INTEGER CHECK ("quantity" IS NULL OR "quantity" > 0),
  "channel"     TEXT NOT NULL DEFAULT 'site',
  "device"      TEXT NOT NULL DEFAULT 'unknown' CHECK ("device" IN ('mobile','tablet','desktop','unknown')),
  "source"      TEXT NOT NULL DEFAULT 'unknown' CHECK ("source" IN ('direct','search','social','referral','internal','unknown')),
  "is_bot"      BOOLEAN NOT NULL DEFAULT false,
  "meta"        JSONB,
  CONSTRAINT "analytics_events_event_id_key" UNIQUE ("event_id"),
  -- navegação nunca carrega pedido; compra/pagamento só pelo servidor (defesa no banco, além da aplicação)
  CONSTRAINT "analytics_events_browser_scope" CHECK ("origin" = 'server' OR ("type" IN ('product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected') AND "order_id" IS NULL)),
  CONSTRAINT "analytics_events_meta_size" CHECK ("meta" IS NULL OR pg_column_size("meta") <= 512)
);
CREATE INDEX "analytics_events_type_time_idx"    ON "analytics_events" ("type", "occurred_at") WHERE NOT "is_bot";
CREATE INDEX "analytics_events_product_time_idx" ON "analytics_events" ("product_id", "type", "occurred_at") WHERE NOT "is_bot";
CREATE INDEX "analytics_events_session_idx"      ON "analytics_events" ("session_id", "type");
CREATE INDEX "analytics_events_order_idx"        ON "analytics_events" ("order_id") WHERE "order_id" IS NOT NULL;
CREATE INDEX "analytics_events_time_idx"         ON "analytics_events" ("occurred_at");
