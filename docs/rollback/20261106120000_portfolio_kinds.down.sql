-- ROLLBACK da migration 20261106120000_portfolio_kinds (Trabalhos: tipos de serviço editáveis — TRABALHOS_E_MANUTENCAO.md §12).
-- ORDEM: 1) volte o CÓDIGO (git revert do merge + deploy). O código antigo convive com o banco novo para os tipos de sempre; trabalho
--           de tipo novo aparece sem selo e o painel recusa salvar o texto dele até o passo 2;
--        2) rode este arquivo. Trabalhos de tipo que NÃO é reparo/preventiva passam a 'repair' (o tipo antigo de cada um fica guardado na
--           auditoria, `portfolio.kind.rollback`); depois a tabela de tipos sai e o CHECK antigo volta. Nenhum trabalho, foto ou vídeo é apagado.
-- Ensaiado num banco _test descartável: docs/evidence/trabalhos-instalacao/rollback.log.
BEGIN;
INSERT INTO "audit_logs" ("id", "actor_type", "action", "entity_type", "entity_id", "before", "created_at")
  SELECT gen_random_uuid(), 'system', 'portfolio.kind.rollback', 'portfolio_case', "id"::text, jsonb_build_object('kind', "kind"), now()
  FROM "portfolio_cases" WHERE "kind" NOT IN ('repair','preventive');
UPDATE "portfolio_cases" SET "kind" = 'repair', "version" = "version" + 1, "updated_at" = now() WHERE "kind" NOT IN ('repair','preventive');
ALTER TABLE "portfolio_cases" DROP CONSTRAINT "portfolio_cases_kind_fkey";
DROP INDEX IF EXISTS "portfolio_cases_kind_idx";
ALTER TABLE "portfolio_cases" ADD CONSTRAINT "portfolio_cases_kind_check" CHECK ("kind" IN ('repair','preventive'));
DROP TABLE "portfolio_kinds";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261106120000_portfolio_kinds';
COMMIT;
