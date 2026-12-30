-- Volta da 20261229120000_shared_carts (R-232). Perdem-se só os links criados; carrinhos e pedidos não mudam.
-- Caminho preferido, sem parar a loja: publicar um commit NOVO que desfaz o código e MANTÉM a migration (não rodar este arquivo).
-- Para voltar a um commit antigo, nesta ordem: 1) conferir que a atualização RECUSA o commit antigo e lista só esta migration;
-- 2) cópia do banco, conferida; 3) parar app, worker e backup (o banco continua ligado); 4) rodar este arquivo com ON_ERROR_STOP=1,
-- ANTES de trocar o código (ele só existe no commit novo); 5) conferir de novo (deve passar); 6) só então atualizar para o commit antigo.
BEGIN;
DROP TABLE IF EXISTS "shared_cart_cards";
DROP TABLE IF EXISTS "shared_cart_items";
DROP TABLE IF EXISTS "shared_carts";
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'shared_carts.write');
DELETE FROM "permissions" WHERE "code" = 'shared_carts.write';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261229120000_shared_carts';
COMMIT;
