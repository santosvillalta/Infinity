-- Etapa 26 — ATENDIMENTO (comunicação). Migration ADITIVA: só cria tabelas/índices/constraints novos, amplia o CHECK de
-- analytics e insere permissões. Nenhum dado existente é alterado. Rollback documentado: scripts/dev/rollback-26.sql.
-- Regra: comunicação NÃO controla domínio — nada aqui tem gatilho sobre pedido, devolução, estorno ou orçamento.

-- ---------------------------------------------------------------- atendimento
CREATE TABLE "support_cases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" BIGSERIAL NOT NULL,
    "customer_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting_staff',
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "origin" TEXT NOT NULL DEFAULT 'account',
    "order_id" UUID,
    "after_sales_request_id" UUID,
    "return_case_id" UUID,
    "quote_id" UUID,
    "assigned_to_id" UUID,
    "create_key" TEXT,
    "last_message_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_customer_message_at" TIMESTAMPTZ,
    "last_staff_message_at" TIMESTAMPTZ,
    "first_staff_reply_at" TIMESTAMPTZ,
    "customer_last_read_at" TIMESTAMPTZ,
    "staff_last_read_at" TIMESTAMPTZ,
    "resolved_at" TIMESTAMPTZ,
    "reopened_count" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "support_cases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "support_cases_status_chk" CHECK ("status" IN ('waiting_staff','waiting_customer','resolved')),
    CONSTRAINT "support_cases_priority_chk" CHECK ("priority" IN ('normal','high')),
    CONSTRAINT "support_cases_origin_chk" CHECK ("origin" IN ('account','order','return')),
    CONSTRAINT "support_cases_category_chk" CHECK ("category" IN ('payment','delivery','product','documents','cancel','return','refund','maintenance','other')),
    CONSTRAINT "support_cases_subject_len" CHECK (char_length("subject") BETWEEN 1 AND 160),
    CONSTRAINT "support_cases_resolved_at_chk" CHECK (("status" = 'resolved') = ("resolved_at" IS NOT NULL)),
    -- solicitação/devolução só com o pedido junto (a coerência de dono/pedido é validada no serviço, sob lock)
    CONSTRAINT "support_cases_context_chk" CHECK (("after_sales_request_id" IS NULL AND "return_case_id" IS NULL) OR "order_id" IS NOT NULL)
);

CREATE TABLE "support_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_id" UUID NOT NULL,
    "author_type" TEXT NOT NULL,
    "author_user_id" UUID,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "body" TEXT NOT NULL,
    "system_code" TEXT,
    "client_key" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "support_messages_author_chk" CHECK ("author_type" IN ('customer','staff','system')),
    CONSTRAINT "support_messages_visibility_chk" CHECK ("visibility" IN ('public','internal')),
    -- NOTA INTERNA só pode ser da equipe (cliente/sistema nunca escrevem nota interna)
    CONSTRAINT "support_messages_internal_staff" CHECK ("visibility" = 'public' OR "author_type" = 'staff'),
    CONSTRAINT "support_messages_system_code" CHECK (("author_type" = 'system') = ("system_code" IS NOT NULL)),
    CONSTRAINT "support_messages_body_len" CHECK (char_length("body") BETWEEN 1 AND 4000)
);

CREATE TABLE "support_attachments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "case_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "support_attachments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "support_attachments_type_chk" CHECK ("content_type" IN ('image/jpeg','image/png','image/webp','application/pdf')),
    CONSTRAINT "support_attachments_size_chk" CHECK ("size_bytes" > 0 AND "size_bytes" <= 5242880)
);

-- ---------------------------------------------------------------- log de entrega (≠ mensagem)
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_key" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'email',
    "template" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "provider" TEXT,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ,
    "next_attempt_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notification_deliveries_status_chk" CHECK ("status" IN ('pending','sent','failed')),
    CONSTRAINT "notification_deliveries_channel_chk" CHECK ("channel" IN ('email')),
    CONSTRAINT "notification_deliveries_error_chk" CHECK ("last_error" IS NULL OR "last_error" IN ('not_configured','send_failed','no_recipient','no_public_url','entity_missing'))
);

