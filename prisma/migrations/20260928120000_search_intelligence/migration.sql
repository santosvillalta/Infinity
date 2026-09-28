-- Etapa 24B.2.5 — busca inteligente + search insights. ADITIVA: nada existente muda de forma ou de dados.
-- Rollback: DROP TABLE search_aliases; CHECK de analytics de volta à lista da 20260926120000.
-- `product_aliases` continua sendo a fonte dos IDENTIFICADORES (SKU antigo, GTIN, título de anúncio): a busca só lê.
-- `search_aliases` é o VOCABULÁRIO da busca (como o cliente chama as coisas) e pode apontar para produto, categoria ou termo.

CREATE TABLE "search_aliases" (
  "id"              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- como foi digitado pelo admin (exibição) e a forma normalizada (comparação/unicidade: Receiver = receiver = RECEIVER)
  "term"            TEXT NOT NULL CHECK (length("term") BETWEEN 1 AND 80),
  "term_normalized" TEXT NOT NULL CHECK (length("term_normalized") BETWEEN 1 AND 80),
  -- natureza da relação: nem tudo é equivalência (related_term só aproxima, nunca iguala)
  "kind"            TEXT NOT NULL CHECK ("kind" IN ('synonym','commercial_name','technical_name','english_name','typo','model_variant','abbreviation','related_term')),
  "target_type"     TEXT NOT NULL CHECK ("target_type" IN ('product','category','term')),
  "product_id"      UUID REFERENCES "products"("id") ON DELETE RESTRICT,
  "category_id"     UUID REFERENCES "categories"("id") ON DELETE RESTRICT,
  "target_term"     TEXT CHECK ("target_term" IS NULL OR length("target_term") BETWEEN 1 AND 80),
  "is_active"       BOOLEAN NOT NULL DEFAULT true,
  -- quem originou: cadastro manual, sugestão de insight aprovada por humano, fixture de teste
  "source"          TEXT NOT NULL CHECK ("source" IN ('manual','insight','test_fixture')),
  "insight_id"      TEXT CHECK ("insight_id" IS NULL OR length("insight_id") <= 200),
  "reason"          TEXT CHECK ("reason" IS NULL OR length("reason") <= 280),
  "created_by"      UUID,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "deactivated_at"  TIMESTAMPTZ,
  "deactivated_by"  UUID,
  CHECK (("target_type" = 'product')  = ("product_id"  IS NOT NULL)),
  CHECK (("target_type" = 'category') = ("category_id" IS NOT NULL)),
  CHECK (("target_type" = 'term')     = ("target_term" IS NOT NULL)),
  CHECK ("is_active" = ("deactivated_at" IS NULL))
);
-- sem duplicata ativa do MESMO termo para o MESMO destino (concorrência: dois admins → um só grava)
CREATE UNIQUE INDEX "search_aliases_active_unique" ON "search_aliases" ("term_normalized", "target_type", COALESCE("product_id"::text, "category_id"::text, "target_term"))
  WHERE "is_active";
-- leitura da busca: termos ativos por forma normalizada
CREATE INDEX "search_aliases_term_idx" ON "search_aliases" ("term_normalized") WHERE "is_active";

-- analytics: eventos de busca. search_submitted/clicked/suggestion vêm do navegador mas SÓ são aceitos com um recibo emitido
-- pelo servidor ao renderizar a busca (anti-poisoning); zero_result/reformulated são derivados no servidor. Sem PII.
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_type_check";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_check" CHECK ("type" IN (
  'product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
  'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed',
  'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added','maintenance_request_submitted',
  'account_login_started','account_login_completed','account_created','account_dashboard_view','customer_orders_view','customer_order_opened',
  'search_submitted','search_zero_result','search_result_clicked','search_suggestion_clicked','search_reformulated'));
-- insights de busca agregam por sessão dentro do tipo/período (o índice type_time já cobre o filtro; este cobre o encadeamento na sessão)
CREATE INDEX "analytics_events_search_session_idx" ON "analytics_events" ("session_id", "occurred_at") WHERE "type" LIKE 'search\_%' AND NOT "is_bot";
