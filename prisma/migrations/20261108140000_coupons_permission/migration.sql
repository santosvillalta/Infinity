-- Painel › Cupons (docs/03-funcionalidades/CUPONS_PAINEL.md): permissão própria `coupons.write`, só o Administrador.
-- Só DADOS (nenhuma tabela/coluna). Rollback: docs/rollback/20261108140000_coupons_permission.down.sql.
INSERT INTO "permissions" ("id", "code") VALUES (gen_random_uuid(), 'coupons.write') ON CONFLICT ("code") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'admin' AND p."code" = 'coupons.write'
  ON CONFLICT DO NOTHING;
