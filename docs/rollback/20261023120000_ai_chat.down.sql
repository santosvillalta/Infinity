-- ROLLBACK de 20261023120000_ai_chat (Infinity AI R1). Manual, junto com o rollback do CÓDIGO.
-- Antes: desligue a consulta (AI_CHAT_ENABLED=false e/ou setting ai.chat.enabled=false) e faça backup.
--  - remove a permissão `ai.query` (e seus vínculos) e as consultas guardadas (`ai_chat_requests`: histórico com
--    retenção de 7 dias, sem dado comercial);
--  - PRESERVA `ai_usage_reservations` (histórico de consumo da IA): o código anterior a ignora e ela não interfere em
--    nada; apagar perderia a contagem do orçamento do mês. A auditoria (`audit_logs`) também é preservada.
-- ORDEM: é o ÚLTIMO da sequência reversa (27 → 26 → 25 → 24 → 23); recusa enquanto a 24 estiver aplicada — senão a
-- tabela sumiria com a 24 ainda registrada e uma reaplicação deixaria o schema divergente.
-- FAIL-CLOSED: recusa se houver consulta EM ANDAMENTO (tire a aplicação do ar ou espere terminar).
BEGIN;
DO $$ BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL AND EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '20261024120000_ai_conversations') THEN
    RAISE EXCEPTION 'rollback recusado: reverta primeiro 20261024120000_ai_conversations (docs/rollback/20261024120000_ai_conversations.down.sql)';
  END IF;
  IF EXISTS (SELECT 1 FROM "ai_chat_requests" WHERE "status" = 'in_progress' AND "created_at" > now() - interval '10 minutes') THEN
    RAISE EXCEPTION 'rollback recusado: há consulta de IA em andamento — desligue a consulta e tente de novo';
  END IF;
END $$;
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'ai.query');
DELETE FROM "permissions" WHERE "code" = 'ai.query';
DELETE FROM "settings" WHERE "key" = 'ai.chat.enabled';
DROP TABLE IF EXISTS "ai_chat_requests";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261023120000_ai_chat';
COMMIT;
-- Observação: com a migration removida do registro e `ai_usage_reservations` mantida, reaplicar a migration é seguro
-- (CREATE TABLE IF NOT EXISTS / ON CONFLICT DO NOTHING).
