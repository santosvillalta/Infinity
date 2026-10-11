-- Rollback da migration 20261028150000_customer_pending_signup (R-99). Só depois que nenhuma imagem deste PR estiver
-- atendendo (a versão anterior não lê as colunas). Apaga só a "senha do último cadastro" (vale 60 min): nenhum outro dado.
-- Atômico: rodar com `psql -v ON_ERROR_STOP=1 -f`.
BEGIN;
ALTER TABLE "customers" DROP COLUMN IF EXISTS "pending_signup_hash", DROP COLUMN IF EXISTS "pending_signup_until";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028150000_customer_pending_signup';
COMMIT;
