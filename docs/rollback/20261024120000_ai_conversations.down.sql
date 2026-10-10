-- ROLLBACK de 20261024120000_ai_conversations (Infinity AI — histórico de conversas). Manual, junto com o rollback do CÓDIGO.
-- Antes: desligue a consulta (AI_CHAT_ENABLED=false ou ai.chat.enabled=false) e faça backup.
-- Apaga o HISTÓRICO de conversas (texto de perguntas/respostas com retenção de 7 dias — não é dado comercial nem
-- financeiro). PRESERVA o ledger de consumo (ai_usage_reservations) e a auditoria. FAIL-CLOSED se houver consulta em andamento.
-- ORDEM (27 → 26 → 25 → 24 → 23): recusa enquanto a 25 (propostas, que referenciam as conversas) estiver aplicada.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL AND EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261025120000_ai_proposals') THEN
    RAISE EXCEPTION 'rollback recusado: reverta primeiro 20261025120000_ai_proposals (docs/rollback/20261025120000_ai_proposals.down.sql)';
  END IF;
  IF EXISTS (SELECT 1 FROM "ai_chat_requests" WHERE "status" = 'in_progress' AND "created_at" > now() - interval '10 minutes') THEN
    RAISE EXCEPTION 'rollback recusado: há consulta de IA em andamento — desligue a consulta e tente de novo';
  END IF;
END $$;
DELETE FROM "ai_chat_requests" WHERE "conversation_id" IS NOT NULL;
DROP INDEX IF EXISTS "ai_chat_requests_conversation_id_created_at_idx";
DROP INDEX IF EXISTS "ai_chat_requests_expires_at_idx";
ALTER TABLE "ai_chat_requests" DROP CONSTRAINT IF EXISTS "ai_chat_requests_plan_size";
ALTER TABLE "ai_chat_requests" DROP COLUMN IF EXISTS "plan";
ALTER TABLE "ai_chat_requests" DROP COLUMN IF EXISTS "conversation_id";
DROP TABLE IF EXISTS "ai_conversations";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261024120000_ai_conversations';
COMMIT;
