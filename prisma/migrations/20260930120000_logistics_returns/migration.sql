-- Etapa 25 — logística e pós-venda operacional. ADITIVA: nenhuma coluna/tabela existente é removida ou renomeada.
-- Separação de domínios (nunca um status universal):
--   solicitação (after_sales_requests) ≠ devolução operacional (return_cases) ≠ envio reverso (return_shipments)
--   ≠ recebimento/inspeção (return_items + return_item_decisions) ≠ estoque (inventory_movements) ≠ estorno (payment_refunds).
-- Estoque vendável só volta por movimento `return_` gerado por uma DECISÃO explícita (restock / liberação de quarentena).
-- Rollback: DROP das tabelas novas + DROP das colunas novas de shipments + CHECKs de analytics anteriores
--           (migration 20260929120000) + DELETE da permissão 'refunds.execute'. Nenhum dado existente é tocado.

-- ---------------------------------------------------------------- rastreamento do envio original
ALTER TABLE "shipments"
  ADD COLUMN "tracking_provider"     TEXT,          -- código do adapter de rastreio (config/logistics.ts); NULL = sem rastreio automático
  ADD COLUMN "tracking_url"          TEXT,          -- só URL vinda de provider confiável e validada (https + host permitido)
  ADD COLUMN "tracking_synced_at"    TIMESTAMPTZ,   -- última sincronização BEM-SUCEDIDA
  ADD COLUMN "tracking_attempted_at" TIMESTAMPTZ,   -- última tentativa (cooldown)
  ADD COLUMN "tracking_error"        TEXT;          -- só o CÓDIGO do erro (nunca mensagem/payload do provider)
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_tracking_url_https" CHECK ("tracking_url" IS NULL OR "tracking_url" LIKE 'https://%');
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_tracking_error_code" CHECK ("tracking_error" IS NULL OR "tracking_error" IN
  ('not_configured','unsupported','unavailable','timeout','not_found','invalid_response'));

