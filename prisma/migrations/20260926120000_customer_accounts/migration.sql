-- Etapa 24B.2 — conta do cliente. ADITIVA: nada existente muda de forma ou de dados.
-- Clientes continuam em `customers` (separados de `users`/painel). Rollback: DROP das 3 tabelas + coluna e CHECK anterior.

-- e-mail comprovado (código de uso único). Só conta verificada entra e vê pedidos.
ALTER TABLE "customers" ADD COLUMN "email_verified_at" TIMESTAMPTZ;

-- sessão do cliente: token aleatório só no cookie; aqui só o hash. Revogável (logout) e com validade.
CREATE TABLE "customer_sessions" (
  "id"           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "customer_id"  UUID NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE,
  "token_hash"   CHAR(64) NOT NULL UNIQUE,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  "expires_at"   TIMESTAMPTZ NOT NULL,
  "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "revoked_at"   TIMESTAMPTZ,
  CHECK ("expires_at" > "created_at")
);
CREATE INDEX "customer_sessions_customer_id_idx" ON "customer_sessions"("customer_id");

-- códigos de acesso de uso único (login/criação de conta e consulta de pedido sem conta). Só o HMAC do código.
CREATE TABLE "customer_access_codes" (
  "id"          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "email"       TEXT NOT NULL CHECK ("email" = lower("email") AND length("email") BETWEEN 3 AND 254),
  "purpose"     TEXT NOT NULL CHECK ("purpose" IN ('login','order_lookup')),
  "order_id"    UUID REFERENCES "orders"("id") ON DELETE CASCADE,
  "code_hash"   CHAR(64) NOT NULL,
  "attempts"    INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
  "expires_at"  TIMESTAMPTZ NOT NULL,
  "consumed_at" TIMESTAMPTZ,
  "created_at"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (("purpose" = 'order_lookup') = ("order_id" IS NOT NULL))
);
CREATE INDEX "customer_access_codes_email_purpose_idx" ON "customer_access_codes"("email","purpose","created_at");

-- documentos do pedido visíveis ao cliente (nota fiscal). Hoje NÃO há emissão fiscal: só `test_fixture` em ambiente de
-- teste (o serviço nunca os entrega em produção). Arquivo no armazenamento PRIVADO; acesso só por rota com dono verificado.
CREATE TABLE "order_documents" (
  "id"           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "order_id"     UUID NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT,
  "kind"         TEXT NOT NULL CHECK ("kind" IN ('nfe_danfe','nfe_xml')),
  "title"        TEXT NOT NULL CHECK (length("title") BETWEEN 1 AND 120),
  "number"       TEXT CHECK ("number" IS NULL OR length("number") <= 60),
  "storage_key"  TEXT NOT NULL UNIQUE CHECK ("storage_key" ~ '^[a-z0-9/_-]+\.(pdf|xml)$'),
  "content_type" TEXT NOT NULL CHECK ("content_type" IN ('application/pdf','application/xml')),
  "size_bytes"   INTEGER NOT NULL CHECK ("size_bytes" > 0),
  "source"       TEXT NOT NULL CHECK ("source" IN ('fiscal_provider','test_fixture')),
  "issued_at"    TIMESTAMPTZ,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "order_documents_order_id_idx" ON "order_documents"("order_id");

-- analytics: eventos da conta (SÓ servidor; categóricos, sem PII)
ALTER TABLE "analytics_events" DROP CONSTRAINT IF EXISTS "analytics_events_type_check";
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_check" CHECK ("type" IN (
  'product_view','cart_view','checkout_started','shipping_calculated','shipping_option_selected',
  'add_to_cart','remove_from_cart','order_placed','payment_started','purchase_completed',
  'maintenance_view','maintenance_issue_selected','maintenance_form_started','maintenance_media_added','maintenance_request_submitted',
  'account_login_started','account_login_completed','account_created','account_dashboard_view','customer_orders_view','customer_order_opened'));
