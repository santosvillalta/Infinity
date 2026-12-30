-- ROLLBACK da migration 20261230120000_products_delete_permission (R-227 B2 — docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md §3.3).
-- ORDEM: 1) cópia do banco; 2) pare app, worker e backup; 3) rode este arquivo; 4) `infinity-atualizar <commit antigo>` (ele RECUSA voltar o
-- código enquanto esta migration constar no banco).
-- Só apaga a permissão. Produto já excluído CONTINUA excluído (§3.4 ensina a desfazer um a um); o histórico `product.deleted` fica.
BEGIN;
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'products.delete');
DELETE FROM "permissions" WHERE "code" = 'products.delete';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261230120000_products_delete_permission';
COMMIT;
