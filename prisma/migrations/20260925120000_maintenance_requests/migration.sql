-- Etapa 24A.4 — manutenção guiada. ADITIVA: nada existente é removido ou reescrito.
-- Solicitação de manutenção = um `quotes` comum (kind = 'maintenance'), com sintomas, dados do painel e anexos
-- em tabelas próprias. Sintomas são CÓDIGOS estáveis (config/maintenance.ts); rótulo é apresentação.

CREATE TYPE "QuoteKind" AS ENUM ('products', 'maintenance');
ALTER TABLE "quotes" ADD COLUMN "kind" "QuoteKind" NOT NULL DEFAULT 'products';

CREATE TABLE "quote_issues" (
  "quote_id"   UUID NOT NULL REFERENCES "quotes"("id") ON DELETE CASCADE,
  "issue_code" TEXT NOT NULL CHECK ("issue_code" ~ '^[a-z][a-z0-9_]{1,63}$'),
  "group_code" TEXT NOT NULL CHECK ("group_code" ~ '^[a-z][a-z0-9_]{1,31}$'),
  CONSTRAINT "quote_issues_pkey" PRIMARY KEY ("quote_id", "issue_code")
);
CREATE INDEX "quote_issues_issue_code_idx" ON "quote_issues" ("issue_code");

CREATE TABLE "quote_maintenance" (
  "quote_id"         UUID PRIMARY KEY REFERENCES "quotes"("id") ON DELETE CASCADE,
  "panel_model"      TEXT CHECK ("panel_model" IS NULL OR length("panel_model") <= 120),
  "brand"            TEXT CHECK ("brand" IS NULL OR length("brand") <= 80),
  "pitch"            TEXT CHECK ("pitch" IS NULL OR length("pitch") <= 20),
  "environment"      TEXT CHECK ("environment" IS NULL OR "environment" IN ('indoor','outdoor','unknown')),
  "affected_modules" TEXT CHECK ("affected_modules" IS NULL OR "affected_modules" IN ('one','few','many','unknown'))
);

-- Arquivos em armazenamento PRIVADO; a chave é gerada no servidor (nunca o nome/caminho do cliente).
CREATE TABLE "quote_attachments" (
  "id"           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "quote_id"     UUID NOT NULL REFERENCES "quotes"("id") ON DELETE CASCADE,
  "kind"         TEXT NOT NULL CHECK ("kind" IN ('photo','video')),
  "storage_key"  TEXT NOT NULL UNIQUE CHECK ("storage_key" ~ '^[a-z0-9/_-]+\.(jpg|png|webp|mp4|webm)$'),
  "content_type" TEXT NOT NULL CHECK ("content_type" IN ('image/jpeg','image/png','image/webp','video/mp4','video/webm')),
  "size_bytes"   INTEGER NOT NULL CHECK ("size_bytes" > 0),
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "quote_attachments_quote_id_idx" ON "quote_attachments" ("quote_id");

-- Analytics: novos tipos categóricos (sem PII). Amplia os CHECKs existentes — os valores antigos continuam válidos.
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_type_check";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_check" CHECK ("type" IN (
  'product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
  'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed',
  'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added','maintenance_request_submitted'));
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_browser_scope";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_browser_scope" CHECK ("origin" = 'server' OR (
  "type" IN ('product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
             'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added')
  AND "order_id" IS NULL));
