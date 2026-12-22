-- ROLLBACK da migration 20261222130000_customers_overview_permission (Painel › Clientes — docs/05-seguranca/R-223_TELA_CLIENTES.md §5).
-- ORDEM: 1) cópia do banco; 2) pare app, worker e backup; 3) rode este arquivo; 4) `infinity-atualizar <commit antigo>` (ele RECUSA voltar o
-- código enquanto esta migration constar no banco). Para voltar ao 8e217b88, rode também, DEPOIS deste, 20261222120000_product_videos.down.sql.
-- Nenhum dado de cliente muda; os registros customers.list.viewed do histórico FICAM (trilha).
-- Ensaiado num banco _test descartável: docs/evidence/r223-clientes/rollback.log.
BEGIN;
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'customers.overview');
DELETE FROM "permissions" WHERE "code" = 'customers.overview';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222130000_customers_overview_permission';
COMMIT;
