-- R-227 B2 (docs/03-funcionalidades/PRODUTOS_ARQUIVADOS.md §3.3): permissão própria `products.delete`, só o Administrador.
-- Só DADOS (nenhuma tabela/coluna). Rollback: docs/rollback/20261230120000_products_delete_permission.down.sql.
INSERT INTO "permissions" ("id", "code") VALUES (gen_random_uuid(), 'products.delete') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'admin' AND p."code" = 'products.delete'
  ON CONFLICT DO NOTHING;
