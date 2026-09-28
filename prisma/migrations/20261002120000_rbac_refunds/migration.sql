-- Etapa 26A.0 — RBAC de estorno. Atendimento conversa/analisa/prepara/encaminha, mas NÃO movimenta dinheiro.
-- refunds.execute: admin + financeiro (antes: admin + atendimento). Só role_permissions — nenhum dado comercial é tocado.
-- Idempotente. Rollback: scripts/dev/rollback-26a-rbac.sql (devolve ao estado da Etapa 25/26).
DELETE FROM "role_permissions"
  WHERE "role_id" IN (SELECT "id" FROM "roles" WHERE "code" = 'atendimento')
    AND "permission_id" IN (SELECT "id" FROM "permissions" WHERE "code" = 'refunds.execute');
INSERT INTO "role_permissions" ("role_id", "permission_id")
  SELECT r."id", p."id" FROM "roles" r, "permissions" p WHERE r."code" = 'financeiro' AND p."code" = 'refunds.execute'
  ON CONFLICT DO NOTHING;
