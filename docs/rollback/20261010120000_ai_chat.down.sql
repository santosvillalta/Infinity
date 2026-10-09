-- ROLLBACK de 20261010120000_ai_chat (Infinity AI R1). Manual, junto com o rollback do CÓDIGO.
-- Antes: desligue a consulta (AI_CHAT_ENABLED=false e/ou setting ai.chat.enabled=false) e faça backup.
--  - remove a permissão `ai.query` (e seus vínculos) e as consultas guardadas (`ai_chat_requests`: resultado com
--    retenção de 24 h, sem dado comercial);
--  - PRESERVA `ai_usage_reservations` (histórico de consumo da IA): o código anterior a ignora e ela não interfere em
--    nada; apagar perderia a contagem do orçamento do mês. A auditoria (`audit_logs`) também é preservada.
-- FAIL-CLOSED: recusa se houver consulta EM ANDAMENTO (tire a aplicação do ar ou espere terminar).
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "ai_chat_requests" WHERE "status" = 'in_progress' AND "created_at" > now() - interval '10 minutes') THEN
    RAISE EXCEPTION 'rollback recusado: há consulta de IA em andamento — desligue a consulta e tente de novo';
  END IF;
END $$;
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'ai.query');
DELETE FROM "permissions" WHERE "code" = 'ai.query';
DELETE FROM "settings" WHERE "key" = 'ai.chat.enabled';
DROP TABLE IF EXISTS "ai_chat_requests";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261010120000_ai_chat';
COMMIT;
-- Observação: com a migration removida do registro e `ai_usage_reservations` mantida, reaplicar a migration é seguro
-- (CREATE TABLE IF NOT EXISTS / ON CONFLICT DO NOTHING).
