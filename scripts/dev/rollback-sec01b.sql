-- REMOÇÃO do SEC-01B (migration 20261022120000_quote_viewer_sessions). Desfaz SÓ o que ela criou; o SEC-01 fica.
-- Ordem: (1) QUOTE_PUBLIC_ACCESS=closed ou imagem elegível SEM o SEC-01B atendendo — nenhuma instância deste PR no ar;
-- (2) backup (no servidor: pnpm ops:backup-offsite — o ops:backup é só de desenvolvimento); (3) este script em transação; (4) remover a linha da migration:
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261022120000_quote_viewer_sessions';
-- Efeito: sessões de consulta por e-mail e códigos 'quote_list' pendentes deixam de existir (o cliente pede outro código).
--   psql -v ON_ERROR_STOP=1 -1 -f scripts/dev/rollback-sec01b.sql
DELETE FROM "customer_access_codes" WHERE "purpose" = 'quote_list';
ALTER TABLE "customer_access_codes" DROP CONSTRAINT IF EXISTS "customer_access_codes_purpose_check";
ALTER TABLE "customer_access_codes" ADD CONSTRAINT "customer_access_codes_purpose_check"
  CHECK ("purpose" IN ('login','order_lookup','verify_email','password_reset','quote_access'));
DROP TABLE IF EXISTS "quote_viewer_sessions";
DROP INDEX IF EXISTS "quotes_email_idx";
