-- ROLLBACK da migration 20261108140000_coupons_permission (Painel › Cupons — docs/03-funcionalidades/CUPONS_PAINEL.md §5).
-- ORDEM: 1) volte o CÓDIGO (git revert do merge + deploy): sem a permissão, a tela nova recusaria tudo;
--        2) rode este arquivo. Os CUPONS criados pelo dono FICAM (pedidos apontam para eles; o código antigo continua aplicando-os).
-- Ensaiado num banco _test descartável: docs/evidence/cupons-painel/rollback.log.
BEGIN;
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'coupons.write');
DELETE FROM "permissions" WHERE "code" = 'coupons.write';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261108140000_coupons_permission';
COMMIT;
