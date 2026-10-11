-- Rollback da migration 20261028140000_quote_accepted_snapshot (R-102). Só depois que nenhuma imagem deste PR estiver
-- atendendo (a versão anterior não lê a coluna). Sem efeito em outros dados.
ALTER TABLE "quotes" DROP COLUMN IF EXISTS "accepted_snapshot";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028140000_quote_accepted_snapshot';
