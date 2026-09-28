-- Etapa 24B.3 — pós-venda: SOLICITAÇÕES do cliente (cancelamento, devolução). ADITIVA: nada existente muda.
-- Solicitação ≠ decisão ≠ efeito: criar/aprovar uma solicitação NUNCA cancela pedido, estorna pagamento, cancela envio,
-- mexe em estoque ou em nota fiscal — isso continua nos fluxos próprios (pagamentos, pedidos, estoque), acionados por uma pessoa.
-- Histórico = audit_logs (entity_type 'after_sales_request'). Rollback: DROP TABLE after_sales_requests + CHECKs anteriores.

CREATE TABLE "after_sales_requests" (
  "id"            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "order_id"      UUID NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT,
  "customer_id"   UUID NOT NULL REFERENCES "customers"("id") ON DELETE RESTRICT,
  "type"          TEXT NOT NULL CHECK ("type" IN ('cancel','return')),
  -- open → under_review → approved/rejected; approved → completed (efeito feito pela pessoa, no fluxo próprio)
  "status"        TEXT NOT NULL DEFAULT 'open' CHECK ("status" IN ('open','under_review','approved','rejected','completed')),
  "reason"        TEXT NOT NULL CHECK ("reason" IN ('changed_mind','wrong_product','damaged','incompatible','delay','payment_issue','other')),
  -- texto do cliente: opcional e curto; nunca vai para analytics nem para log
  "details"       TEXT CHECK ("details" IS NULL OR length("details") <= 500),
  -- nota INTERNA (painel): nunca vai para o cliente
  "internal_note" TEXT CHECK ("internal_note" IS NULL OR length("internal_note") <= 2000),
  "version"       INTEGER NOT NULL DEFAULT 1,
  "created_at"    TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"    TIMESTAMPTZ NOT NULL DEFAULT now(),
  "resolved_at"   TIMESTAMPTZ
);
-- idempotência: no máximo UMA solicitação ativa por (pedido, tipo) — clique duplo/reenvio reencontra a mesma
CREATE UNIQUE INDEX "after_sales_active_unique" ON "after_sales_requests" ("order_id", "type") WHERE "status" IN ('open','under_review','approved');
CREATE INDEX "after_sales_status_idx" ON "after_sales_requests" ("status", "created_at");
CREATE INDEX "after_sales_order_idx" ON "after_sales_requests" ("order_id");

-- analytics: pós-compra (categórico, sem PII). support_topic_selected e tracking_opened vêm do navegador.
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_type_check";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_check" CHECK ("type" IN (
  'product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
  'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed',
  'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added','maintenance_request_submitted',
  'account_login_started','account_login_completed','account_created','account_dashboard_view','customer_orders_view','customer_order_opened',
  'search_submitted','search_zero_result','search_result_clicked','search_suggestion_clicked','search_reformulated',
  'after_sales_submitted','document_downloaded','support_topic_selected','tracking_opened'));
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_browser_scope";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_browser_scope" CHECK ("origin" = 'server' OR (
  "type" IN ('product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
             'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added',
             'search_submitted','search_result_clicked','search_suggestion_clicked',
             'support_topic_selected','tracking_opened')
  AND "order_id" IS NULL));
