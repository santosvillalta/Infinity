-- DropForeignKey
ALTER TABLE "after_sales_attachments" DROP CONSTRAINT "after_sales_attachments_after_sales_request_id_fkey";

-- DropForeignKey
ALTER TABLE "after_sales_attachments" DROP CONSTRAINT "after_sales_attachments_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "after_sales_requests" DROP CONSTRAINT "after_sales_requests_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "after_sales_requests" DROP CONSTRAINT "after_sales_requests_order_id_fkey";

-- DropForeignKey
ALTER TABLE "ai_interpretations" DROP CONSTRAINT "ai_interpretations_product_id_fkey";

-- DropForeignKey
ALTER TABLE "analytics_events" DROP CONSTRAINT "analytics_events_offer_id_fkey";

-- DropForeignKey
ALTER TABLE "analytics_events" DROP CONSTRAINT "analytics_events_order_id_fkey";

-- DropForeignKey
ALTER TABLE "analytics_events" DROP CONSTRAINT "analytics_events_product_id_fkey";

-- DropForeignKey
ALTER TABLE "attention_events" DROP CONSTRAINT "attention_events_attention_id_fkey";

-- DropForeignKey
ALTER TABLE "attention_items" DROP CONSTRAINT "attention_items_product_id_fkey";

-- DropForeignKey
ALTER TABLE "checkout_charge_observations" DROP CONSTRAINT "checkout_charge_observations_order_id_fkey";

-- DropForeignKey
ALTER TABLE "checkout_charge_observations" DROP CONSTRAINT "checkout_charge_observations_payment_id_fkey";

-- DropForeignKey
ALTER TABLE "checkout_charge_observations" DROP CONSTRAINT "checkout_charge_observations_session_id_fkey";

-- DropForeignKey
ALTER TABLE "customer_access_codes" DROP CONSTRAINT "customer_access_codes_order_id_fkey";

-- DropForeignKey
ALTER TABLE "customer_access_codes" DROP CONSTRAINT "customer_access_codes_quote_id_fkey";

-- DropForeignKey
ALTER TABLE "customer_sessions" DROP CONSTRAINT "customer_sessions_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "order_documents" DROP CONSTRAINT "order_documents_order_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_exceptions" DROP CONSTRAINT "payment_exceptions_order_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_exceptions" DROP CONSTRAINT "payment_exceptions_payment_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_provider_confirmations" DROP CONSTRAINT "payment_provider_confirmations_payment_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_refunds" DROP CONSTRAINT "payment_refunds_after_sales_request_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_refunds" DROP CONSTRAINT "payment_refunds_order_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_refunds" DROP CONSTRAINT "payment_refunds_payment_id_fkey";

-- DropForeignKey
ALTER TABLE "payment_refunds" DROP CONSTRAINT "payment_refunds_return_case_id_fkey";

-- DropForeignKey
ALTER TABLE "provider_refund_observations" DROP CONSTRAINT "provider_refund_observations_payment_id_fkey";

-- DropForeignKey
ALTER TABLE "quote_attachments" DROP CONSTRAINT "quote_attachments_quote_id_fkey";

-- DropForeignKey
ALTER TABLE "quote_issues" DROP CONSTRAINT "quote_issues_quote_id_fkey";

-- DropForeignKey
ALTER TABLE "quote_maintenance" DROP CONSTRAINT "quote_maintenance_quote_id_fkey";

-- DropForeignKey
ALTER TABLE "return_cases" DROP CONSTRAINT "return_cases_after_sales_request_id_fkey";

-- DropForeignKey
ALTER TABLE "return_cases" DROP CONSTRAINT "return_cases_customer_id_fkey";

-- DropForeignKey
ALTER TABLE "return_cases" DROP CONSTRAINT "return_cases_order_id_fkey";

-- DropForeignKey
ALTER TABLE "return_item_decisions" DROP CONSTRAINT "return_item_decisions_inventory_movement_id_fkey";

-- DropForeignKey
ALTER TABLE "return_item_decisions" DROP CONSTRAINT "return_item_decisions_return_item_id_fkey";