-- ---------------------------------------------------------------- índices
CREATE UNIQUE INDEX "support_cases_number_key" ON "support_cases"("number");
CREATE INDEX "support_cases_customer_id_last_message_at_idx" ON "support_cases"("customer_id", "last_message_at");
CREATE INDEX "support_cases_status_last_message_at_idx" ON "support_cases"("status", "last_message_at");
CREATE INDEX "support_cases_assigned_to_id_idx" ON "support_cases"("assigned_to_id");
CREATE INDEX "support_cases_order_id_idx" ON "support_cases"("order_id");
CREATE UNIQUE INDEX "support_cases_customer_id_create_key_key" ON "support_cases"("customer_id", "create_key");
CREATE INDEX "support_messages_case_id_created_at_idx" ON "support_messages"("case_id", "created_at");
CREATE UNIQUE INDEX "support_messages_case_id_client_key_key" ON "support_messages"("case_id", "client_key");
CREATE UNIQUE INDEX "support_attachments_storage_key_key" ON "support_attachments"("storage_key");
CREATE INDEX "support_attachments_case_id_idx" ON "support_attachments"("case_id");
CREATE INDEX "support_attachments_message_id_idx" ON "support_attachments"("message_id");
CREATE UNIQUE INDEX "notification_deliveries_event_key_key" ON "notification_deliveries"("event_key");
CREATE INDEX "notification_deliveries_entity_type_entity_id_idx" ON "notification_deliveries"("entity_type", "entity_id");
CREATE INDEX "notification_deliveries_status_next_attempt_at_idx" ON "notification_deliveries"("status", "next_attempt_at");

-- ---------------------------------------------------------------- chaves estrangeiras (RESTRICT: histórico não some junto)
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_after_sales_request_id_fkey" FOREIGN KEY ("after_sales_request_id") REFERENCES "after_sales_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_return_case_id_fkey" FOREIGN KEY ("return_case_id") REFERENCES "return_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "support_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_attachments" ADD CONSTRAINT "support_attachments_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "support_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_attachments" ADD CONSTRAINT "support_attachments_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "support_messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- mensagem é IMUTÁVEL (thread nunca é sobrescrita)
-- Anonimização/retenção legal futura (sem política definida — NEEDS_REVIEW) deve ser uma operação própria e explícita.
CREATE OR REPLACE FUNCTION trg_support_messages_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'support_messages é imutável (%): mensagens de atendimento não são editadas nem apagadas', TG_OP;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "support_messages_immutable" BEFORE UPDATE OR DELETE ON "support_messages"
  FOR EACH ROW EXECUTE FUNCTION trg_support_messages_immutable();

-- ---------------------------------------------------------------- analytics: eventos ESTRUTURADOS do atendimento (só servidor)
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_type_check";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_check" CHECK ("type" IN (
  'product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
  'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed',
  'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added','maintenance_request_submitted',
  'account_login_started','account_login_completed','account_created','account_dashboard_view','customer_orders_view','customer_order_opened',
  'search_submitted','search_zero_result','search_result_clicked','search_suggestion_clicked','search_reformulated',
  'after_sales_submitted','document_downloaded','support_topic_selected','tracking_opened',
  'after_sales_attachment_added','cancellation_executed','return_authorized','return_label_downloaded','return_received',
  'return_inspected','refund_requested','refund_completed','tracking_synced',
  'support_case_created','support_reply_sent','support_case_resolved','support_case_reopened'));

-- ---------------------------------------------------------------- RBAC do atendimento (o seed também cria; idempotente)
INSERT INTO "permissions" ("code") VALUES ('support.read'), ('support.reply'), ('support.manage') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p
  WHERE r."code" IN ('admin', 'atendimento') AND p."code" IN ('support.read', 'support.reply', 'support.manage')
  ON CONFLICT DO NOTHING;
