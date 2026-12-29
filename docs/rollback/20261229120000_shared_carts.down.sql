-- Volta da 20261229120000_shared_carts (R-232). Reverter o código ANTES. Perdem-se só os links criados; carrinhos e pedidos não mudam.
BEGIN;
DROP TABLE IF EXISTS "shared_cart_cards";
DROP TABLE IF EXISTS "shared_cart_items";
DROP TABLE IF EXISTS "shared_carts";
DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'shared_carts.write');
DELETE FROM "permissions" WHERE "code" = 'shared_carts.write';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261229120000_shared_carts';
COMMIT;
