-- Infinity AI — conversas com histórico de 7 dias (aditiva; não edita 20261010120000_ai_chat).
--  - `ai_conversations`: conversa do PRÓPRIO usuário (título curto tirado da 1ª pergunta já minimizada).
--  - `ai_chat_requests.conversation_id`: cada interação pertence a uma conversa; excluir a conversa apaga as interações
--    (CASCADE). Uma resposta atrasada não recria nada: o fechamento só ATUALIZA a linha, que já não existe.
--  - `ai_chat_requests.plan`: consultas que o SERVIDOR executou (ferramenta + argumentos validados), usadas como contexto
--    limitado de follow-up. Sem números nem texto de resposta.
-- Retenção: cada interação expira 7 dias após a criação (expires_at, calculado pelo servidor; nunca renovado). O job
-- `purge-ai-history` apaga interações vencidas e conversas sem conteúdo. Ledger de consumo e auditoria NÃO são tocados.
-- Rollback: docs/rollback/20261011120000_ai_conversations.down.sql.

CREATE TABLE IF NOT EXISTS "ai_conversations" (
  "id"              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id"         UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title"           TEXT NOT NULL,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "last_message_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "ai_conversations_title_len" CHECK (length("title") BETWEEN 1 AND 80)
);
CREATE INDEX IF NOT EXISTS "ai_conversations_user_id_last_message_at_idx" ON "ai_conversations" ("user_id", "last_message_at" DESC);

ALTER TABLE "ai_chat_requests" ADD COLUMN IF NOT EXISTS "conversation_id" UUID REFERENCES "ai_conversations"("id") ON DELETE CASCADE;
ALTER TABLE "ai_chat_requests" ADD COLUMN IF NOT EXISTS "plan" JSONB;
DO $$ BEGIN
  ALTER TABLE "ai_chat_requests" ADD CONSTRAINT "ai_chat_requests_plan_size" CHECK ("plan" IS NULL OR pg_column_size("plan") <= 4096);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "ai_chat_requests_conversation_id_created_at_idx" ON "ai_chat_requests" ("conversation_id", "created_at");
CREATE INDEX IF NOT EXISTS "ai_chat_requests_expires_at_idx" ON "ai_chat_requests" ("expires_at");
