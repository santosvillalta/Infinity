-- Rollback da migration 20261028170000_support_staff_conversation ("Falar com o cliente"). Só depois que nenhuma imagem deste
-- PR estiver atendendo. As conversas iniciadas pela loja NÃO são apagadas: viram `origin = 'account'` (perdem só a separação
-- no Atendimento; mensagens, vínculo e histórico ficam). Atômico: rodar com `psql -v ON_ERROR_STOP=1 -f`.
BEGIN;
DROP INDEX IF EXISTS "support_cases_staff_quote_uq";
DROP INDEX IF EXISTS "support_cases_staff_order_uq";
DROP INDEX IF EXISTS "support_cases_staff_after_sales_uq";
DROP INDEX IF EXISTS "support_cases_staff_return_uq";
ALTER TABLE "support_cases" DROP CONSTRAINT IF EXISTS "support_cases_staff_root_chk";
UPDATE "support_cases" SET "origin" = 'account', "updated_at" = now() WHERE "origin" = 'staff';
ALTER TABLE "support_cases" DROP CONSTRAINT "support_cases_origin_chk";
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_origin_chk" CHECK ("origin" IN ('account','order','return'));
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261028170000_support_staff_conversation';
COMMIT;
