-- Rollback da migration 20261002120000_rbac_refunds (Etapa 26A.0). Rode SÓ se precisar voltar à política anterior
-- (refunds.execute = admin + atendimento). Remove também o registro da migration.
BEGIN;
DELETE FROM "role_permissions"
  WHERE "role_id" IN (SELECT "id" FROM "roles" WHERE "code" = 'financeiro')
    AND "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'refunds.execute');
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'atendimento' AND p."code" = 'refunds.execute'
  ON CONFLICT DO NOTHING;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261002120000_rbac_refunds';
COMMIT;
