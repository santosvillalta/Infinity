-- ROLLBACK da migration 20261020120000_quote_access_codes (SEC-01). Desfaz SÓ o que ela criou.
-- Efeito: os códigos de consulta de orçamento pendentes deixam de existir (o cliente pede outro). Nenhum orçamento,
-- pedido ou dado comercial é tocado. ATENÇÃO: o código da aplicação do SEC-01 depende desta coluna — reverta o deploy
-- antes (ou junto). Em produção: backup antes (pnpm ops:backup).
-- Depois, remova a linha em _prisma_migrations:
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261020120000_quote_access_codes';
-- Rode dentro de uma transação:  psql -v ON_ERROR_STOP=1 -1 -f scripts/dev/rollback-sec01.sql
DELETE FROM "customer_access_codes" WHERE "purpose" = 'quote_access';
DROP INDEX IF EXISTS "customer_access_codes_quote_id_idx";
ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_quote_check";
ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_purpose_check";
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_purpose_check"
  CHECK ("purpose" IN ('login','order_lookup','verify_email','password_reset'));
ALTER TABLE "customer_access_codes" DROP COLUMN IF EXISTS "quote_id";
