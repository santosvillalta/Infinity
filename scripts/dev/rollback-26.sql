-- ROLLBACK da migration 20261001120000_support (Etapa 26). Desfaz SÓ o que ela criou; nada existente é tocado.
-- ATENÇÃO: apaga os atendimentos, mensagens, metadados de anexos e o log de entrega. Os ARQUIVOS dos anexos continuam no
-- armazenamento privado (prefixo support/) — remova à parte se for o caso. Em produção: backup antes (no servidor: pnpm ops:backup-offsite — o ops:backup é só de desenvolvimento).
-- Depois, remova a linha em _prisma_migrations:
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261001120000_support';
-- Rode dentro de uma transação:  psql -v ON_ERROR_STOP=1 -1 -f scripts/dev/rollback-26.sql
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" IN ('support.read', 'support.reply', 'support.manage'));
DELETE FROM "permissions" WHERE "code" IN ('support.read', 'support.reply', 'support.manage');

ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_type_check";
-- eventos da Etapa 26 não cabem no CHECK anterior: removidos (analytics é derivado, sem efeito em pedido/estoque/dinheiro)
DELETE FROM "analytics_events" WHERE "type" IN ('support_case_created','support_reply_sent','support_case_resolved','support_case_reopened');
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_check" CHECK ("type" IN (
  'product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
  'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed',
  'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added','maintenance_request_submitted',
  'account_login_started','account_login_completed','account_created','account_dashboard_view','customer_orders_view','customer_order_opened',
  'search_submitted','search_zero_result','search_result_clicked','search_suggestion_clicked','search_reformulated',
  'after_sales_submitted','document_downloaded','support_topic_selected','tracking_opened',
  'after_sales_attachment_added','cancellation_executed','return_authorized','return_label_downloaded','return_received',
  'return_inspected','refund_requested','refund_completed','tracking_synced'));

DROP TABLE IF EXISTS "notification_deliveries";
DROP TABLE IF EXISTS "support_attachments";
DROP TRIGGER IF EXISTS "support_messages_immutable" ON "support_messages";
DROP FUNCTION IF EXISTS trg_support_messages_immutable();
DROP TABLE IF EXISTS "support_messages";
DROP TABLE IF EXISTS "support_cases";
