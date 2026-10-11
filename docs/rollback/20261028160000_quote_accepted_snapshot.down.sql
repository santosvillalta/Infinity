-- Rollback da migration 20261028160000_quote_accepted_snapshot (R-102). Só depois que nenhuma imagem deste PR estiver
-- atendendo (a versão anterior não lê a coluna). Sem efeito em outros dados.
-- Atômico (revisão do PR #43, B9): rodar com `psql -v ON_ERROR_STOP=1 -f`.
BEGIN;
ALTER TABLE "quotes" DROP COLUMN IF EXISTS "accepted_snapshot";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028160000_quote_accepted_snapshot';
COMMIT;