-- DropForeignKey
ALTER TABLE "return_items" DROP CONSTRAINT "return_items_order_item_id_fkey";

-- DropForeignKey
ALTER TABLE "return_items" DROP CONSTRAINT "return_items_return_case_id_fkey";

-- DropForeignKey
ALTER TABLE "return_shipments" DROP CONSTRAINT "return_shipments_return_case_id_fkey";

-- DropForeignKey
ALTER TABLE "search_aliases" DROP CONSTRAINT "search_aliases_category_id_fkey";

-- DropForeignKey
ALTER TABLE "search_aliases" DROP CONSTRAINT "search_aliases_product_id_fkey";

-- DropForeignKey
ALTER TABLE "shipment_tracking_events" DROP CONSTRAINT "shipment_tracking_events_return_shipment_id_fkey";

-- DropForeignKey
ALTER TABLE "shipment_tracking_events" DROP CONSTRAINT "shipment_tracking_events_shipment_id_fkey";

-- DropIndex
DROP INDEX "after_sales_status_idx";

-- DropIndex
DROP INDEX "ai_interpretations_lookup_idx";

-- DropIndex
DROP INDEX "analytics_events_session_idx";

-- DropIndex
DROP INDEX "attention_events_item_idx";

-- DropIndex
DROP INDEX "attention_items_state_idx";

-- DropIndex
DROP INDEX "price_history_product_id_changed_at_idx";

-- DropIndex
DROP INDEX "product_costs_product_id_valid_from_idx";

-- DropIndex
DROP INDEX "products_name_trgm_idx";

-- DropIndex
DROP INDEX "products_search_vector_idx";

-- DropIndex
DROP INDEX "products_sku_trgm_idx";

-- DropIndex
DROP INDEX "return_cases_status_idx";

-- DropIndex
DROP INDEX "tracking_events_return_idx";

-- DropIndex
DROP INDEX "tracking_events_shipment_idx";

-- AlterTable
ALTER TABLE "addresses" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "after_sales_attachments" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "after_sales_requests" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ai_interpretations" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "analytics_events" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "attention_events" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "attributes" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "audit_logs" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "brands" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "carts" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "categories" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "channel_fee_rules" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "channel_order_items" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "channel_orders" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "channel_prices" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "checkout_charge_observations" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "consents" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "coupon_redemptions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "coupons" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "customer_access_codes" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "customer_sessions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "customers" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "import_rows" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "imports" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "integrations" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "inventory_movements" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "jobs" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "marketplace_listings" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "notification_deliveries" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "order_documents" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "order_items" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "orders" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "payment_exceptions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "payment_provider_confirmations" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "payment_refunds" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "payment_transactions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "payments" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "permissions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "price_history" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "price_tiers" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "product_aliases" ALTER COLUMN "candidate_product_ids" DROP DEFAULT;

-- AlterTable
ALTER TABLE "product_costs" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "product_images" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "product_offers" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "products" DROP COLUMN "search_vector",
ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "promotions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "provider_refund_observations" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "quote_attachments" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "quote_items" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "quote_viewer_sessions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "quotes" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "return_cases" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "return_item_decisions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "return_items" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "return_shipments" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "roles" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "sales_channels" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "search_aliases" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "shipment_tracking_events" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "shipments" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "shipping_methods" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "shipping_rules" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "stock_reservations" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "support_attachments" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "support_cases" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "support_messages" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "webhook_inbox" ALTER COLUMN "id" DROP DEFAULT;

-- CreateIndex
CREATE UNIQUE INDEX "orders_idempotency_key_key" ON "orders"("idempotency_key");

-- CreateIndex
CREATE INDEX "price_history_product_id_changed_at_idx" ON "price_history"("product_id", "changed_at" DESC);

-- CreateIndex
CREATE INDEX "product_costs_product_id_valid_from_idx" ON "product_costs"("product_id", "valid_from" DESC);

