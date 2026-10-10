-- Infinity AI R1 (AI-00/01/02) — consulta e análise SOMENTE LEITURA no painel. Aditiva: nenhuma tabela comercial é tocada.
--  1. permissão `ai.query` (abrir a consulta; não concede dado algum) — só o papel admin por padrão;
--  2. `ai_usage_reservations`: ledger de consumo da IA (orçamento compartilhado), gravado ANTES de cada chamada;
--  3. `ai_chat_requests`: consulta (pergunta → resposta validada) isolada por usuário, retenção curta.
-- Idempotente. Rollback: docs/rollback/20261023120000_ai_chat.down.sql.

INSERT INTO "permissions" ("code") VALUES ('ai.query') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'admin' AND p."code" = 'ai.query'
  ON CONFLICT DO NOTHING;

-- interruptor OPERACIONAL (desliga sem deploy); a flag de deploy AI_CHAT_ENABLED (padrão false) continua obrigatória
INSERT INTO "settings" ("key", "value", "type", "group", "label", "updated_at")
  VALUES ('ai.chat.enabled', 'true'::jsonb, 'boolean', 'ai', 'Infinity AI: consultas habilitadas', now())
  ON CONFLICT ("key") DO NOTHING;

CREATE TABLE IF NOT EXISTS "ai_usage_reservations" (
  "id"            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id"       UUID,
  "feature"       TEXT NOT NULL,
  "request_ref"   TEXT NOT NULL,
  "created_at"    TIMESTAMPTZ NOT NULL DEFAULT now(),
  "outcome"       TEXT,
  "input_tokens"  INTEGER,
  "output_tokens" INTEGER,
  "settled_at"    TIMESTAMPTZ,
  CONSTRAINT "ai_usage_reservations_feature_chk" CHECK ("feature" IN ('chat_plan', 'chat_answer', 'insight')),
  CONSTRAINT "ai_usage_reservations_outcome_chk" CHECK ("outcome" IS NULL OR "outcome" IN ('ok', 'provider_error', 'timeout', 'cancelled', 'invalid_output')),
  CONSTRAINT "ai_usage_reservations_tokens_chk" CHECK (("input_tokens" IS NULL OR "input_tokens" >= 0) AND ("output_tokens" IS NULL OR "output_tokens" >= 0)),
  CONSTRAINT "ai_usage_reservations_ref_len" CHECK (length("request_ref") <= 200)
);
CREATE INDEX IF NOT EXISTS "ai_usage_reservations_created_at_idx" ON "ai_usage_reservations" ("created_at");
CREATE INDEX IF NOT EXISTS "ai_usage_reservations_user_id_created_at_idx" ON "ai_usage_reservations" ("user_id", "created_at");

CREATE TABLE IF NOT EXISTS "ai_chat_requests" (
  "id"                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id"           UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "request_key"       UUID NOT NULL,
  "status"            TEXT NOT NULL,
  "question"          TEXT NOT NULL,
  "perms_fingerprint" TEXT NOT NULL,
  "result"            JSONB,
  "error_code"        TEXT,
  "created_at"        TIMESTAMPTZ NOT NULL DEFAULT now(),
  "finished_at"       TIMESTAMPTZ,
  "expires_at"        TIMESTAMPTZ NOT NULL,
  CONSTRAINT "ai_chat_requests_status_chk" CHECK ("status" IN ('in_progress', 'answered', 'refused', 'failed', 'cancelled')),
  CONSTRAINT "ai_chat_requests_question_len" CHECK (length("question") BETWEEN 1 AND 500),
  CONSTRAINT "ai_chat_requests_result_size" CHECK ("result" IS NULL OR pg_column_size("result") <= 65536),
  CONSTRAINT "ai_chat_requests_error_len" CHECK ("error_code" IS NULL OR length("error_code") <= 64)
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_chat_requests_user_id_request_key_key" ON "ai_chat_requests" ("user_id", "request_key");
CREATE INDEX IF NOT EXISTS "ai_chat_requests_user_id_created_at_idx" ON "ai_chat_requests" ("user_id", "created_at");
-- no máximo UMA consulta em andamento por usuário (clique duplo, abas paralelas, refresh com chave nova)
CREATE UNIQUE INDEX IF NOT EXISTS "ai_chat_requests_one_in_progress" ON "ai_chat_requests" ("user_id") WHERE "status" = 'in_progress';
