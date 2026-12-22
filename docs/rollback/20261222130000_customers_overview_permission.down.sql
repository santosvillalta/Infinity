-- ROLLBACK da migration 20261222130000_customers_overview_permission (Painel › Clientes — docs/05-seguranca/R-223_TELA_CLIENTES.md §5).
-- ORDEM: 1) volte o CÓDIGO (git revert do merge + deploy); 2) rode este arquivo.
-- Nenhum dado de cliente muda; os registros customers.list.viewed do histórico FICAM (trilha).
-- Ensaiado num banco _test descartável: docs/evidence/r223-clientes/rollback.log.
BEGIN;
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'customers.overview');
DELETE FROM "permissions" WHERE "code" = 'customers.overview';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222130000_customers_overview_permission';
COMMIT;