-- AddForeignKey
ALTER TABLE "search_aliases" ADD CONSTRAINT "search_aliases_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_aliases" ADD CONSTRAINT "search_aliases_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_charge_observations" ADD CONSTRAINT "checkout_charge_observations_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "checkout_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_charge_observations" ADD CONSTRAINT "checkout_charge_observations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkout_charge_observations" ADD CONSTRAINT "checkout_charge_observations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_exceptions" ADD CONSTRAINT "payment_exceptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_exceptions" ADD CONSTRAINT "payment_exceptions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_issues" ADD CONSTRAINT "quote_issues_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_maintenance" ADD CONSTRAINT "quote_maintenance_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_attachments" ADD CONSTRAINT "quote_attachments_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attention_events" ADD CONSTRAINT "attention_events_attention_id_fkey" FOREIGN KEY ("attention_id") REFERENCES "attention_items"("attention_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_sessions" ADD CONSTRAINT "customer_sessions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "after_sales_requests" ADD CONSTRAINT "after_sales_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "after_sales_requests" ADD CONSTRAINT "after_sales_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_cases" ADD CONSTRAINT "return_cases_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_cases" ADD CONSTRAINT "return_cases_after_sales_request_id_fkey" FOREIGN KEY ("after_sales_request_id") REFERENCES "after_sales_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_cases" ADD CONSTRAINT "return_cases_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_return_case_id_fkey" FOREIGN KEY ("return_case_id") REFERENCES "return_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_items" ADD CONSTRAINT "return_items_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_item_decisions" ADD CONSTRAINT "return_item_decisions_return_item_id_fkey" FOREIGN KEY ("return_item_id") REFERENCES "return_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_item_decisions" ADD CONSTRAINT "return_item_decisions_inventory_movement_id_fkey" FOREIGN KEY ("inventory_movement_id") REFERENCES "inventory_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_shipments" ADD CONSTRAINT "return_shipments_return_case_id_fkey" FOREIGN KEY ("return_case_id") REFERENCES "return_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_tracking_events" ADD CONSTRAINT "shipment_tracking_events_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_tracking_events" ADD CONSTRAINT "shipment_tracking_events_return_shipment_id_fkey" FOREIGN KEY ("return_shipment_id") REFERENCES "return_shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_after_sales_request_id_fkey" FOREIGN KEY ("after_sales_request_id") REFERENCES "after_sales_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_return_case_id_fkey" FOREIGN KEY ("return_case_id") REFERENCES "return_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "after_sales_attachments" ADD CONSTRAINT "after_sales_attachments_after_sales_request_id_fkey" FOREIGN KEY ("after_sales_request_id") REFERENCES "after_sales_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "after_sales_attachments" ADD CONSTRAINT "after_sales_attachments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_documents" ADD CONSTRAINT "order_documents_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_refund_observations" ADD CONSTRAINT "provider_refund_observations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_provider_confirmations" ADD CONSTRAINT "payment_provider_confirmations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "after_sales_attachments_request_idx" RENAME TO "after_sales_attachments_after_sales_request_id_idx";

-- RenameIndex
ALTER INDEX "after_sales_order_idx" RENAME TO "after_sales_requests_order_id_idx";

-- RenameIndex
ALTER INDEX "analytics_events_time_idx" RENAME TO "analytics_events_occurred_at_idx";

-- RenameIndex
ALTER INDEX "customer_access_codes_email_purpose_idx" RENAME TO "customer_access_codes_email_purpose_created_at_idx";

-- RenameIndex
ALTER INDEX "payment_refunds_order_idx" RENAME TO "payment_refunds_order_id_idx";

-- RenameIndex
ALTER INDEX "payment_refunds_payment_idx" RENAME TO "payment_refunds_payment_id_idx";

-- RenameIndex
ALTER INDEX "promotions_active_period_idx" RENAME TO "promotions_is_active_starts_at_ends_at_idx";

-- RenameIndex
ALTER INDEX "return_cases_order_idx" RENAME TO "return_cases_order_id_idx";

-- RenameIndex
ALTER INDEX "return_item_decisions_item_idx" RENAME TO "return_item_decisions_return_item_id_idx";

-- RenameIndex
ALTER INDEX "return_items_order_item_idx" RENAME TO "return_items_order_item_id_idx";

