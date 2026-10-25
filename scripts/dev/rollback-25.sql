-- ROLLBACK da migration 20260930120000_logistics_returns (Etapa 25). Desfaz SÓ o que ela criou; nada existente é tocado.
-- ATENÇÃO: apaga os dados das tabelas novas (devoluções, estornos do ledger, eventos de rastreio, fotos). Em produção,
-- faça backup antes (no servidor: pnpm ops:backup-offsite — o ops:backup é só de desenvolvimento) e trate como restauração planejada. Depois, remova a linha em _prisma_migrations:
--   DELETE FROM _prisma_migrations WHERE migration_name = '20260930120000_logistics_returns';
-- Rode dentro de uma transação:  psql -v ON_ERROR_STOP=1 -1 -f scripts/dev/rollback-25.sql
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'refunds.execute');
DELETE FROM "permissions" WHERE "code" = 'refunds.execute';

ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_type_check";
-- eventos da Etapa 25 não cabem no CHECK anterior: removidos (analytics é derivado, sem efeito em pedido/estoque/dinheiro)
DELETE FROM "analytics_events" WHERE "type" IN ('after_sales_attachment_added','cancellation_executed','return_authorized','return_label_downloaded','return_received','return_inspected','refund_requested','refund_completed','tracking_synced');
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_check" CHECK ("type" IN (
  'product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
  'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed',
  'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added','maintenance_request_submitted',
  'account_login_started','account_login_completed','account_created','account_dashboard_view','customer_orders_view','customer_order_opened',
  'search_submitted','search_zero_result','search_result_clicked','search_suggestion_clicked','search_reformulated',
  'after_sales_submitted','document_downloaded','support_topic_selected','tracking_opened'));

DROP TABLE IF EXISTS "after_sales_attachments";
DROP TRIGGER IF EXISTS "payment_refunds_within_paid" ON "payment_refunds";
DROP FUNCTION IF EXISTS trg_refunds_within_paid();
DROP TABLE IF EXISTS "payment_refunds";
DROP TABLE IF EXISTS "shipment_tracking_events";
DROP TABLE IF EXISTS "return_shipments";
DROP TABLE IF EXISTS "return_item_decisions";
DROP INDEX IF EXISTS "inventory_movements_return_decision_uq";   -- os movimentos `return_` gravados FICAM (histórico imutável de estoque)
DROP TABLE IF EXISTS "return_items";
DROP TABLE IF EXISTS "return_cases";

ALTER TABLE "shipments" DROP CONSTRAINT IF EXISTS "shipments_tracking_url_https";
ALTER TABLE "shipments" DROP CONSTRAINT IF EXISTS "shipments_tracking_error_code";
ALTER TABLE "shipments" DROP COLUMN IF EXISTS "tracking_provider", DROP COLUMN IF EXISTS "tracking_url", DROP COLUMN IF EXISTS "tracking_synced_at",
  DROP COLUMN IF EXISTS "tracking_attempted_at", DROP COLUMN IF EXISTS "tracking_error";
