-- Rollback da migration 20261003120000_support_intent_priority (Etapa 26A.2). Remove SÓ o que ela criou.
-- Perde: tipo das conversas novas, relógio e elevações manuais (a coluna legada "priority" continua com o valor antigo).
BEGIN;
DROP INDEX IF EXISTS "support_cases_status_waiting_since_idx";
ALTER TABLE "support_cases"
  DROP CONSTRAINT IF EXISTS "support_cases_priority_override_by_id_fkey",
  DROP CONSTRAINT IF EXISTS "support_cases_override_reason_chk",
  DROP CONSTRAINT IF EXISTS "support_cases_override_chk",
  DROP CONSTRAINT IF EXISTS "support_cases_waiting_since_chk",
  DROP CONSTRAINT IF EXISTS "support_cases_intent_chk",
  DROP COLUMN IF EXISTS "priority_override_at",
  DROP COLUMN IF EXISTS "priority_override_by_id",
  DROP COLUMN IF EXISTS "priority_override_reason",
  DROP COLUMN IF EXISTS "priority_override",
  DROP COLUMN IF EXISTS "waiting_since",
  DROP COLUMN IF EXISTS "intent";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261003120000_support_intent_priority';
COMMIT;
