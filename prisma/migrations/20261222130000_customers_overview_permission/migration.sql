-- Painel › Clientes (docs/05-seguranca/R-223_TELA_CLIENTES.md): permissão própria `customers.overview`, só o Administrador.
-- Só DADOS (nenhuma tabela/coluna). Rollback: docs/rollback/20261222130000_customers_overview_permission.down.sql.
INSERT INTO "permissions" ("id", "code") VALUES (gen_random_uuid(), 'customers.overview') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'admin' AND p."code" = 'customers.overview'
  ON CONFLICT DO NOTHING;
