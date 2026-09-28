-- Rollback da migration 20261005120000_support_inbox_seen (Etapa 26A). Só remove a coluna nova (o "não lido" por
-- conversa não depende dela). Faça backup antes. Uso: psql -v ON_ERROR_STOP=1 -f scripts/dev/rollback-26a-support-inbox.sql
BEGIN;
ALTER TABLE "customers" DROP COLUMN IF EXISTS "support_inbox_seen_at";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261005120000_support_inbox_seen';
COMMIT;