-- ---------------------------------------------------------------- devolução operacional
CREATE TABLE "return_cases" (
  "id"                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "order_id"               UUID NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT,
  -- idempotência: UMA devolução operacional por solicitação de devolução aprovada
  "after_sales_request_id" UUID NOT NULL UNIQUE REFERENCES "after_sales_requests"("id") ON DELETE RESTRICT,
  "customer_id"            UUID NOT NULL REFERENCES "customers"("id") ON DELETE RESTRICT,
  -- authorized (aguardando o cliente enviar) → in_transit (em retorno) → received → inspecting → resolved; cancelled
  "status"                 TEXT NOT NULL DEFAULT 'authorized' CHECK ("status" IN ('authorized','in_transit','received','inspecting','resolved','cancelled')),
  "authorized_by"          UUID,
  "authorized_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),
  "received_by"            UUID,
  "received_at"            TIMESTAMPTZ,
  "resolved_at"            TIMESTAMPTZ,
  "cancelled_at"           TIMESTAMPTZ,
  "version"                INTEGER NOT NULL DEFAULT 1,
  "created_at"             TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "return_cases_status_idx" ON "return_cases" ("status", "created_at");
CREATE INDEX "return_cases_order_idx" ON "return_cases" ("order_id");

-- quantidade na MESMA unidade do item do pedido (pacotes ou unidades — como order_items.quantity)
CREATE TABLE "return_items" (
  "id"                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "return_case_id"    UUID NOT NULL REFERENCES "return_cases"("id") ON DELETE RESTRICT,
  "order_item_id"     UUID NOT NULL REFERENCES "order_items"("id") ON DELETE RESTRICT,
  "quantity_expected" INTEGER NOT NULL CHECK ("quantity_expected" > 0),
  -- NULL = ainda não recebido; divergência (esperado ≠ recebido) é registrada, nunca "completada"
  "quantity_received" INTEGER CHECK ("quantity_received" IS NULL OR "quantity_received" >= 0),
  "condition"         TEXT CHECK ("condition" IS NULL OR "condition" IN ('as_new','opened','damaged','missing_parts','wrong_item','other')),
  "internal_note"     TEXT CHECK ("internal_note" IS NULL OR length("internal_note") <= 1000),
  "created_at"        TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("return_case_id", "order_item_id")
);
CREATE INDEX "return_items_order_item_idx" ON "return_items" ("order_item_id");

-- Decisões de estoque (ledger imutável por decisão). Totais por item = soma deste ledger (fonte única).
--   restock            → volta ao VENDÁVEL (gera 1 movimento `return_`)
--   quarantine         → separado, NÃO vendável (nenhum movimento)
--   damaged            → não vendável (nenhum movimento)
--   quarantine_release → sai da quarentena para o VENDÁVEL (gera 1 movimento `return_`)
--   quarantine_discard → sai da quarentena como não vendável (nenhum movimento)
-- O que foi recebido e ainda não tem decisão = "análise necessária" (nunca inferido).
CREATE TABLE "return_item_decisions" (
  "id"                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "return_item_id"        UUID NOT NULL REFERENCES "return_items"("id") ON DELETE RESTRICT,
  "kind"                  TEXT NOT NULL CHECK ("kind" IN ('restock','quarantine','damaged','quarantine_release','quarantine_discard')),
  "quantity"              INTEGER NOT NULL CHECK ("quantity" > 0),
  "inventory_movement_id" UUID REFERENCES "inventory_movements"("id") ON DELETE RESTRICT,
  "note"                  TEXT CHECK ("note" IS NULL OR length("note") <= 500),
  "decided_by"            UUID,
  "idempotency_key"       TEXT NOT NULL UNIQUE,
  "created_at"            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "return_item_decisions_item_idx" ON "return_item_decisions" ("return_item_id");
-- estoque idempotente: no máximo UM movimento por decisão
CREATE UNIQUE INDEX "inventory_movements_return_decision_uq" ON "inventory_movements" ("reference_id") WHERE "reference_type" = 'return_decision';

-- envio REVERSO (separado de shipments: não contamina "a mercadoria já saiu" do pedido original)
CREATE TABLE "return_shipments" (
  "id"                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "return_case_id"        UUID NOT NULL REFERENCES "return_cases"("id") ON DELETE RESTRICT,
  "provider"              TEXT NOT NULL,
  "service_name"          TEXT,
  "tracking_code"         TEXT,
  "tracking_url"          TEXT CHECK ("tracking_url" IS NULL OR "tracking_url" LIKE 'https://%'),
  "external_id"           TEXT,
  "label_storage_key"     TEXT UNIQUE,         -- etiqueta em armazenamento PRIVADO (nunca URL pública)
  "label_content_type"    TEXT CHECK ("label_content_type" IS NULL OR "label_content_type" IN ('application/pdf','image/png')),
  "status"                TEXT NOT NULL DEFAULT 'label_created' CHECK ("status" IN ('label_created','posted','in_transit','delivered','cancelled')),
  "source"                TEXT NOT NULL CHECK ("source" IN ('provider','manual','test_fixture')),
  "idempotency_key"       TEXT NOT NULL UNIQUE,
  "expires_at"            TIMESTAMPTZ,          -- só se o provider informar
  "tracking_provider"     TEXT,
  "tracking_synced_at"    TIMESTAMPTZ,
  "tracking_attempted_at" TIMESTAMPTZ,
  "tracking_error"        TEXT CHECK ("tracking_error" IS NULL OR "tracking_error" IN ('not_configured','unsupported','unavailable','timeout','not_found','invalid_response')),
  "created_by"            UUID,
  "created_at"            TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"            TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- no máximo UM envio reverso vivo por devolução (duas etiquetas por acidente = barradas no banco)
CREATE UNIQUE INDEX "return_shipments_active_uq" ON "return_shipments" ("return_case_id") WHERE "status" <> 'cancelled';

-- eventos de rastreio NORMALIZADOS (envio original OU reverso). Sem payload bruto do provider.
CREATE TABLE "shipment_tracking_events" (
  "id"                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "shipment_id"        UUID REFERENCES "shipments"("id") ON DELETE RESTRICT,
  "return_shipment_id" UUID REFERENCES "return_shipments"("id") ON DELETE RESTRICT,
  "status"             TEXT NOT NULL CHECK ("status" IN ('posted','in_transit','out_for_delivery','delivered','delivery_failed','returned_to_sender','exception','info')),
  "occurred_at"        TIMESTAMPTZ NOT NULL,
  "description"        TEXT CHECK ("description" IS NULL OR length("description") <= 200),
  "location"           TEXT CHECK ("location" IS NULL OR length("location") <= 120),
  "provider_event_id"  TEXT,
  "dedupe_key"         TEXT NOT NULL,
  "source"             TEXT NOT NULL CHECK ("source" IN ('provider','manual','test_fixture')),
  "created_at"         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "tracking_events_one_parent" CHECK (("shipment_id" IS NULL) <> ("return_shipment_id" IS NULL))
);
CREATE UNIQUE INDEX "tracking_events_shipment_dedupe_uq" ON "shipment_tracking_events" ("shipment_id", "dedupe_key") WHERE "shipment_id" IS NOT NULL;
CREATE UNIQUE INDEX "tracking_events_return_dedupe_uq" ON "shipment_tracking_events" ("return_shipment_id", "dedupe_key") WHERE "return_shipment_id" IS NOT NULL;
CREATE INDEX "tracking_events_shipment_idx" ON "shipment_tracking_events" ("shipment_id", "occurred_at");
CREATE INDEX "tracking_events_return_idx" ON "shipment_tracking_events" ("return_shipment_id", "occurred_at");

-- ---------------------------------------------------------------- estornos (ledger)
-- Antes não existia registro de estorno por valor (payment_transactions é log de TRANSIÇÃO de status).
CREATE TABLE "payment_refunds" (
  "id"                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "payment_id"             UUID NOT NULL REFERENCES "payments"("id") ON DELETE RESTRICT,
  "order_id"               UUID NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT,
  "after_sales_request_id" UUID REFERENCES "after_sales_requests"("id") ON DELETE RESTRICT,
  "return_case_id"         UUID REFERENCES "return_cases"("id") ON DELETE RESTRICT,
  "amount_cents"           INTEGER NOT NULL CHECK ("amount_cents" > 0),
  -- processing (chamando o gateway) · succeeded · failed · manual_pending (sem gateway: alguém precisa devolver e confirmar)
  "status"                 TEXT NOT NULL CHECK ("status" IN ('processing','succeeded','failed','manual_pending')),
  "mode"                   TEXT NOT NULL CHECK ("mode" IN ('gateway','manual')),
  "reason"                 TEXT NOT NULL CHECK ("reason" IN ('cancellation','return','adjustment')),
  "idempotency_key"        TEXT NOT NULL UNIQUE,
  "external_id"            TEXT,
  "failure_code"           TEXT CHECK ("failure_code" IS NULL OR length("failure_code") <= 60),
  "requested_by"           UUID,
  "confirmed_by"           UUID,
  "created_at"             TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"             TIMESTAMPTZ NOT NULL DEFAULT now(),
  "completed_at"           TIMESTAMPTZ
);
CREATE INDEX "payment_refunds_payment_idx" ON "payment_refunds" ("payment_id");
CREATE INDEX "payment_refunds_order_idx" ON "payment_refunds" ("order_id");
CREATE INDEX "payment_refunds_return_idx" ON "payment_refunds" ("return_case_id") WHERE "return_case_id" IS NOT NULL;

-- 2ª barreira (a 1ª é o serviço sob FOR UPDATE do pagamento): estornos vivos nunca passam do valor pago
CREATE OR REPLACE FUNCTION trg_refunds_within_paid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_paid int; v_sum int;
BEGIN
  SELECT amount_cents INTO v_paid FROM payments WHERE id = NEW.payment_id;
  SELECT COALESCE(SUM(amount_cents),0) INTO v_sum FROM payment_refunds
   WHERE payment_id = NEW.payment_id AND status IN ('processing','succeeded','manual_pending') AND id <> NEW.id;
  IF NEW.status IN ('processing','succeeded','manual_pending') AND v_sum + NEW.amount_cents > v_paid THEN
    RAISE EXCEPTION 'Estorno ultrapassaria o valor pago (pago %, já estornado %, novo %)', v_paid, v_sum, NEW.amount_cents USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_refunds_within_paid BEFORE INSERT OR UPDATE ON "payment_refunds"
  FOR EACH ROW EXECUTE FUNCTION trg_refunds_within_paid();

-- ---------------------------------------------------------------- anexos do cliente (fotos) — armazenamento PRIVADO
CREATE TABLE "after_sales_attachments" (
  "id"                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "after_sales_request_id" UUID NOT NULL REFERENCES "after_sales_requests"("id") ON DELETE RESTRICT,
  "customer_id"            UUID NOT NULL REFERENCES "customers"("id") ON DELETE RESTRICT,
  "storage_key"            TEXT NOT NULL UNIQUE,
  "content_type"           TEXT NOT NULL CHECK ("content_type" IN ('image/jpeg','image/png','image/webp')),
  "size_bytes"             INTEGER NOT NULL CHECK ("size_bytes" > 0),
  "created_at"             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "after_sales_attachments_request_idx" ON "after_sales_attachments" ("after_sales_request_id");

-- ---------------------------------------------------------------- analytics (categórico, sem PII; todos de origem servidor)
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_type_check";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_check" CHECK ("type" IN (
  'product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
  'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed',
  'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added','maintenance_request_submitted',
  'account_login_started','account_login_completed','account_created','account_dashboard_view','customer_orders_view','customer_order_opened',
  'search_submitted','search_zero_result','search_result_clicked','search_suggestion_clicked','search_reformulated',
  'after_sales_submitted','document_downloaded','support_topic_selected','tracking_opened',
  'after_sales_attachment_added','cancellation_executed','return_authorized','return_label_downloaded','return_received',
  'return_inspected','refund_requested','refund_completed','tracking_synced'));

-- ---------------------------------------------------------------- RBAC: estorno é capacidade FINANCEIRA própria
-- Preserva o comportamento aprovado: quem já estornava (admin, atendimento via orders.status) continua podendo.
-- (o seed também cria; aqui para bancos já semeados — idempotente)
INSERT INTO "permissions" ("code") VALUES ('refunds.execute') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" IN ('admin', 'atendimento') AND p."code" = 'refunds.execute'
  ON CONFLICT DO NOTHING;
