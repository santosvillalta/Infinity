-- Volta da migration 20261227120000_ml_import_cost_estimated (R-229). Só depois de voltar o código.
-- PERDE a marca "estimado" das vendas já importadas (os valores de custo gravados ficam).
ALTER TABLE "channel_order_items" DROP COLUMN IF EXISTS "cost_estimated";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261227120000_ml_import_cost_estimated';
